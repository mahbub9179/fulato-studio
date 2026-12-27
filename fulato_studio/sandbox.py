"""Safe code: runs Python in a locked room on Windows, without installing anything and without administrator rights.

The room is a Windows AppContainer (the wall that Store apps and browser tabs run behind) inside a job object:
  - files: it can read Windows itself and its own copy of Python, and write only in one empty folder made for the run.
    The user's files and this program's data folder are closed to it, by Windows, not by a list of forbidden words;
  - network: none, not even this PC's own addresses (no network capability is given);
  - time, memory, number of processes, amount of output and size of files are limited, and everything it started
    ends when the run ends.
The code gets a clean environment, so no keys or names from this program's environment can leak in.
"""
from __future__ import annotations

import atexit
import contextvars
import ctypes
import logging
import os
import re
import secrets
import shutil
import signal
import subprocess
import sys
import threading
import time
import weakref
from ctypes import wintypes as w
from pathlib import Path

from .config import DATA

log = logging.getLogger("fulato_studio.sandbox")
ROOT = DATA / "sandbox"
SECONDS, MAX_SECONDS, MEMORY_MB, PROCESSES = 20, 60, 512, 8
MAX_OUT, MAX_DISK, MAX_FILES, MAX_CODE = 400_000, 50 * 1024 * 1024, 200, 200_000
TRIES = 5  # failed runs in one answer before the assistant must stop and tell the user
NAME = "Fulato.SafeCode"
_LOCK = threading.Lock()  # one run at a time: this is a helper, not a server farm
_FAILS: contextvars.ContextVar = contextvars.ContextVar("sandbox_fails", default=None)
_OK_NAME = re.compile(r"^[A-Za-z0-9_][A-Za-z0-9_\-]{0,60}\.(py|txt|csv|json|md)$")
_SKIP = {"site-packages", "test", "tests", "idlelib", "tkinter", "turtledemo", "ensurepip", "lib2to3", "__pycache__"}


def available() -> bool:
    return sys.platform == "win32" and sys.getwindowsversion().major >= 10


# ── Windows calls ─────────────────────────────────────────────────────────────
class _CAPS(ctypes.Structure):
    _fields_ = [("sid", ctypes.c_void_p), ("caps", ctypes.c_void_p), ("count", w.DWORD), ("reserved", w.DWORD)]


class _SI(ctypes.Structure):
    _fields_ = [("cb", w.DWORD), ("lpReserved", w.LPWSTR), ("lpDesktop", w.LPWSTR), ("lpTitle", w.LPWSTR),
                ("dwX", w.DWORD), ("dwY", w.DWORD), ("dwXSize", w.DWORD), ("dwYSize", w.DWORD), ("dwXCountChars", w.DWORD),
                ("dwYCountChars", w.DWORD), ("dwFillAttribute", w.DWORD), ("dwFlags", w.DWORD), ("wShowWindow", w.WORD),
                ("cbReserved2", w.WORD), ("lpReserved2", ctypes.c_void_p), ("hStdInput", w.HANDLE),
                ("hStdOutput", w.HANDLE), ("hStdError", w.HANDLE)]


class _SIEX(ctypes.Structure):
    _fields_ = [("si", _SI), ("attrs", ctypes.c_void_p)]


class _PI(ctypes.Structure):
    _fields_ = [("process", w.HANDLE), ("thread", w.HANDLE), ("pid", w.DWORD), ("tid", w.DWORD)]


class _BASIC(ctypes.Structure):
    _fields_ = [("PerProcessUserTimeLimit", ctypes.c_int64), ("PerJobUserTimeLimit", ctypes.c_int64), ("LimitFlags", w.DWORD),
                ("MinimumWorkingSetSize", ctypes.c_size_t), ("MaximumWorkingSetSize", ctypes.c_size_t),
                ("ActiveProcessLimit", w.DWORD), ("Affinity", ctypes.c_size_t), ("PriorityClass", w.DWORD),
                ("SchedulingClass", w.DWORD)]


class _EXT(ctypes.Structure):
    _fields_ = [("basic", _BASIC), ("io", ctypes.c_uint64 * 6), ("ProcessMemoryLimit", ctypes.c_size_t),
                ("JobMemoryLimit", ctypes.c_size_t), ("PeakProcessMemoryUsed", ctypes.c_size_t),
                ("PeakJobMemoryUsed", ctypes.c_size_t)]


class _SA(ctypes.Structure):
    _fields_ = [("n", w.DWORD), ("sd", ctypes.c_void_p), ("inherit", w.BOOL)]


def _api():
    k, u, a = (ctypes.WinDLL(n, use_last_error=True) for n in ("kernel32", "userenv", "advapi32"))
    P, H, D, B = ctypes.c_void_p, w.HANDLE, w.DWORD, w.BOOL
    for f, res, args in (
            (u.CreateAppContainerProfile, ctypes.c_long, [w.LPCWSTR, w.LPCWSTR, w.LPCWSTR, P, D, P]),
            (u.DeriveAppContainerSidFromAppContainerName, ctypes.c_long, [w.LPCWSTR, P]),
            (a.ConvertSidToStringSidW, B, [P, P]), (a.FreeSid, P, [P]), (k.LocalFree, P, [P]),
            (k.CreateJobObjectW, H, [P, w.LPCWSTR]), (k.SetInformationJobObject, B, [H, ctypes.c_int, P, D]),
            (k.AssignProcessToJobObject, B, [H, H]), (k.TerminateJobObject, B, [H, w.UINT]),
            (k.InitializeProcThreadAttributeList, B, [P, D, D, P]), (k.DeleteProcThreadAttributeList, None, [P]),
            (k.UpdateProcThreadAttribute, B, [P, D, ctypes.c_size_t, P, ctypes.c_size_t, P, P]),
            (k.CreateFileW, H, [w.LPCWSTR, D, D, P, D, D, H]), (k.ResumeThread, D, [H]), (k.CloseHandle, B, [H]),
            (k.WaitForSingleObject, D, [H, D]), (k.GetExitCodeProcess, B, [H, P]),
            (k.CreateProcessW, B, [w.LPCWSTR, w.LPWSTR, P, P, B, D, P, w.LPCWSTR, P, P])):
        f.restype, f.argtypes = res, args
    return k, u, a


def _need(ok, what: str):
    if not ok:
        raise OSError(f"{what} failed (Windows error {ctypes.get_last_error()})")


_tying = threading.Lock()
_own = None  # kept open for as long as Fulato Studio runs


_ours: "weakref.WeakSet[subprocess.Popen]" = weakref.WeakSet()  # Mac and Linux
_guard = None  # Mac and Linux: see _GUARD

# A small program of its own. It hears the number of every program we start; when we are gone, however that happened, its input ends and it ends what is left.
# psutil knows a program by its number and its start, so another one that got the same number later is never touched.
_GUARD = """
import os, sys, time, psutil
l = []
for x in sys.stdin:
    try:
        l = [p for p in l if p.is_running()] + [psutil.Process(int(x))]
    except (ValueError, psutil.Error):
        pass
def lives(p):
    try:
        return p.is_running() and p.status() != psutil.STATUS_ZOMBIE
    except psutil.Error:
        return False
end = time.time() + 2  # those that are just ending by themselves
while (l := [p for p in l if lives(p)]) and time.time() < end:
    time.sleep(0.1)
for p in l:
    try:
        os.killpg(p.pid, 9) if os.getpgid(p.pid) == p.pid else p.kill()
    except (OSError, psutil.Error):
        pass
"""


def kill(p) -> None:
    """Ends a program that we started, with everything it started itself. The `ffmpeg` of Chocolatey and Scoop is a small program that starts
    the real one: when only the small one is ended, the real one stays, and whoever reads from it or writes to it waits for ever."""
    if p.poll() is not None:
        return
    kids: list = []
    try:
        import psutil
        me = psutil.Process(p.pid)
        try:
            if os.name == "nt":
                me.suspend()  # so that it starts nothing more in this moment
            kids = me.children(recursive=True)
        except psutil.Error:
            pass
    except Exception:
        pass
    for x in (p, *kids):
        try:
            x.kill()
        except Exception:  # it has just ended by itself
            pass


def end_with_us(p) -> bool:
    """The program (and what it starts from now on) ends when Fulato Studio ends, also when Fulato Studio is ended by force."""
    if os.name == "nt":
        return _tie(int(p._handle))
    _ours.add(p)
    return _watch(p.pid)


def begin(args: list, **how) -> subprocess.Popen:
    """Starts a program without input that ends with Fulato Studio, without a gap: on Mac and Linux it gives the guard its number before it
    becomes the program. So none stays when Fulato Studio is ended by force in just that moment."""
    if os.name != "nt":
        with _tying:
            try:
                p = subprocess.Popen(["/bin/sh", "-c", 'echo $$ >&0; exec "$@" </dev/null', "sh", *args], stdin=_keeper().stdin, start_new_session=True, **how)
                _ours.add(p)
                return p
            except OSError:
                pass
    p = subprocess.Popen(args, stdin=subprocess.DEVNULL, **how, **({} if os.name == "nt" else {"start_new_session": True}))
    try:
        end_with_us(p)
    except Exception:
        pass
    return p


def _keeper() -> subprocess.Popen:
    global _guard
    if _guard is None or _guard.poll() is not None:
        _guard = subprocess.Popen([sys.executable, "-I", "-c", _GUARD], stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
    return _guard


def _watch(pid: int) -> bool:
    global _guard
    with _tying:
        for _ in range(2):  # the second time with a new one, when somebody ended it
            try:
                _keeper()
                _guard.stdin.write(b"%d\n" % pid)
                _guard.stdin.flush()
                return True
            except OSError:
                _guard = None
    return False


@atexit.register
def _end_ours() -> None:
    for p in list(_ours):
        if p.poll() is None:
            try:
                os.killpg(p.pid, signal.SIGTERM) if os.getpgid(p.pid) == p.pid else p.terminate()
            except OSError:
                pass


def end_cleanly(first=None) -> None:
    """Mac and Linux: a closed terminal window, a shutdown or `kill` ends this program the way Ctrl+C does, with everything it started."""
    if os.name == "nt":
        return

    def bye(sig, _frame):
        signal.signal(sig, signal.SIG_DFL)  # the second time it is over at once
        try:
            if first:
                first()
            atexit._run_exitfuncs()
        finally:
            os._exit(128 + sig)
    for s in (signal.SIGTERM, signal.SIGHUP):
        if signal.getsignal(s) != signal.SIG_IGN:  # nohup
            signal.signal(s, bye)


def _tie(handle: int) -> bool:
    global _own
    if not available():
        return False
    k = _api()[0]
    with _tying:
        if _own is None:
            job, lim = k.CreateJobObjectW(None, None), _EXT()
            lim.basic.LimitFlags = 0x2000  # end with the job, which ends with its last handle
            if not job or not k.SetInformationJobObject(job, 9, ctypes.byref(lim), ctypes.sizeof(lim)):
                return False
            _own = job
    return bool(k.AssignProcessToJobObject(_own, handle))


def all_end_with_me() -> bool:
    """For a program of its own, such as a render: everything it starts from now on ends with it, from the first moment."""
    if os.name != "nt":
        end_cleanly()
        return True
    return _tie(-1)  # -1 is Windows' name for "this process"


def _sid(u, a, k):
    """The room's own identity. Files are opened to it by name; nobody else has it."""
    sid = ctypes.c_void_p()
    hr = u.CreateAppContainerProfile(NAME, "Fulato Studio safe code", "Runs code away from your files", None, 0, ctypes.byref(sid))
    if hr:  # it exists already (the normal case after the first run)
        hr = u.DeriveAppContainerSidFromAppContainerName(NAME, ctypes.byref(sid))
        if hr:
            raise OSError(f"AppContainer is not available (0x{hr & 0xFFFFFFFF:08X})")
    s = w.LPWSTR()
    _need(a.ConvertSidToStringSidW(sid, ctypes.byref(s)), "ConvertSidToStringSid")
    text = s.value
    k.LocalFree(ctypes.cast(s, ctypes.c_void_p))
    return sid, text


def _grant(folder: Path, sid: str, right: str) -> None:
    r = subprocess.run(["icacls", str(folder), "/grant", f"*{sid}:(OI)(CI){right}", "/Q"], capture_output=True, text=True,
                       errors="replace", creationflags=0x08000000, timeout=120)
    if r.returncode:
        raise OSError("The safe room's folder could not be prepared: " + (r.stderr or r.stdout).strip()[:200])


def _python(sid: str) -> Path:
    """A small copy of this Python (standard library only) that the room may read. Made once."""
    base = Path(sys.base_prefix)
    home = ROOT / f"python-{sys.version_info.major}.{sys.version_info.minor}.{sys.version_info.micro}"
    mark = home / "ready.txt"
    if mark.is_file() and mark.read_text(encoding="utf-8") == sid:
        return home / "python.exe"
    tmp = ROOT / f"new-{secrets.token_hex(4)}"
    tmp.mkdir(parents=True)
    for f in [base / "python.exe", *base.glob("*.dll")]:
        shutil.copy2(f, tmp)
    shutil.copytree(base / "DLLs", tmp / "DLLs", ignore=shutil.ignore_patterns("tcl*", "tk*", "_tk*", "_test*", "*.ico"))
    shutil.copytree(base / "Lib", tmp / "Lib", ignore=lambda d, names: [n for n in names if n in _SKIP])
    if home.exists():
        shutil.rmtree(home, ignore_errors=True)
    tmp.rename(home)
    _grant(home, sid, "RX")
    mark.write_text(sid, encoding="utf-8")
    return home / "python.exe"


# ── one run ───────────────────────────────────────────────────────────────────
def _size(folder: Path) -> tuple[int, int]:
    total = count = 0
    for d, _, names in os.walk(folder):
        for n in names:
            count += 1
            try:
                total += os.lstat(os.path.join(d, n)).st_size
            except OSError:
                pass
    return total, count


def run(files: dict[str, str], args: list[str], seconds: float = SECONDS) -> dict:
    """Run `python args…` in a fresh folder holding `files`. Returns ok, code, out, stopped (why it was ended) and
    made (small text files the code wrote)."""
    from .safety import halted
    if halted():
        return {"ok": False, "code": None, "out": "", "stopped": "Emergency stop is on.", "made": {}}
    if not available():
        return {"ok": False, "code": None, "out": "", "stopped": "Safe code runs on Windows 10 and 11 only.", "made": {}}
    for name, text in files.items():
        if not _OK_NAME.match(name):
            raise ValueError(f"“{name}” is not a file name that can be used here.")
        if len(text) > MAX_CODE:
            raise ValueError("That is too much code for one run.")
    seconds = max(1.0, min(float(seconds), MAX_SECONDS))
    with _LOCK:
        return _run(files, args, seconds)


def _run(files: dict[str, str], args: list[str], seconds: float) -> dict:
    k, u, a = _api()
    ROOT.mkdir(parents=True, exist_ok=True)
    sid, text_sid = _sid(u, a, k)
    here = ROOT / "runs" / secrets.token_hex(6)
    room, out_file = here / "room", here / "out.txt"
    handles: list = []
    job = attrs = None
    try:
        exe = _python(text_sid)
        room.mkdir(parents=True)
        _grant(room, text_sid, "M")
        for name, body in files.items():
            (room / name).write_text(body, encoding="utf-8")
        # limits
        job = k.CreateJobObjectW(None, None)
        _need(job, "CreateJobObject")
        lim = _EXT()
        lim.basic.LimitFlags = 0x2000 | 0x8 | 0x200 | 0x100 | 0x4 | 0x400  # end with the job, processes, memory, CPU time, no crash box
        lim.basic.ActiveProcessLimit = PROCESSES
        lim.basic.PerJobUserTimeLimit = int(seconds * 2 * 10_000_000)
        lim.JobMemoryLimit = lim.ProcessMemoryLimit = MEMORY_MB * 1024 * 1024
        _need(k.SetInformationJobObject(job, 9, ctypes.byref(lim), ctypes.sizeof(lim)), "SetInformationJobObject")
        ui = w.DWORD(0xFF)  # no clipboard, other windows, desktops, sign-out or system settings
        _need(k.SetInformationJobObject(job, 4, ctypes.byref(ui), 4), "SetInformationJobObject")
        # output goes to a file, input is empty; only these two handles are passed on
        sa = _SA(ctypes.sizeof(_SA), None, True)
        bad = ctypes.c_void_p(-1).value
        for path, access, how in ((str(out_file), 0x4, 2), ("NUL", 0x80000000, 3)):
            h = k.CreateFileW(path, access | 0x100000, 3, ctypes.byref(sa), how, 0x80, None)
            _need(h and h != bad, "CreateFile")
            handles.append(h)
        size = ctypes.c_size_t()
        k.InitializeProcThreadAttributeList(None, 2, 0, ctypes.byref(size))
        attrs = ctypes.create_string_buffer(size.value)
        _need(k.InitializeProcThreadAttributeList(attrs, 2, 0, ctypes.byref(size)), "InitializeProcThreadAttributeList")
        caps, hs = _CAPS(sid, None, 0, 0), (w.HANDLE * 2)(*handles)
        _need(k.UpdateProcThreadAttribute(attrs, 0, 0x20009, ctypes.byref(caps), ctypes.sizeof(caps), None, None), "AppContainer")
        _need(k.UpdateProcThreadAttribute(attrs, 0, 0x20002, hs, ctypes.sizeof(hs), None, None), "handle list")
        si = _SIEX()
        si.si.cb, si.si.dwFlags, si.attrs = ctypes.sizeof(si), 0x100, ctypes.cast(attrs, ctypes.c_void_p)
        si.si.hStdOutput = si.si.hStdError = handles[0]
        si.si.hStdInput = handles[1]
        win = os.environ.get("SystemRoot", r"C:\Windows")
        env = {"SystemRoot": win, "SystemDrive": win[:2], "PATH": f"{exe.parent};{win}\\System32", "TEMP": str(room), "TMP": str(room),
               "USERPROFILE": str(room), "LOCALAPPDATA": str(room), "APPDATA": str(room), "PYTHONHOME": str(exe.parent),
               "PYTHONIOENCODING": "utf-8", "PYTHONUTF8": "1", "PYTHONDONTWRITEBYTECODE": "1", "PYTHONNOUSERSITE": "1"}
        block = ctypes.create_unicode_buffer("".join(f"{x}={y}\0" for x, y in sorted(env.items(), key=lambda q: q[0].upper())) + "\0")
        line = ctypes.create_unicode_buffer(subprocess.list2cmdline([str(exe), "-u", *args]))
        pi = _PI()
        # suspended | unicode environment | extended start | no window: it starts only once it is inside the job
        _need(k.CreateProcessW(str(exe), line, None, None, True, 0x4 | 0x400 | 0x80000 | 0x08000000, block, str(room),
                               ctypes.byref(si), ctypes.byref(pi)), "CreateProcess")
        handles += [pi.process, pi.thread]
        if not k.AssignProcessToJobObject(job, pi.process):
            err = ctypes.get_last_error()
            ctypes.WinDLL("kernel32").TerminateProcess(w.HANDLE(pi.process), 1)
            raise OSError(f"The run could not be limited (Windows error {err}), so it was not started.")
        k.ResumeThread(pi.thread)
        end, stopped = time.monotonic() + seconds, ""
        from .safety import halted
        while k.WaitForSingleObject(pi.process, 100) == 0x102:
            used, count = _size(room)
            if time.monotonic() > end:
                stopped = f"It ran longer than {seconds:g} seconds."
            elif out_file.stat().st_size > MAX_OUT:
                stopped = "It printed too much."
            elif used > MAX_DISK or count > MAX_FILES:
                stopped = "It wrote too many or too large files."
            elif halted():
                stopped = "Emergency stop is on."
            if stopped:
                break
        k.TerminateJobObject(job, 1)  # also anything it left behind
        k.WaitForSingleObject(pi.process, 5000)
        code = w.DWORD()
        k.GetExitCodeProcess(pi.process, ctypes.byref(code))
        with open(out_file, "rb") as f:
            out = f.read(MAX_OUT).decode("utf-8", "replace").replace("\r\n", "\n").replace(str(room), ".")
        made = {}
        for p in sorted(room.iterdir()):  # small text files only; a link is never followed
            if p.name not in files and _OK_NAME.match(p.name) and not p.is_symlink() and p.is_file() and p.stat().st_size <= 100_000 and len(made) < 5:
                made[p.name] = p.read_text(encoding="utf-8", errors="replace")
        return {"ok": not stopped and code.value == 0, "code": None if stopped else code.value, "out": out, "stopped": stopped, "made": made}
    finally:
        if attrs is not None:
            k.DeleteProcThreadAttributeList(attrs)
        for h in handles:
            k.CloseHandle(h)
        if job:
            k.CloseHandle(job)
        a.FreeSid(sid)
        for _ in range(50):  # Windows lets go of the files a moment after the last program has ended
            shutil.rmtree(here, ignore_errors=True)
            if not here.exists():
                break
            time.sleep(0.1)


# ── for the assistant ─────────────────────────────────────────────────────────
def new_answer() -> None:
    """A new question: the count of failed runs starts again."""
    _FAILS.set([0])


def python(code: str, tests: str = "", seconds: float = SECONDS) -> dict:
    """Run a program, then its unittest tests when given. The tests can `import main`."""
    files = {"main.py": code}
    if (tests or "").strip():
        files["test_main.py"] = tests
        return run(files, ["-m", "unittest", "-v", "test_main"], seconds)
    return run(files, ["main.py"], seconds)


def run_python(code: str, tests: str = "", seconds: int = SECONDS) -> str:
    """Run Python code safely and get what it prints. It runs in a locked room on this PC: standard library only, no
    internet, no access to the user's files. Use it to calculate, to check an idea, and to TEST code before you give it
    to the user: when it fails, read the error, correct the code and run it again until it works.

    Args:
        code: The full program (saved as main.py). Print the results you need.
        tests: Optional unittest tests for the program (saved as test_main.py; write "import main").
        seconds: Time limit, 1 to 60.
    """
    fails = _FAILS.get()
    if fails is None:
        _FAILS.set(fails := [0])
    if fails[0] >= TRIES:
        return (f"Not run: {TRIES} tries in a row failed. Stop here. Tell the user plainly that the code does not work yet, "
                "show the last error, and say what you tried.")
    try:
        r = python(code, tests, seconds)
    except (OSError, ValueError) as e:
        return f"Not run: {e}"
    if r["ok"]:
        fails[0] = 0
    elif r["code"] is None and not r["out"] and "seconds" not in r["stopped"]:
        return f"Not run: {r['stopped']}"
    else:
        fails[0] += 1
    out = r["out"].strip()
    if len(out) > 6000:
        out = out[:2500] + "\n…(cut)…\n" + out[-3300:]
    head = "It worked." if r["ok"] else f"It failed ({r['stopped'] or 'exit code ' + str(r['code'])}). Try {fails[0]} of {TRIES}: correct the code and run it again."
    more = "".join(f"\n\n[{n}]\n{t[:1500]}" for n, t in r["made"].items())
    return f"{head}\n{out or '(it printed nothing)'}{more}"

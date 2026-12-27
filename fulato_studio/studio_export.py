"""Exports: the queue, the render process, the finished file and where it goes. A part of studio.py."""
from __future__ import annotations

import glob
import json
import os
import re
import shutil
import subprocess
import sys
import threading
import time
from pathlib import Path

from . import reframe, scenes, studio, studio_deliver, studio_load, studio_mix
from .config import DATA as HOME, ROOT


EXPORT_FMTS = {"mp4": ".mp4", "hevc": ".mp4", "webm": ".webm", "gif": ".gif", "audio": ".m4a"}
EXPORT_RES = ("project", "720", "1440", "2160")
EXPORT_FPS = (24, 25, 30, 50, 60)
EXPORT_RATES = ("", "4M", "8M", "16M", "40M")


def export_opts(v) -> dict:
    """The export settings: format, size (short side), frames a second and video bitrate."""
    v = v if isinstance(v, dict) else {}
    fps = int(studio._num(v.get("fps"), 1, 240, 30))
    return {"fmt": v.get("fmt") if v.get("fmt") in EXPORT_FMTS else "mp4", "res": v.get("res") if v.get("res") in EXPORT_RES else "project",
            "fps": fps if fps in EXPORT_FPS else 30, "rate": v.get("rate") if v.get("rate") in EXPORT_RATES else ""}


def _scale(o: dict, w: int, h: int) -> float:
    """How much larger or smaller than the project the film is drawn. Titles stay sharp: they are drawn at that size, not stretched."""
    side = {"720": 720, "1440": 1440, "2160": 2160}.get(o["res"], 0)
    return round(side / min(w, h), 6) if side and o["fmt"] != "gif" else 1


def _needs_post(o: dict, w: int, h: int) -> bool:
    return o["fmt"] in ("gif", "audio")


def _post_export(src: Path, final: Path, o: dict, w: int, h: int) -> None:
    """Turns the rendered MP4 into a GIF, or into its sound only."""
    def run(args: list) -> bool:
        r = subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(src), *args, str(final)], capture_output=True, text=True,
                           errors="ignore", creationflags=studio.NO_WINDOW, timeout=7200)
        return not r.returncode and final.exists() and final.stat().st_size > 0
    if o["fmt"] == "audio":
        if not run(["-vn", "-map", "0:a:0", "-c:a", "copy", "-movflags", "+faststart"]):
            raise studio.Problem("This video has no sound to export.")
        return
    if o["fmt"] == "gif":
        g = min(o["fps"], 15)
        big = "640:-2" if w >= h else "-2:640"
        vf = f"fps={g},scale={big}:flags=lanczos,split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4"
        if not run(["-an", "-filter_complex", vf, "-loop", "0"]):
            raise studio.Problem("Could not make the GIF.")
        return


def export_versions(pid: str, uid: str, admin: bool, aspects, quality: str = "looks", part=None, opts=None) -> dict:
    """One click, several shapes: the same project exported as 9:16, 1:1, 16:9 (and 4:5), one after another.
    Positions are fractions of the frame and clips fill it, so each shape is reframed on its own."""
    shapes = []
    for a in aspects if isinstance(aspects, list) else []:
        if a in studio.SIZES and a not in shapes:
            shapes.append(a)
    if not shapes:
        raise studio.Problem("Pick at least one shape.")
    with studio._lock:
        studio.get(pid, uid, admin)
        if pid in studio._renders:
            raise studio.Problem("This video is already exporting.")
        jobs = [{"uid": uid, "admin": admin, "quality": quality, "part": part, "opts": opts, "aspect": a} for a in shapes]
        studio._queues[pid] = jobs[1:]
        return export(pid, uid, admin, quality, part, opts, shapes[0], {"i": 1, "of": len(shapes), "files": []})


def _next_in_queue(pid: str) -> None:
    """Starts the next waiting export of this project, carrying the finished files along."""
    jobs = studio._queues.get(pid)
    if not jobs:
        studio._queues.pop(pid, None)
        return
    ex = (studio._read(studio._pp(pid)) or {}).get("export") or {}
    if ex.get("status") == "cancelled":
        studio._queues.pop(pid, None)
        return
    b = dict(ex.get("batch") or {"i": 0, "of": len(jobs), "files": []})
    if ex.get("status") == "done" and ex.get("output"):
        b["files"] = [*b.get("files", []), ex["output"]]
    b["log"] = [*b.get("log", []), {k: ex[k] for k in ("status", "output", "error") if ex.get(k)}]
    b["i"] = b.get("i", 0) + 1
    j = jobs.pop(0)
    try:
        export(pid, j["uid"], j["admin"], j["quality"], j["part"], j["opts"], j["aspect"], b, bool(j.get("deliver")))
    except Exception as e:
        studio._queues.pop(pid, None)
        _update(pid, status="error", step="Stopped", error=str(e)[:300])


KNOWN_EXT = studio.VIDEO_EXT | studio.AUDIO_EXT | studio.IMAGE_EXT | {".tif", ".tiff", ".exr", ".dpx", ".mxf"}


def bare_name(name: str) -> str:
    """A file name without its media extension: "film.mp4" is "film", "Trip v1.5" stays."""
    name = str(name).strip()
    while (dot := name.rfind(".")) > 0 and name[dot:].lower() in KNOWN_EXT:
        name = name[:dot].rstrip(" .")
    return name


def out_folder(path) -> Path:
    """The folder a person named for an export, made when it is not there yet. Never a folder of the system or of the studio itself."""
    raw = str(path or "").strip().strip('"')
    p = Path(raw).expanduser()
    if raw.startswith(("\\\\", "//")):
        raise studio.Problem("Use a folder on this computer or on a drive with a letter, not a network address.")
    if not p.is_absolute():
        raise studio.Problem("Give the whole path of the folder.")
    try:
        p = p.resolve()
    except (OSError, RuntimeError, ValueError):
        raise studio.Problem("That folder can't be used.") from None
    env = [os.environ.get(k) for k in ("SystemRoot", "ProgramFiles", "ProgramFiles(x86)", "ProgramW6432", "ProgramData", "APPDATA", "LOCALAPPDATA")]
    never = [Path(x).resolve() for x in env if x] + [HOME, ROOT] + ([] if os.name == "nt" else [Path(x) for x in ("/bin", "/boot", "/dev", "/etc", "/lib", "/lib64", "/proc", "/root", "/run", "/sbin", "/sys", "/usr", "/var", "/System", "/Library", "/Applications", "/private/etc", "/private/var")])
    never = [x for x in never if x != Path.home().resolve()]  # the administrator of a Linux computer lives in /root
    hidden = any(x.startswith((".", "$")) or x.lower() in ("system volume information", "recovery") for x in p.parts[1:])
    if p == Path(p.anchor) or hidden or any(p == x or x in p.parents for x in never):
        raise studio.Problem("Videos can't be saved in a folder of the system or of a program. Choose a folder of your own, such as Videos or Desktop.")
    try:
        p.mkdir(parents=True, exist_ok=True)
    except OSError:
        raise studio.Problem("That folder can't be made or written to.") from None
    if not os.access(p, os.W_OK):
        raise studio.Problem("That folder can't be written to.")
    return p


def export(pid: str, uid: str, admin: bool, quality: str = "looks", part=None, opts=None, aspect=None, batch=None, deliver: bool = False, out_dir=None) -> dict:
    studio.ensure_all(studio.get(pid, uid, admin))
    with studio._lock:
        pr = studio.get(pid, uid, admin)
        if pid in studio._renders:
            raise studio.Problem("This video is already exporting.")
        again = (pid, uid, admin, quality, part, opts, aspect, batch, deliver, out_dir)
        if need := scenes.empty(pr):  # just placed: their own films are made first
            return _before(pid, pr, batch, aspect, "Drawing the scenes", lambda step: _scenes_first(need, step), again)
        other = studio.SIZES[aspect] if aspect in studio.SIZES and tuple(studio.SIZES[aspect]) != (pr["w"], pr["h"]) else None
        framed = reframe.film(pr, other, studio.media(), look_only=True) if other else None
        if other and framed is None:  # another shape: first see where the subject is in every clip
            seen = json.loads(json.dumps(pr))
            return _before(pid, pr, batch, aspect, "Finding the subject", lambda step: reframe.film(seen, other, studio.media(), lambda k: step(f"Finding the subject: {round(k * 100)}%")), again)
        x = studio_deliver.opts(opts) if deliver else {}
        if not pr["clips"] and not pr["texts"] and not pr.get("overlays") and not (studio_deliver.is_sound(x) and pr["audio"]):
            raise studio.Problem("Add a clip or some text first.")
        folder = studio.RENDERS / pid
        shutil.rmtree(folder, ignore_errors=True)
        view = pr  # the project as rendered: another shape when one is asked for (the saved project keeps its own)
        if other:
            view = {**pr, "w": other[0], "h": other[1], "clips": framed}
        if x.get("alpha"):  # only the picture itself, on nothing
            view = {**view, "bg": "transparent"}
        studio.composition(view, folder, min(view["w"], view["h"]) * _scale(export_opts(opts), view["w"], view["h"]))
        if out_dir and not admin:
            raise studio.Problem("Only the owner of this computer can choose the folder.")
        home = out_folder(out_dir) if out_dir else studio.OUT_DIR
        home.mkdir(parents=True, exist_ok=True)
        named = bare_name(x.get("name") or "")
        base = named or (bare_name(re.sub(r'[<>:"/\\|?*]+', "", pr["name"])) or "video") + "-studio"
        if aspect in studio.SIZES:
            base += "-" + aspect.replace(":", "x")
        o = export_opts(opts)
        if x:
            o["x"] = x
        ext = studio_deliver.ext(x, EXPORT_FMTS[o["fmt"]])
        n, out = 1, home / f"{base}{ext}"
        while out.exists():
            n += 1
            out = home / f"{base}-v{n}{ext}"
        post = _needs_post(o, view["w"], view["h"])
        first, more = ".mp4", []
        if x.get("fmt") in studio_deliver.FMTS and not studio_deliver.is_sound(x):
            first, more = studio_deliver.rendered(x)
            post = studio_deliver.needs_post(x, False)
        target = out.with_name(out.name + ".render" if not ext else out.stem + ".render" + first) if post else out  # rendered first, then converted
        q = quality if quality in ("draft", "looks", "delivery") else "looks"
        rng = []
        if isinstance(part, (list, tuple)) and len(part) == 2:  # only a part of the film: a range, or the selected clip
            a, b = studio._num(part[0], 0, 36000, 0), studio._num(part[1], 0, 36000, 0)
            if b - a < 0.2:
                raise studio.Problem("The part to export is too short.")
            rng = [round(a, 3), round(b, 3)]
        if x.get("burn"):
            names = [[round(a, 4), round(a + (c["out"] - c["in"]) / c["speed"], 4), (studio.media().get(c["media"]) or {}).get("name", "")] for a, c in zip(studio.clip_starts(pr["clips"]), pr["clips"])]
            studio_deliver.burn(folder / "index.html", x, view, o["fps"], names, time.strftime("%Y-%m-%d"))
        info = {"status": "running", "pct": 0, "step": "Starting", "output": str(out), "started": time.time(), "opts": o, "how": {"quality": q, "part": part, "opts": opts, "aspect": aspect, "deliver": deliver, "dir": str(out_dir or "")}, **({"range": rng} if rng else {}),
                **({"batch": {**batch, "aspect": aspect}} if batch else {})}
        if studio_deliver.is_sound(x):  # nothing to draw: the sound is mixed straight from the files
            studio._renders[pid] = _NoProc()
            pr["export"] = info
            studio._write(studio._pp(pid), pr)
            threading.Thread(target=_sound_export, args=(pid, folder, out, x, rng or [0, max(studio.duration(pr), 0.5)], (pr.get("master") or {}).get("lufs"), pr), daemon=True).start()
            studio._emit(pr, project=pid, export=info)
            return info
        log = (folder / "render.log").open("w", encoding="utf-8", errors="ignore")
        proc = subprocess.Popen(studio.engine_cmd("render", folder, "-o", target, "--fps", o["fps"], "--quality", "draft" if o["fmt"] in ("audio", "gif") else q, "--scale", _scale(o, view["w"], view["h"]),
                                           *(["--loud", pr["master"]["lufs"]] if (pr.get("master") or {}).get("lufs") is not None else []), *(["--alpha"] if x.get("alpha") else []), *(["--format", "webm"] if o["fmt"] == "webm" else []), *(["--codec", "hevc"] if o["fmt"] == "hevc" else []), *(["--rate", o["rate"]] if o["rate"] else []), *more,
                                           *(["--start", rng[0], "--end", rng[1]] if rng else []), "--keep", studio.DATA / "chunks" / pid, "--encoders", _cards(uid)),
                                stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, encoding="utf-8",
                                errors="ignore", env=studio.engine_env(), creationflags=studio.NO_WINDOW)
        studio._renders[pid] = proc
        pr["export"] = info
        studio._write(studio._pp(pid), pr)
    threading.Thread(target=_watch, args=(pid, proc, log, target, out if post else None, o, view["w"], view["h"], view, folder, rng), daemon=True).start()
    studio._emit(pr, project=pid, export=pr["export"])
    return pr["export"]


def _before(pid: str, pr: dict, batch, aspect, says: str, work, again: tuple) -> dict:
    """Something long has to be done before this export can start."""
    studio._renders[pid] = _NoProc()
    pr["export"] = {"status": "running", "pct": 0, "step": says, "output": "", "started": time.time(), **({"batch": {**batch, "aspect": aspect}} if batch else {})}
    studio._write(studio._pp(pid), pr)
    threading.Thread(target=_do_before, args=(pid, work, again), daemon=True).start()
    studio._emit(pr, project=pid, export=pr["export"])
    return pr["export"]


def _scenes_first(need: list[str], step) -> None:
    """Waits for the films of these scenes. When the export is stopped they are still finished, for the next time."""
    for i, sid in enumerate(need):
        bad: list = []

        def draw(sid=sid, bad=bad) -> None:
            try:
                scenes.render(sid)
            except Exception as e:
                bad.append(e)
        t = threading.Thread(target=draw, daemon=True)
        t.start()
        while t.is_alive():
            step(f"Drawing the scenes: {i + 1} of {len(need)}" if len(need) > 1 else "Drawing the scene")
            t.join(0.3)
        if bad:
            raise studio.Problem(str(bad[0]))


def _do_before(pid: str, work, again: tuple) -> None:
    """Does that work, then starts the export."""
    said = [0.0]

    def step(says: str) -> None:
        if pid in studio._stopped:
            raise studio.Problem("Stopped")
        if time.time() - said[0] > 1:
            said[0] = time.time()
            _update(pid, step=says)
    try:
        work(step)
        studio._renders.pop(pid, None)
        if pid in studio._stopped:
            raise studio.Problem("Stopped")
        export(*again)
    except Exception as e:
        stopped = pid in studio._stopped
        studio._stopped.discard(pid)
        studio._renders.pop(pid, None)
        _update(pid, status="cancelled" if stopped else "error", step="Stopped", finished=time.time(), **({} if stopped else {"error": str(e)[:300] or "The export failed."}))
        if not stopped:
            studio._next_in_queue(pid)


class _NoProc:
    """Stands for work that has no renderer to stop."""
    pid = 0


def _sound_export(pid: str, folder: Path, out: Path, x: dict, rng: list, lufs, pr: dict) -> None:
    from . import health
    try:
        plan = json.loads((folder / "plan.json").read_text(encoding="utf-8"))
        if not plan["items"]:
            raise studio.Problem("This video has no sound to export.")
        _update(pid, pct=20, step="Mixing sound")
        tmp, even = out.with_name(out.stem + ".mix.wav"), out.with_name(out.stem + ".even.wav")
        try:
            from .engine import loud as level
            loud = studio_mix.render(folder, plan, rng[0], rng[1], tmp, ["-c:a", "pcm_f32le"])
            _update(pid, pct=80, step="Leveling sound")
            loud.update(level.finish(tmp, even, ["-c:a", "pcm_f32le"], lufs))
            if bad := studio_deliver._ff(["-i", str(even), *studio_deliver.speakers(x, []), *studio_deliver.SOUND[x["fmt"]], str(out)]):
                raise studio.Problem(bad)
        finally:
            tmp.unlink(missing_ok=True)
            even.unlink(missing_ok=True)
        stopped = pid in studio._stopped
        if stopped:
            out.unlink(missing_ok=True)
        good = {} if stopped or not health.wanted(pr) else {"health": health.report(pr, out, rng)}
        _update(pid, status="cancelled" if stopped else "done", pct=100, step="Stopped" if stopped else "Done", loud=loud, finished=time.time(), cover="", **good)
    except Exception as e:
        out.unlink(missing_ok=True)
        _update(pid, status="error", step="Stopped", error=str(e)[:300] or "The export failed.")
    finally:
        studio._stopped.discard(pid)
        studio._renders.pop(pid, None)
    _next_in_queue(pid)


def export_jobs(pid: str, uid: str, admin: bool, jobs) -> dict:
    """The Deliver page's queue: any number of exports of this project, one after another. More can be added while it runs."""
    l = []
    for j in jobs[:100] if isinstance(jobs, list) else []:
        if isinstance(j, dict):
            l.append({"uid": uid, "admin": admin, "quality": j.get("quality", "looks"), "part": j.get("range"), "opts": j.get("opts"),
                      "aspect": j.get("aspect") if j.get("aspect") in studio.SIZES else None, "deliver": True})
    if not l:
        raise studio.Problem("Add a job to the queue first.")
    with studio._lock:
        pr = studio.get(pid, uid, admin)
        if pid in studio._renders:
            studio._queues.setdefault(pid, []).extend(l)
            b = (pr.get("export") or {}).get("batch") or {"i": 1, "of": 1, "files": []}
            _update(pid, batch={**b, "of": b["of"] + len(l)})
            return studio.get(pid, uid, admin)["export"]
        studio._queues[pid] = l[1:]
        j = l[0]
        try:
            return export(pid, uid, admin, j["quality"], j["part"], j["opts"], j["aspect"], {"i": 1, "of": len(l), "files": []}, True)
        except Exception:
            studio._queues.pop(pid, None)
            raise


ENC = {"nvenc": "NVIDIA NVENC", "amf": "AMD AMF", "qsv": "Intel QuickSync", "videotoolbox": "Apple VideoToolbox", "vaapi": "VAAPI"}


def _cards(uid: str) -> str:
    """The kinds of encoder that Preferences allows."""
    from . import studio_render, studio_set
    k = list(studio_render.D["encoderNames"])[1:]
    return ",".join(studio_set.allowed(uid, {"h264": k})["h264"])


def _watch(pid: str, proc: subprocess.Popen, log, out: Path, final: Path | None = None, o: dict | None = None, w: int = 0, h: int = 0, view: dict | None = None, folder: Path | None = None, rng: list | None = None) -> None:
    from . import health
    last, step, loud = 0.0, "Starting", {}
    look = bool(view) and health.wanted(view)
    texts = health.beside(view, folder, rng) if look else None
    names = {"compile": "Preparing", "extract_video": "Reading clips", "process_audio": "Mixing sound",
             "start_browsers": "Starting", "capture": "Drawing frames", "encode": "Encoding", "assemble": "Finishing"}
    for line in proc.stdout:
        log.write(line)
        if line.startswith("@done"):  # which encoder made it, and how much was there from an export that was stopped
            try:
                j = json.loads(line.split(" ", 1)[1])
                _update(pid, enc=ENC.get(j.get("encoder", "").split("_")[-1], "Processor"), **({"kept": round(j["kept"] / o["fps"])} if j.get("kept") and o else {}))
            except (ValueError, KeyError):
                pass
        if line.startswith("@sound"):
            try:
                loud = json.loads(line.split(" ", 1)[1])
            except ValueError:
                pass
        if line.startswith("@progress"):
            try:
                j = json.loads(line.split(" ", 1)[1])
            except Exception:
                continue
            step = names.get(j.get("code", ""), step)
            if time.time() - last > 0.7:
                last = time.time()
                try:
                    _update(pid, pct=j.get("pct", 0), step=step)
                except Exception:
                    pass  # a missed progress tick is harmless; keep reading so the render never stalls
    code = proc.wait()
    log.close()
    studio._renders.pop(pid, None)
    time.sleep(0.2)
    x = (o or {}).get("x") or {}
    pics = out.is_dir()  # a folder of pictures has no sound and no cover
    if code == 0 and out.exists() and (any(out.iterdir()) if pics else out.stat().st_size > 0):
        now = studio._read(studio._pp(pid)) or {}
        if loud:
            _update(pid, loud=loud)
        if final is not None:  # HEVC, another size, GIF or sound only: convert the render
            try:
                _update(pid, pct=99, step="Converting")
                if x.get("fmt") in studio_deliver.FMTS:
                    studio_deliver.post(out, final, x, w, h, 0, o["rate"])
                else:
                    _post_export(out, final, o or export_opts({}), w, h)
            except Exception as e:
                shutil.rmtree(out, ignore_errors=True) if pics else out.unlink(missing_ok=True)
                _update(pid, status="error", step="Stopped", error=str(e)[:300] or "The export failed.")
                _next_in_queue(pid)
                return
            shutil.rmtree(out, ignore_errors=True) if pics else out.unlink(missing_ok=True)
            out = final
        cover = ""
        try:
            cur = studio._read(studio._pp(pid)) or {}
            at, rng = cur.get("cover"), (cur.get("export") or {}).get("range")
            if at is not None and rng:  # a part was exported: the cover frame counts from its start, and must be inside it
                at = at - rng[0] if rng[0] <= at < rng[1] else None
            if at is not None and not pics:  # the chosen cover frame, saved as a picture beside the video
                jpg = out.with_name(out.stem + "-cover.jpg")
                subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", str(at), "-i", str(out), "-frames:v", "1", "-q:v", "2", str(jpg)],
                               capture_output=True, creationflags=studio.NO_WINDOW, timeout=120)
                cover = str(jpg) if jpg.exists() else ""
        except Exception:
            cover = ""
        good = {}
        if look:
            _update(pid, pct=99, step="Checking the film")
            good = {"health": health.report(view, out, rng, bool(x.get("alpha")), texts())}
        _update(pid, status="done", pct=100, step="Done", finished=time.time(), cover=cover, **good)
    else:
        tail = [x for x in (studio.RENDERS / pid / "render.log").read_text(encoding="utf-8", errors="ignore").splitlines() if x.strip() and not x.startswith("@")][-4:]
        stopped = code == -9 or pid in studio._stopped
        if code:  # ended by force: the engine had no time to tidy up
            for part in ("picture", "sound"):
                for f in out.parent.glob(glob.escape(out.stem) + f".{part}.*"):
                    f.unlink(missing_ok=True)
        studio._stopped.discard(pid)
        _update(pid, status="cancelled" if stopped else "error", step="Stopped",
                error=" ".join(tail)[-300:] or "The export failed.")
    _next_in_queue(pid)


def _update(pid: str, **kw) -> None:
    with studio._lock:
        pr = studio._read(studio._pp(pid))
        if not pr:
            return
        x = pr.setdefault("export", {})
        x.update(kw)
        if x.get("status") == "running":  # what the video card and the processor do meanwhile, and the most of it so far
            x["use"] = u = studio_load.now()
            x["peak"] = {**(x.get("peak") or {}), **{k: v if k == "card" else max(v, (x.get("peak") or {}).get(k, 0)) for k, v in u.items()}}
        else:
            x.pop("use", None)
        studio._write(studio._pp(pid), pr)
    studio._emit(pr, project=pid, export=pr["export"])
    if kw.get("status") in ("done", "error"):
        from . import renders
        renders.note(pid)


def show_file(p: Path) -> None:
    """Opens the folder with the file selected, in front of the browser: Windows leaves a window opened by a background program behind."""
    if sys.platform == "darwin":
        subprocess.Popen(["open", "-R", str(p)])
        return
    if os.name != "nt":
        subprocess.Popen(["xdg-open", str(p if p.is_dir() else p.parent)])
        return
    old = set(_folders())
    subprocess.Popen(["explorer", str(p)] if p.is_dir() else ["explorer", "/select,", str(p)])
    threading.Thread(target=_to_front, args=(p.name if p.is_dir() else p.parent.name, old), daemon=True).start()


def _folders() -> list[int]:
    """The open folder windows, the top one first."""
    import ctypes
    from ctypes import wintypes
    u, found = ctypes.WinDLL("user32"), []

    @ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)
    def each(h, _):
        name = ctypes.create_unicode_buffer(64)
        u.GetClassNameW(wintypes.HWND(h), name, 64)
        if name.value == "CabinetWClass" and u.IsWindowVisible(wintypes.HWND(h)):
            found.append(h)
        return True
    u.EnumWindows(each, 0)
    return found


def _to_front(folder: str, old: set) -> None:
    import ctypes
    from ctypes import wintypes
    u = ctypes.WinDLL("user32")

    def title(h):
        t = ctypes.create_unicode_buffer(260)
        u.GetWindowTextW(wintypes.HWND(h), t, 260)
        return t.value
    for i in range(40):
        time.sleep(0.1)
        now = _folders()
        h = next((x for x in now if x not in old), None) or (next((x for x in now if title(x).startswith(folder)), None) if i > 7 else None)  # an open window of the folder is used again
        if h:
            w = wintypes.HWND(h)
            if u.IsIconic(w):
                u.ShowWindow(w, 9)
            for z in (-1, -2):  # above everything for a moment, then a normal window on top
                u.SetWindowPos(w, wintypes.HWND(z), 0, 0, 0, 0, 0x0001 | 0x0002 | 0x0040)
            u.SetForegroundWindow(w)
            return


def reveal(pid: str, uid: str, admin: bool) -> None:
    out = Path(studio.get(pid, uid, admin).get("export", {}).get("output", ""))
    if not out.is_file():
        raise studio.Problem("Export the video first.")
    show_file(out)


def cancel(pid: str, uid: str, admin: bool) -> None:
    studio.get(pid, uid, admin)
    studio._queues.pop(pid, None)  # cancelling stops the whole queue of shapes
    p = studio._renders.get(pid)
    if p:
        studio._stopped.add(pid)
    if p and p.pid:
        subprocess.run(["taskkill", "/PID", str(p.pid), "/T", "/F"], capture_output=True, creationflags=studio.NO_WINDOW)


def stop_previews(keep=None) -> None:
    """Closes the exact preview when one is open."""
    if player := sys.modules.get("fulato_studio.engine.player"):
        player.close()


def preview(pid: str, uid: str, admin: bool) -> str:
    """Plays the film in the browser, on this computer only, frame by frame as the export will draw it."""
    from .engine import player
    studio.ensure_all(studio.get(pid, uid, admin))
    folder = studio.RENDERS / f"{pid}-play"
    player.close()
    studio.composition(studio.get(pid, uid, admin), folder)
    return player.open_film(folder)

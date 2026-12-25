"""Smart tools for the Video Studio editor. Everything runs on this PC with models that are already here:
captions with Whisper (the same models as the auto edit), beats with librosa, auto reframe from motion + saliency
(numpy), noise removal with ffmpeg. A tool returns a *change* for the editor to apply, so the user can undo it.

Run as `python -m fulato_studio.studio_ai transcribe <file> <lang> <out.json>` for the GPU part (own process, so the
models leave the GPU memory when it ends).
"""
from __future__ import annotations

import functools
import json
import os
import re
import subprocess
import sys
import threading
import time
from pathlib import Path

from .config import ROOT
from . import luts_made, studio
from .studio import Problem, NO_WINDOW

WORDS = studio.DATA / "words"
BEATS = studio.DATA / "beats"
CLEAN = studio.DATA / "clean"
TOOLS = ("captions", "beats", "reframe")
_state: dict[str, dict] = {}
_lock = threading.Lock()


def state(pid: str, uid: str, admin: bool) -> dict:
    studio.get(pid, uid, admin)
    return _state.get(pid) or {"status": ""}


def start(pid: str, uid: str, admin: bool, body: dict) -> dict:
    pr = studio.get(pid, uid, admin)
    tool = body.get("tool")
    if tool not in TOOLS:
        raise Problem("Unknown tool.")
    with _lock:
        if (_state.get(pid) or {}).get("status") == "running":
            raise Problem("A smart tool is already working on this video. Wait for it to finish.")
        _state[pid] = {"tool": tool, "status": "running", "step": "Starting…", "started": time.time()}
    fn = {"captions": _captions, "beats": _beats, "reframe": _reframe}[tool]

    def run():
        try:
            res = fn(pid, pr, body)
            _state[pid] = {"tool": tool, "status": "done", "result": res}
        except Exception as e:  # shown to the user
            _state[pid] = {"tool": tool, "status": "error", "error": str(e)[:300] if isinstance(e, Problem) else f"{tool} failed: {e}"[:300]}
    threading.Thread(target=run, daemon=True, name=f"studio-ai-{tool}").start()
    return _state[pid]


def _step(pid: str, text: str) -> None:
    if pid in _state:
        _state[pid]["step"] = text


# ── captions ─────────────────────────────────────────────────────────────────
LANGS = "auto en ar bn zh fr de hi id it ja ko pt ru es tr ur".split()  # the page offers the same (app/src/studio/langs.ts)


def words_of(mid: str, lang: str = "auto", engine: str = "auto") -> list[dict]:
    """Every spoken word of a media file with its time in the file (made once, then kept)."""
    lang = lang if lang in LANGS else "auto"
    out = WORDS / f"{mid}-{lang}{'-' + engine if engine in ('fast', 'exact') else ''}.json"
    if out.exists() and "\ufffd" not in (kept := out.read_text(encoding="utf-8")):  # half a letter, from version 1.1 or older: listen again
        return json.loads(kept)["words"]
    WORDS.mkdir(parents=True, exist_ok=True)
    py = ROOT / ".venv" / "Scripts" / "python.exe"
    p = subprocess.Popen([str(py if py.exists() else sys.executable), "-m", "fulato_studio.studio_ai", "transcribe",
                          str(studio.media_path(mid)), lang, str(out)], cwd=ROOT, env={**os.environ, "FULATO_STT": engine}, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, text=True,
                         encoding="utf-8", errors="replace", creationflags=NO_WINDOW)
    from . import sandbox
    sandbox.end_with_us(p)
    try:
        err = p.communicate(timeout=3600)[1]
    except subprocess.TimeoutExpired:
        p.kill()
        raise Problem("Could not make captions: it took longer than an hour.")
    if p.returncode or not out.exists():
        raise Problem("Could not make captions: " + (err.strip().splitlines() or ["speech model failed"])[-1][:200])
    return json.loads(out.read_text(encoding="utf-8"))["words"]


_hear = threading.Semaphore(1)  # one file at a time, so editing stays smooth
_hearing: set = set()


def listen(mid: str, lang: str = "auto", engine: str = "auto") -> dict:
    """words_of in the background."""
    it = studio.media().get(mid) or {}
    if it.get("kind") == "image" or not (it.get("has_audio") or it.get("kind") == "audio"):
        return {"state": "none"}
    key = (mid, lang, engine)
    if key in _hearing:
        return {"state": "running"}
    _hearing.add(key)

    def go():
        try:
            with _hear:
                words_of(mid, lang, engine)
        except Exception:  # said again, with the reason, when subtitles are asked for
            pass
        finally:
            _hearing.discard(key)
    threading.Thread(target=go, daemon=True, name="studio-listen").start()
    return {"state": "running"}


def group(words: list[tuple[float, float, str]], n: int = 3) -> list[dict]:
    """Short captions: up to n words, and a new one after a pause."""
    groups: list[list] = []
    for w in words:
        if not groups or len(groups[-1]) >= n or w[0] - groups[-1][-1][1] > 0.7:
            groups.append([])
        groups[-1].append(w)
    out = []
    for k, g in enumerate(groups):
        end = g[-1][1] + 0.15
        if k + 1 < len(groups):
            end = min(end if groups[k + 1][0][0] - g[-1][1] > 0.7 else groups[k + 1][0][0], groups[k + 1][0][0])
        out.append({"text": " ".join(x[2] for x in g).strip(), "start": round(g[0][0], 3),
                    "dur": round(max(0.3, min(end - g[0][0], 1.2 * len(g) + 0.6)), 3)})
    return out


def _lyrics(pid: str, pr: dict, body: dict) -> dict:
    """Lyrics mode: captions from the songs on the audio tracks, one sung line at a time."""
    m = studio.media()
    songs = [a for a in pr.get("audio") or [] if a["media"] in m and a.get("volume", 1) > 0]
    if not songs:
        raise Problem("Add a song to the audio track first.")
    lang = str(body.get("lang") or "auto")
    cache: dict[str, list] = {}
    for k, mid in enumerate(dict.fromkeys(a["media"] for a in songs)):
        _step(pid, f"Listening to the song {m[mid]['name']} ({k + 1})…")
        cache[mid] = words_of(mid, lang, str(body.get("engine") or "auto"))
    words = []
    for a in songs:
        for w in cache.get(a["media"], []):
            if a["in"] <= w["s"] < a["out"]:
                words.append((a["start"] + w["s"] - a["in"], a["start"] + min(w["e"], a["out"]) - a["in"], w["w"]))
    words.sort()
    n = max(3, min(12, int(body.get("words") or 9)))
    lines: list[list] = []
    for w in words:  # a new line after a breath (0.6 s), the end of a sentence, or when the line is full
        if not lines or len(lines[-1]) >= n or w[0] - lines[-1][-1][1] > 0.6 or lines[-1][-1][2].rstrip()[-1:] in ".!?;":
            lines.append([])
        lines[-1].append(w)
    out = []
    for k, g in enumerate(lines):
        nxt = lines[k + 1][0][0] if k + 1 < len(lines) else g[-1][1] + 1.0
        end = min(nxt, g[-1][1] + 0.8)
        out.append({"text": " ".join(x[2] for x in g).strip(), "start": round(g[0][0], 3), "dur": round(max(0.4, end - g[0][0]), 3)})
    return {"captions": out, "count": len(words)}


def _translate_one(asst, model: str, text: str, name: str, code: str) -> str:
    from . import translate as tr
    if not text:
        return ""
    raw = tr._run_chat(asst, model, [
        {"role": "system", "content": "You translate what is said in a video. Reply ONLY with the translation: no notes, no quotes."},
        {"role": "user", "content": f"Translate into {name} ({code}):\n{text}"}])
    return " ".join(str(raw or "").split()).strip('"“” ')


def translate_lines(asst, lines: list, target: str, target_name: str = "") -> dict:
    """The second caption line: every line translated on this PC (an offline Argos pack, else a local model)."""
    from . import translate as tr
    from . import workspace as wsp
    lines = [str(x or "").strip()[:300] for x in lines][:500]
    tgt = tr._valid_code(target)
    if not tgt:
        raise Problem("Pick a language.")
    if not lines:
        return {"lines": [], "by": ""}
    res = [tr.translate_with_argos(x, "auto", tgt) for x in lines[:1]]
    if res[0]:  # an offline pack for this pair is installed
        res += [tr.translate_with_argos(x, "auto", tgt) for x in lines[1:]]
        if all(res):
            return {"lines": [r[0] for r in res], "by": res[0][2]}
    main = asst.brain.model if asst.brain else ""
    local = [x["value"] for x in wsp.models(main, online=False) if x["value"] != "auto" and not x.get("online")
             and "coder" not in x["value"] and "embed" not in x["value"]]
    use = main if main in local else (local[0] if local else "")
    if not use:
        raise Problem("No translator on this PC. Download an offline language pack in Translate, or add a local model.")
    name = (target_name or tgt).strip()
    out: list[str] = []
    for i in range(0, len(lines), 40):
        part = lines[i:i + 40]
        msgs = [{"role": "system", "content": "You translate video captions. Translate each numbered line on its own, short and natural, "
                 'keeping the numbering. Reply ONLY with JSON: {"lines": ["...", "..."]} with exactly one entry per input line.'},
                {"role": "user", "content": f"Translate into {name} ({tgt}):\n" + "\n".join(f"{k + 1}. {x}" for k, x in enumerate(part))}]
        raw = tr._run_chat(asst, use, msgs)
        got = tr._parse_json_reply(raw, "lines").get("lines")
        if not isinstance(got, list) or len(got) != len(part):
            got = [re.sub(r"^\s*\d+[.)]\s*", "", x) for x in raw.splitlines() if re.match(r"^\s*\d+[.)]", x)]
        if len(got) != len(part):  # a small model split or skipped a line: one at a time, nothing can get mixed up
            got = [_translate_one(asst, use, x, name, tgt) for x in part]
        if any(x and not str(g).strip() for x, g in zip(part, got)):
            raise Problem("The translation came back incomplete. Try again.")
        # the number in front belongs to the list, not to the sentence
        out += [re.sub(rf"^{k + 1}\s*[.)।]\s+", "", str(x).strip()) if not re.match(rf"{k + 1}\s*[.)]", src) else str(x).strip() for k, (x, src) in enumerate(zip(got, part))]
    return {"lines": out, "by": use}


def spoken_parts(pr: dict) -> tuple[list, list]:
    """Everything that can be heard: the pictures with sound, and the audio tracks. Each part is (file, in, out, speed, start)."""
    m = studio.media()
    clips = [c for c in pr["clips"] if c["media"] in m]
    on = lambda x: not x.get("off") and x.get("volume", 1) > 0 and m.get(x["media"], {}).get("has_audio" if m.get(x["media"], {}).get("kind") == "video" else "duration")  # noqa: E731
    video = [(c["media"], c["in"], c["out"], c["speed"], t) for c, t in zip(clips, studio.clip_starts(clips)) if m[c["media"]]["kind"] == "video" and on(c)]
    video += [(o["media"], o["in"], o["in"] + o["dur"], 1, o["start"]) for o in pr.get("overlays") or [] if m.get(o["media"], {}).get("kind") == "video" and on(o)]
    return video, [(a["media"], a["in"], a["out"], 1, a["start"]) for a in pr.get("audio") or [] if on(a)]


def placed(parts: list, heard: dict) -> list:
    """The words of every part at their moment on the timeline. The same word twice at once (a sound and its copy) counts once."""
    out: list = []
    for mid, a, b, speed, t in parts:
        out += [(t + (w["s"] - a) / speed, t + (min(w["e"], b) - a) / speed, w["w"]) for w in heard.get(mid, []) if a <= w["s"] < b]
    out.sort()
    last: dict = {}
    keep = []
    for w in out:
        if w[0] - last.get(w[2].lower(), -9) >= 0.12:
            keep.append(w)
        last[w[2].lower()] = w[0]
    return keep


def _captions(pid: str, pr: dict, body: dict) -> dict:
    if body.get("source") == "music":
        return _lyrics(pid, pr, body)
    video, tracks = spoken_parts(pr)
    want = {"video": [video], "tracks": [tracks], "all": [video + tracks]}.get(str(body.get("source") or ""), [video, tracks])  # a voice-over is heard when the video itself says nothing
    want = [x for x in want if x]
    if not want:
        raise Problem("No clip with sound to make captions from.")
    lang, m = str(body.get("lang") or "auto"), studio.media()
    words: list = []
    for parts in want:
        mids = list(dict.fromkeys(x[0] for x in parts))
        cache = {}
        for k, mid in enumerate(mids):
            _step(pid, f"Listening to {m[mid]['name']} ({k + 1}/{len(mids)})…")
            cache[mid] = words_of(mid, lang, str(body.get("engine") or "auto"))
        words = placed(parts, cache)
        if words:
            break
    _step(pid, "Placing captions…")
    if body.get("chars"):  # subtitles made by the limits of Project Settings > Subtitles
        return {"captions": lines(words, body), "count": len(words)}
    n = max(1, min(8, int(body.get("words") or 3)))
    return {"captions": group(words, n), "count": len(words)}


def lines(words: list[tuple[float, float, str]], o: dict) -> list[dict]:
    """Subtitles with at most `chars` letters a line and `lines` lines, never shorter than `least` seconds, `gap` seconds apart."""
    f = lambda k, lo, hi, d: studio._num(o.get(k), lo, hi, d)  # noqa: E731
    most, rows, least, gap = int(f("chars", 12, 80, 42)), int(f("lines", 1, 2, 1)), f("least", 0.3, 5, 1), f("gap", 0, 1, 0)

    def wrap(ws: list) -> list[str]:
        out: list[str] = []
        for w in ws:
            if out and len(out[-1]) + 1 + len(w) <= most:
                out[-1] += " " + w
            else:
                out.append(w)
        return out
    got: list[list] = []
    for w in words:
        new = not got or w[0] - got[-1][-1][1] > 0.7 or got[-1][-1][2].rstrip()[-1:] in ".!?।" or len(wrap([x[2] for x in got[-1]] + [w[2]])) > rows
        if new:
            got.append([])
        got[-1].append(w)
    out = []
    for k, g in enumerate(got):
        nxt = got[k + 1][0][0] if k + 1 < len(got) else g[-1][1] + 9
        end = min(max(g[-1][1] + 0.15, g[0][0] + least), nxt - gap)
        out.append({"text": "\n".join(wrap([x[2] for x in g])), "start": round(g[0][0], 3), "dur": round(max(0.2, end - g[0][0]), 3)})
    return out


def _transcribe_main(path: str, lang: str, out: str) -> None:
    import importlib.util
    spec = importlib.util.spec_from_file_location("autoedit", ROOT / "skills" / "video-edit" / "autoedit.py")
    ae = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(ae)
    timing, words, language = ae.transcribe(Path(path), lang)
    tmp = Path(out).with_suffix(".part")
    tmp.write_text(json.dumps({"language": language, "words": words}, ensure_ascii=False), encoding="utf-8")
    tmp.replace(out)


# ── beats ────────────────────────────────────────────────────────────────────
def beats_of(mid: str) -> dict:
    out = BEATS / f"{mid}.json"
    if out.exists():
        return json.loads(out.read_text(encoding="utf-8"))
    import warnings
    import librosa
    import numpy as np
    warnings.filterwarnings("ignore")
    y, sr = librosa.load(str(studio.media_path(mid)), sr=22050, mono=True, duration=1200)
    if not len(y):
        raise Problem("That file has no sound.")
    tempo, frames = librosa.beat.beat_track(y=y, sr=sr, units="frames")
    times = librosa.frames_to_time(frames, sr=sr)
    res = {"bpm": round(float(np.atleast_1d(tempo)[0]), 1), "beats": [round(float(t), 3) for t in times]}
    BEATS.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(res), encoding="utf-8")
    return res


def _beats(pid: str, pr: dict, body: dict) -> dict:
    mid = str(body.get("media") or "")
    if mid not in {a["media"] for a in pr["audio"]} | {c["media"] for c in pr["clips"]}:
        raise Problem("Put the music on the timeline first.")
    _step(pid, "Finding the beat…")
    got = {"media": mid, **beats_of(mid)}
    if body.get("cut"):  # the cuts too: the page puts these lists into the open project, as one step to undo
        from . import beatcut
        q = json.loads(json.dumps(pr))
        got["done"] = beatcut.cut(q, got["beats"], mid, int(body.get("every") or 1), float(body.get("punch") or 0))
        got["lists"] = {k: q[k] for k in ("clips", "texts", "overlays", "adjust", "audio", "marks") if q.get(k)}
    return got


# ── auto reframe ─────────────────────────────────────────────────────────────
def _ten(path: Path, a: float, b: float, w: int, h: int):
    import numpy as np
    r = subprocess.run(["ffmpeg", "-v", "error", "-ss", str(a), "-t", str(max(0.2, b - a)), "-i", str(path),
                        "-vf", f"fps={10 / max(0.2, b - a):.4f},scale={w}:{h}", "-frames:v", "10", "-pix_fmt", "rgb24", "-f", "rawvideo", "-"],
                       capture_output=True, creationflags=NO_WINDOW, timeout=300)
    k = len(r.stdout) // (w * h * 3)
    return np.frombuffer(r.stdout[:k * w * h * 3], np.uint8).reshape(k, h, w, 3)


def subject(path: Path, a: float, b: float, w: int, h: int, pics=None) -> tuple[float, float, bool]:
    """Where the main subject is between a and b seconds: (x, y) from 0..1 and whether it is a face.
    People first: the highest patch of skin tone is the face. Otherwise what stands out (spectral-residual
    saliency). No face model needed. `pics`: small pictures of that part that were read already (n, height, width, 3)."""
    import numpy as np
    from scipy import ndimage
    W = 160
    H = max(2, round(W * h / max(w, 1) / 2) * 2)
    if pics is None:
        pics = _ten(path, a, b, W, H)
    if not len(pics):
        return 0.5, 0.5, False
    H, W = pics.shape[1:3]
    f = pics.astype(np.float32)
    R, G, B = f[..., 0], f[..., 1], f[..., 2]
    Y = 0.299 * R + 0.587 * G + 0.114 * B
    cr, cb = (R - Y) * 0.713 + 128, (B - Y) * 0.564 + 128
    skin = ((cr > 135) & (cr < 180) & (cb > 80) & (cb < 130) & (Y > 45)).mean(axis=0)
    skin = ndimage.gaussian_filter(skin.astype(np.float32), 2)
    if skin.mean() > 0.004:
        rows = skin.mean(axis=1)
        top = np.nonzero(rows > rows.max() * 0.35)[0]
        band = [top[0]]
        for i in top[1:]:  # first run of skin rows from the top = the head
            if i - band[-1] > 2:
                break
            band.append(i)
        y0, y1 = band[0], band[-1] + 1
        cols = skin[y0:y1].sum(axis=0)
        x = float((cols * (np.arange(W) + 0.5)).sum() / max(cols.sum(), 1e-6)) / W
        return x, (y0 + y1) / 2 / H, True
    g = Y / 255

    def norm(m):
        m = m - m.min()
        return m / m.max() if m.max() > 1e-6 else m
    sal = np.zeros((H, W), np.float32)
    for img in g:
        s = np.fft.fft2(img)
        amp, ph = np.log(np.abs(s) + 1e-8), np.angle(s)
        sal += np.abs(np.fft.ifft2(np.exp(amp - ndimage.uniform_filter(amp, 3) + 1j * ph))) ** 2
    sal = norm(ndimage.gaussian_filter(sal, 3))

    def peak(prof):  # centre of the strongest part only, not of the whole frame
        prof = ndimage.gaussian_filter1d(prof, 2)
        prof = np.clip(prof / max(prof.max(), 1e-6) - 0.55, 0, None) ** 2
        return float((prof * (np.arange(len(prof)) + 0.5)).sum() / max(prof.sum(), 1e-9)) / len(prof) if prof.sum() > 0 else 0.5
    return peak(sal.mean(axis=0)), peak(sal.mean(axis=1)), False


def focus_for(src_w: int, src_h: int, fw: int, fh: int, x: float, y: float, face: bool = False) -> tuple[float, float]:
    """object-position (0..1) that keeps (x, y) of the source inside a fw×fh frame filled with it (object-fit: cover).
    A face sits a little above the middle, where a camera operator would put it."""
    sa, fa = src_w / max(src_h, 1), fw / max(fh, 1)

    def pos(c, part, at=0.5):  # part = visible share of the source along this axis
        if part >= 0.999:
            return 0.5
        left = min(max(c - part * at, 0), 1 - part)
        return round(float(left / (1 - part)), 3)
    return (pos(x, fa / sa), 0.5) if sa > fa else (0.5, pos(y, sa / fa, 0.36 if face else 0.5))


def _reframe(pid: str, pr: dict, body: dict) -> dict:
    from . import reframe
    m = studio.media()
    out = {}
    vids = [c for c in pr["clips"] if m.get(c["media"], {}).get("kind") in ("video", "image") and (not body.get("ids") or c["id"] in body["ids"])]
    for k, c in enumerate(vids):
        it = m[c["media"]]
        _step(pid, f"Finding the subject in clip {k + 1} of {len(vids)}…")
        got = reframe.clip(c, it, (pr["w"], pr["h"]), bool(c.get("ramp")) or body.get("follow") is False,
                            lambda k_, n=k: _step(pid, f"Following the subject in clip {n + 1} of {len(vids)}: {round(k_ * 100)}%"))
        kf = {k_: v for k_, v in (c.get("kf") or {}).items() if k_ not in ("fx", "fy")} | (got.get("kf") or {})
        out[c["id"]] = {**got, "kf": kf or None}
    return {"focus": out, "moving": sum(1 for v in out.values() if set(v["kf"] or {}) & {"fx", "fy"})}


# ── noise removal ────────────────────────────────────────────────────────────
DENOISE = ("highpass=f=70,afftdn=nf=-25:tn=1,acompressor=threshold=-20dB:ratio=3:attack=5:release=80,"
           "loudnorm=I=-16:TP=-1.5:LRA=11")


_clean_lock = threading.Lock()


def clean(mid: str) -> Path:
    """A copy of the file with background noise and hum taken out of the voice, made once and kept."""
    with _clean_lock:
        return _clean(mid)


def _clean(mid: str) -> Path:
    it = studio.media().get(mid) or {}
    src = studio.media_path(mid)
    CLEAN.mkdir(parents=True, exist_ok=True)
    if it.get("kind") == "audio":
        out = CLEAN / f"{mid}.m4a"
        cmd = [["-vn", "-af", DENOISE, "-c:a", "aac", "-b:a", "192k"]]
    elif it.get("kind") == "video" and it.get("has_audio"):
        out = CLEAN / f"{mid}.mp4"
        base = ["-map", "0:v:0", "-map", "0:a:0", "-af", DENOISE, "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart"]
        cmd = [base + ["-c:v", "copy"], base + ["-c:v", "libx264", "-preset", "veryfast", "-crf", "18"]]
    else:
        raise Problem("This file has no sound to clean.")
    if out.exists():
        return out
    tmp = out.with_name(out.stem + ".part" + out.suffix)
    err = ""
    for extra in cmd:
        r = subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(src), *extra, str(tmp)],
                           capture_output=True, text=True, creationflags=NO_WINDOW, timeout=3600)
        if not r.returncode and tmp.exists():
            tmp.replace(out)
            return out
        err = r.stderr.strip()[-200:]
    tmp.unlink(missing_ok=True)
    raise Problem("Could not clean the sound: " + err)


# ── voice effects, loudness and channels (one processed copy per setting, used by the preview and the export) ──
# ffmpeg filters of every voice effect. A phone without a PC reads the same file (app/src/voiceDsp.ts).
VOICE_FX: dict[str, str] = json.loads(Path(__file__).with_name("voice_fx.json").read_text(encoding="utf-8"))
VOICE_CH = {"left": "pan=stereo|c0=c0|c1=c0", "right": "pan=stereo|c0=c1|c1=c1",
            "mono": "pan=stereo|c0=0.5*c0+0.5*c1|c1=0.5*c0+0.5*c1"}
LOUD = "loudnorm=I=-14:TP=-1.5:LRA=11"
_voice_lock = threading.Lock()


def voice_opts(v) -> dict:
    """The saved form of a clip's voice settings; empty when nothing is on."""
    v = v if isinstance(v, dict) else {}
    out = {}
    if v.get("fx") in VOICE_FX:
        out["fx"] = v["fx"]
    if v.get("ch") in VOICE_CH:
        out["ch"] = v["ch"]
    if v.get("loud"):
        out["loud"] = True
    # mixing: 3-band EQ (dB), compressor and reverb / echo amounts (0..1), limiter and voice clean-up switches
    eq = v.get("eq")
    if isinstance(eq, (list, tuple)) and len(eq) == 3:
        try:
            g = [round(max(-12.0, min(12.0, float(x))), 1) for x in eq]
        except (TypeError, ValueError):
            g = [0, 0, 0]
        if any(g):
            out["eq"] = g
    for k in ("comp", "rev", "echo"):
        try:
            a = round(max(0.0, min(1.0, float(v.get(k) or 0))), 2)
        except (TypeError, ValueError):
            a = 0
        if a:
            out[k] = a
    for k in ("lim", "vclean"):
        if v.get(k):
            out[k] = True
    return out


def mix_chain(v: dict) -> list[str]:
    """The mixing filters of a voice setting, in playing order (after the voice effect, before loudness)."""
    out = []
    if v.get("vclean"):  # voice clean-up: rumble off, noise down, softer "s", steadier level
        out.append("highpass=f=80,afftdn=nf=-25,deesser=i=0.4,acompressor=threshold=-22dB:ratio=2.5:attack=8:release=120:makeup=1.5")
    if v.get("eq"):
        lo, mid, hi = v["eq"]
        out.append(f"bass=g={lo}:f=250,equalizer=f=1000:t=q:w=1:g={mid},treble=g={hi}:f=5000")
    if v.get("comp"):
        a = v["comp"]
        out.append(f"acompressor=threshold={round(-10 - 20 * a, 1)}dB:ratio={round(1.5 + 6.5 * a, 2)}:attack=10:release=150:makeup={round(1 + 3 * a, 2)}")
    if v.get("rev"):  # a room: many close echoes that fade
        a = v["rev"]
        taps = [23, 37, 53, 71, 97, 131, 173, 229]
        dec = [round(x * a, 3) for x in (0.42, 0.36, 0.31, 0.26, 0.21, 0.17, 0.13, 0.1)]
        out.append(f"aecho=0.9:0.9:{'|'.join(map(str, taps))}:{'|'.join(map(str, dec))}")
    if v.get("echo"):
        a = v["echo"]
        out.append(f"aecho=0.8:0.9:320|640|960:{round(0.5 * a, 3)}|{round(0.28 * a, 3)}|{round(0.14 * a, 3)}")
    return out


# ── LUTs (.cube colour tables) uploaded by each account ──
LUTS = studio.DATA / "luts"
_lut_lock = threading.Lock()


def _lut_index() -> dict:
    try:
        return json.loads((LUTS / "index.json").read_text(encoding="utf-8"))
    except Exception:
        return {}


def luts(uid: str, admin: bool) -> list[dict]:
    """Those of this account first, then the ones that come with the studio."""
    return [{"id": k, "name": v["name"], "size": v["size"]} for k, v in _lut_index().items() if admin or v["owner"] == uid] + luts_made.every()


def lut_file(lid: str) -> Path | None:
    """The .cube file of a LUT. One of ours is worked out the first time it is used."""
    if lid in luts_made.IDS:
        return luts_made.file(lid, LUTS)
    f = LUTS / f"{lid}.cube"
    return f if lid in _lut_index() and f.is_file() else None


@functools.lru_cache(maxsize=400)
def _small(lid: str, _when: float) -> str:
    import base64

    import numpy as np
    n = 9
    if lid in luts_made.IDS:
        t = luts_made.table(lid, n)
    else:
        rows = [x.split() for x in (LUTS / f"{lid}.cube").read_text(encoding="utf-8").splitlines() if x[:1].isdigit() or x[:1] in ("-", ".")]
        a = np.array([[float(q) for q in r] for r in rows if len(r) == 3])
        m = round(len(a) ** (1 / 3))
        i = np.round(np.linspace(0, m - 1, n)).astype(int)
        t = a.reshape(m, m, m, 3)[np.ix_(i, i, i)]
    return base64.b64encode((np.clip(t, 0, 1) * 255 + 0.5).astype("uint8").tobytes()).decode()


def small_luts(uid: str, admin: bool) -> dict:
    """{id: a table of 9 x 9 x 9 colors} of every LUT, for the small pictures in the list."""
    out = {}
    for x in luts(uid, admin):
        try:
            out[x["id"]] = _small(x["id"], 0 if x.get("ours") else (LUTS / f"{x['id']}.cube").stat().st_mtime)
        except (OSError, ValueError):
            continue
    return out


def add_lut(name: str, data: bytes, uid: str) -> dict:
    """Checks a .cube file (a 3D colour table) and keeps it for this account."""
    if len(data) > 12 * 1024 ** 2:
        raise Problem("The LUT file is larger than 12 MB.")
    try:
        text = data.decode("utf-8-sig")
    except UnicodeDecodeError:
        raise Problem("This is not a .cube text file.")
    size, rows = 0, 0
    for line in text.splitlines():
        t = line.strip()
        if t.upper().startswith("LUT_3D_SIZE"):
            size = int(float(t.split()[1]))
        elif t and (t[0].isdigit() or t[0] in "-."):
            if len(t.split()) != 3:
                raise Problem("This .cube file has a broken row.")
            rows += 1
    if not 2 <= size <= 65 or rows != size ** 3:
        raise Problem("Only 3D .cube LUTs are supported (LUT_3D_SIZE 2 to 65).")
    import secrets
    lid = secrets.token_hex(5)
    with _lut_lock:
        LUTS.mkdir(parents=True, exist_ok=True)
        (LUTS / f"{lid}.cube").write_text(text, encoding="utf-8")
        idx = _lut_index()
        idx[lid] = {"owner": uid, "name": (Path(name).stem or "LUT")[:60], "size": size, "added": time.time()}
        (LUTS / "index.json").write_text(json.dumps(idx, indent=1), encoding="utf-8")
    return {"id": lid, "name": idx[lid]["name"], "size": size}


def delete_lut(lid: str, uid: str, admin: bool) -> None:
    with _lut_lock:
        idx = _lut_index()
        lid = next((k for k in idx if k == lid), None)
        if not lid or not (admin or idx[lid]["owner"] == uid):
            raise Problem("LUT not found.")
        idx.pop(lid)
        (LUTS / "index.json").write_text(json.dumps(idx, indent=1), encoding="utf-8")
        (LUTS / f"{lid}.cube").unlink(missing_ok=True)


def lut_opts(v) -> dict:
    v = v if isinstance(v, dict) else {}
    lid = str(v.get("id", ""))
    if lid not in luts_made.IDS and lid not in _lut_index():
        return {}
    try:
        amt = float(v.get("amt", 1))
    except (TypeError, ValueError):
        amt = 1.0
    return {"id": lid, "amt": round(min(1.0, max(0.1, amt)), 2)}


def voice(mid: str, denoise: bool, v: dict, lut: dict | None = None) -> Path:
    """A copy with noise removal, a voice effect, a channel fix, loudness levelling and a LUT, made once and kept."""
    v, lut = voice_opts(v), lut_opts(lut)
    if not v and not lut:
        return clean(mid) if denoise else studio.media_path(mid)
    chain = [f for f in (VOICE_CH.get(v.get("ch", "")), DENOISE if denoise else "", VOICE_FX.get(v.get("fx", "")), *mix_chain(v),
                         LOUD if v.get("loud") and not denoise else "", "alimiter=limit=0.75:level=disabled" if v.get("lim") else "") if f]
    mix = "".join([f"e{'_'.join(map(str, v['eq']))}" if v.get("eq") else "", *(f"{k[0]}{v[k]}" for k in ("comp", "rev", "echo") if v.get(k)),
                   "L" if v.get("lim") else "", "V" if v.get("vclean") else ""])
    tag = "-".join(x for x in ["clean" if denoise else "", v.get("ch", ""), v.get("fx", ""), "loud" if v.get("loud") else "", mix,
                                f"lut{lut['id']}x{round(lut['amt'] * 100)}" if lut else ""] if x)
    it = studio.media().get(mid) or {}
    src = studio.media_path(mid)
    af = ",".join(chain)
    vf = ""
    if lut:
        cube = f"lut3d=file={lut['id']}.cube"  # relative: ffmpeg runs in the LUT folder (no drive-letter escaping)
        vf = (f"format=gbrp,{cube},format=yuv420p" if lut["amt"] >= 1 else
              f"format=gbrp,split[a][b];[b]{cube}[l];[a][l]blend=all_mode=normal:all_opacity={lut['amt']},format=yuv420p")
    sound = it.get("kind") == "audio" or bool(it.get("has_audio"))
    if (v or denoise) and not sound:
        raise Problem("This file has no sound.")
    if it.get("kind") == "audio":
        if lut and not v and not denoise:
            raise Problem("A LUT changes pictures, not sound.")
        out = CLEAN / f"{mid}.v-{tag}.m4a"
        cmds = [["-vn", "-af", af, "-c:a", "aac", "-b:a", "192k"]]
    elif it.get("kind") == "image":
        out = CLEAN / f"{mid}.v-{tag}.png"
        cmds = [["-vf", vf.replace("format=yuv420p", "format=rgb24"), "-frames:v", "1"]]
    else:
        out = CLEAN / f"{mid}.v-{tag}.mp4"
        a_part = (["-map", "0:a:0", "-af", af, "-c:a", "aac", "-b:a", "192k"] if af else ["-map", "0:a:0?", "-c:a", "copy"]) if sound else []
        base = ["-map", "0:v:0", *a_part, "-movflags", "+faststart"]
        v_part = [["-vf", vf, "-c:v", "libx264", "-preset", "veryfast", "-crf", "18"]] if lut else [["-c:v", "copy"], ["-c:v", "libx264", "-preset", "veryfast", "-crf", "18"]]
        cmds = [base + x for x in v_part]
    with _voice_lock:
        if out.exists():
            return out
        CLEAN.mkdir(parents=True, exist_ok=True)
        tmp = out.with_name(out.stem + ".part" + out.suffix)
        err = ""
        if lut and not lut_file(lut["id"]):
            raise Problem("LUT not found.")
        for extra in cmds:
            r = subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(src), *extra, str(tmp)], cwd=LUTS if lut else None,
                               capture_output=True, text=True, creationflags=NO_WINDOW, timeout=3600)
            if not r.returncode and tmp.exists():
                tmp.replace(out)
                return out
            err = r.stderr.strip()[-200:]
        tmp.unlink(missing_ok=True)
        raise Problem("Could not make the changed copy: " + err)


if __name__ == "__main__" and len(sys.argv) == 5 and sys.argv[1] == "transcribe":
    _transcribe_main(sys.argv[2], sys.argv[3], sys.argv[4])

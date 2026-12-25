"""Several clips as one, sound made into a file, tracking, several cameras. A part of studio.py."""
from __future__ import annotations

import json
import math
import re
import secrets
import shutil
import subprocess
import time

from . import studio, studio_mix


def _sub(v) -> list:
    """The clips inside a compound clip, kept only so "Break apart" can put them back (they are checked again when they return)."""
    if not isinstance(v, list) or not v or len(v) > 60 or not all(isinstance(x, dict) for x in v):
        return []
    return v if len(json.dumps(v)) < 400_000 else []


def compound(pid: str, ids: list, uid: str, admin: bool, inside: str = "") -> dict:
    """Render clips that sit next to each other into one video (a compound clip), with their effects, masks, transitions and sound.
    With `inside` (a compound clip's id), its own clips are rendered again after they were edited."""
    pr = studio.get(pid, uid, admin)
    if inside:
        host = next((c for c in pr["clips"] if c["id"] == str(inside)), None)
        if not host or not host.get("sub"):
            raise studio.Problem("That compound clip is not in the project any more.")
        mine = {k: v for k, v in studio.media().items() if admin or v.get("owner") == uid or k in studio._used(pr)}
        clips = studio._clean_clips(host["sub"], mine)
        if not clips:
            raise studio.Problem("The compound clip is empty. Add a clip inside it first.")
    else:
        want = [str(x) for x in ids][:60]
        idx = [i for i, c in enumerate(pr["clips"]) if c["id"] in want]
        if not idx:  # one clip is "Render in Place": the same clip as finished video
            raise studio.Problem("Choose a clip first.")
        if idx != list(range(idx[0], idx[0] + len(idx))):
            raise studio.Problem("The clips must sit next to each other.")
        clips = json.loads(json.dumps([pr["clips"][i] for i in idx]))
    clips[0]["trans"] = studio._trans(None)
    sub = {**pr, "clips": clips, "texts": [], "audio": [], "overlays": [], "adjust": [], "gtl": None, "tracks": None, "mix": None}
    tag = secrets.token_hex(4)
    folder = studio.RENDERS / f"compound-{tag}"
    shutil.rmtree(folder, ignore_errors=True)
    studio.composition(sub, folder)
    studio.DERIVED.mkdir(parents=True, exist_ok=True)
    out = studio.DERIVED / f"compound {tag}.mp4"
    try:
        r = subprocess.run(studio.engine_cmd("render", folder, "-o", out, "--fps", pr.get("fps") or 30), capture_output=True, text=True, encoding="utf-8", errors="ignore", env=studio.engine_env(), creationflags=studio.NO_WINDOW, timeout=3600)
    finally:
        shutil.rmtree(folder, ignore_errors=True)
    if r.returncode != 0 or not out.is_file():
        raise studio.Problem("The compound clip could not be made.")
    m = studio.add_media(out, uid)
    return {k: v for k, v in m.items() if k != "path"}


def bounce(pid: str, trk: str, rng, uid: str, admin: bool) -> dict:
    """The finished sound of the film, or of one track, as a new sound file in the media list (Bounce Mix to Track)."""
    from . import studio_deliver, studio_render
    pr = studio.get(pid, uid, admin)
    if trk != "main" and not re.fullmatch(r"[VO]|A\d{1,2}|bus:B\d{1,2}", trk):
        raise studio.Problem("Choose a track.")
    end = max(studio.duration(pr), 0.5)
    a, b = (studio._num(rng[0], 0, end, 0), studio._num(rng[1], 0, end, end)) if isinstance(rng, list) and len(rng) == 2 else (0, end)
    if b - a < 0.1:
        raise studio.Problem("That part is too short.")
    tag = secrets.token_hex(4)
    folder = studio.RENDERS / f"bounce-{tag}"
    studio.DERIVED.mkdir(parents=True, exist_ok=True)
    name = re.sub(r"[^\w \-]", "", pr["name"]).strip()[:40] or "Project"
    out = studio.DERIVED / f"{name} mix {tag}.wav"
    try:
        studio.composition({**pr, "gtl": None}, folder)
        plan = json.loads((folder / "plan.json").read_text(encoding="utf-8"))
        got = studio_render._sounds(plan, {"trk": trk, "disc": False}) if plan["items"] else []
        if not got or not got[0][1]["items"]:
            raise studio.Problem("There is no sound on that track.")
        studio_mix.render(folder, got[0][1], a, b, out, studio_deliver.SOUND["wav"])
    finally:
        shutil.rmtree(folder, ignore_errors=True)
    return {k: v for k, v in studio.add_media(out, uid).items() if k != "path"}


def _path(v) -> dict:
    """A motion-tracking path on a text or overlay: [seconds after its start, x, y] (share of the frame), in time order."""
    if not isinstance(v, list):
        return {}
    pts = []
    for q in v[:7200]:
        if isinstance(q, (list, tuple)) and len(q) == 3:
            try:
                pts.append([round(studio._num(q[0], 0, 36000, 0), 3), round(studio._num(q[1], -1, 2, 0.5), 4), round(studio._num(q[2], -1, 2, 0.5), 4)])
            except (TypeError, ValueError):
                continue
    pts.sort(key=lambda q: q[0])
    return {"path": pts} if len(pts) >= 2 else {}


def track(mid: str, t0: float, t1: float, box, face: bool, uid: str, admin: bool) -> dict:
    """Follow an object (box: x, y, w, h as a share of the video) or a face through a video from t0 to t1 (at most 120 s).
    Gives the centre about 15 times a second: [seconds in the video, x, y] as a share of the video."""
    import cv2
    if not studio.may_use(mid, uid, admin):
        raise studio.Problem("Media not found.")
    it = studio.media().get(mid)
    if not it or it["kind"] != "video":
        raise studio.Problem("Tracking works on video clips.")
    t0 = max(0.0, min(float(t0), it["duration"] - 0.1))
    t1 = max(t0 + 0.1, min(float(t1), it["duration"], t0 + 120))
    cap = cv2.VideoCapture(str(it["path"]))
    if not cap.isOpened():
        raise studio.Problem("That video could not be opened.")
    cap.set(cv2.CAP_PROP_POS_MSEC, t0 * 1000)
    det = trk = None
    if face:
        from mediapipe.tasks import python as mpt
        from mediapipe.tasks.python import vision
        from .studio_fix import MP_DIR
        det = vision.FaceDetector.create_from_options(vision.FaceDetectorOptions(
            base_options=mpt.BaseOptions(model_asset_path=str(MP_DIR / "blaze_face_short_range.tflite")), min_detection_confidence=0.4))
    pts, last, lost, n, every = [], None, 0, 0, 1
    try:
        while True:
            ok, fr = cap.read()
            if not ok:
                break
            t = cap.get(cv2.CAP_PROP_POS_MSEC) / 1000
            if t > t1 + 0.001:
                break
            h, w = fr.shape[:2]
            sc = min(1.0, 960 / max(h, w))
            small = cv2.resize(fr, (round(w * sc), round(h * sc)), interpolation=cv2.INTER_AREA) if sc < 1 else fr
            sh, sw = small.shape[:2]
            if n == 0:
                fps = cap.get(cv2.CAP_PROP_FPS) or 30
                every = max(1, round(fps / 15))
            if face:
                import mediapipe as mp
                rgb = cv2.cvtColor(small, cv2.COLOR_BGR2RGB)
                found = det.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb)).detections
                cs = [((d.bounding_box.origin_x + d.bounding_box.width / 2) / sw, (d.bounding_box.origin_y + d.bounding_box.height / 2) / sh,
                       d.bounding_box.width * d.bounding_box.height) for d in found]
                if cs:
                    if last is None:  # the face nearest the box (or the biggest one)
                        bx = (box[0] + box[2] / 2, box[1] + box[3] / 2) if box else None
                        c = min(cs, key=lambda q: (q[0] - bx[0]) ** 2 + (q[1] - bx[1]) ** 2) if bx else max(cs, key=lambda q: q[2])
                    else:  # the same face as before: the nearest one
                        c = min(cs, key=lambda q: (q[0] - last[0]) ** 2 + (q[1] - last[1]) ** 2)
                    cur = (c[0], c[1])
                else:
                    cur, lost = last, lost + 1
            else:
                if trk is None:
                    if not box:
                        raise studio.Problem("Choose what to follow first.")
                    bx = [max(0, round(box[0] * sw)), max(0, round(box[1] * sh)), max(8, round(box[2] * sw)), max(8, round(box[3] * sh))]
                    trk = cv2.TrackerCSRT_create()
                    trk.init(small, tuple(bx))
                    cur = ((bx[0] + bx[2] / 2) / sw, (bx[1] + bx[3] / 2) / sh)
                else:
                    ok2, r = trk.update(small)
                    if ok2:
                        cur = ((r[0] + r[2] / 2) / sw, (r[1] + r[3] / 2) / sh)
                    else:
                        cur, lost = last, lost + 1
            if cur is not None:
                if last is not None:  # a little smoothing against jitter
                    cur = (last[0] * 0.35 + cur[0] * 0.65, last[1] * 0.35 + cur[1] * 0.65)
                last = cur
                if n % every == 0:
                    pts.append([round(t, 3), round(cur[0], 4), round(cur[1], 4)])
            n += 1
    finally:
        cap.release()
        if det:
            det.close()
    if len(pts) < 2:
        raise studio.Problem("No face was found in that part of the video." if face else "Nothing could be followed there.")
    return {"pts": pts, "lost": round(lost / max(n, 1), 3)}


def _mc(v, m: dict) -> dict:
    """A multicam clip: its angles (media and how many seconds after the first angle each one started) and which one shows."""
    if not isinstance(v, dict) or not isinstance(v.get("angles"), list):
        return {}
    angles = [{"media": str(a.get("media")), "off": round(studio._num(a.get("off"), -36000, 36000, 0), 3)}
              for a in v["angles"][:25] if isinstance(a, dict) and m.get(str(a.get("media")), {}).get("kind") == "video"]
    if len(angles) < 2:
        return {}
    return {"mc": {"angles": angles, "a": int(studio._num(v.get("a"), 0, len(angles) - 1, 0))}}


def _pcm(path: str, sr: int, secs: float):
    import numpy as np
    out = subprocess.run(["ffmpeg", "-v", "error", "-i", path, "-t", str(secs), "-vn", "-ac", "1", "-ar", str(sr), "-f", "f32le", "-"],
                         capture_output=True, creationflags=studio.NO_WINDOW, timeout=600)
    a = np.frombuffer(out.stdout, dtype=np.float32).astype(np.float64)
    return a - a.mean() if a.size else a


def multicam(ids: list, uid: str, admin: bool, sound: bool = False) -> dict:
    """Angles of one scene lined up by their sound: for each, how many seconds after the first angle it started
    (cross-correlation of the sound, 8 kHz, first 10 minutes), and how sure that is (0..1). With `sound`, sound files from a separate microphone count too."""
    import numpy as np
    mine = {k: v for k, v in studio.media().items() if admin or v.get("owner") == uid}
    ids = [str(x) for x in ids][:25]
    if len(ids) < 2 or len(set(ids)) != len(ids):
        raise studio.Problem("Choose two to 25 different video clips.")
    for i in ids:
        it = mine.get(i)
        if not it or it["kind"] not in (("video", "audio") if sound else ("video",)):
            raise studio.Problem("Choose videos or sounds to line up." if sound else "Every angle must be one of your video clips.")
        if not it.get("has_audio"):
            raise studio.Problem(f"“{it.get('name', 'A clip')}” has no sound, so it can't be lined up by sound.")
    sr, secs = 8000, 600
    base = _pcm(mine[ids[0]]["path"], sr, secs)
    out = [{"media": ids[0], "off": 0.0, "sure": 1.0}]
    for i in ids[1:]:
        b = _pcm(mine[i]["path"], sr, secs)
        if base.size < sr or b.size < sr:
            raise studio.Problem("A clip is too short to line up (less than one second of sound).")
        n = 1 << int(math.ceil(math.log2(base.size + b.size)))
        c = np.fft.irfft(np.fft.rfft(base, n) * np.conj(np.fft.rfft(b, n)), n)
        k = int(np.argmax(c))
        lag = k if k < n - b.size else k - n  # base[t] ~ b[t - lag]: the angle started lag samples after the first
        norm = float(np.sqrt((base ** 2).sum() * (b ** 2).sum())) or 1.0
        out.append({"media": i, "off": round(lag / sr, 3), "sure": round(max(0.0, min(1.0, float(c[k]) / norm)), 3)})
    return {"angles": out}


def _seq(v) -> dict:
    """A clip made from another project (a nested sequence): which project, its name then, and when it was made."""
    if not isinstance(v, dict) or not re.fullmatch(r"[0-9a-f]{6,16}", str(v.get("id", ""))):
        return {}
    return {"seq": {"id": str(v["id"]), "name": str(v.get("name") or "")[:40], "at": round(studio._num(v.get("at"), 0, 1e11, 0), 3)}}


def nest(pid: str, src: str, uid: str, admin: bool) -> dict:
    """Another project (a sequence) rendered with everything in it - clips, text, overlays, sound - into one video,
    to be used as a clip in this project. The clip keeps which project it came from, so it can be made again after
    that project changes."""
    if str(src) == str(pid):
        raise studio.Problem("A project can't be put inside itself.")
    studio.get(pid, uid, admin)  # this project must be yours too
    pr = studio.get(str(src), uid, admin)
    if not pr.get("clips") and not pr.get("texts"):
        raise studio.Problem("That project is empty.")
    tag = secrets.token_hex(4)
    folder = studio.RENDERS / f"nest-{tag}"
    shutil.rmtree(folder, ignore_errors=True)
    studio.composition(pr, folder)
    studio.DERIVED.mkdir(parents=True, exist_ok=True)
    safe = re.sub(r'[<>:"/\\|?*]+', "", pr["name"]).strip()[:30] or "project"
    out = studio.DERIVED / f"{safe} sequence {tag}.mp4"
    try:
        r = subprocess.run(studio.engine_cmd("render", folder, "-o", out, "--fps", pr.get("fps") or 30), capture_output=True, text=True, encoding="utf-8", errors="ignore", env=studio.engine_env(), creationflags=studio.NO_WINDOW, timeout=7200)
    finally:
        shutil.rmtree(folder, ignore_errors=True)
    if r.returncode != 0 or not out.is_file():
        raise studio.Problem("That project could not be made into a clip.")
    m = studio.add_media(out, uid)
    return {"media": {k: v for k, v in m.items() if k != "path"},
            "seq": {"id": pr["id"], "name": pr["name"][:40], "at": round(float(pr.get("updated") or time.time()), 3)}}

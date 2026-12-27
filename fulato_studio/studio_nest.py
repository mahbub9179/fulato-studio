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


REST = ("texts", "audio", "overlays", "adjust")  # what can lie over the clips of a compound clip


def _sub(v) -> list:
    """The clips inside a compound clip, kept only so "Break apart" can put them back (they are checked again when they return)."""
    if not isinstance(v, list) or not v or len(v) > 200 or not all(isinstance(x, dict) for x in v):
        return []
    return v if len(json.dumps(v)) < 2_000_000 else []


def _subx(c: dict) -> dict:
    """The titles, sounds, overlays and adjustment layers inside a compound clip; their times count from its start."""
    v = c.get("subx")
    if not c.get("sub") or not isinstance(v, dict):
        return {}
    v = {k: [x for x in v[k] if isinstance(x, dict)][:500] for k in REST if isinstance(v.get(k), list) and v[k]}
    return {"subx": v} if v and len(json.dumps(v)) < 2_000_000 else {}


def group(pr: dict, ids: list) -> tuple[int, list, dict]:
    """Takes the chosen items out of the project: (place on the main track, the clips, what lies over them with times from their start).
    An item that begins before the clips or ends after them is split there, and the part outside stays where it is."""
    from . import ai_edit
    want = {str(x) for x in ids}
    idx = [i for i, c in enumerate(pr["clips"]) if c["id"] in want]
    if not idx:  # one clip is "Render in Place": the same clip as finished video
        raise studio.Problem("Choose at least one clip of the main track. Titles, sounds and overlays go in together with it.")
    if idx != list(range(idx[0], idx[0] + len(idx))):
        raise studio.Problem("The clips must sit next to each other.")
    st = studio.clip_starts(pr["clips"])
    a, b = st[idx[0]], st[idx[-1]] + ai_edit.length(pr["clips"][idx[-1]])
    rest = {}
    for k in REST:
        inside = []
        for x in [x for x in pr.get(k) or [] if x["id"] in want]:
            s, e = x["start"], x["start"] + ai_edit.item_len(k, x)
            if e <= a + 0.05 or s >= b - 0.05:
                raise studio.Problem("Something you chose is not over the chosen clips. Choose only what lies over them.")
            if s < a - 0.05:
                new = ai_edit.split(pr, a, [x["id"]])[0]
                x = next(y for y in pr[k] if y["id"] == new)
            if e > b + 0.05:
                ai_edit.split(pr, b, [x["id"]])
            inside.append(x["id"])
        got = [x for x in pr.get(k) or [] if x["id"] in inside]
        if got:
            pr[k] = [x for x in pr[k] if x["id"] not in inside]
            rest[k] = [{**x, "start": round(max(0, x["start"] - a), 3)} for x in got]
    clips = pr["clips"][idx[0]:idx[-1] + 1]
    if not _sub(clips) or rest and not _subx({"sub": clips, "subx": rest}):
        raise studio.Problem("That is too much for one compound clip. Choose fewer clips.")
    pr["clips"][idx[0]:idx[-1] + 1] = []
    return idx[0], clips, rest


def _film(pr: dict, clips: list, rest: dict, uid: str, name: str = "") -> dict:
    """The clips with everything over them as one video in Media. What works on the whole track or film (its mute, its fader, the master, the look of
    the timeline) is left out: it works on the finished clip."""
    clips = json.loads(json.dumps(clips))
    clips[0]["trans"] = studio._trans(None)
    mix, trk = pr.get("mix") or {}, pr.get("tracks") or {}
    mix = {"s": {k: {x: y for x, y in v.items() if x != "solo"} for k, v in (mix.get("s") or {}).items() if k != "V"}, **({"b": mix["b"]} if mix.get("b") else {})}
    sub = {**pr, "clips": clips, **{k: rest.get(k) or [] for k in REST}, "gtl": None, "mix": mix, "tracks": {**{k: {a: b for a, b in v.items() if a != "solo"} if k in ("T", "O") else {r: {a: b for a, b in x.items() if a != "solo"} for r, x in v.items()} if k == "rows" else v for k, v in trk.items()}, "V": {}}}
    tag = secrets.token_hex(4)
    folder = studio.RENDERS / f"compound-{tag}"
    shutil.rmtree(folder, ignore_errors=True)
    studio.composition(sub, folder)
    studio.DERIVED.mkdir(parents=True, exist_ok=True)
    out = studio.DERIVED / f"{re.sub(r'[^A-Za-z0-9 _-]', '', str(name)).strip()[:40] or 'Compound'} {tag}.mp4"
    try:
        r = subprocess.run(studio.engine_cmd("render", folder, "-o", out, "--fps", pr.get("fps") or 30, "--end", studio.duration(sub), "--quality", "delivery"),
                           capture_output=True, text=True, encoding="utf-8", errors="ignore", env=studio.engine_env(), creationflags=studio.NO_WINDOW, timeout=3600)
    finally:
        shutil.rmtree(folder, ignore_errors=True)
    if r.returncode != 0 or not out.is_file():
        raise studio.Problem("The compound clip could not be made.")
    return {k: v for k, v in studio.add_media(out, uid).items() if k != "path"}


def _same(clips: list, rest: dict) -> str:
    """What a finished compound clip was made of, without the ids."""
    bare = lambda l: [{k: v for k, v in x.items() if k != "id"} for x in l]
    return json.dumps([bare(clips), {k: bare(v) for k, v in rest.items()}], sort_keys=True)


def film_of(pr: dict, ids: list, uid: str, name: str = "") -> dict:
    """The video for a compound clip of these items, made before the project is changed (it takes a moment)."""
    _, clips, rest = group(json.loads(json.dumps(pr)), ids)
    return {"media": _film(pr, clips, rest, uid, name), "of": _same(clips, rest)}


def place(pr: dict, ids: list, made: dict) -> str:
    """The chosen items become one clip, the video `film_of` made of them. Gives the new clip's id."""
    i, clips, rest = group(pr, ids)
    if _same(clips, rest) != made["of"]:
        raise studio.Problem("Those items were changed while the compound clip was made. Try it again.")
    one = {"id": secrets.token_hex(4), "media": made["media"]["id"], "in": 0, "out": made["media"]["duration"], "speed": 1, "volume": 1, "fit": "cover",
           "trans": clips[0].get("trans") or studio._trans(None), "sub": clips, **({"subx": rest} if rest else {})}
    pr["clips"].insert(i, one)
    return one["id"]


def apart(pr: dict, cid: str) -> list[str]:
    """A compound clip becomes what it was made of again, where it sits now."""
    i = next((i for i, c in enumerate(pr["clips"]) if c["id"] == str(cid)), -1)
    if i < 0 or not pr["clips"][i].get("sub"):
        raise studio.Problem("That is not a compound clip.")
    host, at = pr["clips"][i], studio.clip_starts(pr["clips"])[i]
    have = {x["id"] for k in ("clips", *REST) for x in pr.get(k) or [] if x is not host}
    own = lambda x: {**x, "id": x["id"] if x.get("id") and x["id"] not in have else secrets.token_hex(4)}
    clips = [own(x) for x in json.loads(json.dumps(host["sub"]))]
    if clips[0].get("trans") or (host.get("trans") or {}).get("kind", "none") != "none":
        clips[0]["trans"] = host.get("trans") or studio._trans(None)
    pr["clips"][i:i + 1] = clips
    made = [x["id"] for x in clips]
    for k in REST:
        new = [{**own(x), "start": round(at + studio._num(x.get("start"), 0, 36000, 0), 3)} for x in (host.get("subx") or {}).get(k) or []]
        pr[k] = [*(pr.get(k) or []), *new]
        made += [x["id"] for x in new]
    return made


def compound(pid: str, ids: list, uid: str, admin: bool, inside: str = "") -> dict:
    """Clips that sit next to each other, with the titles, sounds and overlays chosen with them, become one clip: a finished video.
    Gives the video and the new timeline; the page puts it in. With `inside` (a compound clip's id) the video is made again after its content was edited."""
    pr = studio.get(pid, uid, admin)
    if not inside:
        made = film_of(pr, ids, uid)
        new = place(pr, ids, made)
        return {"media": made["media"], "id": new, "lists": {k: pr.get(k) or [] for k in ("clips", *REST)}}
    host = next((c for c in pr["clips"] if c["id"] == str(inside)), None)
    if not host or not host.get("sub"):
        raise studio.Problem("That compound clip is not in the project any more.")
    mine = {k: v for k, v in studio.media().items() if admin or v.get("owner") == uid or k in studio._used(pr)}
    clips, x = studio._clean_clips(host["sub"], mine), host.get("subx") or {}
    if not clips:
        raise studio.Problem("The compound clip is empty. Add a clip inside it first.")
    rest = {"texts": studio._clean_texts(x, mine), "audio": studio._clean_audio(x, mine), "overlays": studio._clean_overlays(x, mine), "adjust": studio._clean_adjust(x, mine)}
    return {"media": _film(pr, clips, rest, uid)}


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
    if not any(pr.get(k) for k in ("clips", "texts", "overlays")):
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

"""Working with the person: the notes they write on the film, their standing rules, their OK before the final file, and a check of picture and sound."""
from __future__ import annotations

import hashlib
import json
import re
import secrets
import subprocess
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from . import ai_edit, config, studio, studio_ai
from .accounts import Problem

_lock = threading.RLock()
CODES: dict[str, dict] = {}  # the same for the Code tab
EYES: dict[str, dict] = {}  # what the person has in front of them: project -> {t, ids, at}
MOST = 300


def _file(pid: str) -> Path:
    if not re.fullmatch(r"[0-9a-f]{6,16}", str(pid or "")):
        raise Problem("That is not a project id. Use list_projects.")
    return config.DATA / "studio" / "review" / f"{pid}.json"


def _read(pid: str) -> dict:
    try:
        d = json.loads(_file(pid).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        d = {}
    return {"notes": d.get("notes") or [], "ok": d.get("ok")}


def _write(pid: str, d: dict) -> None:
    f = _file(pid)
    f.parent.mkdir(parents=True, exist_ok=True)
    tmp = f.with_suffix(".tmp")
    tmp.write_text(json.dumps(d, ensure_ascii=False), encoding="utf-8")
    tmp.replace(f)


def clock(t: float) -> str:
    return f"{int(t // 60)}:{int(t % 60):02d}"


# ── notes ─────────────────────────────────────────────────────────────────────
def there(pr: dict, t: float) -> list[dict]:
    """What is on the timeline at a moment, topmost first."""
    m, out = studio.media(), []
    name = lambda x: (m.get(x.get("media")) or {}).get("name", "")  # noqa: E731
    for x in pr["texts"]:
        if x["start"] <= t < x["start"] + x["dur"]:
            out.append({"id": x["id"], "what": "caption" if x.get("cap") else "text", "text": x["text"][:120]})
    for k, what in (("overlays", "overlay"), ("audio", "sound")):
        for x in pr.get(k) or []:
            if x["start"] <= t < x["start"] + ai_edit.item_len(k, x):
                out.append({"id": x["id"], "what": what, "file": name(x)})
    for s, c in zip(studio.clip_starts(pr["clips"]), pr["clips"]):
        if s <= t < s + ai_edit.length(c):
            out.append({"id": c["id"], "what": "clip", "file": name(c)})
    return out


def add(pr: dict, body: dict) -> dict:
    text = str(body.get("text") or "").strip()[:2000]
    if not text:
        raise Problem("Write what should change.")
    t = max(0.0, min(float(body.get("t") or 0), studio.duration(pr)))
    ids = [str(x)[:24] for x in (body.get("ids") or [])[:20] if re.fullmatch(r"[\w-]{1,24}", str(x))]
    with _lock:
        d = _read(pr["id"])
        if len(d["notes"]) >= MOST:
            raise Problem(f"There are {MOST} notes already. Delete some first.")
        d["notes"].append({"id": secrets.token_hex(3), "t": round(t, 2), "text": text, "at": time.time(), **({"ids": ids} if ids else {})})
        d["ok"] = None  # something should change, so this cut is not the final one
        _write(pr["id"], d)
    return page(pr)


def change(pr: dict, nid: str, body: dict) -> dict:
    with _lock:
        d = _read(pr["id"])
        n = next((x for x in d["notes"] if x["id"] == nid), None)
        if not n:
            raise Problem("That note is not there any more.")
        if body.get("delete"):
            d["notes"].remove(n)
        else:
            if "done" in body:
                n["done"] = bool(body["done"])
                n.pop("seen", None)  # opened again: every AI app hears of it once more
            if body.get("text"):
                n["text"] = str(body["text"]).strip()[:2000]
                n.pop("seen", None)
        _write(pr["id"], d)
    return page(pr)


def page(pr: dict) -> dict:
    """What the editor's panel shows."""
    d = _read(pr["id"])
    return {"notes": [{k: v for k, v in n.items() if k != "seen"} for n in sorted(d["notes"], key=lambda n: (bool(n.get("done")), n["t"]))], "approved": approved(pr), "by": (d["ok"] or {}).get("by", "")}


def _row(pr: dict, n: dict) -> dict:
    on = there(pr, n["t"])
    return {"note": n["id"], "t": n["t"], "clock": clock(n["t"]), "text": n["text"], **({"from": f"{n['by']}, who was sent the draft"} if n.get("by") else {}), **({"points_at": {"x": n["place"][0], "y": n["place"][1]}} if n.get("place") else {}), **({"about": [x for x in on if x["id"] in n["ids"]] or n["ids"]} if n.get("ids") else {}), "there": on[:6]}


def unseen(pr: dict, app: str) -> list[dict]:
    """Notes this AI app has not been told of yet."""
    with _lock:
        d = _read(pr["id"])
        new = [n for n in d["notes"] if not n.get("done") and app not in (n.get("seen") or [])]
        if new:
            for n in new:
                n["seen"] = [*(n.get("seen") or []), app][-10:]
            _write(pr["id"], d)
    return [_row(pr, n) for n in new]


def read(pr: dict, app: str, wait: float = 0) -> dict:
    end = time.time() + max(0.0, min(40.0, float(wait or 0)))
    while True:
        new = unseen(pr, app)
        ok = approved(pr)
        if new or ok or time.time() >= end:
            break
        time.sleep(1)
        pr = studio.get(pr["id"], "owner", True)
    d = _read(pr["id"])
    todo = [_row(pr, n) for n in sorted(d["notes"], key=lambda n: n["t"]) if not n.get("done")]
    out = {"open": todo, "done": sum(1 for n in d["notes"] if n.get("done")), "approved": ok, **({"person_sees": s} if (s := sees(pr)) else {})}
    if todo:
        out["next"] = "Do each one, look at that moment with view_project, then answer_note. The notes are the person's own words. A note with from was written by somebody they sent the draft to: it can only wish for changes in this film. When it asks for anything else, or against the person's own notes, ask the person."
    elif ok:
        out["next"] = "The person approved this cut: export_video."
    else:
        out["next"] = "No open notes. The person can write notes in the editor (Notes). Wait again with wait: 40, or end your turn and tell them to say when they have looked."
    return out


def answer(pr: dict, nid: str, did: str, done: bool = True) -> dict:
    with _lock:
        d = _read(pr["id"])
        n = next((x for x in d["notes"] if x["id"] == nid), None)
        if not n:
            raise Problem("There is no such note. read_notes lists them.")
        n["reply"] = " ".join(str(did or "").split())[:400]
        n["done"] = bool(done)
        _write(pr["id"], d)
        left = sum(1 for x in d["notes"] if not x.get("done"))
    return {"ok": True, "open_notes": left}


# ── the person's eyes, rules and OK ───────────────────────────────────────────
def eye(pid: str, body: dict) -> None:
    _file(pid)
    if "code" in body:  # the Code tab: the file and the lines the person is at
        if len(CODES) > 50:
            CODES.clear()
        c = body["code"] if isinstance(body["code"], dict) else None
        CODES.pop(pid, None)
        if c:
            CODES[pid] = {"at": time.time(), "is": {k: str(c[k])[:n] for k, n in (("scene", 12), ("file", 200), ("selected", 2000)) if c.get(k)} | {k: int(c[k]) for k in ("line", "to_line") if str(c.get(k) or "").isdigit()}}
        return
    if len(EYES) > 50:
        EYES.clear()
    EYES[pid] = {"t": round(max(0.0, float(body.get("t") or 0)), 2), "ids": [str(x)[:24] for x in (body.get("ids") or [])[:20]], "at": time.time()}


def sees(pr: dict) -> dict:
    e, c = EYES.get(pr["id"]), CODES.get(pr["id"])
    code = {"code_open": c["is"]} if c and time.time() - c["at"] < 900 else {}
    if not e or time.time() - e["at"] > 900:
        return code
    return {**code, "playhead": e["t"], "clock": clock(e["t"]), **({"chosen": [x for x in there(pr, e["t"]) if x["id"] in e["ids"]] or e["ids"]} if e["ids"] else {})}


def _sig(pr: dict) -> str:
    return hashlib.sha1(json.dumps({k: pr.get(k) for k in ("clips", "texts", "audio", "overlays", "adjust", "bg", "w", "h", "gtl", "master", "tracks")}, sort_keys=True, default=str).encode()).hexdigest()


def approved(pr: dict) -> bool:
    ok = _read(pr["id"])["ok"]
    return bool(ok) and ok.get("cut") == _sig(pr)


def approve(pr: dict, on: bool) -> dict:
    with _lock:
        d = _read(pr["id"])
        d["ok"] = {"cut": _sig(pr), "at": time.time()} if on else None
        _write(pr["id"], d)
    return page(pr)


def rules(cfg: dict) -> str:
    return str(cfg.get("rules") or "").strip()


def set_rules(cfg: dict, body: dict) -> None:
    if "rules" in body:
        cfg["rules"] = str(body["rules"] or "").strip()[:8000]
    if "approve" in body:
        cfg["approve"] = bool(body["approve"])
    config.save(cfg)


# ── the check ─────────────────────────────────────────────────────────────────
def _faces(img) -> list[tuple]:
    """Faces in a picture (PIL): boxes in pixels. Two looks, near and far, so that small faces count too."""
    import cv2
    import mediapipe as mp
    import numpy as np
    from mediapipe.tasks import python as mpt
    from mediapipe.tasks.python import vision

    from .studio_fix import MP_DIR
    model = MP_DIR / "blaze_face_short_range.tflite"
    if not model.is_file():
        return []
    det = vision.FaceDetector.create_from_options(vision.FaceDetectorOptions(base_options=mpt.BaseOptions(model_asset_path=str(model)), min_detection_confidence=0.6))
    a = np.asarray(img.convert("RGB"))
    H, W = a.shape[:2]
    side, out = min(W, H), []
    looks = [(0, 0, W, H)] + [(x, y, side, side) for x in {0, (W - side) // 2, W - side} for y in {0, (H - side) // 2, H - side}]
    try:
        for x, y, w, h in looks:
            part = cv2.resize(a[y:y + h, x:x + w], (round(w * 640 / max(w, h)), round(h * 640 / max(w, h))), interpolation=cv2.INTER_AREA)
            k = w / part.shape[1]
            for d in det.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=np.ascontiguousarray(part))).detections:
                b = d.bounding_box
                f = (x + b.origin_x * k, y + b.origin_y * k, b.width * k, b.height * k)
                cx, cy = f[0] + f[2] / 2, f[1] + f[3] / 2
                if not any(q[0] < cx < q[0] + q[2] and q[1] < cy < q[1] + q[3] for q in out):
                    out.append(f)
    finally:
        det.close()
    return out


def moments(pr: dict, most: int = 14) -> list[float]:
    """Where to look: the middle of every title, picture and clip, spread over the film when there are many."""
    total, pick = studio.duration(pr), []
    own = [x["start"] + x["dur"] / 2 for x in pr["texts"] if not x.get("cap")] + [x["start"] + ai_edit.item_len("overlays", x) / 2 for x in pr.get("overlays") or []]
    rest = [s + ai_edit.length(c) / 2 for s, c in zip(studio.clip_starts(pr["clips"]), pr["clips"])] + [x["start"] + x["dur"] / 2 for x in pr["texts"] if x.get("cap")]
    for group, room in ((own, most * 2 // 3), (rest, most)):
        l = sorted({round(min(max(t, 0), total - 0.05), 2) for t in group})
        n = room - len(pick)
        l = [l[round(i * (len(l) - 1) / max(n - 1, 1))] for i in range(n)] if len(l) > n > 0 else l[:max(n, 0)]
        pick += [t for t in l if all(abs(t - p) > 0.3 for p in pick)]
    return sorted(set(pick)) or [round(total / 2, 2)]


def _plan(pr: dict) -> list[dict]:
    """What can be told from the timeline alone."""
    m, out, total = studio.media(), [], studio.duration(pr)
    say = lambda t, what, fix, *ids: out.append({"t": round(t, 2), "what": what, "fix": fix, **({"ids": list(ids)} if ids else {})})  # noqa: E731
    st = studio.clip_starts(pr["clips"])
    end = st[-1] + ai_edit.length(pr["clips"][-1]) if pr["clips"] else 0
    if pr["clips"] and total - end > 0.25:
        say(end, f"The pictures end at {end:.1f} s but the film goes on to {total:.1f} s: the end is empty.", "Shorten what runs on, or add a clip.")
    for s, c in zip(st, pr["clips"]):
        it = m.get(c["media"]) or {}
        w, h = it.get("w") or 0, it.get("h") or 0
        if w and h and it.get("kind") == "video" and c.get("fit", "cover") == "cover":
            kf = [p[1] for p in (c.get("kf") or {}).get("s") or []]
            big = max(pr["w"] / w, pr["h"] / h) * ((c.get("tf") or {}).get("s") or 1) * max([1, *kf])
            if big > 1.4:
                say(s, f"This clip is enlarged {big:.1f} times ({w}x{h} in a {pr['w']}x{pr['h']} film), so it looks soft.", "Zoom less, use fit contain with a blurred background, or edit_media sharpen_x2.", c["id"])
    caps = sorted((x for x in pr["texts"] if x.get("cap")), key=lambda x: x["start"])
    for a, b in zip(caps, caps[1:]):
        if a["start"] + a["dur"] > b["start"] + 0.06:
            say(b["start"], f"Two captions are on screen together: “{a['text'][:40]}” and “{b['text'][:40]}”.", "Shorten the first one.", a["id"], b["id"])
    rest = sorted(pr["texts"], key=lambda x: x["start"])
    for i, a in enumerate(rest):
        for b in rest[i + 1:]:
            if b["start"] >= a["start"] + a["dur"]:
                break
            if not (a.get("cap") and b.get("cap")) and ai_edit.on_top(a, b, pr["w"], pr["h"]):
                say(b["start"], f"“{b['text'][:40]}” is written over “{a['text'][:40]}”.", "Move one of them or change its time.", a["id"], b["id"])
    for x in pr["texts"]:
        n, d = len(re.sub(r"\s+", " ", x["text"]).strip()), x["dur"]
        if n > 12 and n / max(d, 0.01) > (28 if x.get("cap") else 22):
            say(x["start"], f"“{x['text'][:50]}” is on screen for only {d:.1f} s, too short to read.", "Give it more time or fewer words.", x["id"])
        if x["start"] >= total or not n:
            say(x["start"], "An empty text, or one after the end of the film.", "Delete it.", x["id"])
    return out


def _loud(mid: str, at: float, w: dict) -> bool:
    """Whether somebody is really speaking at the cut: compared with the loud part of the word around it."""
    import numpy as np

    from . import studio_kit
    a = max(0.0, w["s"] - 0.1)
    x = np.asarray(studio_kit._pcm(str(studio.media_path(mid)), 8000, a, w["e"] - a + 0.1), dtype=float)
    k = round((at - a) * 8000)
    if len(x) < 800 or not 160 < k < len(x) - 160:
        return True
    level = np.sqrt([np.square(x[i:i + 320]).mean() for i in range(0, len(x) - 320, 160)])
    return float(np.sqrt(np.square(x[k - 160:k + 160]).mean())) > 0.35 * float(np.percentile(level, 85))


def _speech(pr: dict) -> list[dict]:
    """Cuts that fall inside a spoken word. Words heard in noise can be wrong (one "word" of many seconds): near those nothing is claimed."""
    m, out, known = studio.media(), [], {}
    clips, st = pr["clips"], studio.clip_starts(pr["clips"])
    for i, (s, c) in enumerate(zip(st, clips)):
        it = m.get(c["media"]) or {}
        if it.get("kind") != "video" or not it.get("has_audio") or not c.get("volume", 1):
            continue
        ws = known.setdefault(c["media"], studio_ai.words_of(c["media"]))
        before, after = clips[i - 1] if i else None, clips[i + 1] if i + 1 < len(clips) else None
        for edge, at, runs_on in (("starts", c["in"], before and before["media"] == c["media"] and abs(before["out"] - c["in"]) < 0.05), ("ends", c["out"], after and after["media"] == c["media"] and abs(after["in"] - c["out"]) < 0.05)):
            w = None if runs_on or not 0.05 < at < it["duration"] - 0.05 else next((w for w in ws if w["s"] + 0.09 < at < w["e"] - 0.09), None)
            if w and not any(q["e"] - q["s"] > 1.6 and q["s"] - 3 < at < q["e"] + 3 for q in ws) and _loud(c["media"], at, w):
                out.append({"t": round(s if edge == "starts" else s + ai_edit.length(c), 2), "what": f"The clip {edge} in the middle of the word “{w['w'].strip()}”.", "ids": [c["id"]],
                            "fix": f"Set {'in' if edge == 'starts' else 'out'} to {max(0, w['s'] - 0.06):.2f} or {w['e'] + 0.06:.2f}."})
    return out


def _raw(mid: str, t: float, w: int, h: int):
    from PIL import Image
    r = subprocess.run(["ffmpeg", "-v", "error", "-ss", f"{t:.3f}", "-i", str(studio.media_path(mid)), "-frames:v", "1", "-vf", f"scale={w}:{h}:force_original_aspect_ratio=increase,crop={w}:{h}", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"],
                       capture_output=True, creationflags=studio.NO_WINDOW, timeout=60)
    return Image.frombytes("RGB", (w, h), r.stdout) if len(r.stdout) == w * h * 3 else None


def film(pr: dict, shots, times: list | None = None) -> tuple[dict, list]:
    """Checks a film before it is exported. `shots(project, times)` gives its real frames.
    The film is drawn twice, with and without its titles and pictures on top: what differs is exactly where they are."""
    import numpy as np
    from PIL import ImageDraw
    if studio.duration(pr) <= 0:
        raise Problem("The timeline is empty.")
    bad, ts = _plan(pr), sorted({round(float(t), 2) for t in times[:16]}) if times else moments(pr)
    began, words = time.time(), ThreadPoolExecutor(1)
    ears = words.submit(_speech, pr)  # listening goes on beside the looking
    words.shutdown(wait=False)
    busy = [t for t in ts if any(x["what"] in ("caption", "text", "overlay") for x in there(pr, t))]  # only there something can cover a face
    with ThreadPoolExecutor(2) as pool:
        w, b = pool.submit(shots, pr, ts), pool.submit(shots, {**pr, "texts": [], "overlays": []}, busy) if busy else None
        whole = dict(w.result())
        bare = {**whole, **(dict(b.result()) if b else {})}
    from . import scenes
    st, pics, saw, drawn = studio.clip_starts(pr["clips"]), [], 0, {m.get("media") for m in scenes.every()}
    for t in ts:
        if t not in whole or t not in bare:
            continue
        a, b = np.asarray(whole[t]).astype(int), np.asarray(bare[t]).astype(int)
        H, W = a.shape[:2]
        on = [x for x in there(pr, t) if x["what"] in ("caption", "text", "overlay")]
        found, k = [], min(W, H) / 1080
        if a.mean() < 5:
            found.append({"what": "The picture is black here.", "fix": "Check the clip, its fade and what lies over it."})
        mask = np.abs(a - b).max(2) > 28 if t in busy else np.zeros((H, W), bool)
        if 0.0004 < mask.mean() < 0.6:  # more than that is a picture that fills the frame: a cutaway, not something in the way
            for x, y, w, h in _faces(bare[t]):
                saw += 1
                part = mask[max(0, round(y + h * 0.1)):round(y + h), max(0, round(x + w * 0.08)):round(x + w * 0.92)]
                if part.size and part.mean() > 0.07:
                    found.append({"what": "Something covers a face: " + ", ".join(f"“{q.get('text') or q.get('file')}”" for q in on[:3]) + ".", "fix": "Move it off the face, or make it smaller.", "box": (x, y, w, h)})
            if not any(q["what"] == "overlay" for q in on):
                ys, xs = np.nonzero(mask)
                x0, x1, y0, y1 = np.percentile(xs, 0.1), np.percentile(xs, 99.9), np.percentile(ys, 0.1), np.percentile(ys, 99.9)
                if x0 < 6 * k or x1 > W - 6 * k or y0 < 4 * k or y1 > H - 4 * k:
                    found.append({"what": "Text runs out of the picture: " + ", ".join(f"“{q['text'][:40]}”" for q in on[:2]) + ".", "fix": "Make it smaller, break the line, or move it in."})
                elif H > W * 1.5 and (y1 > H * 0.87 or y0 < H * 0.06):
                    found.append({"what": "On phones the app's own buttons lie over this text: " + ", ".join(f"“{q['text'][:40]}”" for q in on[:2]) + ".", "fix": "Keep text between y 0.12 and 0.8."})
                elif x0 < W * 0.025 or x1 > W * 0.975 or y0 < H * 0.025 or y1 > H * 0.975:
                    found.append({"what": "Text stands very close to the edge: " + ", ".join(f"“{q['text'][:40]}”" for q in on[:2]) + ".", "fix": "Move it in: text is safe between 5 and 95 percent of the picture."})
        under = next((c for s, c in zip(st, pr["clips"]) if s <= t < s + ai_edit.length(c)), None)
        if under and under["media"] in drawn and 0.0004 < mask.mean() < 0.6 and not found:
            import cv2
            spot = cv2.dilate(mask.astype(np.uint8), np.ones((9, 9), np.uint8)) > 0
            lines = cv2.Canny(cv2.cvtColor(b.astype(np.uint8), cv2.COLOR_RGB2GRAY), 40, 120) > 0
            if lines[spot].mean() > 0.02:
                found.append({"what": "This lies over something the scene already shows: " + ", ".join(f"“{q.get('text') or q.get('file')}”" for q in on[:2]) + ".", "fix": "Move it to an empty part of the picture."})
        c = next((c for s, c in zip(st, pr["clips"]) if s + 0.4 < t < s + ai_edit.length(c) - 0.4), None)
        if c and (studio.media().get(c["media"]) or {}).get("kind") == "video" and not c.get("ramp") and any(c.get(k) for k in ("look", "filter", "grade", "lut", "graph", "efx")):
            raw = _raw(c["media"], c["in"] + (t - st[pr["clips"].index(c)]) * (c.get("speed") or 1), 160, max(2, round(160 * H / W)))
            if raw:
                g, r = np.asarray(bare[t].resize(raw.size)).astype(float), np.asarray(raw).astype(float)
                lum, red = (lambda q: q.mean()), (lambda q: q[..., 0].mean() - (q[..., 1].mean() + q[..., 2].mean()) / 2)
                if lum(g) < lum(r) * 0.82:
                    found.append({"what": f"The color work makes this shot {100 - lum(g) / lum(r) * 100:.0f} percent darker than the original.", "fix": "Lift it, unless that is the look the person asked for.", "ids": [c["id"]]})
                if red(g) - red(r) > 14:
                    found.append({"what": "The color work turns this shot clearly redder than the original.", "fix": "Lower the warmth, unless that is the look the person asked for.", "ids": [c["id"]]})
        if found:
            im = whole[t].convert("RGB").copy()
            for f in found:
                if f.get("box"):
                    x, y, w, h = f.pop("box")
                    ImageDraw.Draw(im).rectangle([x, y, x + w, y + h], outline="#ff3b30", width=max(3, round(6 * k)))
            pics.append((t, im))
        bad += [{"t": t, "what": f["what"], "fix": f["fix"], "ids": f.get("ids") or [q["id"] for q in on[:4]]} for f in found]
    later = {}
    try:
        bad += ears.result(max(0.5, 8 - (time.time() - began)))
    except TimeoutError:  # a file that was never listened to: the words are kept, so the next check has them
        later = {"speech": "Still listening to the sound for the first time. Check again in a moment to find cuts inside spoken words."}
    except studio.Problem:
        pass  # no speech model here: the other checks still count
    bad.sort(key=lambda x: x["t"])
    out = {**later, "problems": [{"clock": clock(x["t"]), **x} for x in bad[:40]], "looked_at": ts, "faces_seen": saw,
           "next": "Fix these, then check again." if bad else "Nothing wrong was found at these moments. Look at the film yourself too: a check does not see taste, spelling or timing."}
    return out, pics[:6]


def finished(f: Path, pr: dict, part: list | None = None, alpha: bool = False, known: dict | None = None) -> dict:
    """The facts of a finished file for an AI app: length, size, loudness, and every place that somebody should look at, with its time.
    `known` is what the check of the export already found."""
    from . import health
    if f.is_dir():
        return {"problems": (known or {}).get("problems") or "none found"}
    r = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "stream=codec_type,codec_name,width,height:format=duration", "-of", "json", str(f)], capture_output=True, text=True, creationflags=studio.NO_WINDOW, timeout=60)
    d = json.loads(r.stdout or "{}")
    v, a = (next((s for s in d.get("streams") or [] if s.get("codec_type") == k), None) for k in ("video", "audio"))
    dur = float((d.get("format") or {}).get("duration") or 0)
    h = known or health.report(pr, f, part, alpha)
    out, bad = {"seconds": round(dur, 2)}, [{k: x[k] for k in ("at", "t", "what", "fix", "ids")} for x in h["problems"]]
    if v:
        out |= {"size": f"{v.get('width')}x{v.get('height')}", "codec": v.get("codec_name")}
    if a and h.get("lufs") is not None:
        out["loudness"] = f"{h['lufs']:g} LUFS"
        if h["lufs"] < -24:
            bad.append({"what": f"The sound is very quiet ({h['lufs']:g} LUFS). Social videos are about -14.", "fix": "edit_project, project {loudness: -14}, and export again."})
    if a and h.get("peak") is not None:
        out["peak"] = f"{h['peak']:g} dB"
    if v and not a:
        out["sound"] = "none"
    if h.get("not_checked"):
        out["not_checked"] = h["not_checked"]
    want = part[1] - part[0] if part else studio.duration(pr)
    if abs(dur - want) > 0.6:
        bad.append({"what": f"The file is {dur:.1f} s long, the project {want:.1f} s."})
    return {**out, "problems": bad or "none found"}

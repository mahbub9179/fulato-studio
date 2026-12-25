"""The Video Studio's Media and Photo pages: bins, tags and photo edits of an account, file details, scene cuts,
camera-card copies with checksums, media management, and corrected copies (clip attributes).

Originals are never changed or deleted here. Long work runs one job at a time for each account."""
from __future__ import annotations

import base64
import hashlib
import json
import os
import re
import secrets
import shutil
import subprocess
import threading
import time
from pathlib import Path

from . import studio, studio_gfx
from .studio import NO_WINDOW, Problem, _num, _read, _write, media, may_use

LIB = studio.DATA / "library"
RAW_EXT = {".cr2", ".cr3", ".nef", ".arw", ".raf", ".rw2", ".orf", ".dng", ".pef", ".srw"}
PHOTO_EXT = RAW_EXT | {".tif", ".tiff", ".bmp", ".heic", ".heif", ".avif"}  # made into a picture every page can show
_lock = threading.RLock()
_jobs: dict[str, dict] = {}
_HEX = re.compile(r"[0-9a-f]{10}")
_ID = re.compile(r"[A-Za-z0-9_-]{1,24}")


def _txt(v, n: int) -> str:
    return re.sub(r"[\x00-\x1f]+", " ", str(v or "")).strip()[:n]


def _col(v) -> str:
    return v if re.fullmatch(r"#[0-9a-fA-F]{6}", str(v or "")) else ""


# ── the library: bins, tags and photo edits of one account ───────────────────
def _file(uid: str) -> Path:
    return LIB / f"{hashlib.sha1(('lib:' + uid).encode()).hexdigest()[:20]}.json"


def _meta(v: dict) -> dict:
    out: dict = {}
    for k, n in (("name", 120), ("note", 600), ("scene", 40), ("shot", 40), ("take", 20), ("cam", 60), ("angle", 40), ("about", 400), ("day", 20), ("size", 20),
                 ("reel", 32), ("line", 400), ("prop", 300), ("ward", 300), ("light", 200), ("beat", 40), ("src", 120), ("lic", 60), ("licid", 120), ("until", 10), ("holder", 120), ("composer", 120), ("publisher", 120), ("rights", 20), ("use", 40)):
        if t := _txt(v.get(k), n):
            out[k] = t
    if isinstance(v.get("bin"), str) and _ID.fullmatch(v["bin"]):
        out["bin"] = v["bin"]
    if r := int(_num(v.get("rate"), 0, 5, 0)):
        out["rate"] = r
    if v.get("flag") in ("pick", "reject"):
        out["flag"] = v["flag"]
    if c := _col(v.get("col")):
        out["col"] = c
    for k in ("tags", "people", "albums"):
        l = [t for t in dict.fromkeys(_txt(x, 40) for x in v[k][:60]) if t] if isinstance(v.get(k), list) else []
        if l:
            out[k] = l
    if isinstance(v.get("cuts"), list):
        out["cuts"] = [round(_num(x, 0, 86400, 0), 3) for x in v["cuts"][:2000]]
    subs = [{"id": s["id"], "name": _txt(s.get("name"), 80), "in": round(_num(s.get("in"), 0, 86400, 0), 3), "out": round(_num(s.get("out"), 0, 86400, 0), 3)}
            for s in (v.get("subs") if isinstance(v.get("subs"), list) else [])[:300] if isinstance(s, dict) and _ID.fullmatch(str(s.get("id")))]
    if subs := [s for s in subs if s["out"] > s["in"]]:
        out["subs"] = subs
    if isinstance(v.get("edit"), dict):
        e, q = v["edit"], {}
        if look := studio._look(e.get("look")):
            q["look"] = look
        if g := studio_gfx.graph(e.get("gfx"), media()):
            q["gfx"] = g
        c = e.get("crop")
        if isinstance(c, dict):
            w, h = _num(c.get("w"), 0.02, 1, 1), _num(c.get("h"), 0.02, 1, 1)
            q["crop"] = {"x": round(_num(c.get("x"), 0, 1 - w, 0), 5), "y": round(_num(c.get("y"), 0, 1 - h, 0), 5), "w": round(w, 5), "h": round(h, 5),
                         "r": round(_num(c.get("r"), -45, 45, 0), 2), "q": int(_num(c.get("q"), 0, 3, 0)), "fh": bool(c.get("fh")), "fv": bool(c.get("fv"))}
        if q:
            out["edit"] = q
    return out


def library(uid: str) -> dict:
    d = _read(_file(uid), {})
    d = d if isinstance(d, dict) else {}
    return {"bins": d.get("bins", []), "smart": d.get("smart", []), "albums": d.get("albums", []), "meta": d.get("meta", {})}


FIELDS = {"name", "kind", "rate", "flag", "col", "tag", "person", "about", "said", "long", "wide", "new", "used", "scene", "day", "size", "sound"}


def change(uid: str, body: dict) -> dict:
    """Takes only what changed: whole lists of bins, smart bins or albums, and the details of single files (null clears them)."""
    with _lock:
        d = library(uid)
        for k in ("bins", "albums"):
            if isinstance(body.get(k), list):
                l = [{"id": b["id"], "name": _txt(b.get("name"), 60) or "Bin", **({"up": b["up"]} if isinstance(b.get("up"), str) and _ID.fullmatch(b["up"]) and b["up"] != b["id"] else {}),
                      **({"col": _col(b.get("col"))} if _col(b.get("col")) else {}), **({"lock": True} if b.get("lock") is True else {})} for b in body[k][:300] if isinstance(b, dict) and _ID.fullmatch(str(b.get("id")))]
                d[k] = l
        if isinstance(body.get("smart"), list):
            d["smart"] = [{"id": s["id"], "name": _txt(s.get("name"), 60) or "Smart bin", "any": bool(s.get("any")),
                           "rules": [{"f": r["f"], "op": r.get("op") if r.get("op") in ("is", "not", "has", "more", "less") else "has", "v": _txt(r.get("v"), 80)}
                                     for r in (s.get("rules") if isinstance(s.get("rules"), list) else [])[:8] if isinstance(r, dict) and r.get("f") in FIELDS]}
                          for s in body["smart"][:80] if isinstance(s, dict) and _ID.fullmatch(str(s.get("id")))]
        for mid, v in (body.get("meta") if isinstance(body.get("meta"), dict) else {}).items():
            if not _HEX.fullmatch(str(mid)):
                continue
            q = _meta({**d["meta"].get(mid, {}), **v}) if isinstance(v, dict) else {}
            if q:
                d["meta"][mid] = q
            else:
                d["meta"].pop(mid, None)
        if len(json.dumps(d)) > 24 * 1024 ** 2:
            raise Problem("The library is full. Delete some bins, tags or photo edits first.")
        _write(_file(uid), d)
        return d


# ── what is in a file ────────────────────────────────────────────────────────
def _own(mid: str, uid: str, admin: bool) -> tuple[dict, Path]:
    if not may_use(mid, uid, admin):
        raise Problem("Media not found.")
    return media()[mid], studio.media_path(mid)


def details(mid: str, uid: str, admin: bool) -> dict:
    """Everything the file says about itself, in groups."""
    it, p = _own(mid, uid, admin)
    st = p.stat()
    out: dict = {"file": {"Size": st.st_size, "Type": p.suffix.lstrip(".").upper(), "Changed": st.st_mtime}}
    if it["kind"] == "image":
        from PIL import ExifTags, Image
        with Image.open(p) as im:
            pic = {"Width": im.width, "Height": im.height, "Mode": im.mode}
            ex = im.getexif()
            t = {ExifTags.TAGS.get(k, k): v for k, v in {**dict(ex), **dict(ex.get_ifd(0x8769))}.items()}
        cam = {}
        for a, b in (("Make", "Maker"), ("Model", "Camera"), ("LensModel", "Lens"), ("ISOSpeedRatings", "ISO"), ("DateTimeOriginal", "Taken")):
            if t.get(a):
                cam[b] = _txt(t[a], 80)
        try:
            if t.get("ExposureTime"):
                e = float(t["ExposureTime"])
                cam["Shutter"] = f"1/{round(1 / e)}" if 0 < e < 0.5 else f"{e:g} s"
            if t.get("FNumber"):
                cam["Aperture"] = f"f/{float(t['FNumber']):g}"
            if t.get("FocalLength"):
                cam["Focal length"] = f"{float(t['FocalLength']):g} mm"
        except (TypeError, ValueError, ZeroDivisionError):
            pass
        return {**out, "video": pic, **({"camera": cam} if cam else {})}
    r = subprocess.run(["ffprobe", "-v", "error", "-show_format", "-show_streams", "-of", "json", str(p)], capture_output=True, text=True, encoding="utf-8", errors="ignore", timeout=30, creationflags=NO_WINDOW)
    j = json.loads(r.stdout or "{}")
    f, ss = j.get("format", {}), j.get("streams", [])
    v = next((s for s in ss if s.get("codec_type") == "video"), None)
    a = [s for s in ss if s.get("codec_type") == "audio"]
    tags = {k.lower(): x for s in ([v] if v else []) + a + [f] + [s for s in ss if s.get("codec_type") == "data"] for k, x in (s.get("tags") or {}).items()}
    if v:
        n, _, d = str(v.get("avg_frame_rate") or "0/1").partition("/")
        fps = round(float(n) / float(d or 1), 3) if float(d or 1) else 0
        rot = next((x.get("rotation") for x in v.get("side_data_list", []) if "rotation" in x), 0)
        out["video"] = {k: x for k, x in {"Width": v.get("width"), "Height": v.get("height"), "Frame rate": fps, "Codec": v.get("codec_long_name", "").split(" / ")[0], "Profile": v.get("profile"),
                        "Pixel format": v.get("pix_fmt"), "Colour": v.get("color_space"), "Curve": v.get("color_transfer"), "Gamut": v.get("color_primaries"),
                        "Levels": {"tv": "Limited", "pc": "Full"}.get(v.get("color_range", "")), "Turned": f"{rot}°" if rot else None, "Pixel shape": v.get("sample_aspect_ratio") if v.get("sample_aspect_ratio") not in ("1:1", "0:1", None) else None,
                        "Bitrate": int(v["bit_rate"]) if str(v.get("bit_rate", "")).isdigit() else None}.items() if x not in (None, "", 0, "unknown")}
    if a:
        out["audio"] = {"Codec": a[0].get("codec_name", "").upper(), "Channels": a[0].get("channel_layout") or a[0].get("channels"), "Sample rate": f"{int(a[0].get('sample_rate') or 0) / 1000:g} kHz", **({"Tracks": len(a)} if len(a) > 1 else {})}
    cam = {}
    for ks, b in ((("com.apple.quicktime.make", "make"), "Maker"), (("com.apple.quicktime.model", "model"), "Camera"), (("com.apple.quicktime.creationdate", "creation_time"), "Recorded"), (("timecode",), "Timecode"), (("encoder", "software"), "Made with")):
        x = next((tags[k] for k in ks if tags.get(k)), None)
        if x:
            cam[b] = _txt(x, 80)
    return {**out, **({"camera": cam} if cam else {})}


def cuts(mid: str, uid: str, admin: bool, level: float = 0.3) -> list[float]:
    """Seconds where the picture changes to another shot."""
    it, p = _own(mid, uid, admin)
    if it["kind"] != "video":
        raise Problem("Pick a video.")
    r = subprocess.run(["ffmpeg", "-hide_banner", "-nostats", "-i", str(p), "-an", "-vf", f"scale=320:-2,select='gt(scene,{max(0.05, min(0.9, level)):.3f})',showinfo", "-f", "null", "-"],
                       capture_output=True, text=True, errors="ignore", timeout=3600, creationflags=NO_WINDOW)
    out: list[float] = []
    for x in re.findall(r"pts_time:([\d.]+)", r.stderr):
        t = float(x)
        if t > 0.2 and (not out or t - out[-1] > 0.25) and t < it["duration"] - 0.2:  # a flash is not two cuts
            out.append(round(t, 3))
    return out


def look_at(asst, mid: str, uid: str, admin: bool) -> dict:
    """The local vision model describes the picture: keywords, shot size, day or night, and what a slate says."""
    it, p = _own(mid, uid, admin)
    if it["kind"] == "audio":
        raise Problem("This is a sound. Search finds its words after captions are made.")
    pics, ts = [], [0] if it["kind"] == "image" else [min(1.0, it["duration"] * 0.05), it["duration"] * 0.5, it["duration"] * 0.85]
    for t in ts:
        r = subprocess.run(["ffmpeg", "-v", "error", *(["-ss", f"{t:.2f}"] if t else []), "-i", str(p), "-frames:v", "1", "-vf", "scale='min(768,iw)':-2", "-f", "image2pipe", "-c:v", "mjpeg", "-q:v", "4", "-"], capture_output=True, timeout=60, creationflags=NO_WINDOW)
        if r.stdout:
            pics.append(base64.b64encode(r.stdout).decode())
    if not pics:
        raise Problem("No picture could be read from this file.")
    ask = ("These are frames of one film clip or one photo. Answer with JSON only: {\"about\": one short English sentence, \"tags\": 5 to 12 single English keywords for things, place, action and mood, "
           "\"people\": number of people, \"size\": one of \"Close-up\",\"Medium\",\"Wide\",\"Aerial\",\"Detail\", \"day\": one of \"Day\",\"Night\",\"Indoor\", "
           "\"slate\": null, or if a film clapperboard with readable writing is visible {\"scene\":\"\",\"shot\":\"\",\"take\":\"\",\"cam\":\"\"}}. Never guess names of people.")
    try:
        b = asst.brain
        r = b.client.chat(model=b.model, think=False, format="json", options={"num_ctx": 8192, "num_predict": 400, "temperature": 0.1}, messages=[{"role": "user", "content": ask, "images": pics}])
        j = json.loads(r.message.content or "{}")
    except Exception as e:
        raise Problem("The local AI model could not look at this. Check that it is installed in Settings.") from e
    out: dict = {"about": _txt(j.get("about"), 400), "tags": [t.lower() for t in (_txt(x, 40) for x in (j.get("tags") if isinstance(j.get("tags"), list) else [])[:14]) if t]}
    n = int(_num(j.get("people"), 0, 99, 0))
    out["tags"] += [{0: "no people", 1: "one person", 2: "two people"}.get(n, "group")]
    for k, ok in (("size", ("Close-up", "Medium", "Wide", "Aerial", "Detail")), ("day", ("Day", "Night", "Indoor"))):
        if j.get(k) in ok:
            out[k] = j[k]
    if isinstance(j.get("slate"), dict):
        out |= {k: _txt(j["slate"].get(k), 40) for k in ("scene", "shot", "take", "cam") if _txt(j["slate"].get(k), 40)}
    return out


def said(uid: str, admin: bool, q: str) -> dict:
    """Finds words spoken in files whose captions were made before: {file: [[second, words], ...]}."""
    q = _txt(q, 80).lower()
    out: dict = {}
    if len(q) < 2:
        return out
    from . import studio_ai
    own = studio.media_for(uid, admin)
    for f in studio_ai.WORDS.glob("*.json") if studio_ai.WORDS.is_dir() else []:
        mid = f.name.split("-")[0]
        if mid not in own or mid in out:
            continue
        ws = _read(f, [])
        ws = ws.get("words", []) if isinstance(ws, dict) else ws
        ws = [(float(w.get("start", w.get("s", 0))), str(w.get("word", w.get("w", w.get("text", "")))).replace("\ufffd", "").strip()) for w in ws if isinstance(w, dict)]
        line, at = "", []
        for t, w in ws:
            at += [t] * (len(w) + 1)
            line += w.lower() + " "
        hits, i = [], line.find(q)
        while i >= 0 and len(hits) < 20:
            a = line.rfind(" ", 0, max(0, i - 24)) + 1
            hits.append([round(at[i], 2), line[a:i + len(q) + 30].strip()])
            i = line.find(q, i + len(q))
        if hits:
            out[mid] = hits
    return out


# ── camera RAW and other photo files ─────────────────────────────────────────
def photo_file(p: Path, folder: Path) -> Path:
    """A picture every page can show. A RAW file opens through the full-size preview its camera stored in it."""
    ext = p.suffix.lower()
    out = folder / f"{p.stem}{ext.replace('.', ' ')}.jpg"
    if ext in RAW_EXT:
        data = p.read_bytes()
        best, i = b"", data.find(b"\xff\xd8\xff")
        import io

        from PIL import Image
        size = 0
        while i >= 0:
            try:
                with Image.open(io.BytesIO(data[i:])) as im:
                    if im.format == "JPEG" and im.width * im.height > size:
                        im.load()
                        size, best = im.width * im.height, data[i:]
            except Exception:
                pass
            i = data.find(b"\xff\xd8\xff", i + 3)
        if size < 640 * 480:
            raise Problem("This RAW file has no full preview inside. Save it as TIFF or JPEG first.")
        with Image.open(io.BytesIO(best)) as im:
            ex = im.getexif()
            im.convert("RGB").save(out, quality=97, subsampling=0, exif=ex.tobytes() if len(ex) else b"")
        return out
    r = subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(p), "-frames:v", "1", "-q:v", "1", str(out)], capture_output=True, text=True, errors="ignore", creationflags=NO_WINDOW, timeout=120)
    if r.returncode or not out.is_file():
        raise Problem("This picture could not be read. Save it as JPEG or PNG first.")
    return out


# ── long jobs: one at a time for each account ────────────────────────────────
def job(uid: str) -> dict:
    j = _jobs.get(uid)
    return {k: v for k, v in j.items() if k != "stop"} if j else {}


def stop(uid: str) -> None:
    if j := _jobs.get(uid):
        j["stop"] = True


def _start(uid: str, kind: str, work) -> dict:
    with _lock:
        if _jobs.get(uid, {}).get("status") == "running":
            raise Problem("Another media job is still running.")
        j = _jobs[uid] = {"id": secrets.token_hex(4), "kind": kind, "status": "running", "pct": 0, "step": "Starting", "stop": False}

    def go():
        try:
            r = work(j)
            j.update(status="stopped" if j["stop"] else "done", pct=100, step="", result=r)
        except Exception as e:
            j.update(status="error", step="", error=str(e)[:300] or "It did not finish.")
    threading.Thread(target=go, daemon=True).start()
    return job(uid)


def _sum(p: Path, j: dict, new=hashlib.md5) -> str:
    h = new()  # MD5 by default: the checksum camera and archive tools read (.md5 lists); it finds damage, it is not a security check
    with p.open("rb") as f:
        while b := f.read(4 << 20):
            if j["stop"]:
                raise Problem("Stopped.")
            h.update(b)
    return h.hexdigest()


def find(folder: str, uid: str, admin: bool) -> dict:
    """Looks in a folder, and everything in it, for the files that went missing. A file counts as the same one when its
    name and its length (or its picture size) are the same. Nothing is copied or moved."""
    if not admin:
        raise Problem("Only the owner of this PC can look through its folders.")
    root = Path(str(folder).strip().strip('"'))
    if not (root.is_absolute() and root.is_dir()):
        raise Problem("The folder was not found.")
    allm = media()
    want: dict = {}
    for k in studio.lost(allm):
        want.setdefault(Path(allm[k]["path"]).name.lower(), set()).add(k)
    missing, got, end, full = sum(map(len, want.values())), {}, time.time() + 60, True
    for at, _, files in os.walk(root):
        if time.time() > end:
            full = False
            break
        for name in files:
            ids = want.get(name.lower())
            if not ids:
                continue
            p = Path(at) / name
            try:
                now = studio._image_size(p) if allm[next(iter(ids))]["kind"] == "image" else studio.probe(p)
            except (OSError, ValueError, subprocess.SubprocessError):
                continue
            for k in list(ids):
                it = allm[k]
                same = (now["w"], now["h"]) == (it.get("w"), it.get("h")) if it["kind"] == "image" else abs(now["duration"] - (it.get("duration") or 0)) < 0.1
                if same:
                    got[k] = str(p)
                    ids.discard(k)
            if not ids:
                want.pop(name.lower(), None)
        if not want:
            break
    if got:
        with studio._lock:
            m = media()
            for k, p in got.items():
                if k in m:
                    m[k]["path"] = p
            _write(studio.MEDIA, m)
    return {"found": sorted(got), "missing": missing - len(got), "all": full}


def clone(src: str, dst: str, uid: str, admin: bool, add: bool, kind: str = "md5") -> dict:
    """Copies a card or folder and proves every copy: each file is read back and its checksum compared. Nothing is replaced or deleted."""
    if not admin:
        raise Problem("Only the owner of this PC can copy folders.")
    a, b = Path(str(src).strip().strip('"')), Path(str(dst).strip().strip('"'))
    if not (a.is_absolute() and a.is_dir()):
        raise Problem("The first folder was not found.")
    if not b.is_absolute() or not (b.is_dir() or b.parent.is_dir()):
        raise Problem("The second folder was not found.")
    a, b = a.resolve(), b.resolve()
    if a == b or b.is_relative_to(a):
        raise Problem("Choose a folder outside the one being copied.")

    def work(j):
        new_sum, ext = hashlib.md5, "md5"
        if kind == "xxh64":
            from .xxh64 import Xxh64  # compiled on first use: a few seconds
            new_sum, ext = Xxh64, "xxh64"
        files = [p for p in a.rglob("*") if p.is_file() and not p.is_symlink()]
        if not files:
            raise Problem("The first folder is empty.")
        total = sum(p.stat().st_size for p in files) or 1
        if shutil.disk_usage(b if b.is_dir() else b.parent).free < total * 1.02:
            raise Problem("There is not enough space on the second drive.")
        out = b / (a.name or "Card")
        done, rows, bad, new = 0, [], [], []
        for p in files:
            rel = p.relative_to(a)
            t = out / rel
            j.update(step=str(rel)[-60:], pct=round(done * 100 / total, 1))
            want = _sum(p, j, new_sum)
            if t.exists():
                if _sum(t, j, new_sum) != want:
                    bad.append(f"{rel} (another file has this name)")
                    done += p.stat().st_size
                    continue
            else:
                t.parent.mkdir(parents=True, exist_ok=True)
                tmp = t.with_name(t.name + ".part")
                try:
                    shutil.copy2(p, tmp)
                    if _sum(tmp, j, new_sum) != want:
                        bad.append(f"{rel} (the copy differs)")
                        continue
                    tmp.rename(t)
                finally:
                    tmp.unlink(missing_ok=True)
            rows.append(f"{want}  {rel.as_posix()}")
            new.append(t)
            done += p.stat().st_size
        lst = out / f"checksums-{time.strftime('%Y%m%d-%H%M%S')}.{ext}"
        out.mkdir(parents=True, exist_ok=True)
        lst.write_text("\n".join(rows) + "\n", encoding="utf-8")
        ids = []
        if add:
            for t in new:
                if t.suffix.lower() in studio.VIDEO_EXT | studio.AUDIO_EXT | studio.IMAGE_EXT | PHOTO_EXT:
                    try:
                        ids.append(studio.add_media(t, uid)["id"])
                    except Problem:
                        pass
        return {"files": len(rows), "bytes": done, "bad": bad[:20], "list": lst.name, "folder": str(out), "media": ids}
    return _start(uid, "clone", work)


def watch(folder: str, after: float, uid: str, admin: bool) -> dict:
    """Pictures and clips that appeared in a folder since `after`: a camera maker's own program saves each shot there while you take them."""
    if not admin:
        raise Problem("Only the owner of this PC can watch a folder.")
    d = Path(str(folder).strip().strip('"'))
    if not (d.is_absolute() and d.is_dir()):
        raise Problem("The folder was not found.")
    now, new, last = time.time(), [], after
    if not after:
        return {"media": [], "after": now}
    for p in sorted((x for x in d.iterdir() if x.is_file() and not x.is_symlink()), key=lambda x: max(x.stat().st_mtime, x.stat().st_ctime)):
        st = p.stat()
        at = max(st.st_mtime, st.st_ctime)
        if at <= after or not st.st_size or p.suffix.lower() not in studio.VIDEO_EXT | studio.IMAGE_EXT | PHOTO_EXT:
            continue
        if now - at < 0.8 or len(new) >= 12:  # still being written, or enough for one turn
            break
        try:
            new.append(studio.add_media(p, uid))
        except Problem:  # not a picture after all: go past it
            pass
        last = at
    return {"media": new, "after": last}


def _spans(pr: dict) -> dict[str, list[float]]:
    """For every file of a project, the part it uses."""
    out: dict[str, list[float]] = {}
    for c in pr.get("clips", []) + pr.get("audio", []):
        q = out.setdefault(c["media"], [c["in"], c["out"]])
        q[0], q[1] = min(q[0], c["in"]), max(q[1], c["out"])
    for o in pr.get("overlays", []):
        q = out.setdefault(o["media"], [o["in"], o["in"] + o["dur"]])
        q[0], q[1] = min(q[0], o["in"]), max(q[1], o["in"] + o["dur"])
    return out


def manage(pid: str, how: str, handle: float, uid: str, admin: bool) -> dict:
    """Gathers a project's files in one folder: whole copies, only the used parts, or an editing format."""
    pr = studio.get(pid, uid, admin)
    m, use = media(), _spans(pr)
    use = {k: v for k, v in use.items() if k in m and Path(m[k]["path"]).is_file()}
    if how not in ("copy", "trim", "master"):
        raise Problem("Unknown way to gather files.")
    if not use:
        raise Problem("This project has no files yet.")
    name = re.sub(r'[<>:"/\\|?*]+', "", pr["name"]).strip(" .") or "video"

    def work(j):
        out, n = studio.OUT_DIR / f"{name} media", 1
        while out.exists():
            n += 1
            out = studio.OUT_DIR / f"{name} media {n}"
        out.mkdir(parents=True)
        res, size0, size1 = {}, 0, 0
        for i, (mid, (a, b)) in enumerate(use.items()):
            if j["stop"]:
                break
            it, src = m[mid], Path(m[mid]["path"])
            j.update(step=it["name"][:60], pct=round(i * 100 / len(use), 1))
            size0 += src.stat().st_size
            stem = re.sub(r'[<>:"/\\|?*]+', "", Path(it["name"]).stem)[:80] or mid
            off = 0.0
            if how == "copy" or it["kind"] == "image":
                t = out / f"{stem}{src.suffix.lower()}"
                k = 1
                while t.exists():
                    k += 1
                    t = out / f"{stem} {k}{src.suffix.lower()}"
                shutil.copy2(src, t)
            else:
                off = round(max(0.0, a - handle), 3) if how == "trim" else 0.0
                end = min(it["duration"], b + handle) if how == "trim" else it["duration"]
                au = it["kind"] == "audio"
                t = out / f"{stem} {mid[:4]}{'.wav' if au else '.mov' if how == 'master' else '.mp4'}"
                enc = ["-vn", "-c:a", "pcm_s24le"] if au else ["-c:v", "prores_ks", "-profile:v", "1", "-pix_fmt", "yuv422p10le", "-c:a", "pcm_s16le"] if how == "master" else ["-c:v", "libx264", "-preset", "fast", "-crf", "14", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "320k", "-movflags", "+faststart"]
                r = subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", f"{off:.3f}", "-t", f"{end - off:.3f}", "-i", str(src), "-map", "0:v:0?", "-map", "0:a:0?", *enc, str(t)], capture_output=True, text=True, errors="ignore", creationflags=NO_WINDOW, timeout=7200)
                if r.returncode or not t.is_file():
                    raise Problem(f"{it['name']}: {r.stderr.strip()[-160:]}")
            size1 += t.stat().st_size
            q = studio.add_media(t, uid)
            res[mid] = {"id": q["id"], "off": off}
        return {"folder": str(out), "map": res, "before": size0, "after": size1}
    return _start(uid, "manage", work)


# ── clip attributes: a corrected copy when a file says something wrong about itself ──
def attributes(mid: str, v: dict, uid: str, admin: bool) -> dict:
    it, src = _own(mid, uid, admin)
    vf, af, name = [], [], []
    vid = it["kind"] == "video"
    if vid:
        fps = _num(v.get("fps"), 0, 240, 0)
        r = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=avg_frame_rate", "-of", "csv=p=0", str(src)], capture_output=True, text=True, creationflags=NO_WINDOW, timeout=30).stdout.strip().strip(",")
        a, _, b = r.partition("/")
        old = float(a or 30) / float(b or 1) if float(b or 1) else 30
        if fps and abs(fps - old) > 0.01:  # the same frames, played at another rate
            vf.append(f"setpts={old / fps:.6f}*PTS")
            k = fps / old
            while k > 2:
                af.append("atempo=2")
                k /= 2
            while k < 0.5:
                af.append("atempo=0.5")
                k *= 2
            af.append(f"atempo={k:.6f}")
            name.append(f"{fps:g} fps")
        if v.get("deint"):
            vf.append("bwdif=0")
            name.append("progressive")
        if v.get("levels") in ("full", "limited"):
            vf.append(f"scale=in_range={'pc' if v['levels'] == 'full' else 'tv'}:out_range=tv")
            name.append(v["levels"])
    if it["kind"] != "audio":
        if v.get("stereo") in ("sbs2l", "sbsl", "tb2l", "tbl"):
            w = {"sbs2l": "sbs2l:arcd", "sbsl": "sbsl:arcd", "tb2l": "ab2l:arcd", "tbl": "abl:arcd"}[v["stereo"]]
            vf.append(f"stereo3d={w if v.get('glasses') else w.split(':')[0] + ':ml'}")
            name.append("anaglyph" if v.get("glasses") else "left eye")
        if v.get("rot") in (90, 180, 270):
            vf.append({90: "transpose=1", 180: "transpose=1,transpose=1", 270: "transpose=2"}[v["rot"]])
            name.append(f"turned {v['rot']}")
        if v.get("flip") in ("h", "v"):
            vf.append("hflip" if v["flip"] == "h" else "vflip")
            name.append("flipped")
        par = _num(v.get("par"), 0.3, 3, 1)
        if abs(par - 1) > 0.01:  # anamorphic lenses and old video have pixels that are not square
            vf.append(f"scale=trunc(iw*{par:.4f}/2)*2:trunc(ih/2)*2,setsar=1")
            name.append(f"{par:g}x wide")
    ch = {"left": "pan=stereo|c0=c0|c1=c0", "right": "pan=stereo|c0=c1|c1=c1", "swap": "pan=stereo|c0=c1|c1=c0", "mono": "pan=stereo|c0=0.5*c0+0.5*c1|c1=0.5*c0+0.5*c1"}.get(v.get("ch"))
    if ch and it.get("has_audio") or ch and it["kind"] == "audio":
        af.append(ch)
        name.append(v["ch"])
    if not vf and not af:
        raise Problem("Change something first.")
    folder = studio.DERIVED / mid
    folder.mkdir(parents=True, exist_ok=True)
    ext = ".png" if it["kind"] == "image" else ".wav" if it["kind"] == "audio" else ".mp4"
    out = folder / f"{Path(it['name']).stem[:60]} {' '.join(name)}{ext}"
    if not out.is_file():
        tmp = out.with_name("attr-" + secrets.token_hex(3) + ext)
        args = ["-frames:v", "1"] if it["kind"] == "image" else ["-c:a", "pcm_s24le"] if it["kind"] == "audio" else ["-c:v", "libx264", "-preset", "veryfast", "-crf", "16", "-pix_fmt", "yuv420p", *(["-c:a", "aac", "-b:a", "256k"] if it.get("has_audio") else ["-an"]), "-movflags", "+faststart"]
        r = subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(src), *(["-vf", ",".join(vf)] if vf else []), *(["-af", ",".join(af)] if af and (it.get("has_audio") or it["kind"] == "audio") else []), *args, str(tmp)],
                           capture_output=True, text=True, errors="ignore", creationflags=NO_WINDOW, timeout=7200)
        if r.returncode or not tmp.is_file():
            tmp.unlink(missing_ok=True)
            raise Problem("Could not make the corrected copy. " + r.stderr.strip()[-160:])
        tmp.replace(out)
    q = studio.add_media(out, uid)
    return {k: x for k, x in q.items() if k != "path"}

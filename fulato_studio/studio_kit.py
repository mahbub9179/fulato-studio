"""The Video Studio's creator tools that need this PC: sound spectrum, eyes and private things in a picture, breaths, sharp frames,
stock libraries, fonts, repairs (uneven frame times, drifting sound), loops, small GIF and WebP files, watch folders, file checks,
encoder tests, add-on packs and what happens after an export.

Everything runs here. Only a stock search, a Google font and a webhook reach the internet, and only when a person asks for them."""
from __future__ import annotations

import base64
import hashlib
import io
import json
import os
import re
import secrets
import shutil
import subprocess
import threading
import time
import zipfile
from pathlib import Path

from . import VERSION, secure, studio, studio_ai, studio_media, studio_prod, studio_tools

NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0)
Problem, _num, _safe, _ff = studio.Problem, studio._num, studio_prod._safe, studio_prod._ff
ROOT = studio.DATA / "kit"
_ID = re.compile(r"[0-9a-f]{10,12}")
# open libraries turn away programs that do not say what they are and where to read about them
AGENT = f"FulatoStudio/{VERSION} (+https://github.com/mahbub9179/fulato-studio)"
_lock = threading.Lock()


def _own(mid: str, uid: str, admin: bool) -> dict:
    if not studio.may_use(mid, uid, admin) or mid not in studio.media():
        raise Problem("Media not found.")
    return studio.media()[mid]


def _owner(admin: bool, what: str) -> None:
    if not admin:
        raise Problem(f"Only the owner of this PC can {what}.")


def _add(p: Path, uid: str) -> dict:
    return studio_prod._pub(studio.add_media(p, uid))


def _made(name: str) -> Path:
    d = studio.DERIVED / "kit" / secrets.token_hex(4)
    d.mkdir(parents=True, exist_ok=True)
    return d / name


def _pcm(path: str, sr: int, a: float = 0, secs: float = 1800):
    import numpy as np
    raw = subprocess.run(["ffmpeg", "-v", "error", "-ss", str(a), "-t", str(secs), "-i", path, "-vn", "-ac", "1", "-ar", str(sr), "-f", "f32le", "-"], capture_output=True, creationflags=NO_WINDOW).stdout
    return np.frombuffer(raw[: len(raw) // 4 * 4], dtype=np.float32)


# ── what each person has set here ────────────────────────────────────────────
def _conf_file(uid: str) -> Path:
    return ROOT / (re.sub(r"\W", "", uid) + ".json")


def conf(uid: str) -> dict:
    c = studio._read(_conf_file(uid)) or {}
    return c if isinstance(c, dict) else {}


def _keep(uid: str, **kw) -> dict:
    with _lock:
        c = {**conf(uid), **kw}
        ROOT.mkdir(parents=True, exist_ok=True)
        studio._write(_conf_file(uid), c)
    return c


# ── how loud each pitch is, 30 times a second ────────────────────────────────
def spectrum(mid: str) -> dict:
    import numpy as np
    it = studio.media()[mid]
    if it["kind"] == "image" or (it["kind"] == "video" and not it.get("has_audio")):
        raise Problem("This file has no sound.")
    out = ROOT / "spec" / f"{mid}.json"
    if out.exists():
        return json.loads(out.read_text(encoding="utf-8"))
    sr, fps, n, N = 24000, 30, 48, 2048
    x = _pcm(it["path"], sr)
    if not x.size:
        raise Problem("The sound could not be read.")
    frames = max(1, int(len(x) / sr * fps))
    x, win = np.pad(x, (N // 2, N)), np.hanning(N).astype(np.float32)
    edge = 40 * (12000 / 40) ** (np.arange(n + 1) / n) * N / sr
    lo = np.maximum(1, np.floor(edge[:-1]).astype(int))
    hi = np.minimum(N // 2, np.maximum(lo + 1, np.ceil(edge[1:]).astype(int)))
    v, was = np.zeros((frames, n), np.uint8), np.zeros(n)
    for k in range(0, frames, 600):
        at = np.round(np.arange(k, min(frames, k + 600)) / fps * sr).astype(int)
        m = np.abs(np.fft.rfft(x[at[:, None] + np.arange(N)] * win, axis=1))
        q = np.stack([m[:, a:b].max(axis=1) for a, b in zip(lo, hi)], axis=1)
        q = np.clip((20 * np.log10(q * 4 / N + 1e-9) + np.arange(n) / n * 18 + 62) / 56, 0, 1)
        for i, r in enumerate(q):
            was = was + (r - was) * np.where(r > was, 0.75, 0.3)
            v[k + i] = np.round(was * 255)
    r = {"fps": fps, "n": n, "v": base64.b64encode(v.tobytes()).decode()}
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(r), encoding="utf-8")
    return r


# ── eyes ─────────────────────────────────────────────────────────────────────
# iris middle, outer and inner corner, top and bottom lid of each eye in the face model
_EYES = ((468, 33, 133, 159, 145), (473, 263, 362, 386, 374))


def eyes(mid: str, a: float, b: float, uid: str, admin: bool) -> dict:
    """Where the irises are and where they would be when looking into the camera: [[seconds, (iris x y, wanted x y, half width, half height) × 2], …]."""
    import cv2
    import mediapipe as mp
    from mediapipe.tasks import python as mpt
    from mediapipe.tasks.python import vision
    from .studio_fix import MP_DIR
    it, model = _own(mid, uid, admin), MP_DIR / "face_landmarker.task"
    if it["kind"] == "audio":
        raise Problem("This is a sound.")
    if not model.is_file():
        raise Problem("The face model is not downloaded yet. Open AI Tools, Face & body, and get it there.")
    det = vision.FaceLandmarker.create_from_options(vision.FaceLandmarkerOptions(base_options=mpt.BaseOptions(model_asset_path=str(model)), num_faces=1, min_face_detection_confidence=0.4))

    def look(img):
        k = min(1.0, 1280 / max(img.shape[:2]))
        img = cv2.resize(img, None, fx=k, fy=k, interpolation=cv2.INTER_AREA) if k < 1 else img
        r = det.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=cv2.cvtColor(img, cv2.COLOR_BGR2RGB))).face_landmarks
        if not r or len(r[0]) < 478:
            return None
        out = []
        for i, o, n, t, d in _EYES:
            p = [(r[0][q].x, r[0][q].y) for q in (i, o, n, t, d)]
            w, h = abs(p[1][0] - p[2][0]) / 2, abs(p[3][1] - p[4][1]) / 2
            if h < w * 0.12:  # the eye is shut: nothing to move
                return None
            out += [*p[0], (p[1][0] + p[2][0]) / 2, (p[3][1] + p[4][1]) / 2 - h * 0.08, w, max(h, w * 0.35)]
        return out
    rows, soft = [], None
    try:
        if it["kind"] == "image":
            import numpy as np
            img = cv2.imdecode(np.fromfile(it["path"], np.uint8), 1)
            p = look(img) if img is not None else None
            rows = [[0, *p]] if p else []
        else:
            a = max(0.0, min(a, it["duration"] - 0.05))
            b = min(max(b, a + 0.05), it["duration"], a + 180)
            cap = cv2.VideoCapture(it["path"])
            fps, n = cap.get(cv2.CAP_PROP_FPS) or 30, 0
            cap.set(cv2.CAP_PROP_POS_MSEC, a * 1000)
            every = max(1, round(fps / 30))
            while True:
                ok, fr = cap.read()
                t = cap.get(cv2.CAP_PROP_POS_MSEC) / 1000
                if not ok or t > b + 0.5 / fps:
                    break
                if n % every == 0:
                    p = look(fr)
                    if p:
                        soft = [y + (x - y) * 0.6 for x, y in zip(p, soft)] if soft and max(abs(x - y) for x, y in zip(p, soft)) < p[4] else p
                        rows.append([round(t, 3), *(round(v, 5) for v in soft)])
                    else:
                        if rows and rows[-1][5]:  # no change at all while the eyes are shut
                            z = rows[-1][1:]
                            rows.append([round(t, 3), z[0], z[1], z[0], z[1], z[4], z[5], z[6], z[7], z[6], z[7], z[10], z[11]])
                        soft = None
                n += 1
            cap.release()
    finally:
        det.close()
    if not rows:
        raise Problem("No open eyes were found in this part.")
    return {"trk": rows}


# ── private things in a picture ──────────────────────────────────────────────
_OCR = r"""
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null=[Windows.Media.Ocr.OcrEngine,Windows.Foundation,ContentType=WindowsRuntime]
$null=[Windows.Graphics.Imaging.BitmapDecoder,Windows.Graphics,ContentType=WindowsRuntime]
$null=[Windows.Storage.StorageFile,Windows.Storage,ContentType=WindowsRuntime]
$as=([System.WindowsRuntimeSystemExtensions].GetMethods()|?{$_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'})[0]
function Aw($o,$t){$k=$as.MakeGenericMethod($t).Invoke($null,@($o));$null=$k.Wait(-1);$k.Result}
$e=[Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
if($e -eq $null){$e=[Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage([Windows.Globalization.Language]::new('en-US'))}
[Console]::OutputEncoding=[Text.Encoding]::UTF8
Get-ChildItem -LiteralPath $env:OCR_DIR -Filter *.png|Sort-Object Name|%{
 $f=Aw ([Windows.Storage.StorageFile]::GetFileFromPathAsync($_.FullName)) ([Windows.Storage.StorageFile])
 $s=Aw ($f.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
 $d=Aw ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($s)) ([Windows.Graphics.Imaging.BitmapDecoder])
 $b=Aw ($d.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
 $r=Aw ($e.RecognizeAsync($b)) ([Windows.Media.Ocr.OcrResult])
 $n=$_.BaseName
 foreach($l in $r.Lines){$w=@($l.Words|%{"$([int]$_.BoundingRect.X),$([int]$_.BoundingRect.Y),$([int]$_.BoundingRect.Width),$([int]$_.BoundingRect.Height),"+$_.Text});"$n`t"+($w -join "`t")}
 $s.Dispose()
}
"""


def read_text(folder: Path) -> list[tuple]:
    """The words Windows reads in the .png files of a folder: [(file name, [(x, y, w, h, word), …]), …], one entry a line of text."""
    if os.name != "nt":
        return []
    code = base64.b64encode(_OCR.encode("utf-16-le")).decode()
    r = subprocess.run(["powershell", "-NoProfile", "-NonInteractive", "-EncodedCommand", code], capture_output=True, creationflags=NO_WINDOW, timeout=600, env={**os.environ, "OCR_DIR": str(folder)})
    out = []
    for line in r.stdout.decode("utf-8", "ignore").splitlines():
        n, *w = line.split("\t")
        ws = [q.split(",", 4) for q in w]
        ws = [(int(q[0]), int(q[1]), int(q[2]), int(q[3]), q[4]) for q in ws if len(q) == 5]
        if ws:
            out.append((n, ws))
    return out


def _luhn(s: str) -> bool:
    d = [int(c) for c in s][::-1]
    return sum(x if i % 2 == 0 else (x * 2 - 9 if x > 4 else x * 2) for i, x in enumerate(d)) % 10 == 0


def secret_words(ws: list[tuple]) -> list[tuple]:
    """Which parts of a line of text are private: [(first word, last word, kind), …]."""
    out, low = [], [w[4].lower() for w in ws]
    for i in range(len(ws)):  # a card number, written in one to five groups
        for j in range(i, min(len(ws), i + 6)):
            s = "".join(re.sub(r"[ -]", "", w[4]) for w in ws[i:j + 1])
            if s.isdigit() and 13 <= len(s) <= 19 and _luhn(s) and len(set(s)) > 1:
                out.append((i, j, "card"))
    for i, w in enumerate(low):
        if re.fullmatch(r"[\w.+-]+@[\w-]+\.[\w.]+", w):
            out.append((i, i, "email"))
        elif re.fullmatch(r"(sk|pk|ghp|gho|xox[abp]|AKIA|AIza|hf|glpat)[-_]?[\w-]{12,}", ws[i][4]):
            out.append((i, i, "secret"))
        elif re.search(r"passw|passcode|^pin:?$|^pwd|secret|api.?key|token|^otp", w) and i + 1 < len(ws):
            out.append((i + 1, len(ws) - 1, "secret"))
        elif re.search(r"(passw\w*|pin|pwd|secret|token)[:=].+", w):
            out.append((i, i, "secret"))
    joined = "".join(re.sub(r"[ ().-]", "", w[4]) for w in ws)
    if re.fullmatch(r"\+?\d{10,14}", joined) and not any(k == "card" for _, _, k in out):
        out.append((0, len(ws) - 1, "phone"))
    return out


def private(mid: str, a: float, b: float, want: list, uid: str, admin: bool) -> dict:
    """Finds faces, number plates, and private text on a screen, and follows each through the clip:
    {found: [{kind, a, b, box: [x, y, w, h], path: [[seconds, dx, dy, scale, 0], …]}]} with shares of the picture."""
    it = _own(mid, uid, admin)
    if it["kind"] == "audio":
        raise Problem("This is a sound.")
    want = {w for w in want if w in ("face", "plate", "text", "screen")}
    if not want:
        raise Problem("Choose what to look for.")

    def work(j):
        import cv2
        import numpy as np
        tmp = ROOT / "tmp" / secrets.token_hex(4)
        tmp.mkdir(parents=True)
        still = it["kind"] == "image"
        t0, t1 = (0, 0) if still else (max(0.0, a), min(b, it["duration"], a + 600))
        casc = {"plate": cv2.CascadeClassifier(cv2.data.haarcascades + "haarcascade_russian_plate_number.xml")} if "plate" in want else {}
        det = None
        if "face" in want:
            import mediapipe as mp
            from mediapipe.tasks import python as mpt
            from mediapipe.tasks.python import vision
            from .studio_fix import MP_DIR
            model = MP_DIR / "face_landmarker.task"
            if model.is_file():
                det = vision.FaceLandmarker.create_from_options(vision.FaceLandmarkerOptions(base_options=mpt.BaseOptions(model_asset_path=str(model)), num_faces=8, min_face_detection_confidence=0.35))
            casc["face"] = cv2.CascadeClassifier(cv2.data.haarcascades + "haarcascade_frontalface_default.xml")
        seen: list[tuple] = []  # (seconds, kind, x, y, w, h) in shares
        size = (0, 0)

        def one(t: float, img, n: int):
            nonlocal size
            H, W = img.shape[:2]
            size, grey = (W, H), cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
            faces = []
            if det:
                r = det.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=cv2.cvtColor(img, cv2.COLOR_BGR2RGB))).face_landmarks
                faces = [(min(p.x for p in f), min(p.y for p in f), max(p.x for p in f), max(p.y for p in f)) for f in r]
            if "face" in casc:  # small faces that the landmark model does not see
                q, _, lev = casc["face"].detectMultiScale3(grey, 1.1, 6, minSize=(W // 40, W // 40), outputRejectLevels=True)
                faces += [(x / W, y / H, (x + w) / W, (y + h) / H) for (x, y, w, h), s in zip(q, lev) if s > 5 and not any(f[0] < (x + w / 2) / W < f[2] and f[1] < (y + h / 2) / H < f[3] for f in faces)]
            seen.extend((t, "face", x0 - (x1 - x0) * 0.1, y0 - (y1 - y0) * 0.22, (x1 - x0) * 1.2, (y1 - y0) * 1.32) for x0, y0, x1, y1 in faces)
            if "plate" in casc:
                seen.extend((t, "plate", x / W, y / H, w / W, h / H) for x, y, w, h in casc["plate"].detectMultiScale(grey, 1.08, 6, minSize=(W // 30, W // 100)))
            if "screen" in want:  # a bright or dark four-cornered shape: a phone, a laptop or a TV in the shot
                e = cv2.dilate(cv2.Canny(cv2.GaussianBlur(grey, (5, 5), 0), 40, 120), np.ones((3, 3), np.uint8))
                for c in cv2.findContours(e, cv2.RETR_LIST, cv2.CHAIN_APPROX_SIMPLE)[0]:
                    ar = cv2.contourArea(c)
                    p = cv2.approxPolyDP(c, 0.03 * cv2.arcLength(c, True), True)
                    if W * H * 0.01 < ar < W * H * 0.6 and len(p) == 4 and cv2.isContourConvex(p):
                        x, y, w, h = cv2.boundingRect(p)
                        if ar > w * h * 0.72 and 0.35 < w / h < 2.6:
                            seen.append((t, "screen", x / W, y / H, w / W, h / H))
            if "text" in want:
                k = max(1.0, min(2.0, 1920 / max(W, H)))
                cv2.imencode(".png", cv2.resize(img, None, fx=k, fy=k) if k > 1 else img)[1].tofile(str(tmp / f"{n:06d}.png"))
                names[f"{n:06d}"] = (t, W * k, H * k)
        names: dict = {}
        try:
            if still:
                img = cv2.imdecode(np.fromfile(it["path"], np.uint8), 1)
                if img is None:
                    raise Problem("The picture could not be read.")
                one(0, img, 0)
            else:
                step = max(0.1, (t1 - t0) / 900)
                cap = cv2.VideoCapture(it["path"])
                fps = cap.get(cv2.CAP_PROP_FPS) or 30
                cap.set(cv2.CAP_PROP_POS_MSEC, t0 * 1000)
                due, n, texts = t0, 0, 0
                while not j["stop"]:
                    if not cap.grab():
                        break
                    t = cap.get(cv2.CAP_PROP_POS_MSEC) / 1000
                    if t > t1 + 0.5 / fps:
                        break
                    if t + 0.5 / fps >= due:
                        ok, img = cap.retrieve()
                        if ok:
                            if max(img.shape[:2]) > 1920:
                                k = 1920 / max(img.shape[:2])
                                img = cv2.resize(img, None, fx=k, fy=k, interpolation=cv2.INTER_AREA)
                            keep = "text" in want
                            if keep and n % 5:  # text is read twice a second
                                want.discard("text")
                            one(t, img, n)
                            if keep:
                                want.add("text")
                        due, n = t + step, n + 1
                        j.update(pct=round(min(85, 85 * (t - t0) / max(0.1, t1 - t0)), 1), step="Looking through the picture")
                cap.release()
            if "text" in want and not j["stop"]:
                j["step"] = "Reading the text"
                for name, ws in read_text(tmp):
                    t, W, H = names.get(name, (0, 1, 1))
                    for i, k, kind in secret_words(ws):
                        q = ws[i:k + 1]
                        x0, y0, x1, y1 = min(w[0] for w in q), min(w[1] for w in q), max(w[0] + w[2] for w in q), max(w[1] + w[3] for w in q)
                        pad = (y1 - y0) * 0.25
                        seen.append((t, kind, (x0 - pad) / W, (y0 - pad) / H, (x1 - x0 + 2 * pad) / W, (y1 - y0 + 2 * pad) / H))
        finally:
            shutil.rmtree(tmp, ignore_errors=True)
            if det:
                det.close()
        return {"found": [] if j["stop"] else follow(seen, still), "secs": round(t1 - t0, 2)}
    return studio_media._start(uid, "private", work)


def follow(seen: list[tuple], still: bool = False) -> list[dict]:
    """Joins what was seen in single frames into things that move through time."""
    tracks: list[dict] = []
    for t, kind, x, y, w, h in sorted(seen):
        cx, cy, best = x + w / 2, y + h / 2, None
        gap = 1.4 if kind not in ("face", "plate", "screen") else 0.7
        for k in tracks:
            l = k["l"][-1]
            if k["kind"] != kind or t - l[0] > gap or t == l[0]:
                continue
            d = max(abs(l[1] - cx) / max(l[3], w), abs(l[2] - cy) / max(l[4], h))
            if d < 0.7 + (t - l[0]) and 0.5 < w / max(1e-6, l[3]) < 2 and (best is None or d < best[0]):
                best = (d, k)
        if best:
            best[1]["l"].append((t, cx, cy, w, h))
        else:
            tracks.append({"kind": kind, "l": [(t, cx, cy, w, h)]})
    out = []
    for k in tracks:
        l = k["l"]
        if not still and k["kind"] in ("face", "plate", "screen") and len(l) < 4:  # seen for an instant only: a mistake far more often than not
            continue
        _, x0, y0, w0, h0 = l[0]
        big = max(max(q[3] / w0, q[4] / h0) for q in l) if k["kind"] not in ("face", "plate", "screen") else 1
        path = [[round(t, 3), round(x - x0, 5), round(y - y0, 5), round(max(w / w0, h / h0) if big == 1 else big, 4), 0] for t, x, y, w, h in l]
        out.append({"kind": k["kind"], "a": round(l[0][0], 3), "b": round(l[-1][0], 3), "n": len(l), "box": [round(v, 5) for v in (x0 - w0 / 2, y0 - h0 / 2, w0, h0)], "path": path})
    return sorted(out, key=lambda k: (-(k["b"] - k["a"]), k["a"]))[:40]


# ── breaths, and the sharpest frames ─────────────────────────────────────────
def breaths(mid: str, uid: str, admin: bool) -> dict:
    """Short soft hisses between words: louder than the room, much quieter than speech, and without a tone."""
    import numpy as np
    it = _own(mid, uid, admin)
    sr = 16000
    x = _pcm(it["path"], sr)
    n = len(x) // 320
    if n < 50:
        return {"l": []}
    f = x[: n * 320].reshape(n, 320) * np.hanning(320)
    m = np.abs(np.fft.rfft(f, axis=1)) + 1e-9
    db = 20 * np.log10(np.sqrt((x[: n * 320].reshape(n, 320) ** 2).mean(1)) + 1e-7)
    flat = np.exp(np.log(m[:, 8:120]).mean(1)) / m[:, 8:120].mean(1)
    loud, floor = np.percentile(db, 92), np.percentile(db, 8)
    ok = (db > floor + 5) & (db < loud - 14) & (flat > 0.42)
    out, i = [], 0
    while i < n:
        if not ok[i]:
            i += 1
            continue
        k = i
        while k + 1 < n and (ok[k + 1] or (k + 2 < n and ok[k + 2])):
            k += 1
        if 7 <= k - i + 1 <= 45:
            out.append([round(i * 0.02, 2), round((k + 1) * 0.02, 2)])
        i = k + 1
    return {"l": out[:2000]}


def unsaid(x, words: list, sr: int = 16000) -> list:
    """Voice between the written words: the speech model leaves "um" and "uh" out, but they can be heard."""
    import numpy as np
    n = len(x) // 320
    if n < 50 or not words:
        return []
    db = 20 * np.log10(np.sqrt((x[: n * 320].reshape(n, 320) ** 2).mean(1)) + 1e-7)
    said = np.zeros(n, bool)
    for w in words:
        said[max(0, int(w["s"] / 0.02) - 2): int(w["e"] / 0.02) + 3] = True
    if not said.any():
        return []
    need = max(np.percentile(db[said], 45) - 7, np.percentile(db, 8) + 10)
    on, out, i = (db > need) & ~said, [], 0
    first, last = int(words[0]["s"] / 0.02), int(words[-1]["e"] / 0.02)
    while i < n:
        if not on[i]:
            i += 1
            continue
        k = i
        while k + 1 < n and (on[k + 1] or (k + 3 < n and on[k + 2: k + 4].any() and not said[k + 1])):
            k += 1
        # right behind a word it is mostly the end of that word
        if (16 if i and said[i - 1] else 9) <= k - i + 1 <= 60 and first < i < last:
            out.append([round(i * 0.02, 2), round((k + 1) * 0.02, 2)])
        i = k + 1
    return out[:1000]


def tell_apart(l: list, count: int, uid: str, admin: bool) -> dict:
    """Which of `count` people speaks each part: [media, from, to] → numbers from 0, the one heard first is 0."""
    import librosa
    import numpy as np
    from sklearn.cluster import AgglomerativeClustering
    parts = [(str(q[0]), _num(q[1], 0, 36000, 0), _num(q[2], 0, 36000, 0)) for q in l[:500] if isinstance(q, (list, tuple)) and len(q) == 3]
    for m in {p[0] for p in parts}:
        _own(m, uid, admin)

    def work(j):
        pcm, feats = {}, []
        for k, (m, a, b) in enumerate(parts):
            if j["stop"]:
                return {"l": []}
            j.update(pct=round(95 * k / max(1, len(parts))), step="Comparing the voices")
            if m not in pcm:
                pcm[m] = _pcm(studio.media()[m]["path"], 16000)
            mid, half = (a + b) / 2, max(0.6, (b - a) / 2)
            x = pcm[m][int(max(0, mid - half) * 16000): int((mid + half) * 16000)]
            if len(x) < 4000 or np.abs(x).max() < 1e-4:
                feats.append(None)
                continue
            c = librosa.feature.mfcc(y=x, sr=16000, n_mfcc=20, n_fft=512, hop_length=160)[1:]
            loud = librosa.feature.rms(y=x, frame_length=512, hop_length=160)[0][: c.shape[1]]
            c = c[:, : len(loud)][:, loud > np.percentile(loud, 40)]
            f0 = librosa.yin(x, fmin=70, fmax=400, sr=16000, frame_length=1024, hop_length=160)
            feats.append(np.concatenate([c.mean(1), c.std(1) * 0.5, [np.median(np.log2(f0)) * 40]]))
        have = [i for i, f in enumerate(feats) if f is not None]
        out = [0] * len(parts)
        n = min(count, len(have))
        if n > 1:
            X = np.array([feats[i] for i in have])
            s = X.std(0) + 1e-6
            s[-1] = max(s[-1] / 2.5, 1e-6)  # how high a voice is says the most
            lab, order = AgglomerativeClustering(n_clusters=n).fit_predict((X - X.mean(0)) / s), {}
            for i, v in zip(have, lab):
                out[i] = order.setdefault(int(v), len(order))
        return {"l": out}
    return studio_media._start(uid, "who", work)


def hits(mid: str) -> dict:
    """The beats of a song and how strong each one is (0..1)."""
    import numpy as np
    from . import studio_ai
    r = studio_ai.beats_of(mid)
    x = _pcm(studio.media()[mid]["path"], 16000)
    v = [float(np.sqrt((x[max(0, int(t * 16000) - 400): int(t * 16000) + 1600] ** 2).mean() + 1e-12)) if int(t * 16000) < len(x) else 0.0 for t in r["beats"]]
    top = max(v or [1]) or 1
    return {**r, "force": [round(q / top, 3) for q in v]}


def spoken(ids: list, lang: str, engine: str, uid: str, admin: bool) -> dict:
    """What is said in the files, word by word, with the breaths and the sounds that are no words."""
    from . import studio_ai
    ids = list(dict.fromkeys(ids))[:60]
    for i in ids:
        _own(i, uid, admin)
    ids = [i for i in ids if studio.media()[i]["kind"] != "image" and (studio.media()[i]["kind"] == "audio" or studio.media()[i].get("has_audio"))]
    if not ids:
        raise Problem("Nothing here can be heard.")

    def work(j):
        w, b, u = {}, {}, {}
        for k, i in enumerate(ids):
            if j["stop"]:
                break
            j.update(pct=round(100 * k / len(ids)), step=f"Listening to {studio.media()[i]['name'][:60]}")
            l = studio_ai.words_of(i, lang, engine)
            w[i] = []
            for x in l:  # "$10" and ",000" are one word
                if w[i] and re.match(r"[^\w\s$€£₹\u09f3(\"'“‘-]", x["w"].strip()):
                    w[i][-1][1:] = [round(x["e"], 3), w[i][-1][2].rstrip() + x["w"].strip()]
                else:
                    w[i].append([round(x["s"], 3), round(x["e"], 3), x["w"]])
            b[i] = [q for q in breaths(i, uid, admin)["l"] if not any(x["s"] < q[1] - 0.06 and x["e"] > q[0] + 0.06 for x in l)]
            u[i] = [q for q in unsaid(_pcm(studio.media()[i]["path"], 16000), l) if not any(x[0] < q[1] and x[1] > q[0] for x in b[i])]
        return {"w": w, "b": b, "u": u}
    return studio_media._start(uid, "spoken", work)


def focus(mid: str, a: float, b: float, w: int, h: int, uid: str, admin: bool) -> dict:
    """Which part of the picture to keep when it is cut to another shape: the face, or what stands out."""
    from . import studio_ai
    it = _own(mid, uid, admin)
    if it["kind"] == "audio":
        raise Problem("This is a sound.")
    a = min(max(0.0, a), max(0.0, it.get("duration", 0) - 0.2))
    x, y, face = studio_ai.subject(Path(it["path"]), a if it["kind"] != "image" else 0, max(a + 0.2, b) if it["kind"] != "image" else 0.2, it["w"], it["h"])
    fx, fy = studio_ai.focus_for(it["w"], it["h"], w, h, x, y, face)
    return {"fx": fx, "fy": fy, "face": bool(face)}


def beep(hz: float, uid: str) -> dict:
    """Twenty seconds of an even tone, to put over a word."""
    folder = studio.DERIVED / "tones"
    folder.mkdir(parents=True, exist_ok=True)
    out = folder / f"Bleep {hz:g} Hz.wav"
    if not out.exists():
        studio._ff(["-f", "lavfi", "-i", f"sine=frequency={hz:g}:sample_rate=48000:duration=20", "-af", "volume=-2dB", "-ac", "2", "-c:a", "pcm_s16le"], out, "make the tone")
    return {"media": _add(out, uid)}


def mouth(mid: str, a: float, b: float, uid: str, admin: bool) -> dict:
    """Where the mouth of the biggest face is: {box, path} like the shapes of `private`."""
    import cv2
    import mediapipe as mp
    from mediapipe.tasks import python as mpt
    from mediapipe.tasks.python import vision
    from .studio_fix import MP_DIR
    it, model = _own(mid, uid, admin), MP_DIR / "face_landmarker.task"
    if it["kind"] != "video":
        raise Problem("Choose a video.")
    if not model.is_file():
        raise Problem("The face model is not downloaded yet. Open AI Tools, Face & body, and get it there.")
    det = vision.FaceLandmarker.create_from_options(vision.FaceLandmarkerOptions(base_options=mpt.BaseOptions(model_asset_path=str(model)), num_faces=3, min_face_detection_confidence=0.4))
    seen = []
    try:
        a = max(0.0, min(a, it["duration"] - 0.05))
        b = min(max(b, a + 0.05), it["duration"], a + 30)
        cap = cv2.VideoCapture(it["path"])
        fps = cap.get(cv2.CAP_PROP_FPS) or 30
        cap.set(cv2.CAP_PROP_POS_MSEC, a * 1000)
        while True:
            ok, fr = cap.read()
            t = cap.get(cv2.CAP_PROP_POS_MSEC) / 1000
            if not ok or t > b + 0.5 / fps:
                break
            r = det.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=cv2.cvtColor(fr, cv2.COLOR_BGR2RGB))).face_landmarks
            if r:
                f = max(r, key=lambda q: max(p.x for p in q) - min(p.x for p in q))
                p = [f[q] for q in (61, 291, 0, 17, 37, 267, 84, 314)]
                x0, x1, y0, y1 = min(q.x for q in p), max(q.x for q in p), min(q.y for q in p), max(q.y for q in p)
                w = (x1 - x0) * 1.5
                h = max(y1 - y0, (x1 - x0) * it["w"] / it["h"] * 0.45) * 1.5
                seen.append((t, "mouth", (x0 + x1 - w) / 2, (y0 + y1 - h) / 2, w, h))
        cap.release()
    finally:
        det.close()
    got = follow(seen)
    if not got:
        raise Problem("No face was found in this part.")
    return {"found": got}


def titles(asst, texts: list) -> dict:
    """A short headline for each piece of speech, by the language model on this PC; without one, its first words."""
    texts = [" ".join(str(x or "").split())[:900] for x in texts][:20]
    plain = [" ".join(re.split(r"(?<=[.!?।])\s", x)[0].split()[:9]).rstrip(".,;:") for x in texts]
    try:
        from . import translate as tr
        from . import workspace as wsp
        main = asst.brain.model if asst and asst.brain else ""
        local = [x["value"] for x in wsp.models(main, online=False) if x["value"] != "auto" and not x.get("online") and "coder" not in x["value"] and "embed" not in x["value"]]
        use = main if main in local else (local[0] if local else "")
        if not use or not texts:
            return {"l": plain, "by": ""}
        raw = tr._run_chat(asst, use, [{"role": "system", "content": "You write headlines for short vertical videos. For each numbered transcript write one honest, curious headline of at most 8 words, in the language of that transcript, "
                                        'without hashtags, emoji or quotation marks. Reply ONLY with JSON: {"lines": ["...", "..."]} with one entry per transcript.'},
                                       {"role": "user", "content": "\n".join(f"{k + 1}. {x}" for k, x in enumerate(texts))}])
        got = tr._parse_json_reply(raw, "lines").get("lines")
        if isinstance(got, list) and len(got) == len(texts):
            return {"l": [" ".join(str(g).split()).strip('"')[:90] or p for g, p in zip(got, plain)], "by": use}
    except Exception:  # the first words are good enough
        pass
    return {"l": plain, "by": ""}


def sharp(mid: str, count: int, uid: str, admin: bool) -> dict:
    """The clearest moments of a video: sharp, well lit, with a face when there is one, and different from each other."""
    import cv2
    it = _own(mid, uid, admin)
    if it["kind"] != "video":
        raise Problem("Choose a video.")
    cap = cv2.VideoCapture(it["path"])
    casc = cv2.CascadeClassifier(cv2.data.haarcascades + "haarcascade_frontalface_default.xml")
    n, d, got = 60, it["duration"], []
    for i in range(n):
        t = d * (i + 0.5) / n
        cap.set(cv2.CAP_PROP_POS_MSEC, t * 1000)
        ok, img = cap.read()
        if not ok:
            continue
        k = 640 / max(img.shape[:2])
        g = cv2.cvtColor(cv2.resize(img, None, fx=k, fy=k, interpolation=cv2.INTER_AREA), cv2.COLOR_BGR2GRAY)
        s, light = cv2.Laplacian(g, cv2.CV_64F).var(), g.mean()
        f = casc.detectMultiScale(g, 1.15, 7, minSize=(50, 50))
        got.append((t, s, (0.35 if light < 35 or light > 225 else 1) * min(1, g.std() / 45) * (1.6 if len(f) else 1), len(f), cv2.resize(g, (16, 9)).astype(float)))
    cap.release()
    if not got:
        raise Problem("This video could not be read.")
    top, pick = max(q[1] for q in got) or 1, []
    for t, s, w, f, small in sorted(got, key=lambda q: -((q[1] / top) ** 0.5 * q[2])):
        if all(abs(small - p[3]).mean() > 9 for p in pick):
            pick.append((t, (s / top) ** 0.5 * w, f, small))
        if len(pick) >= count:
            break
    return {"l": [{"t": round(t, 3), "score": round(min(1, s / 1.6) * 100), "face": bool(f)} for t, s, f, _ in pick]}


def cut_person(data: bytes) -> dict:
    """The person of a picture without the background, as a PNG (for thumbnails)."""
    import io
    from PIL import Image
    from . import cutout
    if len(data) > 30_000_000:
        raise Problem("This picture is too large.")
    if not cutout.installed():
        raise Problem("The background remover is not on this PC yet. Get it once in AI Tools, Remove background.")
    try:
        im = Image.open(io.BytesIO(data)).convert("RGB")
    except Exception:
        raise Problem("This picture could not be read.")
    im.thumbnail((2560, 2560))
    out = io.BytesIO()
    cutout.cut_pil(im).save(out, "PNG")
    return {"png": base64.b64encode(out.getvalue()).decode()}


# ── stock libraries ──────────────────────────────────────────────────────────
STOCK = {
    "openverse": {"name": "Openverse", "kinds": ["image", "audio", "cutout"], "key": False, "site": "openverse.org"},
    "commons": {"name": "Wikimedia Commons", "kinds": ["image", "video", "audio"], "key": False, "site": "commons.wikimedia.org"},
    "pexels": {"name": "Pexels", "kinds": ["image", "video"], "key": True, "site": "pexels.com/api"},
    "pixabay": {"name": "Pixabay", "kinds": ["image", "video", "cutout"], "key": True, "site": "pixabay.com/api/docs"},
}
_found: dict[str, dict] = {}  # what a search returned: only these addresses can be downloaded
_KEYS = ("stock_pexels", "stock_pixabay")


class Busy(Problem):
    """The library asks for a longer pause than a person waits for."""


_rest: dict[str, float] = {}  # a library that asked for a pause -> when it may be asked again
TRIES, LONGEST = 5, 20.0


def _pause(n: int, r=None) -> float:
    """How long to wait before try n + 1: what the library says, or 1.5, 3, 6, 12 seconds and a little more, so that not everybody comes back at once."""
    said = str(r.headers.get("retry-after") or "") if r is not None else ""
    return float(said) if re.fullmatch(r"\d{1,6}", said) and float(said) else 1.5 * 2 ** n * (1 + secrets.randbelow(250) / 1000)


def _wait(host: str, secs: float, last: bool, j: dict | None = None) -> None:
    if last or secs > LONGEST:
        mins = round(secs / 60)
        raise Busy(f"{host} is busy and asks to wait {f'about {mins} minutes' if mins > 1 else 'a little'}.")
    end = time.time() + secs
    while (left := end - time.time()) > 0:
        if j and j.get("stop"):
            raise Problem("Stopped.")
        time.sleep(min(0.5, left) if j else left)


def _open(url: str, j: dict | None = None, **kw):
    """Asks a library as its rules want it: with the studio's name, and again after a pause when it is busy."""
    import requests
    from urllib.parse import urlsplit
    host = urlsplit(url).hostname or ""
    for n in range(TRIES):
        if (left := _rest.get(host, 0) - time.time()) > 0:
            _wait(host, left, False, j)
        try:
            r = requests.get(url, **{"timeout": 20, **kw, "headers": {"User-Agent": AGENT, **(kw.get("headers") or {})}})
        except requests.RequestException:
            if n:  # no connection: once more, then say so
                raise
            _wait(host, _pause(0), False, j)
            continue
        if r.status_code not in (429, 500, 502, 503, 504):
            return r
        secs = _pause(n, r)
        r.close()
        if r.status_code == 429:
            _rest[host] = time.time() + secs
        elif n == TRIES - 1:
            return r
        _wait(host, secs, n == TRIES - 1, j)


def _get(url: str, params: dict | None = None, headers: dict | None = None) -> dict:
    import requests
    try:
        r = _open(url, params=params, headers=headers)
    except requests.RequestException:
        raise Problem("The library did not answer. Check the internet connection.")
    if r.status_code in (401, 403):
        raise Problem("The library did not accept this key." if "Authorization" in (headers or {}) or "key" in (params or {}) else f"The library refused the question ({r.status_code}).")
    if r.status_code != 200:
        raise Problem(f"The library answered with an error ({r.status_code}).")
    try:
        return r.json()
    except ValueError:
        raise Problem("The library sent something unreadable.")


def stock_state(uid: str) -> dict:
    c = conf(uid)
    return {"l": [{"id": k, "name": v["name"], "kinds": v["kinds"], "site": v["site"], "key": v["key"], "ready": not v["key"] or bool(c.get("stock_" + k))} for k, v in STOCK.items()]}


def stock_key(uid: str, who: str, key: str) -> dict:
    if not STOCK.get(who, {}).get("key"):
        raise Problem("This library needs no key.")
    key = key.strip()
    if key and not re.fullmatch(r"[\w.-]{10,120}", key):
        raise Problem("This does not look like a key.")
    _keep(uid, **{"stock_" + who: secure.seal(key) if key else ""})
    return stock_state(uid)


def _commons(q: str, page: int) -> dict:
    """The files of one page of results of Wikimedia Commons. It has two searches: the newer one is hardly ever busy but only counts from
    the start, the older one answers "too busy" more often than not."""
    api = "https://commons.wikimedia.org/w/api.php"
    about = {"action": "query", "format": "json", "prop": "imageinfo", "iiprop": "url|size|mime|extmetadata", "iiurlwidth": 330, "iiextmetadatafilter": "Artist|LicenseShortName"}
    if page <= 5:
        try:
            l = [x for x in _get("https://commons.wikimedia.org/w/rest.php/v1/search/page", {"q": q, "limit": page * 20}).get("pages") or [] if str(x.get("key", "")).startswith("File:")][(page - 1) * 20:]
            if not l:
                return {}
            r = _get(api, {**about, "pageids": "|".join(str(x["id"]) for x in l)})
            for n, x in enumerate(l):
                r.get("query", {}).get("pages", {}).get(str(x["id"]), {})["index"] = n
            if not r.get("error"):
                return r
        except Busy:
            raise
        except (Problem, KeyError):
            pass  # the older search
    for n in range(TRIES):
        r = _get(api, {**about, "generator": "search", "gsrnamespace": 6, "gsrlimit": 20, "gsroffset": (page - 1) * 20, "gsrsearch": q})
        if not r.get("error"):
            break
        said = str(r["error"].get("code"))[:60]
        if "busy" not in said and "ratelimited" not in said:
            raise Problem(f"The library answered with an error ({said}).")
        _wait("commons.wikimedia.org", _pause(n), n == TRIES - 1)
    return r


def stock(uid: str, who: str, kind: str, q: str, page: int) -> dict:
    p = STOCK.get(who)
    if not p or kind not in p["kinds"]:
        raise Problem("This library does not have that kind of file.")
    q = " ".join(q.split())[:100]
    if not q:
        raise Problem("Type what to look for.")
    key = secure.unseal(conf(uid).get("stock_" + who) or "") if p["key"] else ""
    if p["key"] and not key:
        raise Problem(f"Add your free {p['name']} key first.")
    page, l = max(1, min(50, page)), []

    def put(i, name, thumb, url, w=0, h=0, secs=0, by="", lic="", page_url="", ext=""):
        if url and str(url).startswith("https://"):
            l.append({"id": f"{who}-{kind}-{i}", "name": (str(name or q))[:80], "thumb": thumb if str(thumb or "").startswith("https://") else "", "url": url, "w": int(w or 0), "h": int(h or 0), "secs": round(float(secs or 0), 1),
                      "by": str(by or "")[:80], "lic": str(lic or "")[:60], "page": str(page_url or "")[:300], "ext": ext, "kind": kind, "who": who})
    if who == "openverse":
        r = _get(f"https://api.openverse.org/v1/{'audio' if kind == 'audio' else 'images'}/", {"q": q, "page": page, "page_size": 20, "license_type": "commercial,modification", **({"extension": "png", "category": "illustration,digitized_artwork"} if kind == "cutout" else {})})
        for x in r.get("results") or []:
            put(x.get("id"), x.get("title"), x.get("thumbnail") if kind != "audio" else "", x.get("url"), x.get("width"), x.get("height"), (x.get("duration") or 0) / 1000, x.get("creator"), f"CC {str(x.get('license') or '').upper()} {x.get('license_version') or ''}".strip(), x.get("foreign_landing_url"))
    elif who == "commons":
        r = _commons(f"{q} filetype:{'bitmap' if kind == 'image' else kind}", page)
        for x in sorted((r.get("query") or {}).get("pages", {}).values(), key=lambda x: x.get("index", 0)):
            i = (x.get("imageinfo") or [{}])[0]
            m, plain = i.get("extmetadata") or {}, lambda v: re.sub(r"<[^>]+>", "", str((v or {}).get("value") or "")).strip()
            put(x.get("pageid"), re.sub(r"^File:|\.\w+$", "", x.get("title") or ""), i.get("thumburl"), i.get("url"), i.get("width"), i.get("height"), i.get("duration"), plain(m.get("Artist")), plain(m.get("LicenseShortName")), i.get("descriptionurl"))
    elif who == "pexels":
        h = {"Authorization": key}
        if kind == "video":
            for x in _get("https://api.pexels.com/videos/search", {"query": q, "page": page, "per_page": 20}, h).get("videos") or []:
                f = sorted((v for v in x.get("video_files") or [] if v.get("file_type") == "video/mp4" and min(v.get("width") or 0, v.get("height") or 0) <= 1100), key=lambda v: -(v.get("width") or 0))
                if f:
                    put(x.get("id"), str(x.get("url") or "").rstrip("/").split("/")[-1].replace("-", " "), x.get("image"), f[0]["link"], f[0].get("width"), f[0].get("height"), x.get("duration"), (x.get("user") or {}).get("name"), "Pexels license", x.get("url"), ".mp4")
        else:
            for x in _get("https://api.pexels.com/v1/search", {"query": q, "page": page, "per_page": 20}, h).get("photos") or []:
                put(x.get("id"), x.get("alt"), (x.get("src") or {}).get("medium"), (x.get("src") or {}).get("large2x"), x.get("width"), x.get("height"), 0, x.get("photographer"), "Pexels license", x.get("url"), ".jpg")
    else:
        r = _get("https://pixabay.com/api/" + ("videos/" if kind == "video" else ""), {"key": key, "q": q, "page": page, "per_page": 20, "safesearch": "true", **({"colors": "transparent"} if kind == "cutout" else {})})
        for x in r.get("hits") or []:
            v = ((x.get("videos") or {}).get("medium") or {}) if kind == "video" else {}
            put(x.get("id"), x.get("tags"), v.get("thumbnail") or x.get("webformatURL"), v.get("url") or x.get("largeImageURL"), v.get("width") or x.get("imageWidth"), v.get("height") or x.get("imageHeight"), x.get("duration"), x.get("user"), "Pixabay license", x.get("pageURL"), ".mp4" if kind == "video" else "")
    with _lock:
        while len(_found) > 2000:
            _found.pop(next(iter(_found)))
        for x in l:
            _found[f"{uid}:{x['id']}"] = x
    return {"l": [{k: v for k, v in x.items() if k not in ("url", "ext")} for x in l], "more": len(l) >= 18}


_MIME = {"image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp", "image/gif": ".gif", "video/mp4": ".mp4", "video/webm": ".webm", "video/quicktime": ".mov", "audio/mpeg": ".mp3", "audio/mp3": ".mp3", "audio/ogg": ".ogg", "application/ogg": ".ogg",
         "audio/wav": ".wav", "audio/x-wav": ".wav", "audio/flac": ".flac", "audio/x-flac": ".flac", "video/ogg": ".ogv", "audio/mp4": ".m4a"}


def _public(url: str) -> bool:
    """An https address on the open internet, not a machine in this house."""
    import ipaddress
    import socket
    from urllib.parse import urlsplit
    u = urlsplit(url)
    if u.scheme != "https" or not u.hostname:
        return False
    try:
        return all(ipaddress.ip_address(i[4][0].split("%")[0]).is_global for i in socket.getaddrinfo(u.hostname, 443, proto=socket.IPPROTO_TCP))
    except (OSError, ValueError):
        return False


def _fetch(url: str, out: Path, most: int, j: dict | None = None, again: bool = False) -> str:
    """Downloads one file, following redirects only to public addresses; returns its type."""
    import requests
    from urllib.parse import urljoin
    for _ in range(5):
        if not _public(url):
            raise Problem("This address cannot be used.")
        try:
            r = _open(url, j, timeout=30, stream=True, allow_redirects=False)
        except requests.RequestException:
            raise Problem("The file could not be downloaded.")
        if r.is_redirect:
            url = urljoin(url, r.headers["location"])
            continue
        if r.status_code != 200:
            raise Problem(f"The file could not be downloaded ({r.status_code}).")
        n, all_ = 0, int(r.headers.get("content-length") or 0)
        try:
            with out.open("wb") as f:
                for part in r.iter_content(1 << 18):
                    n += len(part)
                    if n > most or (j and j.get("stop")):
                        break
                    f.write(part)
                    if j is not None and all_:
                        j["pct"] = round(min(95, 95 * n / all_), 1)
        except requests.RequestException:
            if again:
                raise Problem("The connection was lost during the download.")
            return _fetch(url, out, most, j, True)
        if n > most:
            out.unlink(missing_ok=True)
            raise Problem(f"The file is larger than {most >> 20} MB.")
        return r.headers.get("content-type", "").split(";")[0].strip().lower()
    raise Problem("The file could not be downloaded.")


def stock_add(uid: str, i: str) -> dict:
    x = _found.get(f"{uid}:{i}")
    if not x:
        raise Problem("Search again, then add it.")

    def work(j):
        j["step"] = "Downloading"
        d = studio.DERIVED / "stock"
        d.mkdir(parents=True, exist_ok=True)
        name = _safe(x["name"], 50) or x["kind"]
        tmp = d / (secrets.token_hex(6) + ".part")
        try:
            t = _fetch(x["url"], tmp, 600 << 20, j)
            if j["stop"]:
                raise Problem("Stopped.")
            ext = x["ext"] or _MIME.get(t) or Path(x["url"].split("?")[0]).suffix.lower()
            if ext not in studio.VIDEO_EXT | studio.AUDIO_EXT | studio.IMAGE_EXT | {".ogv"}:
                raise Problem("This kind of file cannot be opened here.")
            out = d / f"{name} {hashlib.sha1(x['url'].encode()).hexdigest()[:6]}{ext}"
            if ext in (".webm", ".ogv") and x["kind"] == "video":
                j["step"], out = "Making it easy to edit", out.with_suffix(".mp4")
                _ff(j, ["-i", str(tmp), "-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-pix_fmt", "yuv420p", "-vf", "scale=trunc(iw/2)*2:trunc(ih/2)*2", "-c:a", "aac", "-b:a", "192k", str(out)], x["secs"], 0, 98)
            else:
                os.replace(tmp, out)
        finally:
            tmp.unlink(missing_ok=True)
        return {"media": _add(out, uid), "credit": {"name": x["name"], "by": x["by"], "lic": x["lic"], "page": x["page"], "who": STOCK[x["who"]]["name"]}}
    return studio_media._start(uid, "stock", work)


# ── fonts ────────────────────────────────────────────────────────────────────
FONTS = ROOT / "fonts"
_FONT_EXT = (".ttf", ".otf", ".woff2", ".woff", ".ttc")


def _font_info(p: Path, number: int = 0) -> dict | None:
    from fontTools.ttLib import TTFont
    try:
        f = TTFont(str(p), fontNumber=number, lazy=True)
        n = f["name"]
        fam = n.getDebugName(16) or n.getDebugName(1)
        o = {"family": str(fam or "").strip()[:60], "style": str(n.getDebugName(17) or n.getDebugName(2) or "")[:40], "weight": int(f["OS/2"].usWeightClass) if "OS/2" in f else 400,
             "italic": bool(f["OS/2"].fsSelection & 1) if "OS/2" in f else False, "embed": not (f["OS/2"].fsType & 0x0002) if "OS/2" in f else True, "var": "fvar" in f}
        f.close()
        return o if re.fullmatch(r"[\w .&+'-]{1,60}", o["family"]) else None
    except Exception:
        return None


def fonts(uid: str) -> dict:
    """The fonts this person added, and the font families of this PC."""
    idx = studio._read(FONTS / "index.json") or {}
    fams: set[str] = set()
    if os.name == "nt":
        import winreg
        for root in (winreg.HKEY_LOCAL_MACHINE, winreg.HKEY_CURRENT_USER):
            try:
                with winreg.OpenKey(root, r"SOFTWARE\Microsoft\Windows NT\CurrentVersion\Fonts") as k:
                    for i in range(winreg.QueryInfoKey(k)[1]):
                        n = re.sub(r"\s*\((TrueType|OpenType|All res|VGA res|Type 1)\)\s*$", "", winreg.EnumValue(k, i)[0])
                        for one in n.split(" & "):
                            one = re.sub(r"(\s+(Thin|Extra|Ultra|Light|Semi|Demi|Regular|Medium|Bold|Heavy|Black|Italic|Oblique|Semibold|SemiBold|ExtraBold|ExtraLight|Semilight|Extrabold|Book))+$", "", one).strip()
                            if one and not re.search(r"\d,\d|^\W", one):
                                fams.add(one)
            except OSError:
                pass
    mine = [{"id": k, **{q: v[q] for q in ("family", "style", "weight", "italic", "embed", "file")}} for k, v in idx.items() if v.get("owner") == uid]
    return {"mine": sorted(mine, key=lambda v: (v["family"].lower(), v["weight"])), "pc": sorted(fams, key=str.lower)}


def font_add(uid: str, name: str, data: bytes, how: str = "") -> dict:
    ext = Path(name).suffix.lower()
    if ext not in _FONT_EXT or not 100 < len(data) < 30 << 20:
        raise Problem("Choose a TTF, OTF or WOFF font under 30 MB.")
    FONTS.mkdir(parents=True, exist_ok=True)
    i = hashlib.sha1(data + uid.encode()).hexdigest()[:12]
    f = FONTS / (i + ext)
    f.write_bytes(data)
    o = _font_info(f)
    if not o:
        f.unlink(missing_ok=True)
        raise Problem("This font could not be read.")
    with _lock:
        idx = studio._read(FONTS / "index.json") or {}
        if sum(1 for v in idx.values() if v.get("owner") == uid) >= 300:
            raise Problem("There are already 300 fonts here. Remove some first.")
        idx[i] = {**o, "owner": uid, "file": _safe(Path(name).name, 80), "ext": ext, "from": how, "at": round(time.time(), 1)}
        studio._write(FONTS / "index.json", idx)
    return fonts(uid)


def font_remove(uid: str, i: str) -> dict:
    with _lock:
        idx = studio._read(FONTS / "index.json") or {}
        if idx.get(i, {}).get("owner") != uid:
            raise Problem("Not found.")
        v = idx.pop(i)
        studio._write(FONTS / "index.json", idx)
    (FONTS / (i + v["ext"])).unlink(missing_ok=True)
    return fonts(uid)


def font_google(uid: str, family: str) -> dict:
    """Gets one family (normal and bold) from Google Fonts. Google sees the name of the font, nothing of the project."""
    import requests
    family = " ".join(family.split())
    if not re.fullmatch(r"[A-Za-z0-9 ]{2,40}", family):
        raise Problem("Type the name of a Google font, for example Poppins.")
    got = None
    for wght in (":wght@400;700", ""):
        try:
            r = requests.get("https://fonts.googleapis.com/css2?family=" + family.replace(" ", "+") + wght, headers={"User-Agent": AGENT}, timeout=20)
        except requests.RequestException:
            raise Problem("Google Fonts did not answer. Check the internet connection.")
        urls = re.findall(r"url\((https://fonts\.gstatic\.com/[^)]+\.(?:ttf|otf|woff2?))\)", r.text) if r.status_code == 200 else []
        for u in dict.fromkeys(urls):
            tmp = _made("font" + Path(u).suffix)
            _fetch(u, tmp, 30 << 20)
            got = font_add(uid, f"{family}{Path(u).suffix}", tmp.read_bytes(), "Google Fonts")
            tmp.unlink(missing_ok=True)
        if got:
            return got
    raise Problem(f"Google Fonts has no font named {family}.")


def font_file(i: str, uid: str | None = None) -> Path | None:
    """A person's own font. The file's name comes from our list, never from the request."""
    for k, v in (studio._read(FONTS / "index.json") or {}).items():
        if k == i and _ID.fullmatch(k) and (uid is None or v.get("owner") == uid):
            f = FONTS / (k + v["ext"])
            return f if f.is_file() else None
    return None


def fonts_of(pr: dict) -> set[str]:
    """Every font family a project's texts and graphics ask for by name."""
    out = {t.get("font") for t in pr.get("texts") or []}

    def walk(v):
        if isinstance(v, dict):
            if v.get("k") in ("text", "show") and isinstance(v.get("p"), dict):
                out.add(v["p"].get("fn"))
            for x in v.values():
                walk(x)
        elif isinstance(v, list) and v and isinstance(v[0], (dict, list)):
            for x in v:
                walk(x)
    for k in ("clips", "overlays", "adjust", "groups", "gtl", "gshare"):
        walk(pr.get(k))
    return {f for f in out if f and f not in studio.FONTS}


def font_files(pr: dict) -> list[tuple[dict, Path]]:
    fams, uid = fonts_of(pr), pr.get("owner", "")
    idx = studio._read(FONTS / "index.json") or {} if fams else {}
    return [(v, FONTS / (k + v["ext"])) for k, v in idx.items() if v.get("owner") == uid and v["family"] in fams and (FONTS / (k + v["ext"])).is_file()]


def font_css(pr: dict, folder: Path) -> str:
    """@font-face rules for the export page: a person's own fonts come from their files, others from this PC."""
    out, have = "", set()
    for v, f in font_files(pr):
        (folder / "assets").mkdir(parents=True, exist_ok=True)
        shutil.copy2(f, folder / "assets" / f"font_{f.name}")
        have.add(v["family"])
        out += f"@font-face{{font-family:\"{v['family']}\";font-weight:{'100 900' if v.get('var') else v['weight']};font-style:{'italic' if v['italic'] else 'normal'};src:url('assets/font_{f.name}')}}"
    for fam in fonts_of(pr) - have:
        for w, name in ((400, ""), (700, " Bold")):
            out += f"@font-face{{font-family:\"{fam}\";font-weight:{w};src:local('{fam}{name}')" + (f",local('{fam}')" if name else "") + "}"
    return out


# ── repairs ──────────────────────────────────────────────────────────────────
def frame_times(path: str, secs: float = 60) -> dict:
    """How even the frames of a video are."""
    r = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "packet=pts_time", "-read_intervals", f"%+{secs:g}", "-of", "csv=p=0", path], capture_output=True, text=True, creationflags=NO_WINDOW)
    t = sorted(float(x.strip(",")) for x in r.stdout.split() if re.fullmatch(r"-?[\d.]+,?", x))
    d = sorted(b - a for a, b in zip(t, t[1:]) if b > a)
    if len(d) < 10:
        return {"vfr": False, "fps": 0, "min": 0, "max": 0, "odd": 0}
    mid = d[len(d) // 2]
    odd = sum(1 for x in d if abs(x - mid) > max(0.0025, mid * 0.12)) / len(d)
    avg = (len(t) - 1) / (t[-1] - t[0])
    return {"vfr": odd > 0.01, "fps": round(avg, 3), "min": round(1 / d[-1], 2), "max": round(1 / d[0], 2), "odd": round(odd * 100, 1)}


_even: dict[str, dict] = {}


def vfr(ids: list, uid: str, admin: bool) -> dict:
    out = []
    for mid in ids[:200]:
        it = _own(str(mid), uid, admin)
        if it["kind"] != "video" or not Path(it["path"]).is_file():
            continue
        k = f"{mid}:{Path(it['path']).stat().st_mtime}"
        r = _even.get(k) or _even.setdefault(k, frame_times(it["path"]))
        near = min((24, 25, 30, 50, 60), key=lambda f: abs(f - r["fps"])) if r["fps"] else 30
        out.append({"id": mid, "name": it["name"], **r, "to": near})
    return {"l": out}


def cfr(ids: list, fps: float, uid: str, admin: bool) -> dict:
    """Even copies of videos with uneven frame times (screen and phone recordings), with the sound kept in step."""
    its = [(str(m), _own(str(m), uid, admin)) for m in ids[:50]]

    def work(j):
        out = {}
        for n, (mid, it) in enumerate(its):
            r = frame_times(it["path"])
            f = int(fps) if fps else min((24, 25, 30, 50, 60), key=lambda q: abs(q - (r["fps"] or 30)))
            j["step"] = f"Making {it['name'][:60]} even"
            p = _made(f"{_safe(Path(it['name']).stem, 60)} {f} fps.mp4")
            _ff(j, ["-i", it["path"], "-map", "0:v:0", "-map", "0:a:0?", "-vf", f"fps={f}:round=near", "-fps_mode", "cfr", "-c:v", "libx264", "-preset", "fast", "-crf", "16", "-pix_fmt", "yuv420p", "-af", "aresample=async=1000:first_pts=0", "-c:a", "aac", "-b:a", "256k", "-movflags", "+faststart", str(p)],
                it["duration"], 100 * n / len(its), 100 * (n + 1) / len(its))
            out[mid] = _add(p, uid)
        return {"swap": out}
    return studio_media._start(uid, "cfr", work)


def _lag(x, y, sr: int, most: float) -> tuple[float, float]:
    """How many seconds later y is than x, and how sure that is."""
    import numpy as np
    n = 1 << int(np.ceil(np.log2(len(x) + len(y))))
    X, Y = np.fft.rfft(x, n), np.fft.rfft(y, n)
    g = Y * np.conj(X)
    c = np.fft.irfft(g / (np.abs(g) + 1e-9), n)
    m = min(int(most * sr), n // 2 - 1, max(len(x), len(y)))  # further than that the two do not touch
    c = np.r_[c[-m:], c[:m + 1]]
    k = int(np.argmax(c))
    p = 0.0
    if 0 < k < len(c) - 1:
        a, b, q = c[k - 1], c[k], c[k + 1]
        p = 0.5 * (a - q) / (a - 2 * b + q) if abs(a - 2 * b + q) > 1e-12 else 0
    return (k + p - m) / sr, float(c[k] / (np.std(c) + 1e-12))


def drift(cam: str, rec: str, uid: str, admin: bool) -> dict:
    """Two recorders of one scene, each with its own clock: where the second one starts, and how much faster it runs."""
    a, b = _own(cam, uid, admin), _own(rec, uid, admin)
    sr = 8000
    x, y = _pcm(a["path"], sr, 0, 5400), _pcm(b["path"], sr, 0, 5400)
    if min(len(x), len(y)) < sr * 20:
        raise Problem("Both recordings must have sound and be at least 20 seconds long.")
    from numpy import median
    off, sure = _lag(x, y, sr, min(600, max(len(x), len(y)) / sr))
    if sure < 12:
        raise Problem("These two recordings do not sound like the same scene.")
    w, pts = 12 * sr, []
    last = min(len(x), len(y) - int(off * sr)) - w
    for i in range(24):
        s = int(max(0, -off * sr) + (last - max(0, -off * sr)) * i / 23)
        k = s + int(round(off * sr))
        if s < 0 or k < 0 or k + w > len(y) or s + w > len(x):
            continue
        d, q = _lag(x[s:s + w], y[k:k + w], sr, 1.5)
        if q > 10:
            pts.append((s / sr, off + d))
    if len(pts) < 4:
        raise Problem("Too little clear sound to measure the clocks.")
    sl = median([(q[1] - p[1]) / (q[0] - p[0]) for i, p in enumerate(pts) for q in pts[i + 1:] if q[0] - p[0] > 5])
    at = median([o - sl * t for t, o in pts])
    secs = min(len(x), len(y)) / sr
    return {"offset": round(float(at), 4), "ppm": round(float(sl) * 1e6, 1), "late": round(float(sl) * secs, 3), "secs": round(secs, 1), "points": [[round(t, 1), round(float(o - at), 4)] for t, o in pts]}


def undrift(rec: str, ppm: float, uid: str, admin: bool) -> dict:
    """The second recording, stretched by a hair so its clock runs like the camera's. The steps are 5 parts in a million fine: under half a frame an hour."""
    it = _own(rec, uid, admin)
    k = 1 + max(-20000, min(20000, ppm)) / 1e6

    def work(j):
        j["step"] = "Correcting the clock"
        p = _made(f"{_safe(Path(it['name']).stem, 60)} in step.wav")
        _ff(j, ["-i", it["path"], "-vn", "-af", f"aresample=192000,asetrate={round(192000 * k)},aresample=48000", "-c:a", "pcm_s24le", str(p)], it["duration"])
        return {"media": _add(p, uid)}
    return studio_media._start(uid, "drift", work)


def loop(mid: str, a: float, b: float, over: float, uid: str, admin: bool) -> dict:
    """A piece whose end melts into its own beginning, so it can repeat forever."""
    it = _own(mid, uid, admin)
    if it["kind"] == "image":
        raise Problem("A picture already repeats without a seam.")
    a, b = max(0, a), min(it["duration"], b or it["duration"])
    x = min(over, (b - a) / 2 - 0.05)
    if x < 0.05:
        raise Problem("This part is too short to loop.")

    def work(j):
        j["step"] = "Blending the seam"
        snd, vid = it["kind"] == "audio" or bool(it.get("has_audio")), it["kind"] == "video"
        p = _made(f"{_safe(Path(it['name']).stem, 60)} loop{'.mp4' if vid else '.wav'}")
        n = b - a - x  # the end [n, n+x] fades into the start [0, x]; the loop is the picture from x to the end of that fade
        f = []
        if vid:
            f += [f"[0:v]trim={a}:{b},setpts=PTS-STARTPTS,settb=AVTB,format=yuv420p,split[v1][v2]", f"[v1]trim={x}:{b - a},setpts=PTS-STARTPTS[m]", f"[v2]trim=0:{x},setpts=PTS-STARTPTS[s]", f"[m][s]xfade=transition=fade:duration={x}:offset={n - x}[v]"]
        if snd:
            f += [f"[0:a]atrim={a}:{b},asetpts=PTS-STARTPTS,asplit[a1][a2]", f"[a1]atrim={x}:{b - a},asetpts=PTS-STARTPTS[n]", f"[a2]atrim=0:{x},asetpts=PTS-STARTPTS[t]", f"[n][t]acrossfade=d={x}:c1=qsin:c2=qsin[a]"]
        _ff(j, ["-i", it["path"], "-filter_complex", ";".join(f), *(["-map", "[v]", "-c:v", "libx264", "-preset", "fast", "-crf", "16", "-r", str(round(frame_times(it["path"], 10)["fps"] or 30, 3))] if vid else []), *(["-map", "[a]"] + (["-c:a", "aac", "-b:a", "256k"] if vid else ["-c:a", "pcm_s24le"]) if snd else []),
                *(["-movflags", "+faststart"] if vid else []), str(p)], b - a)
        return {"media": _add(p, uid)}
    return studio_media._start(uid, "loop", work)


# ── small moving pictures ────────────────────────────────────────────────────
def small(v: dict, uid: str, admin: bool) -> dict:
    """A GIF or an animated WebP from a clip or an exported film, with its size kept under a limit when one is given."""
    src = _source(v, uid, admin)
    kind, fps, w, colors = "webp" if v.get("kind") == "webp" else "gif", int(_num(v.get("fps"), 2, 50, 15)), int(_num(v.get("w"), 64, 1920, 480)), int(_num(v.get("colors"), 4, 256, 128))
    dith, q, loops, most = v.get("dither") if v.get("dither") in ("none", "bayer", "floyd_steinberg", "sierra2_4a") else "sierra2_4a", int(_num(v.get("q"), 1, 100, 75)), int(_num(v.get("loop"), 0, 100, 0)), _num(v.get("mb"), 0, 200, 0)
    a, b = _num(v.get("a"), 0, 36000, 0), _num(v.get("b"), 0, 36000, 0)

    def work(j):
        secs = (b or studio.probe(src)["duration"]) - a
        if secs <= 0.05:
            raise Problem("This part is too short.")
        d, W, F, C, Q, n = _export_dir(uid, admin), w, fps, colors, q, 0
        out = studio_render_unique(d, _safe(v.get("name") or src.stem, 80) or "small", "." + kind)
        tmp = _made("small." + kind)
        while True:
            j["step"] = "Making the file" if not n else f"Making it smaller, try {n + 1}"
            s = f"fps={F},scale='min({W},iw)':-2:flags=lanczos"
            fc = f"{s},split[a][b];[a]palettegen=max_colors={C}:stats_mode=diff[p];[b][p]paletteuse=dither={dith}{':bayer_scale=3' if dith == 'bayer' else ''}:diff_mode=rectangle" if kind == "gif" else s
            enc = ["-loop", str(loops - 1 if loops else 0) if loops != 1 else "-1"] if kind == "gif" else ["-c:v", "libwebp_anim", "-quality", str(Q), "-compression_level", "5", "-loop", str(loops)]
            _ff(j, [*(["-ss", str(a)] if a else []), "-t", str(secs), "-i", str(src), "-an", "-filter_complex", fc, *enc, str(tmp)], secs, 0, 98)
            mb = tmp.stat().st_size / 1e6
            if not most or mb <= most or n >= 7:
                break
            k, n = most / mb, n + 1  # fewer colors first, then fewer frames, then a smaller picture
            if kind == "gif" and C > 48 and k > 0.6:
                C = max(48, int(C * k * 0.9))
            elif kind == "webp" and Q > 35:
                Q = max(30, int(Q * max(0.6, k)))
            elif F > 10 and k > 0.5:
                F = max(8, int(F * max(0.6, k)))
            else:
                W = max(120, int(W * max(0.5, k ** 0.5) * 0.95) // 2 * 2)
        shutil.move(str(tmp), out)
        return {"out": str(out), "mb": round(mb, 2), "w": W, "fps": F, "colors": C, "q": Q, "ok": not most or mb <= most}
    return studio_media._start(uid, "small", work)


def studio_render_unique(d: Path, base: str, ext: str) -> Path:
    from . import studio_render
    return studio_render._unique(d, base, ext)


def _export_dir(uid: str, admin: bool) -> Path:
    studio.OUT_DIR.mkdir(parents=True, exist_ok=True)
    return studio.OUT_DIR


def _source(v: dict, uid: str, admin: bool) -> Path:
    if v.get("media"):
        return Path(_own(str(v["media"]), uid, admin)["path"])
    from . import studio_render
    j = next((x for x in studio_render.queue(str(v.get("project") or ""), uid, admin) if x["id"] == v.get("job")), None)
    f = Path((j or {}).get("out") or "")
    if not j or not f.is_file():
        raise Problem("This export was not found.")
    return f


# ── are the files whole? ─────────────────────────────────────────────────────
def check(pid: str, deep: bool, uid: str, admin: bool) -> dict:
    """Opens every file of a project, and with `deep` reads each one to its end."""
    pr = studio.get(pid, uid, admin)
    ids = [m for m in sorted(studio._used(pr)) if m in studio.media()]

    def work(j):
        out, m = [], studio.media()
        for n, mid in enumerate(ids):
            if j["stop"]:
                break
            it, p = m[mid], Path(m[mid]["path"])
            j.update(step=f"Checking {it['name'][:60]}", pct=round(100 * n / max(1, len(ids)), 1))
            o = {"id": mid, "name": it["name"], "kind": it["kind"], "size": 0, "state": "ok", "say": ""}
            if not p.is_file():
                o.update(state="gone", say="The file is not where it was.")
            else:
                o["size"] = p.stat().st_size
                if not o["size"]:
                    o.update(state="bad", say="The file is empty.")
                elif it["kind"] != "image":
                    now = studio.probe(p)
                    if not now["duration"]:
                        o.update(state="bad", say="The file cannot be opened.")
                    elif abs(now["duration"] - (it.get("duration") or 0)) > 0.25:
                        o.update(state="changed", say=f"It is {now['duration']:.1f} s long now, and was {it.get('duration') or 0:.1f} s when it was added.")
                    else:
                        r = subprocess.run(["ffmpeg", "-v", "error", "-xerror" if not deep else "-nostdin", *([] if deep else ["-sseof", "-3"]), "-i", str(p), "-map", "0:v?", "-map", "0:a?", "-f", "null", "-"], capture_output=True, text=True, encoding="utf-8", errors="ignore", creationflags=NO_WINDOW)
                        bad = [x for x in r.stderr.splitlines() if x.strip() and not re.search(r"deprecated|non monoton|DTS", x)]
                        if bad or r.returncode:
                            o.update(state="hurt", say=f"{len(bad) or 1} damaged place{'s' if len(bad) > 1 else ''}. The export may show errors there.")
                else:
                    try:
                        from PIL import Image
                        with Image.open(p) as im:
                            im.load()
                    except Exception:
                        o.update(state="bad", say="The picture is damaged.")
            out.append(o)
        return {"l": out, "size": sum(x["size"] for x in out)}
    return studio_media._start(uid, "check", work)


def show(path: str, admin: bool, local: bool) -> dict:
    """Opens the folder of a finished file. Only files in the export folder, and only for the owner sitting at this PC."""
    p, home = Path(path).resolve(), studio.OUT_DIR.resolve()
    if not (admin and local):
        raise Problem("The folder can only be opened at the PC itself.")
    if not p.is_file() or not p.is_relative_to(home):
        raise Problem("The file is no longer there.")
    studio.show_file(p)
    return {"ok": True}


def broken(uid: str, admin: bool) -> dict:
    """Projects whose file cannot be read any more (a power cut, a full disk), with the last good version of each."""
    out = []
    for f in studio.PROJECTS.glob("*.json"):
        if studio._read(f):
            continue
        good, n, name, owner, at = None, 0, "", "", 0
        for h in sorted((studio.HISTORY / f.stem).glob("*.json"), reverse=True):
            v = studio._read(h) or {}
            q = v.get("project")
            if isinstance(q, dict) and isinstance(q.get("clips"), list):
                n += 1
                if not good:
                    good, name, owner, at = h, q.get("name", ""), q.get("owner", ""), v.get("at", 0)
        if admin or owner and owner == uid:
            out.append({"id": f.stem, "name": name, "at": at, "n": n, "file": str(good or "")})
    return {"l": out}


def mend(pid: str, uid: str, admin: bool) -> dict:
    """The last good version takes the place of a project file that cannot be read. The damaged file is kept beside it."""
    x = next((q for q in broken(uid, admin)["l"] if q["id"] == pid), None)
    if not x or not x["file"]:
        raise Problem("There is no earlier version of this project.")
    f = studio.PROJECTS / f"{pid}.json"
    if f.is_file():
        shutil.copy2(f, f.with_suffix(".damaged"))
    q = (studio._read(Path(x["file"])) or {})["project"]
    studio._write(f, {**q, "id": pid, "export": {}, "updated": time.time()})
    return {"id": pid, "name": q.get("name", "")}


def fuzzy(folder: str, uid: str, admin: bool) -> dict:
    """Files in a folder that look like the missing ones although their name changed: same length, picture size and frame content decide."""
    import difflib
    _owner(admin, "look through its folders")
    root = Path(str(folder).strip().strip('"'))
    if not (root.is_absolute() and root.is_dir()):
        raise Problem("The folder was not found.")
    allm = studio.media()
    lost = {k: allm[k] for k in studio.lost(allm)}
    kinds = {"video": studio.VIDEO_EXT, "audio": studio.AUDIO_EXT, "image": studio.IMAGE_EXT}
    got: dict[str, list] = {k: [] for k in lost}

    def work(j):
        end, n, full = time.time() + 240, 0, True
        for at, _, files in os.walk(root):
            for name in files:
                if j["stop"] or time.time() > end:
                    full = False
                    break
                p = Path(at) / name
                want = [k for k, it in lost.items() if p.suffix.lower() in kinds[it["kind"]]]
                if not want:
                    continue
                n += 1
                j.update(step=f"Comparing {name[:60]}", pct=min(95, n / 5))
                try:
                    kind = lost[want[0]]["kind"]
                    now = studio._image_size(p) if kind == "image" else studio.probe(p)
                except Exception:
                    continue
                for k in want:
                    it = lost[k]
                    nm = difflib.SequenceMatcher(None, Path(it["path"]).stem.lower(), p.stem.lower()).ratio()
                    size = (now.get("w"), now.get("h")) == (it.get("w"), it.get("h"))
                    if it["kind"] == "image":
                        s = 0.55 * size + 0.45 * nm if size or nm > 0.8 else 0
                    else:
                        d = abs(now["duration"] - (it.get("duration") or 0))
                        s = (0.6 if d < 0.05 else 0.45 if d < 0.3 else 0) + 0.15 * size + 0.25 * nm if d < 0.3 or nm > 0.85 else 0
                    if s > 0.45:
                        got[k].append({"path": str(p), "name": p.name, "sure": round(min(1, s) * 100)})
        return {"l": [{"id": k, "name": lost[k]["name"], "kind": lost[k]["kind"], "found": sorted(v, key=lambda x: -x["sure"])[:5]} for k, v in got.items()], "all": full}
    return studio_media._start(uid, "fuzzy", work)


def relink(pairs: dict, uid: str, admin: bool) -> dict:
    _owner(admin, "choose files on it")
    with studio._lock:
        m, n = studio.media(), 0
        for mid, p in list(pairs.items())[:500]:
            f = Path(str(p))
            if mid in m and f.is_absolute() and f.is_file() and f.suffix.lower() in studio.VIDEO_EXT | studio.AUDIO_EXT | studio.IMAGE_EXT:
                m[mid]["path"], n = str(f), n + 1
        studio._write(studio.MEDIA, m)
    return {"n": n}


# ── how fast this PC makes films ─────────────────────────────────────────────
_REAL = [("1080p 30", "1920x1080", 30), ("4K 30", "3840x2160", 30)]


def _cpu() -> str:
    try:
        import winreg
        with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, r"HARDWARE\DESCRIPTION\System\CentralProcessor\0") as k:
            return re.sub(r"\s+", " ", re.sub(r"\((R|TM)\)", "", str(winreg.QueryValueEx(k, "ProcessorNameString")[0]))).strip()[:80]
    except Exception:
        import platform
        return platform.processor()[:80]


def bench(uid: str) -> dict:
    """Encodes the same four seconds with every encoder of this PC."""
    from . import studio_render

    def work(j):
        import psutil
        can, D, out = studio_render.encoders(), studio_render.D, []
        jobs = [(c, e, r) for c in ("h264", "h265", "av1") for e in can.get(c, []) for r in _REAL if not (c == "av1" and e == "cpu" and r[1] != "1920x1080")]
        for n, (c, e, (name, size, fps)) in enumerate(jobs):
            if j["stop"]:
                break
            j.update(step=f"{c.upper()} on {D['encoderNames'][e]}, {name}", pct=round(100 * n / len(jobs), 1))
            va, pix = studio_render._vcodec(studio_render.spec({"fmt": "mp4", "codec": c, "enc": e}), e)
            t0 = time.time()
            r = subprocess.run(["ffmpeg", "-v", "error", "-nostdin", "-f", "lavfi", "-i", f"testsrc2=size={size}:rate={fps}:duration=4", "-vf", f"format={pix}", *va, "-an", "-f", "null", "-"], capture_output=True, creationflags=NO_WINDOW, timeout=300)
            t = time.time() - t0
            out.append({"codec": c, "enc": e, "name": D["encoderNames"][e], "size": name, "fps": round(4 * fps / t, 1) if not r.returncode else 0, "x": round(4 / t, 2) if not r.returncode else 0})
        gpu = ""
        if shutil.which("nvidia-smi"):
            gpu = subprocess.run(["nvidia-smi", "--query-gpu=name", "--format=csv,noheader"], capture_output=True, text=True, creationflags=NO_WINDOW).stdout.strip().splitlines()[:1]
            gpu = gpu[0] if gpu else ""
        r = {"l": out, "at": round(time.time()), "pc": {"cpu": _cpu(), "cores": psutil.cpu_count(False) or 0, "threads": os.cpu_count() or 0, "ram": round(psutil.virtual_memory().total / 1024 ** 3), "gpu": gpu}}
        if not j["stop"]:
            _keep(uid, bench=r)
        return r
    return studio_media._start(uid, "bench", work)


# ── add-on packs ─────────────────────────────────────────────────────────────
PACKS = ROOT / "packs"


def _pack_read(data: bytes) -> tuple[dict, dict]:
    """A pack is a .zip with pack.json and the files it names. Nothing in it is ever run: shaders draw on the graphics card, the rest is data."""
    if len(data) > 200 << 20:
        raise Problem("The pack is larger than 200 MB.")
    try:
        z = zipfile.ZipFile(io.BytesIO(data))
        names = [i for i in z.infolist() if not i.is_dir()]
        if len(names) > 500 or sum(i.file_size for i in names) > 400 << 20:
            raise Problem("The pack holds too much.")
        root = next((i.filename for i in names if i.filename.split("/")[-1] == "pack.json"), None)
        if not root:
            raise Problem("There is no pack.json in this file.")
        base = root[: -len("pack.json")]
        m = json.loads(z.read(root))
    except (zipfile.BadZipFile, ValueError, KeyError):
        raise Problem("This is not a pack that can be read.")
    if not isinstance(m, dict) or not str(m.get("name") or "").strip():
        raise Problem("The pack has no name.")
    out = {"name": _safe(m["name"], 60), "by": _safe(m.get("by") or m.get("author"), 60), "ver": _safe(str(m.get("version") or "1.0"), 20), "about": re.sub(r"\s+", " ", str(m.get("about") or m.get("description") or ""))[:300], "items": []}
    files: dict[str, bytes] = {}

    def text(n) -> str:
        n = str(n or "").replace("\\", "/")
        if not n or n.startswith("/") or ".." in n.split("/"):
            raise Problem("The pack names a file outside itself.")
        try:
            return z.read(base + n).decode("utf-8")
        except (KeyError, UnicodeDecodeError):
            raise Problem(f"The pack has no readable file named {n[:80]}.")
    for x in (m.get("items") if isinstance(m.get("items"), list) else [])[:200]:
        if not isinstance(x, dict) or x.get("type") not in ("shader", "transition", "graph", "lut", "text", "sound"):
            continue
        o = {"id": secrets.token_hex(4), "type": x["type"], "name": _safe(x.get("name"), 60) or x["type"].title()}
        if x["type"] in ("shader", "transition"):
            o["src"] = text(x.get("file"))[:20000]
            if x["type"] == "transition":  # drawn over a cut: slider A rises to the cut and falls again, slider B runs from 0 to 1
                o["dur"], o["base"] = _num(x.get("dur"), 0.1, 5, 0.6), x["base"] if re.fullmatch(r"[a-z][a-z-]{1,23}", str(x.get("base") or "")) else "none"
            o["p"] = {k: _num((x.get("p") or {}).get(k), 0, 1, 0.5) for k in "abcd" if isinstance(x.get("p"), dict) and k in x["p"]}
        elif x["type"] == "graph":
            from . import studio_gfx
            g = studio_gfx.graph(x.get("graph") if isinstance(x.get("graph"), dict) else json.loads(text(x.get("file"))), {})
            if not g:
                raise Problem(f"The effect {o['name']} cannot be used here.")
            o["graph"] = g
        elif x["type"] == "text":
            o["style"] = {k: v for k, v in (x.get("style") or {}).items() if k in ("size", "color", "bg", "font", "anim", "out", "loop", "stroke", "tfx", "arc", "al", "hl", "hbg", "cap", "wm", "rd") and isinstance(v, (str, int, float, bool)) and len(str(v)) < 200} if isinstance(x.get("style"), dict) else {}
        else:
            n = str(x.get("file") or "")
            ext = Path(n).suffix.lower()
            if ext not in ((".cube",) if x["type"] == "lut" else studio.AUDIO_EXT):
                raise Problem(f"{Path(n).name[:60] or 'A file'} is not a kind of file a pack may hold.")
            if n.startswith("/") or ".." in n.replace("\\", "/").split("/"):
                raise Problem("The pack names a file outside itself.")
            try:
                files[o["id"] + ext] = z.read(base + n.replace("\\", "/"))
            except KeyError:
                raise Problem(f"The pack has no file named {n[:80]}.")
            o["ext"] = ext
        out["items"].append(o)
    if not out["items"]:
        raise Problem("The pack is empty.")
    return out, files


def packs(uid: str) -> dict:
    l = []
    for f in sorted(PACKS.glob("*/pack.json")) if PACKS.is_dir() else []:
        p = studio._read(f) or {}
        if p.get("owner") == uid:
            l.append({"on": True, "vers": [], **{k: v for k, v in p.items() if k != "owner"}, "id": f.parent.name})
    return {"l": sorted(l, key=lambda p: -p.get("at", 0))}


def pack_add(uid: str, data: bytes) -> dict:
    p, files = _pack_read(data)
    old = next((x for x in packs(uid)["l"] if x["name"] == p["name"]), None)
    d = PACKS / (old["id"] if old else secrets.token_hex(5))
    (d / "v").mkdir(parents=True, exist_ok=True)
    f = secrets.token_hex(4)
    (d / "v" / f"{f}.zip").write_bytes(data)
    vers = [{"f": f, "ver": p["ver"], "at": round(time.time(), 1)}]
    for v in (old or {}).get("vers", []):  # the last five versions stay, one file for each number
        if v["ver"] != p["ver"] and len(vers) < 5:
            vers.append(v)
        else:
            (d / "v" / f"{v['f']}.zip").unlink(missing_ok=True)
    _pack_put(d, p, files, {"owner": uid, "at": vers[0]["at"], "on": True, "vers": vers, "use": f})
    return packs(uid)


def _pack_put(d: Path, p: dict, files: dict[str, bytes], more: dict) -> None:
    for q in d.iterdir():  # what the version before left; the kept versions are in their own folder
        if q.is_file() and q.name != "pack.json":
            q.unlink(missing_ok=True)
    for n, b in files.items():
        (d / n).write_bytes(b)
    studio._write(d / "pack.json", {**p, **more})


def pack_set(uid: str, i: str, on, ver: str) -> dict:
    """Switches a pack on or off, or goes to another version that was kept."""
    d, p = _pack(uid, i)
    more = {k: p[k] for k in ("owner", "at", "vers", "use") if k in p}
    if ver and ver != p.get("use"):
        if ver not in [v["f"] for v in p.get("vers", [])] or not (d / "v" / f"{ver}.zip").is_file():
            raise Problem("Not found.")
        q, files = _pack_read((d / "v" / f"{ver}.zip").read_bytes())
        _pack_put(d, q, files, {**more, "use": ver, "on": p.get("on", True)})
    else:
        studio._write(d / "pack.json", {**p, "on": bool(on)})
    return packs(uid)


def _pack(uid: str, i: str) -> tuple[Path, dict]:
    d = PACKS / i if _ID.fullmatch(i or "") else None
    p = studio._read(d / "pack.json") if d and d.is_dir() else None
    if not p or p.get("owner") != uid:
        raise Problem("Not found.")
    return d, p


def pack_remove(uid: str, i: str) -> dict:
    shutil.rmtree(_pack(uid, i)[0], ignore_errors=True)
    return packs(uid)


def pack_use(uid: str, i: str, item: str) -> dict:
    """A sound or a LUT of a pack, put where the editor finds it."""
    d, p = _pack(uid, i)
    x = next((q for q in p["items"] if q["id"] == item), None)
    if not x or not x.get("ext"):
        raise Problem("Not found.")
    f = d / (item + x["ext"])
    if x["type"] == "sound":
        out = studio.DERIVED / "packs" / f"{_safe(x['name'], 60)} {item}{x['ext']}"
        out.parent.mkdir(parents=True, exist_ok=True)
        if not out.exists():
            shutil.copy2(f, out)
        return {"media": _add(out, uid)}
    return {"cube": f.read_text(encoding="utf-8", errors="ignore"), "name": x["name"]}


def pack_make(uid: str, v: dict) -> dict:
    """A pack from this person's own shaders, effects and text styles, to give to others."""
    m = {k: str(v.get(k) or "")[:300] for k in ("name", "by", "version", "about")}
    buf, items = io.BytesIO(), []
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        for n, x in enumerate((v.get("items") or [])[:200]):
            t = x.get("type") if isinstance(x, dict) else ""
            if t in ("shader", "transition"):
                z.writestr(f"shaders/{n}.glsl", str(x.get("src") or "")[:20000])
                items.append({"type": t, "name": str(x.get("name") or "")[:60], "file": f"shaders/{n}.glsl", "p": x.get("p") or {}, **({"dur": x.get("dur") or 0.6, "base": x.get("base") or "none"} if t == "transition" else {})})
            elif t in ("graph", "text"):
                items.append({"type": t, "name": str(x.get("name") or "")[:60], ("graph" if t == "graph" else "style"): x.get("graph" if t == "graph" else "style")})
        z.writestr("pack.json", json.dumps({**m, "items": items}, indent=1))
    p, _ = _pack_read(buf.getvalue())
    out = studio_render_unique(_export_dir(uid, True), f"{p['name']} pack", ".zip")
    out.write_bytes(buf.getvalue())
    return {"out": str(out), "n": len(p["items"])}


# ── what happens when an export is ready ─────────────────────────────────────
def after_clean(v) -> dict:
    v = v if isinstance(v, dict) else {}
    o = {"open": bool(v.get("open")), "copy": str(v.get("copy") or "").strip().strip('"')[:400], "hook": str(v.get("hook") or "").strip()[:500], "up": " ".join(str(v.get("up") or "").split())[:300], "power": v.get("power") if v.get("power") in ("sleep", "off") else ""}
    if o["hook"] and not re.fullmatch(r"https?://[^\s\"'<>]+", o["hook"]):
        raise Problem("The address must start with https:// or http://.")
    if o["copy"] and not (Path(o["copy"]).is_absolute() and Path(o["copy"]).is_dir()):
        raise Problem("The folder for the copy was not found.")
    if o["up"] and (o["up"].startswith("-") or ":" not in o["up"]):
        raise Problem("Write the place as name:folder, for example drive:Exports.")
    return o


def _mask(url: str) -> str:
    """An address without its secret part: a bot token or a webhook key is never sent back to a screen."""
    return re.sub(r"(?<=/)(?:bot\d+:)?[\w-]{20,}(?=/|$|\?)", lambda m: m[0][:6] + "••••", url)


def _after_public(uid: str) -> dict:
    a = dict(conf(uid).get("after") or {})
    return {**a, "hook": _mask(a["hook"])} if a.get("hook") else a


def _hook_of(uid: str, url: str) -> str:
    """The address as it was typed, or the kept one when only its masked form comes back."""
    old = str((conf(uid).get("after") or {}).get("hook") or "")
    return old if "•" in url and url.strip() == _mask(old) else url


def after_set(uid: str, admin: bool, v: dict) -> dict:
    _owner(admin, "choose this")
    _keep(uid, after=after_clean({**v, "hook": _hook_of(uid, str(v.get("hook") or ""))}))
    return {"after": _after_public(uid)}


def _said(url: str, data: dict) -> tuple[str, dict]:
    """The same news in the words each service understands."""
    from urllib.parse import parse_qs, urlsplit
    u, text = urlsplit(url), data["text"]
    if u.hostname == "api.telegram.org":
        chat = (parse_qs(u.query).get("chat_id") or [""])[0]
        if not chat:
            raise Problem("Add ?chat_id= and the number of your chat to the Telegram address.")
        return url.split("?")[0], {"chat_id": chat, "text": text}
    if u.hostname in ("discord.com", "discordapp.com"):
        return url, {"content": text[:1900]}
    if u.hostname == "hooks.slack.com":
        return url, {"text": text}
    return url, data


def _hook(url: str, data: dict) -> str:
    import requests
    try:
        url, data = _said(url, data)
        r = requests.post(url, json=data, headers={"User-Agent": AGENT}, timeout=15, allow_redirects=False)
        return "" if r.status_code < 400 else f"The webhook answered {r.status_code}."
    except requests.RequestException:
        return "The webhook did not answer."


def hook_test(uid: str, admin: bool, url: str) -> dict:
    _owner(admin, "send webhooks from it")
    url = _hook_of(uid, url)
    after_clean({"hook": url})
    if not url:
        raise Problem("Write the address first.")
    bad = _hook(url, {"event": "test", "text": "Fulato Studio can reach this address."})
    if bad:
        raise Problem(bad)
    return {"ok": True}


_power: dict = {}


def after(uid: str, admin: bool, job: dict, last: bool, name: str) -> str:
    """Runs after every finished export. Returns what could not be done, or ''."""
    c, said = conf(uid).get("after") or {}, []
    if not admin or not c:
        return ""
    out, bad = Path(job.get("out") or "-"), str(job.get("err") or "")
    there = not bad and out.exists()
    if c.get("copy") and there:
        try:
            d = Path(c["copy"])
            if out.is_dir():
                shutil.copytree(out, d / out.name, dirs_exist_ok=True)
            elif out.parent.resolve() != d.resolve():
                shutil.copy2(out, studio_render_unique(d, out.stem, out.suffix))
        except OSError:
            said.append("The copy could not be made.")
    if c.get("up") and there:
        cmd = _cmd((conf(uid).get("adapt") or {}).get("cloud") or CLOUD, {"file": str(out), "to": c["up"]})
        if not cmd:
            said.append("The upload program was not found.")
        else:
            try:
                r = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="ignore", stdin=subprocess.DEVNULL, creationflags=NO_WINDOW, timeout=3 * 3600)
                if r.returncode:
                    said.append("The upload failed: " + ((r.stderr or "").strip().splitlines() or ["no reason was given"])[-1][:160])
            except (OSError, subprocess.TimeoutExpired):
                said.append("The upload failed.")
    if c.get("hook"):
        size = f"{job.get('size', 0) / 1e6:.1f} MB"
        no = _hook(c["hook"], {"event": "export.failed", "project": name, "error": bad, "text": f"The export of {name} failed: {bad}"} if bad else
                   {"event": "export.done", "project": name, "file": out.name, "bytes": job.get("size", 0), "seconds": round(job.get("secs", 0), 1), "text": f"{out.name} is ready ({size}), from the project {name}."})
        if no:
            said.append(no)
    if last and c.get("open") and there:
        studio.show_file(out)
    if last and c.get("power"):
        _power.update(what=c["power"], at=time.time() + 60)
        threading.Thread(target=_switch, args=(_power["at"],), daemon=True).start()
        _keep(uid, after={**c, "power": ""})  # once only: tomorrow's export must not switch the PC off again
    return " ".join(said)


def _switch(at: float) -> None:
    while time.time() < at:
        time.sleep(0.5)
        if _power.get("at") != at:
            return
    what = _power.pop("what", "")
    _power.clear()
    if what == "off":
        subprocess.run(["shutdown", "/s", "/t", "20"], creationflags=NO_WINDOW)
    elif what == "sleep":
        subprocess.run(["rundll32.exe", "powrprof.dll,SetSuspendState", "0,1,0"], creationflags=NO_WINDOW)


# ── watch folders ────────────────────────────────────────────────────────────
_watching = False
_seen: dict[str, dict] = {}


def watch_set(uid: str, admin: bool, l) -> dict:
    _owner(admin, "watch its folders")
    out = []
    for x in l[:10] if isinstance(l, list) else []:
        d = Path(str(x.get("dir") or "").strip().strip('"'))
        if not (d.is_absolute() and d.is_dir()):
            raise Problem(f"The folder {str(d)[:120]} was not found.")
        pid = str(x.get("project") or "")
        if pid:
            studio.get(pid, uid, admin)
        out.append({"id": x["id"] if _ID.fullmatch(str(x.get("id") or "")) else secrets.token_hex(5), "dir": str(d), "on": bool(x.get("on", True)), "project": pid, "sub": bool(x.get("sub")), "since": _num(x.get("since"), 0, 1e11, 0) or round(time.time(), 1), "place": bool(x.get("place")),
                    "proxy": bool(x.get("proxy")), "words": bool(x.get("words")), "sync": bool(x.get("sync")), "lut": x["lut"] if re.fullmatch(r"[0-9a-f]{6,40}", str(x.get("lut") or "")) else ""})
    _keep(uid, watch=out)
    watch_run()
    return watch_state(uid)


def watch_state(uid: str) -> dict:
    return {"l": [{**w, "got": (_seen.get(w["id"]) or {}).get("got", [])[-20:], "bad": (_seen.get(w["id"]) or {}).get("bad", "")} for w in conf(uid).get("watch") or []]}


def watch_new(uid: str) -> dict:
    """What arrived since the editor last asked, so it can show it without a reload."""
    out = []
    for w in conf(uid).get("watch") or []:
        s = _seen.get(w["id"]) or {}
        out += [{**x, "project": w["project"], "dir": Path(w["dir"]).name, "place": w.get("place", False), "lut": w.get("lut", "")} for x in s.pop("new", [])]
    return {"l": out}


def _prepare(uid: str, w: dict, m: dict, s: dict) -> dict:
    """What a new file gets before anyone looks at it. Each step may fail alone."""
    snd = m["kind"] == "audio" or bool(m.get("has_audio"))
    try:
        if w.get("proxy") and m["kind"] == "video":
            studio.make_proxy(m["id"])
    except Problem:
        pass
    if w.get("words") and snd:
        from . import studio_ai
        studio_ai.listen(m["id"])
    if not (w.get("sync") and snd and m["kind"] in ("video", "audio")):
        return {}
    had, best = s.setdefault("snd", []), None
    try:
        y = _pcm(studio.media_path(m["id"]), 8000, 0, 900)
        for o in had[-12:]:
            if o["kind"] != m["kind"]:  # a camera and a recorder
                off, sure = _lag(*((o["y"], y) if o["kind"] == "video" else (y, o["y"])), 8000, 600)
                if sure > 12 and sure > (best or (0,))[0]:
                    best = (sure, off, o["id"])
        had.append({"id": m["id"], "kind": m["kind"], "y": y})
        del had[:-12]
    except Exception:
        return {}
    if not best:
        return {}
    cam, rec = (m["id"], best[2]) if m["kind"] == "video" else (best[2], m["id"])
    return {"pair": {"video": cam, "audio": rec, "off": round(float(best[1]), 4)}}


def _watch_once(uid: str, w: dict) -> None:
    s, now = _seen.setdefault(w["id"], {"done": set(), "got": [], "bad": ""}), time.time()
    d = Path(w["dir"])
    if not d.is_dir():
        s["bad"] = "The folder is not there."
        return
    s["bad"] = ""
    for p in d.rglob("*") if w.get("sub") else d.iterdir():
        try:
            if p.is_symlink() or not p.is_file() or str(p) in s["done"] or p.suffix.lower() not in studio.VIDEO_EXT | studio.AUDIO_EXT | studio.IMAGE_EXT:
                continue
            st = p.stat()
            at = max(st.st_mtime, st.st_ctime)
            if at < w["since"]:
                s["done"].add(str(p))
                continue
            if not st.st_size or now - at < 2 or s.get("size", {}).get(str(p)) != st.st_size:  # still being written
                s.setdefault("size", {})[str(p)] = st.st_size
                continue
            s["done"].add(str(p))
            m = studio_prod._pub(studio.add_media(p, uid))
            row = {"media": m, "name": p.name, "at": round(now), **_prepare(uid, w, m, s)}
            s["got"].append({"name": p.name, "at": row["at"]})
            s.setdefault("new", []).append(row)
        except Problem as e:
            s["got"].append({"name": p.name, "at": round(now), "bad": str(e)[:120]})
        except OSError:
            continue


def watch_run() -> None:
    """One quiet thread looks into the chosen folders every three seconds; it ends when nobody watches any."""
    global _watching
    with _lock:
        if _watching:
            return
        _watching = True

    def go():
        global _watching
        try:
            while True:
                n = 0
                for f in ROOT.glob("*.json"):
                    for w in (studio._read(f) or {}).get("watch") or []:
                        if w.get("on"):
                            n += 1
                            _watch_once(f.stem, w)
                if not n:
                    return
                time.sleep(3)
        finally:
            _watching = False
    threading.Thread(target=go, daemon=True).start()


# ── the mouse while the screen is recorded ───────────────────────────────────
_mouse: dict[str, dict] = {}


def mouse(uid: str, on: bool, admin: bool, local: bool) -> dict:
    """Where the pointer was and when it clicked, 20 times a second, in shares of the main screen: only while a person records, and only for them."""
    if on:
        if not (admin and local and os.name == "nt"):
            return {"ok": False}
        import ctypes
        u, stop = ctypes.windll.user32, {"stop": False, "l": [], "t0": time.time()}
        if uid in _mouse:
            _mouse[uid]["stop"] = True
        _mouse[uid] = stop

        class P(ctypes.Structure):
            _fields_ = [("x", ctypes.c_long), ("y", ctypes.c_long)]

        def go():
            p, w, h = P(), max(1, u.GetSystemMetrics(0)), max(1, u.GetSystemMetrics(1))
            while not stop["stop"] and len(stop["l"]) < 20 * 7200:
                u.GetCursorPos(ctypes.byref(p))
                stop["l"].append([round(time.time() - stop["t0"], 3), round(p.x / w, 4), round(p.y / h, 4), 1 if u.GetAsyncKeyState(1) & 0x8000 else 0])
                time.sleep(0.05)
        threading.Thread(target=go, daemon=True).start()
        return {"ok": True}
    m = _mouse.pop(uid, None)
    if not m:
        return {"l": []}
    m["stop"] = True
    return {"l": m["l"]}


# ── programs a person has that do what Fulato Studio cannot ─────────────────────────
CLOUD = "rclone copy {file} {to}"  # used when no other line is written; its own setup keeps the passwords
ADAPT = {"lips": {"name": "Lip-sync engine", "what": "Moves the lips to a new voice", "in": "{video} {audio} {out}"},
         "gaze": {"name": "Eye contact engine", "what": "An outside program instead of the built-in one", "in": "{video} {strength} {out}"},
         "voice": {"name": "Voice keeping engine", "what": "Speaks a translation with the speaker's own voice", "in": "{audio} {text} {lang} {out}"},
         "cloud": {"name": "Upload program", "what": "Sends finished exports to Google Drive, S3, FTP and more, for example rclone", "in": "{file} {to}"},
         "ofx": {"name": "OpenFX host", "what": "Runs an OpenFX plugin on a clip, for example with a script for a free compositor", "in": "{video} {plugin} {out}"},
         "ndi": {"name": "NDI bridge", "what": "Turns an NDI source into a stream FFmpeg can read", "in": "{source} {url}"}}


def ofx() -> list[dict]:
    """The OpenFX plugins installed on this PC, in the folders every program looks in."""
    l = [Path(x) for x in os.environ.get("OFX_PLUGIN_PATH", "").split(os.pathsep) if x] + [Path(os.environ.get("CommonProgramFiles", r"C:\Program Files\Common Files")) / "OFX" / "Plugins"]
    out = {}
    for d in l:
        for p in list(d.glob("*.ofx.bundle")) + list(d.glob("*/*.ofx.bundle")) if d.is_dir() else []:
            out.setdefault(p.name[: -len(".ofx.bundle")], str(p))
    return [{"name": k, "path": v} for k, v in sorted(out.items())[:300]]


def adapters(uid: str, admin: bool) -> dict:
    c = conf(uid).get("adapt") or {}
    return {"l": [{"id": k, **{q: v[q] for q in ("name", "what", "in")}, "cmd": (c.get(k) or (CLOUD if k == "cloud" else "")) if admin else "", "ready": bool(admin and (c.get(k) or k == "cloud") and _cmd(c.get(k) or CLOUD, {}))} for k, v in ADAPT.items()]}


def _cmd(line: str, fill: dict) -> list[str]:
    """The program and its arguments, each value as one argument: nothing goes through a shell."""
    import shlex
    try:
        a = [x[1:-1] if len(x) > 1 and x[0] == x[-1] == '"' else x for x in shlex.split(line, posix=False)]
    except ValueError:
        return []
    exe = shutil.which(a[0]) if a else None
    return [exe, *(re.sub(r"\{(\w+)\}", lambda m: str(fill.get(m[1], m[0])), x) for x in a[1:])] if exe else []


def adapter_set(uid: str, admin: bool, local: bool, k: str, line: str) -> dict:
    _owner(admin and local, "connect programs to it, sitting at it")
    line = " ".join(line.split())[:600]
    if k not in ADAPT:
        raise Problem("Not found.")
    if line:
        if not _cmd(line, {}):
            raise Problem("The program in this line was not found on this PC.")
        miss = [x for x in re.findall(r"\{\w+\}", ADAPT[k]["in"]) if x in ("{out}", "{video}", "{url}", "{file}", "{to}") and x not in line]
        if miss:
            raise Problem(f"The line needs {' and '.join(miss)}, so Fulato Studio can put the files there.")
    c = dict(conf(uid).get("adapt") or {})
    c[k] = line
    _keep(uid, adapt=c)
    return adapters(uid, admin)


def adapter_run(uid: str, admin: bool, k: str, v: dict) -> dict:
    """Runs a connected program on a clip and adds what it made."""
    _owner(admin, "start programs on it")
    line = (conf(uid).get("adapt") or {}).get(k) or ""
    if not line:
        raise Problem(f"No {ADAPT[k]['name'].lower()} is connected yet. Add one in Creator, Connections.")
    vid = _own(str(v.get("video")), uid, admin) if v.get("video") else None
    aud = _own(str(v.get("audio")), uid, admin) if v.get("audio") else None

    def work(j):
        out = _made(f"{_safe(Path((vid or aud or {'name': 'made'})['name']).stem, 50)} {k}{'.wav' if k == 'voice' else '.mp4'}")
        src = (vid or {}).get("path", "")
        if vid and v.get("b"):
            j["step"], cut = "Preparing the clip", _made("in.mp4")
            _ff(j, ["-ss", str(_num(v.get("a"), 0, 36000, 0)), "-to", str(_num(v.get("b"), 0, 36000, 0)), "-i", src, "-c:v", "libx264", "-preset", "fast", "-crf", "14", "-pix_fmt", "yuv420p", "-c:a", "aac", str(cut)])
            src = str(cut)
        cmd = _cmd(line, {"video": src, "audio": (aud or {}).get("path", ""), "strength": _num(v.get("strength"), 0, 1, 0.7), "text": str(v.get("text") or "")[:4000], "plugin": next((x["path"] for x in ofx() if x["name"] == v.get("plugin")), "") if k == "ofx" else "", "lang": re.sub(r"\W", "", str(v.get("lang") or ""))[:8], "out": str(out)})
        if not cmd:
            raise Problem("The connected program is not there any more.")
        j["step"] = f"{ADAPT[k]['name']} is working"
        studio_prod._other(j, cmd)
        if not out.is_file() or not out.stat().st_size:
            raise Problem("The program finished but made no file.")
        return {"media": _add(out, uid)}
    return studio_media._start(uid, k, work)


# ── the one door ─────────────────────────────────────────────────────────────
def places(ids: list, uid: str, admin: bool, local: bool) -> dict:
    """Where files lie on this computer, for the timeline file of another editor. Only for the person who sits at it."""
    m = studio.media()
    if not (admin and local):
        return {"places": {}}
    return {"places": {i: Path(m[i].get("orig") or m[i]["path"]).as_uri() for i in ids[:5000] if i in m and studio.may_use(i, uid, admin)}}


def do(what: str, body: dict, uid: str, admin: bool, local: bool = True, asst=None) -> dict:
    from . import libraries, studio_live
    s = lambda k: str(body.get(k) or "")  # noqa: E731
    n = lambda k, a=0, b=36000, d=0: _num(body.get(k), a, b, d)  # noqa: E731
    ids = [str(x) for x in body.get("ids") or []] if isinstance(body.get("ids"), list) else []
    raw = lambda: base64.b64decode(s("data").split(",")[-1])  # noqa: E731
    table = {
        "spec": lambda: _own(s("media"), uid, admin) and spectrum(s("media")), "eyes": lambda: eyes(s("media"), n("a"), n("b"), uid, admin),
        "spoken": lambda: spoken(ids, s("lang") or "auto", s("engine") if s("engine") in ("fast", "exact") else "auto", uid, admin), "titles": lambda: titles(asst, body.get("texts") if isinstance(body.get("texts"), list) else []),
        "who": lambda: tell_apart(body.get("l") if isinstance(body.get("l"), list) else [], int(n("n", 2, 8, 2)), uid, admin), "dubline": lambda: {"wav": base64.b64encode(studio_tools.say_line(s("lang"), s("text"), bool(body.get("man")))).decode()},
        "focus": lambda: focus(s("media"), n("a"), n("b"), int(n("w", 16, 8192, 1080)), int(n("h", 16, 8192, 1920)), uid, admin), "beep": lambda: beep(n("hz", 200, 4000, 1000), uid),
        "mouth": lambda: mouth(s("media"), n("a"), n("b"), uid, admin), "beats": lambda: _own(s("media"), uid, admin) and hits(s("media")),
        "private": lambda: private(s("media"), n("a"), n("b"), body.get("want") or [], uid, admin), "breaths": lambda: breaths(s("media"), uid, admin), "cut": lambda: cut_person(raw()), "sharp": lambda: sharp(s("media"), int(n("n", 1, 24, 8)), uid, admin),
        "libs": lambda: libraries.state(uid), "libadd": lambda: libraries.add(uid, admin, local, s("dir"), s("name"), body.get("tags")), "libset": lambda: libraries.change(uid, admin, local, s("id"), body.get("name"), body.get("tags")),
        "libgone": lambda: libraries.remove(uid, admin, local, s("id")), "libfind": lambda: libraries.find(uid, s("q"), s("kind"), s("lib"), int(n("count", 1, 100, 60)), int(n("page", 1, 1000, 1))),
        "libtake": lambda: {"media": studio_prod._pub((lambda k: {"id": k, **studio.media()[k]})(libraries.take(uid, s("id"))))}, "libtag": lambda: libraries.tag(uid, admin, local, s("id"), body.get("tags")),
        "stock": lambda: stock(uid, s("who"), s("kind"), s("q"), int(n("page", 1, 50, 1))), "stockstate": lambda: stock_state(uid), "stockkey": lambda: stock_key(uid, s("who"), s("key")), "stockadd": lambda: stock_add(uid, s("id")),
        "fonts": lambda: fonts(uid), "fontadd": lambda: font_add(uid, s("name"), raw()), "fontgone": lambda: font_remove(uid, s("id")), "fontnet": lambda: font_google(uid, s("family")),
        "vfr": lambda: vfr(ids, uid, admin), "cfr": lambda: cfr(ids, n("fps", 0, 120), uid, admin), "drift": lambda: drift(s("a"), s("b"), uid, admin), "undrift": lambda: undrift(s("media"), n("ppm", -20000, 20000), uid, admin),
        "loop": lambda: loop(s("media"), n("a"), n("b"), n("over", 0.05, 10, 1), uid, admin), "small": lambda: small(body, uid, admin), "check": lambda: check(s("project"), bool(body.get("deep")), uid, admin),
        "places": lambda: places(ids, uid, admin, local), "show": lambda: show(s("path"), admin, local), "broken": lambda: broken(uid, admin), "mend": lambda: mend(s("id"), uid, admin), "fuzzy": lambda: fuzzy(s("folder"), uid, admin), "relink": lambda: relink(body.get("pairs") if isinstance(body.get("pairs"), dict) else {}, uid, admin),
        "bench": lambda: bench(uid), "benchlast": lambda: conf(uid).get("bench") or {}, "packs": lambda: packs(uid), "packadd": lambda: pack_add(uid, raw()), "packgone": lambda: pack_remove(uid, s("id")), "packset": lambda: pack_set(uid, s("id"), body.get("on", True), s("ver")), "ofx": lambda: {"l": ofx() if admin else []}, "packuse": lambda: pack_use(uid, s("id"), s("item")), "packmake": lambda: pack_make(uid, body),
        "after": lambda: {"after": _after_public(uid), "power": {"what": _power["what"], "secs": max(0, round(_power["at"] - time.time()))} if _power.get("what") else None},
        "afterset": lambda: after_set(uid, admin, body), "hooktest": lambda: hook_test(uid, admin, s("url")), "powerstop": lambda: _power.clear() or {"ok": True},
        "watch": lambda: watch_state(uid), "watchset": lambda: watch_set(uid, admin, body.get("l")), "watchnew": lambda: watch_new(uid), "mouse": lambda: mouse(uid, bool(body.get("on")), admin, local),
        "adapters": lambda: adapters(uid, admin), "adapterset": lambda: adapter_set(uid, admin, local, s("id"), s("line")), "adapt": lambda: adapter_run(uid, admin, s("id") if s("id") in ADAPT else "lips", body),
        **{k: (lambda k=k: studio_live.do(k, body, uid, admin)) for k in studio_live.WHAT},
    }
    if what not in table:
        raise Problem("Unknown tool.")
    return table[what]()

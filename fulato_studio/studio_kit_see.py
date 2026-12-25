"""Looking and listening: spectrum, eyes, private things in a picture, breaths, sharp frames. A part of studio_kit.py."""
from __future__ import annotations

import base64
import json
import os
import re
import secrets
import shutil
import subprocess
from pathlib import Path

from . import studio, studio_gfx, studio_kit, studio_media


# ── how loud each pitch is, 30 times a second ────────────────────────────────
def spectrum(mid: str) -> dict:
    import numpy as np
    it = studio.media()[mid]
    if it["kind"] == "image" or (it["kind"] == "video" and not it.get("has_audio")):
        raise studio_kit.Problem("This file has no sound.")
    out = studio_kit.ROOT / "spec" / f"{mid}.json"
    if out.exists():
        return json.loads(out.read_text(encoding="utf-8"))
    sr, fps, n, N = 24000, 30, 48, 2048
    x = studio_kit._pcm(it["path"], sr)
    if not x.size:
        raise studio_kit.Problem("The sound could not be read.")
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
    it, model = studio_kit._own(mid, uid, admin), MP_DIR / "face_landmarker.task"
    if it["kind"] == "audio":
        raise studio_kit.Problem("This is a sound.")
    if not model.is_file():
        raise studio_kit.Problem("The face model is not downloaded yet. Open AI Tools, Face & body, and get it there.")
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
        raise studio_kit.Problem("No open eyes were found in this part.")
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
    r = subprocess.run(["powershell", "-NoProfile", "-NonInteractive", "-EncodedCommand", code], capture_output=True, creationflags=studio_kit.NO_WINDOW, timeout=600, env={**os.environ, "OCR_DIR": str(folder)})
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
    it = studio_kit._own(mid, uid, admin)
    if it["kind"] == "audio":
        raise studio_kit.Problem("This is a sound.")
    want = {w for w in want if w in ("face", "plate", "text", "screen")}
    if not want:
        raise studio_kit.Problem("Choose what to look for.")

    def work(j):
        import cv2
        import numpy as np
        tmp = studio_kit.ROOT / "tmp" / secrets.token_hex(4)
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
                    raise studio_kit.Problem("The picture could not be read.")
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
    it = studio_kit._own(mid, uid, admin)
    sr = 16000
    x = studio_kit._pcm(it["path"], sr)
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
    parts = [(str(q[0]), studio_kit._num(q[1], 0, 36000, 0), studio_kit._num(q[2], 0, 36000, 0)) for q in l[:500] if isinstance(q, (list, tuple)) and len(q) == 3]
    for m in {p[0] for p in parts}:
        studio_kit._own(m, uid, admin)

    def work(j):
        pcm, feats = {}, []
        for k, (m, a, b) in enumerate(parts):
            if j["stop"]:
                return {"l": []}
            j.update(pct=round(95 * k / max(1, len(parts))), step="Comparing the voices")
            if m not in pcm:
                pcm[m] = studio_kit._pcm(studio.media()[m]["path"], 16000)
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
    x = studio_kit._pcm(studio.media()[mid]["path"], 16000)
    v = [float(np.sqrt((x[max(0, int(t * 16000) - 400): int(t * 16000) + 1600] ** 2).mean() + 1e-12)) if int(t * 16000) < len(x) else 0.0 for t in r["beats"]]
    top = max(v or [1]) or 1
    return {**r, "force": [round(q / top, 3) for q in v]}


def spoken(ids: list, lang: str, engine: str, uid: str, admin: bool) -> dict:
    """What is said in the files, word by word, with the breaths and the sounds that are no words."""
    from . import studio_ai
    ids = list(dict.fromkeys(ids))[:60]
    for i in ids:
        studio_kit._own(i, uid, admin)
    ids = [i for i in ids if studio.media()[i]["kind"] != "image" and (studio.media()[i]["kind"] == "audio" or studio.media()[i].get("has_audio"))]
    if not ids:
        raise studio_kit.Problem("Nothing here can be heard.")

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
            u[i] = [q for q in unsaid(studio_kit._pcm(studio.media()[i]["path"], 16000), l) if not any(x[0] < q[1] and x[1] > q[0] for x in b[i])]
        return {"w": w, "b": b, "u": u}
    return studio_media._start(uid, "spoken", work)


def focus(mid: str, a: float, b: float, w: int, h: int, uid: str, admin: bool) -> dict:
    """Which part of the picture to keep when it is cut to another shape: the face, or what stands out."""
    from . import studio_ai
    it = studio_kit._own(mid, uid, admin)
    if it["kind"] == "audio":
        raise studio_kit.Problem("This is a sound.")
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
    return {"media": studio_kit._add(out, uid)}


def mouth(mid: str, a: float, b: float, uid: str, admin: bool) -> dict:
    """Where the mouth of the biggest face is: {box, path} like the shapes of `private`."""
    import cv2
    import mediapipe as mp
    from mediapipe.tasks import python as mpt
    from mediapipe.tasks.python import vision
    from .studio_fix import MP_DIR
    it, model = studio_kit._own(mid, uid, admin), MP_DIR / "face_landmarker.task"
    if it["kind"] != "video":
        raise studio_kit.Problem("Choose a video.")
    if not model.is_file():
        raise studio_kit.Problem("The face model is not downloaded yet. Open AI Tools, Face & body, and get it there.")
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
        raise studio_kit.Problem("No face was found in this part.")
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


def sharp(mid: str, count: int, uid: str, admin: bool, parts=None) -> dict:
    """The best moments of a video for a picture: sharp, well lit, a face with open eyes when there is one, and different from each other. `parts`: only these [from, to]."""
    from . import thumbs
    it = studio_kit._own(mid, uid, admin)
    if it["kind"] != "video":
        raise studio_kit.Problem("Choose a video.")
    part = [(mid, max(0.0, float(p[0])), min(it["duration"], float(p[1]))) for p in (parts if isinstance(parts, list) else [])[:200] if isinstance(p, list) and len(p) == 2]
    return {"l": thumbs.moments(part or [(mid, 0.0, it["duration"])], count)}


def _pic(data: bytes):
    import io
    from PIL import Image
    if len(data) > 30_000_000:
        raise studio_kit.Problem("This picture is too large.")
    try:
        im = Image.open(io.BytesIO(data))
        im.load()
    except Exception:
        raise studio_kit.Problem("This picture could not be read.") from None
    im.thumbnail((2560, 2560))
    return im


def _jpg(im) -> str:
    import io
    out = io.BytesIO()
    im.convert("RGB").save(out, "JPEG", quality=95, subsampling=0)
    return base64.b64encode(out.getvalue()).decode()


def _words(x: dict) -> dict:
    """Words with a text design, with legal values only."""
    dz = x.get("dz") if x.get("dz") in studio.DESIGNS else "power"
    hue = lambda k: x[k] if isinstance(x.get(k), str) and re.fullmatch(r"#[0-9a-fA-F]{6}", x[k]) else ""  # noqa: E731
    return {"text": str(x.get("text") or " ")[:120], "dz": dz, "size": max(20, min(400, studio_kit._num(x.get("size"), 20, 400, 200))), "big": str(x.get("big") or "")[:60], "acc": hue("acc"), "color": hue("color")}


def thumb_part(what: str, body: dict, data: bytes, uid: str, admin: bool) -> dict:
    """What the Thumbnail Studio asks for: a frame with the colors of its clip, a face with more light, the background without the person, designed words, or a whole layout."""
    from PIL import Image
    from . import cutout, thumbs
    if what == "frame":
        it = studio_kit._own(str(body.get("media") or ""), uid, admin)
        clip = {"look": studio._look(body.get("look")), "gfx": studio_gfx.graph(body.get("gfx"), {})}
        return {"jpg": _jpg(thumbs.frame(str(body["media"]), studio_kit._num(body.get("t"), 0, max(0, it.get("duration") or 0), 0), clip))}
    if what == "words":
        l = [_words(x) for x in (body.get("l") if isinstance(body.get("l"), list) else [])[:8] if isinstance(x, dict)]
        return {"l": [{"png": base64.b64encode(thumbs.png(im)).decode(), "w": im.width, "h": im.height} for im in thumbs.words(l)]} if l else {"l": []}
    im = _pic(data).convert("RGB")
    if what == "lift":
        return {"jpg": _jpg(thumbs.lift(im, thumbs.face_of(im)))}
    if what == "behind":
        cut = Image.open(studio_kit._own(str(body.get("media") or ""), uid, admin)["path"]).convert("RGBA")
        return {"jpg": _jpg(thumbs.behind(im, cut))}
    shape = body.get("shape") if body.get("shape") in thumbs.SIZES else "16:9"
    W, H = thumbs.SIZES[shape]
    cut, face = None, thumbs.face_of(im)
    im = thumbs.lift(im, face)
    if body.get("cutout"):
        if not cutout.installed():
            raise studio_kit.Problem("The background remover is not on this PC yet. Get it once in AI Tools, Remove background.")
        cut = cutout.cut_pil(im, bool(face))
    w = _words({**body, "text": body.get("title")})
    at = thumbs.layout(im.size, W, H, face, " ".join(str(body.get("title") or "")[:90].split(" ")).strip(), w["dz"], w["big"], w["acc"], cut, cut is not None)
    k = max(W / im.width, H / im.height) * at["z"]
    return {"z": round(at["z"], 4), "x": at["px"] / W, "y": at["py"] / H, "w": im.width * k / W, "h": im.height * k / H, "face": bool(face), "word": at["word"],
            **({"png": base64.b64encode(thumbs.png(cut)).decode()} if cut is not None else {})}


def cut_person(data: bytes) -> dict:
    """The person of a picture without the background, as a PNG (for thumbnails)."""
    import io
    from PIL import Image
    from . import cutout
    if len(data) > 30_000_000:
        raise studio_kit.Problem("This picture is too large.")
    if not cutout.installed():
        raise studio_kit.Problem("The background remover is not on this PC yet. Get it once in AI Tools, Remove background.")
    try:
        im = Image.open(io.BytesIO(data)).convert("RGB")
    except Exception:
        raise studio_kit.Problem("This picture could not be read.")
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

"""Smart cutting and tracking for the Video Studio: a rough cut from a written script, multicam cuts that follow the
speaker, face points for the face tools, a 3D camera solve, and drawn animations saved as see-through video."""
from __future__ import annotations

import math
import re
import secrets
import subprocess
import unicodedata
from difflib import SequenceMatcher

from . import studio
from .studio import NO_WINDOW, Problem, _num


# ── a rough cut from a script ────────────────────────────────────────────────
_NUM = {w: str(i) for i, w in enumerate("zero one two three four five six seven eight nine ten eleven twelve".split())} | {c: str(i) for i, c in enumerate("\u09e6\u09e7\u09e8\u09e9\u09ea\u09eb\u09ec\u09ed\u09ee\u09ef")}


def _tok(s: str) -> list[str]:
    """Words to compare: no marks, small letters, and numbers the same whether written "four" or "4"."""
    s = unicodedata.normalize("NFC", s).lower().replace("’", "'")
    return [_NUM.get(w, w) for w in [w for w in ("".join(c for c in x if unicodedata.category(c)[0] in "LMN" or c == "'").strip("'") for x in re.split(r"[\s\-–—/]+", s)) if w]]


def lines_of(text: str) -> list[str]:
    """The script in short parts: one for each line, and long lines at the ends of sentences. (notes), [notes] and NAME: are left out."""
    out = []
    for raw in text[:40_000].splitlines():
        s = re.sub(r"\([^)]*\)|\[[^\]]*\]", " ", raw).strip()
        s = re.sub(r"^[A-Z][A-Z .'-]{1,24}:\s*", "", s)
        for q in re.split(r"(?<=[.!?।])\s+", s):
            if len(_tok(q)) >= 1:
                out.append(" ".join(q.split()))
    return out[:400]


def takes(line: list[str], words: list[str]) -> list[tuple[float, int, int]]:
    """Every place in `words` where the line is spoken: (how well it fits 0..1, first word, last word), best first."""
    n, m = len(line), len(words)
    if not n or not m:
        return []
    fit: dict[tuple[str, str], float] = {}

    def same(a: str, b: str) -> float:
        if a == b:
            return 1.0
        k = (a, b)
        if k not in fit:
            r = SequenceMatcher(None, a, b).ratio() if abs(len(a) - len(b)) <= 3 and min(len(a), len(b)) > 2 else 0
            fit[k] = r if r >= 0.72 else 0
        return fit[k]
    # local alignment: a missing word costs a little, so do extra words
    H = [[(0.0, 0, 0)] * (m + 1) for _ in range(n + 1)]
    for i in range(1, n + 1):
        for j in range(1, m + 1):
            s = same(line[i - 1], words[j - 1])
            d = H[i - 1][j - 1]
            best = (d[0] + s, d[1] if d[0] > 0 else j - 1, j) if s else (0.0, j, j)
            u, lf = H[i - 1][j], H[i][j - 1]
            if u[0] - 0.35 > best[0]:
                best = (u[0] - 0.35, u[1], u[2])
            if lf[0] - 0.25 > best[0]:
                best = (lf[0] - 0.25, lf[1], lf[2])
            H[i][j] = best
    ends = sorted((c for row in H[1:] for c in row[1:] if c[0] > 0), reverse=True)
    out: list[tuple[float, int, int]] = []
    for sc, a, b in ends:
        q = min(1.0, sc / n)
        if q < 0.5 or len(out) >= 8:
            break
        if all(b <= x[1] or a >= x[2] for x in out):
            out.append((round(q, 3), a, b))
    return out


def script(mids: list, text: str, lang: str, uid: str, admin: bool) -> dict:
    """Finds each line of the script in what is said in the files. Runs as a media job; its result has the best take and the others."""
    from . import studio_ai, studio_media
    lines = lines_of(str(text))
    if not lines:
        raise Problem("Write or paste the script first.")
    own = studio.media_for(uid, admin)
    ids = [i for i in dict.fromkeys(str(x) for x in mids) if i in own and own[i]["kind"] != "image" and (own[i]["kind"] == "audio" or own[i].get("has_audio"))][:60]
    if not ids:
        raise Problem("Choose at least one file with speech.")

    def work(j):
        said = {}
        for k, i in enumerate(ids):
            if j["stop"]:
                raise Problem("Stopped.")
            j.update(pct=round(95 * k / len(ids)), step=f"Listening to {own[i]['name']} ({k + 1} of {len(ids)})")
            said[i] = studio_ai.words_of(i, lang)
        out = []
        toks = {i: [(" ".join(_tok(w["w"])) or "·") for w in ws] for i, ws in said.items()}
        for k, ln in enumerate(lines):
            if j["stop"]:
                raise Problem("Stopped.")
            j.update(pct=95 + round(5 * k / len(lines)), step="Matching the script")
            found = []
            for i in ids:
                ws = said[i]
                for q, a, b in takes(_tok(ln), toks[i]):
                    s = max(0.0, ws[a]["s"] - 0.12, (ws[a - 1]["e"] if a else 0))
                    e = min(own[i]["duration"], ws[b - 1]["e"] + 0.2, ws[b]["s"] if b < len(ws) else 1e9)
                    if e - s >= 0.15:
                        found.append({"media": i, "in": round(s, 3), "out": round(e, 3), "fit": q, "said": " ".join(w["w"] for w in ws[a:b])[:300]})
            found.sort(key=lambda x: -x["fit"])
            out.append({"text": ln[:300], "takes": found[:8]})
        return {"lines": out}
    return studio_media._start(uid, "script", work)


# ── multicam cuts that follow the speaker ────────────────────────────────────
def plan(score, step: float, least: float, wide: int | None = None, every: float = 0) -> list[tuple[float, int]]:
    """From how strongly each angle calls for the picture (angles × moments) to cuts: [when, angle]. Never shorter than `least`
    seconds. The best path through all moments (Viterbi), so one loud word does not make a cut."""
    import numpy as np
    S = np.asarray(score, float)
    A, N = S.shape
    cost = 0.35 * least / step
    best, back = S[:, 0].copy(), np.zeros((A, N), int)
    for t in range(1, N):
        k = int(best.argmax())
        jump = best[k] - cost
        stay = best >= jump
        back[:, t] = np.where(stay, np.arange(A), k)
        best = np.where(stay, best, jump) + S[:, t]
    a, path = int(best.argmax()), []
    for t in range(N - 1, -1, -1):
        path.append(a)
        a = int(back[a, t])
    path.reverse()
    cuts = [(0.0, path[0])]
    for t in range(1, N):
        if path[t] != path[t - 1]:
            if t * step - cuts[-1][0] < least:
                cuts[-1] = (cuts[-1][0], path[t])
            else:
                cuts.append((round(t * step, 3), path[t]))
    cuts = [c for i, c in enumerate(cuts) if not i or c[1] != cuts[i - 1][1]]
    if wide is not None and every > 0:  # a look at everyone inside long shots
        out, end = [], N * step
        for i, (t, a) in enumerate(cuts):
            out.append((t, a))
            stop = cuts[i + 1][0] if i + 1 < len(cuts) else end
            x = t + every
            while a != wide and x + 2 * least < stop:
                out += [(round(x, 3), wide), (round(x + least, 3), a)]
                x += every + least
        cuts = out
    return cuts


def switch(angles: list, start: float, end: float, least: float, wide, every: float, uid: str, admin: bool) -> dict:
    """Who speaks when: the loudness of each angle's own sound and how much the mouth moves in its picture.
    start and end are seconds of the first angle. Gives cuts counted from start."""
    import cv2
    import numpy as np
    may, own = studio.media_for(uid, admin), studio.media()
    A = [(str(a.get("media")), _num(a.get("off"), -36000, 36000, 0)) for a in angles[:25] if isinstance(a, dict)]
    if len(A) < 2 or any(m not in may or own[m]["kind"] != "video" for m, _ in A):
        raise Problem("Choose a multicam clip first.")
    end = min(end, start + 3600)
    step, n = 0.1, int((end - start) / 0.1)
    if n < 10:
        raise Problem("This clip is too short to switch.")
    loud, seen, mouth = np.full((len(A), n), -90.0), np.zeros((len(A), n), bool), np.zeros((len(A), n))
    faces = None
    try:
        from .studio_fix import MP_DIR
        import mediapipe as mp
        from mediapipe.tasks import python as mpt
        from mediapipe.tasks.python import vision
        faces = lambda: vision.FaceLandmarker.create_from_options(vision.FaceLandmarkerOptions(  # noqa: E731
            base_options=mpt.BaseOptions(model_asset_path=str(MP_DIR / "face_landmarker.task")), num_faces=1))
    except Exception:
        pass
    for k, (mid, off) in enumerate(A):
        it = own[mid]
        a0 = start - off  # this angle's own time at the start
        lo, hi = max(0.0, a0), min(it["duration"], a0 + n * step)
        if hi - lo < 0.2:
            continue
        i0, i1 = round((lo - a0) / step), min(n, round((hi - a0) / step))
        seen[k, i0:i1] = True
        if it.get("has_audio"):
            r = subprocess.run(["ffmpeg", "-v", "error", "-ss", f"{lo:.3f}", "-t", f"{hi - lo:.3f}", "-i", str(it["path"]), "-vn", "-af", "highpass=f=120,lowpass=f=4000",
                                "-ac", "1", "-ar", "8000", "-f", "f32le", "-"], capture_output=True, creationflags=NO_WINDOW, timeout=900)
            x = np.frombuffer(r.stdout, np.float32)
            m = min(len(x) // 800, i1 - i0)
            if m > 0:
                loud[k, i0:i0 + m] = 20 * np.log10(np.sqrt((x[:m * 800].reshape(m, 800) ** 2).mean(axis=1)) + 1e-5)
        if faces and hi - lo <= 1200:
            fps = 5
            r = subprocess.Popen(["ffmpeg", "-v", "error", "-ss", f"{lo:.3f}", "-t", f"{hi - lo:.3f}", "-i", str(it["path"]), "-an", "-vf", f"fps={fps},scale=480:-2", "-f", "image2pipe", "-c:v", "mjpeg", "-"],
                                 stdout=subprocess.PIPE, creationflags=NO_WINDOW)
            buf, f, was = b"", 0, None
            with faces() as det:
                while chunk := r.stdout.read(1 << 16):
                    buf += chunk
                    while (e := buf.find(b"\xff\xd9")) >= 0:
                        img = cv2.imdecode(np.frombuffer(buf[:e + 2], np.uint8), 1)
                        buf = buf[e + 2:]
                        if img is None:
                            continue
                        lm = det.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=cv2.cvtColor(img, cv2.COLOR_BGR2RGB))).face_landmarks
                        op = None
                        if lm:
                            q = lm[0]
                            op = abs(q[14].y - q[13].y) / max(1e-4, abs(q[152].y - q[10].y))
                        if op is not None and was is not None:
                            j = i0 + int(f / fps / step)
                            mouth[k, j:min(j + 2, n)] = abs(op - was)
                        was, f = op, f + 1
            r.wait()

    def smooth(x, w):
        c = np.ones(w) / w
        return np.stack([np.convolve(v, c, "same") for v in x])
    L = smooth(loud, 7)
    for k in range(len(A)):  # each microphone against its own quiet, so a loud camera does not always win
        v = L[k][seen[k]]
        if v.size:
            L[k] = np.clip((L[k] - np.percentile(v, 15)) / max(6.0, np.percentile(v, 95) - np.percentile(v, 15)), 0, 1.2)
    M = smooth(mouth, 11)
    M = np.clip(M / max(1e-6, np.percentile(M[M > 0], 90) if (M > 0).any() else 1), 0, 1.2)
    apart = float(np.mean(np.abs(L - L.mean(axis=0)))) if len(A) > 1 else 0
    used = "sound and faces" if apart > 0.08 and (mouth > 0).any() else "sound" if apart > 0.08 else "faces" if (mouth > 0).any() else ""
    if not used:
        raise Problem("The angles sound the same and no face was seen, so there is nothing to go by. Switch them by hand.")
    S = (L if apart > 0.08 else 0) + 1.1 * M
    S = np.where(seen, S, -5.0)
    w = int(wide) if isinstance(wide, (int, float)) and 0 <= int(wide) < len(A) else None
    if w is not None:
        S[w] = np.minimum(S[w], 0.35)
    return {"cuts": [[t, a] for t, a in plan(S, step, max(0.5, min(least, 20)), w, every)], "by": used}


# ── points of the face, for the face tools ───────────────────────────────────
# eyes, nose, mouth, its corners, chin, top of the forehead, jaw and cheeks: numbers of MediaPipe's face mesh
_PTS = [(33, 133), (362, 263), (4,), (13, 14), (61,), (291,), (152,), (10,), (172,), (397,), (205,), (425,)]


def face(mid: str, t0: float, t1: float, uid: str, admin: bool) -> dict:
    """The largest face through a part of a video (or in a picture): [[seconds, x, y, x, y …], …], 12 points as shares of the picture."""
    import cv2
    import mediapipe as mp
    from mediapipe.tasks import python as mpt
    from mediapipe.tasks.python import vision
    from .studio_fix import MP_DIR
    if not studio.may_use(mid, uid, admin):
        raise Problem("Media not found.")
    it = studio.media()[mid]
    if it["kind"] == "audio":
        raise Problem("This is a sound.")
    model = MP_DIR / "face_landmarker.task"
    if not model.is_file():
        raise Problem("The face model is not downloaded yet. Open AI Tools, Face & body, and get it there.")
    still = it["kind"] == "image"
    det = vision.FaceLandmarker.create_from_options(vision.FaceLandmarkerOptions(
        base_options=mpt.BaseOptions(model_asset_path=str(model)), num_faces=3, min_face_detection_confidence=0.4))

    def points(img):
        k = min(1.0, 960 / max(img.shape[:2]))
        if k < 1:
            img = cv2.resize(img, None, fx=k, fy=k, interpolation=cv2.INTER_AREA)
        r = det.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=cv2.cvtColor(img, cv2.COLOR_BGR2RGB))).face_landmarks
        if not r:
            return None
        f = max(r, key=lambda q: (max(p.x for p in q) - min(p.x for p in q)) * (max(p.y for p in q) - min(p.y for p in q)))
        return [v for ix in _PTS for v in (sum(f[i].x for i in ix) / len(ix), sum(f[i].y for i in ix) / len(ix))]
    out = []
    try:
        if still:
            import numpy as np
            img = cv2.imdecode(np.fromfile(str(it["path"]), np.uint8), 1)
            p = points(img) if img is not None else None
            if p:
                out = [[0, *(round(v, 4) for v in p)]]
        else:
            t0 = max(0.0, min(t0, it["duration"] - 0.05))
            t1 = min(max(t1, t0 + 0.05), it["duration"], t0 + 120)
            cap = cv2.VideoCapture(str(it["path"]))
            fps = cap.get(cv2.CAP_PROP_FPS) or 30
            every = max(1, round(fps / 15))
            cap.set(cv2.CAP_PROP_POS_MSEC, t0 * 1000)
            n, soft = 0, None
            while cap.isOpened():
                ok, fr = cap.read()
                t = cap.get(cv2.CAP_PROP_POS_MSEC) / 1000
                if not ok or t > t1 + 0.5 / fps:
                    break
                if n % every == 0 and (p := points(fr)):
                    # steadier points while the face is still, no lag when it moves
                    w = abs(p[2] - p[0]) + 1e-4
                    if soft:
                        d = max(abs(a - b) for a, b in zip(p, soft)) / w
                        k = min(1.0, 0.35 + 6 * d)
                        p = [b + (a - b) * k for a, b in zip(p, soft)] if d < 0.5 else p
                    soft = p
                    out.append([round(t, 3), *(round(v, 4) for v in p)])
                elif n % every == 0:
                    soft = None
                n += 1
            cap.release()
    finally:
        det.close()
    if not out:
        raise Problem("No face was found here.")
    slim = out[:1]  # leave out rows that lie on the straight line between their neighbours
    for a in range(1, len(out) - 1):
        p, q, r = slim[-1], out[a], out[a + 1]
        k = (q[0] - p[0]) / max(1e-6, r[0] - p[0])
        if r[0] - p[0] > 0.3 or max(abs(y - x - (z - x) * k) for x, y, z in zip(p[1:], q[1:], r[1:])) > 0.0012:
            slim.append(q)
    return {"path": slim + out[1:][-1:]}


# ── where the camera was: a 3D solve ─────────────────────────────────────────
def camera(mid: str, t0: float, t1: float, uid: str, admin: bool) -> dict:
    """Works out how the camera moved through the scene from how small details shift against each other.
    Gives the camera for every moment [seconds, x, y, z, qx, qy, qz, qw] (Y up, looking along -Z), its upright view angle, and
    points of the scene [x, y, z, u, v] with their place in the first picture."""
    import cv2
    import numpy as np
    from scipy.optimize import least_squares
    from scipy.sparse import lil_matrix
    from scipy.spatial.transform import Rotation, Slerp
    if not studio.may_use(mid, uid, admin):
        raise Problem("Media not found.")
    it = studio.media()[mid]
    if it["kind"] != "video":
        raise Problem("Camera tracking works on video clips.")
    t0 = max(0.0, min(t0, it["duration"] - 0.05))
    t1 = min(max(t1, t0), it["duration"], t0 + 30)
    cap = cv2.VideoCapture(str(it["path"]))
    fps = cap.get(cv2.CAP_PROP_FPS) or 30
    every = max(1, round(fps / 15))
    cap.set(cv2.CAP_PROP_POS_MSEC, t0 * 1000)
    fr, n = [], 0
    while cap.isOpened():
        ok, f = cap.read()
        t = cap.get(cv2.CAP_PROP_POS_MSEC) / 1000
        if not ok or t > t1 + 0.5 / fps:
            break
        if n % every == 0:
            k = min(1.0, 960 / max(f.shape[:2]))
            fr.append((t, cv2.cvtColor(cv2.resize(f, None, fx=k, fy=k, interpolation=cv2.INTER_AREA), cv2.COLOR_BGR2GRAY)))
        n += 1
    cap.release()
    N = len(fr)
    if N < 8:
        raise Problem("This part is too short. The camera needs at least a second of movement.")
    h, w = fr[0][1].shape
    # 1. follow many small details through the pictures
    lk = dict(winSize=(21, 21), maxLevel=4, criteria=(3, 30, 0.01))
    tracks: list[dict[int, tuple[float, float]]] = []
    live, pts = [], np.zeros((0, 1, 2), np.float32)

    def fresh(img, have):
        mask = np.full((h, w), 255, np.uint8)
        for x, y in have.reshape(-1, 2):
            cv2.circle(mask, (int(x), int(y)), 10, 0, -1)
        q = cv2.goodFeaturesToTrack(img, 500 - len(have), 0.008, 10, mask=mask)
        return q if q is not None else np.zeros((0, 1, 2), np.float32)
    for i, (_, img) in enumerate(fr):
        if i:
            nx, a, _ = cv2.calcOpticalFlowPyrLK(fr[i - 1][1], img, pts, None, **lk) if len(pts) else (pts, np.zeros(0), 0)
            if len(pts):
                bk, b, _ = cv2.calcOpticalFlowPyrLK(img, fr[i - 1][1], nx, None, **lk)
                good = (a.ravel() == 1) & (b.ravel() == 1) & (np.abs(bk - pts).reshape(-1, 2).max(1) < 0.6)
                xy = nx.reshape(-1, 2)
                good &= (xy[:, 0] > 2) & (xy[:, 1] > 2) & (xy[:, 0] < w - 2) & (xy[:, 1] < h - 2)
                live, pts = [q for q, g in zip(live, good) if g], nx[good]
                for q, (x, y) in zip(live, pts.reshape(-1, 2)):
                    tracks[q][i] = (float(x), float(y))
        if len(pts) < 350:
            more = fresh(img, pts)
            for x, y in more.reshape(-1, 2):
                live.append(len(tracks))
                tracks.append({i: (float(x), float(y))})
            pts = np.concatenate([pts, more]).astype(np.float32)
    tracks = [q for q in tracks if len(q) >= 6]

    def both(i, j):
        ix = [k for k, q in enumerate(tracks) if i in q and j in q]
        return ix, np.float64([tracks[k][i] for k in ix]), np.float64([tracks[k][j] for k in ix])
    # 2. two pictures far enough apart to see depth
    best = None
    for i in range(0, max(1, N // 2), max(1, N // 10)):
        for j in range(i + max(3, N // 12), N, max(1, N // 16)):
            ix, p, q = both(i, j)
            if len(ix) < 40:
                continue
            _, mh = cv2.findHomography(p, q, cv2.RANSAC, 2.0)
            flat = float(mh.mean()) if mh is not None else 1
            move = float(np.median(np.hypot(*(p - q).T)))
            s = (1.03 - flat) * min(move, w * 0.15) * min(len(ix), 200)
            if best is None or s > best[0]:
                best = (s, i, j, flat, move)
    if best is None or best[4] < w * 0.008:
        raise Problem("The camera hardly moves here, so there is no depth to work out.")
    if best[3] > 0.97:
        raise Problem("The camera only turns or looks at one flat thing here. It has to move sideways, forward or around something.")
    _, i0, j0, _, _ = best

    def solve(foc, full):
        K = np.array([[foc, 0, w / 2], [0, foc, h / 2], [0, 0, 1.0]])
        ix, p, q = both(i0, j0)
        E, me = cv2.findEssentialMat(p, q, K, cv2.RANSAC, 0.999, 1.0)
        if E is None or E.shape != (3, 3):
            return None
        _, R, T, mp_ = cv2.recoverPose(E, p, q, K, mask=me.copy())
        poses = {i0: (np.eye(3), np.zeros(3)), j0: (R, T.ravel())}
        X: dict[int, np.ndarray] = {}

        def build(ids):
            for k in ids:
                if k in X:
                    continue
                see = [i for i in tracks[k] if i in poses]
                if len(see) < 2:
                    continue
                a, b = see[0], see[-1]
                if len(see) > 2:
                    a, b = max(((x, y) for x in (see[0], see[len(see) // 2]) for y in (see[-1], see[len(see) // 2])),
                               key=lambda z: np.linalg.norm(poses[z[0]][0].T @ poses[z[0]][1] - poses[z[1]][0].T @ poses[z[1]][1]))
                A = []
                for i in (a, b):
                    P = K @ np.column_stack(poses[i])
                    x, y = tracks[k][i]
                    A += [x * P[2] - P[0], y * P[2] - P[1]]
                v = np.linalg.svd(np.array(A))[2][-1]
                if abs(v[3]) < 1e-9:
                    continue
                v = v[:3] / v[3]
                Ca, Cb = -poses[a][0].T @ poses[a][1], -poses[b][0].T @ poses[b][1]
                ra, rb = v - Ca, v - Cb
                ang = np.degrees(np.arccos(np.clip(ra @ rb / (np.linalg.norm(ra) * np.linalg.norm(rb) + 1e-12), -1, 1)))
                ok = ang > 1.0
                for i in (a, b):
                    c = poses[i][0] @ v + poses[i][1]
                    if c[2] <= 0 or np.hypot(foc * c[0] / c[2] + w / 2 - tracks[k][i][0], foc * c[1] / c[2] + h / 2 - tracks[k][i][1]) > 3:
                        ok = False
                if ok:
                    X[k] = v
        build([k for k, g in zip(ix, mp_.ravel()) if g])
        todo = [i for i in (range(N) if full else range(0, N, max(1, N // 12))) if i not in poses]
        err = []
        while todo:
            i = min(todo, key=lambda z: min(abs(z - y) for y in poses))
            todo.remove(i)
            ks = [k for k in X if i in tracks[k]]
            if len(ks) < 10:
                build([k for k, q in enumerate(tracks) if i in q or abs(min(q) - i) < N // 6])
                ks = [k for k in X if i in tracks[k]]
            if len(ks) < 10:
                return None if not full else (poses, X, 9.0)
            near = min(poses, key=lambda y: abs(y - i))
            rv, tv = cv2.Rodrigues(poses[near][0])[0], poses[near][1].reshape(3, 1).copy()
            o3, o2 = np.float64([X[k] for k in ks]), np.float64([tracks[k][i] for k in ks])
            ok, rv, tv, inl = cv2.solvePnPRansac(o3, o2, K, None, rv, tv, True, 200, 3.0, 0.999, flags=cv2.SOLVEPNP_ITERATIVE)
            if not ok or inl is None or len(inl) < 8:
                return None
            z = inl.ravel()
            rv, tv = cv2.solvePnPRefineLM(o3[z], o2[z], K, None, rv, tv)
            pr = cv2.projectPoints(o3[z], rv, tv, K, None)[0].reshape(-1, 2)
            err.append(float(np.sqrt(((pr - o2[z]) ** 2).sum(1).mean())))
            poses[i] = (cv2.Rodrigues(rv)[0], tv.ravel())
            if len(poses) % 3 == 0:
                build(range(len(tracks)))
        build(range(len(tracks)))
        return poses, X, float(np.mean(err)) if err else 9.0
    # 3. try some view angles, then polish everything together
    tries = []
    for vf in (28, 38, 50, 65, 80):
        foc = h / 2 / math.tan(math.radians(vf) / 2)
        r = solve(foc, False)
        if r and len(r[1]) >= 25:
            tries.append((r[2] - len(r[1]) * 1e-4, foc, r))
    if not tries:
        raise Problem("The camera could not be worked out here. Try a part with more fixed detail and a slower, clearer movement.")
    _, foc, (poses, X, _) = min(tries, key=lambda z: z[0])
    for _ in range(2):
        fs = sorted(poses)
        ks = sorted(X, key=lambda k: -len(tracks[k]))[:400]
        obs = [(fi, ki, *tracks[k][f]) for ki, k in enumerate(ks) for fi, f in enumerate(fs) if f in tracks[k]]
        O = np.array(obs)
        fi, ki, uv = O[:, 0].astype(int), O[:, 1].astype(int), O[:, 2:]
        x0 = np.concatenate([[math.log(foc)], np.concatenate([np.r_[cv2.Rodrigues(poses[f][0])[0].ravel(), poses[f][1]] for f in fs]), np.concatenate([X[k] for k in ks])])
        nf = len(fs)

        def res(x):
            fc = math.exp(x[0])
            P, Q = x[1:1 + 6 * nf].reshape(-1, 6), x[1 + 6 * nf:].reshape(-1, 3)
            c = Rotation.from_rotvec(P[fi, :3]).apply(Q[ki]) + P[fi, 3:]
            z = np.maximum(c[:, 2], 1e-3)
            return np.column_stack([fc * c[:, 0] / z + w / 2 - uv[:, 0], fc * c[:, 1] / z + h / 2 - uv[:, 1]]).ravel()
        J = lil_matrix((2 * len(O), len(x0)), dtype=np.int8)
        r = np.arange(len(O))
        for e in (0, 1):
            J[2 * r + e, 0] = 1
            for c in range(6):
                J[2 * r + e, 1 + 6 * fi + c] = 1
            for c in range(3):
                J[2 * r + e, 1 + 6 * nf + 3 * ki + c] = 1
        s = least_squares(res, x0, jac_sparsity=J, loss="soft_l1", f_scale=1.0, x_scale="jac", method="trf", max_nfev=25)
        x = s.x
        foc = float(np.clip(math.exp(x[0]), h * 0.35, h * 6))
        P, Q = x[1:1 + 6 * nf].reshape(-1, 6), x[1 + 6 * nf:].reshape(-1, 3)
        e = np.hypot(*res(x).reshape(-1, 2).T)
        bad = {k for kk, k in enumerate(ks) if (ki == kk).any() and np.median(e[ki == kk]) > 2.5}
        poses = {f: (Rotation.from_rotvec(P[a, :3]).as_matrix(), P[a, 3:].copy()) for a, f in enumerate(fs)}
        X = {k: Q[a] for a, k in enumerate(ks) if k not in bad}
    err = float(np.median(e))
    if err > 2.5 or len(X) < 15:
        raise Problem("The camera could not be worked out well enough here. Try a part with more fixed detail.")
    # 4. every picture, with the polished points
    K = np.array([[foc, 0, w / 2], [0, foc, h / 2], [0, 0, 1.0]])
    for i in range(N):
        if i in poses:
            continue
        ks = [k for k in X if i in tracks[k]]
        if len(ks) < 8:
            continue
        near = min(poses, key=lambda y: abs(y - i))
        rv, tv = cv2.Rodrigues(poses[near][0])[0], poses[near][1].reshape(3, 1).copy()
        ok, rv, tv, inl = cv2.solvePnPRansac(np.float64([X[k] for k in ks]), np.float64([tracks[k][i] for k in ks]), K, None, rv, tv, True, 100, 2.5)
        if ok and inl is not None and len(inl) >= 6:
            poses[i] = (cv2.Rodrigues(rv)[0], tv.ravel())
    fs = sorted(poses)
    F = np.diag([1.0, -1, -1])
    R0, C0 = poses[fs[0]][0], -poses[fs[0]][0].T @ poses[fs[0]][1]
    world = lambda v: F @ (R0 @ (np.asarray(v) - C0))  # noqa: E731  the first camera is the start, level and looking ahead
    P3 = {k: world(v) for k, v in X.items()}
    P3 = {k: v for k, v in P3.items() if v[2] < 0}
    first = {k: v for k, v in P3.items() if fs[0] in tracks[k]} or P3
    size = 4 / max(1e-6, float(np.median([-v[2] for v in first.values()])))
    C = np.array([world(-poses[f][0].T @ poses[f][1]) * size for f in fs])
    Q = Rotation.from_matrix([F @ (R0 @ poses[f][0].T) @ F for f in fs])
    ts = np.array([fr[f][0] for f in fs])
    if len(fs) > 4:  # a light smoothing over three pictures takes out the last shiver
        D = C.copy()
        D[1:-1] = (C[:-2] + 2 * C[1:-1] + C[2:]) / 4
        mid_ = Rotation.concatenate([Slerp([0, 1], Rotation.concatenate([Q[a - 1], Q[a + 1]]))(0.5) for a in range(1, len(fs) - 1)])
        Q = Rotation.concatenate([Q[0:1], *[Slerp([0, 1], Rotation.concatenate([Q[a], mid_[a - 1]]))([0.5]) for a in range(1, len(fs) - 1)], Q[-1:]])
        C = D
    q = Q.as_quat()
    for a in range(1, len(q)):
        if q[a] @ q[a - 1] < 0:
            q[a] = -q[a]
    show = sorted(first, key=lambda k: -len(tracks[k]))[:120]
    return {"cam": [[round(float(t), 3), *(round(float(v), 5) for v in c), *(round(float(v), 5) for v in z)] for t, c, z in zip(ts, C, q)],
            "fov": round(math.degrees(2 * math.atan(h / 2 / foc)), 3), "error": round(err, 3),
            "points": [[*(round(float(v), 4) for v in P3[k] * size), *(round(v / d, 4) for v, d in zip(tracks[k].get(fs[0], next(iter(tracks[k].values()))), (w, h)))] for k in show]}


# ── drawn frames saved as see-through video (Lottie animations) ──────────────
def frames(data: bytes, fps: float, name: str, uid: str) -> dict:
    """PNG pictures one after another, made into a video that keeps what is see-through."""
    if not data.startswith(b"\x89PNG\r\n\x1a\n"):
        raise Problem("There are no pictures to save.")
    studio.DERIVED.mkdir(parents=True, exist_ok=True)
    name = re.sub(r'[\\/:*?"<>|\x00-\x1f]', " ", name).strip()[:60] or "Animation"
    out = studio.DERIVED / f"{name} {secrets.token_hex(3)}.webm"
    r = subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "image2pipe", "-c:v", "png", "-framerate", f"{_num(fps, 1, 60, 30):g}", "-i", "-", "-vf", "scale=trunc(iw/2)*2:trunc(ih/2)*2,format=yuva420p",
                        "-c:v", "libvpx-vp9", "-pix_fmt", "yuva420p", "-auto-alt-ref", "0", "-b:v", "0", "-crf", "18", "-deadline", "good", "-cpu-used", "4", "-row-mt", "1", str(out)],
                       input=data, capture_output=True, creationflags=NO_WINDOW, timeout=900)
    if r.returncode or not out.is_file():
        out.unlink(missing_ok=True)
        raise Problem("The animation could not be saved as a video.")
    m = studio.add_media(out, uid)
    return {k: v for k, v in m.items() if k != "path"}

"""Follows a window through a clip: place, size and turn, by watching the small details inside it."""
from . import studio
from .studio import Problem


def shape(mid: str, t0: float, t1: float, box: list[float], uid: str, admin: bool) -> dict:
    """From t0 to t1 (either way, at most 60 s). box: x, y, w, h as shares of the video.
    Gives [seconds in the video, how far it moved sideways, down (shares), size, turn in degrees] counted from t0."""
    import cv2
    import numpy as np
    if not studio.may_use(mid, uid, admin):
        raise Problem("Media not found.")
    it = studio.media().get(mid)
    if not it or it["kind"] != "video":
        raise Problem("Tracking works on video clips.")
    if len(box) != 4 or box[2] <= 0 or box[3] <= 0:
        raise Problem("Choose what to follow first.")
    t0 = max(0.0, min(t0, it["duration"] - 0.05))
    t1 = max(t0 - 60, 0.0, t1) if t1 < t0 else min(t0 + 60, it["duration"], t1)
    a, b = min(t0, t1), max(t0, t1)
    if b - a < 0.05:
        return {"path": [[round(t0, 3), 0, 0, 1, 0]], "lost": None}
    cap = cv2.VideoCapture(str(it["path"]))
    if not cap.isOpened():
        raise Problem("That video could not be opened.")
    fps = cap.get(cv2.CAP_PROP_FPS) or 30
    every = max(1, round(fps / 30))
    cap.set(cv2.CAP_PROP_POS_MSEC, a * 1000)
    frames, n = [], 0
    try:
        while True:
            ok, fr = cap.read()
            if not ok:
                break
            t = cap.get(cv2.CAP_PROP_POS_MSEC) / 1000
            if t > b + 0.5 / fps:
                break
            if n % every == 0:
                h, w = fr.shape[:2]
                k = min(1.0, 640 / max(h, w))
                frames.append((t, cv2.cvtColor(cv2.resize(fr, (round(w * k), round(h * k)), interpolation=cv2.INTER_AREA), cv2.COLOR_BGR2GRAY)))
            n += 1
    finally:
        cap.release()
    if t1 < t0:
        frames.reverse()
    if len(frames) < 2:
        raise Problem("That part of the video could not be read.")
    h, w = frames[0][1].shape
    corners = np.float32([[box[0] * w, box[1] * h], [(box[0] + box[2]) * w, box[1] * h], [(box[0] + box[2]) * w, (box[1] + box[3]) * h], [box[0] * w, (box[1] + box[3]) * h]])
    mid0 = corners.mean(axis=0)
    total = np.eye(3)  # where the first picture's points are now
    out = [[round(frames[0][0], 3), 0, 0, 1, 0]]
    lk = dict(winSize=(21, 21), maxLevel=4, criteria=(cv2.TERM_CRITERIA_EPS | cv2.TERM_CRITERIA_COUNT, 30, 0.01))

    def spots(img, m):
        area = np.zeros((h, w), np.uint8)
        cv2.fillConvexPoly(area, np.int32(np.round(cv2.transform(corners[None], m[:2])[0])), 255)
        return cv2.goodFeaturesToTrack(img, 180, 0.006, 4, mask=area)

    pts, lost = spots(frames[0][1], total), None
    if pts is None or len(pts) < 4:
        raise Problem("There is too little detail inside the window to follow. Make it a little larger.")
    for (_, prev), (t, cur) in zip(frames, frames[1:]):
        nxt, st, _ = cv2.calcOpticalFlowPyrLK(prev, cur, pts, None, **lk)
        back, st2, _ = cv2.calcOpticalFlowPyrLK(cur, prev, nxt, None, **lk)
        good = (st.ravel() == 1) & (st2.ravel() == 1) & (np.abs(back - pts).reshape(-1, 2).max(axis=1) < 1.0)
        m = None
        if good.sum() >= 4:
            m, ins = cv2.estimateAffinePartial2D(pts[good], nxt[good], method=cv2.RANSAC, ransacReprojThreshold=1.5, maxIters=1000)
            if m is not None and (ins.sum() < 4 or not 0.7 < float(np.hypot(m[0, 0], m[1, 0])) < 1.4):
                m = None
        if m is None:
            lost = round(t, 3)
            break
        total = np.vstack([m, [0, 0, 1]]) @ total
        c = total[:2] @ np.array([mid0[0], mid0[1], 1.0])
        if not (-0.2 * w < c[0] < 1.2 * w and -0.2 * h < c[1] < 1.2 * h):
            lost = round(t, 3)
            break
        out.append([round(t, 3), round(float(c[0] - mid0[0]) / w, 5), round(float(c[1] - mid0[1]) / h, 5),
                    round(float(np.hypot(total[0, 0], total[1, 0])), 5), round(float(np.degrees(np.arctan2(total[1, 0], total[0, 0]))), 3)])
        pts = nxt[good][ins.ravel() == 1]
        if len(pts) < 60:  # some went out of sight: look for new ones inside the window
            more = spots(cur, total)
            if more is not None:
                pts = np.concatenate([pts, more])[:200]
        pts = np.float32(pts).reshape(-1, 1, 2)
    return {"path": out, "lost": lost}

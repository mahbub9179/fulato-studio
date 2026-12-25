"""Camera moves on a clip: a quick push on a point, a slow drift, a way back that settles.
A move becomes the clip's own keyframes, so everything that knows keyframes plays, shows, cuts and exports it, and the curve can be changed by hand."""
from __future__ import annotations

from . import accounts, studio

Problem = accounts.Problem
# Bezier curves for the names people know. Each stays within 0.3 percent of the real curve.
EASES = {"expo.out": [0.155, 1.066, 0.373, 0.983], "power3.out": [0.254, 0.999, 0.505, 1.009], "back.out": [0.332, 1.556, 0.657, 1.007], "cubic": [0.624, -0.042, 0.375, 1.04],
         "smooth": [0.33, 0, 0.67, 1], "linear": []}
KEYS = ("start", "duration", "from_scale", "to_scale", "x", "y", "hold", "return_duration", "ease")
STEP = 0.001


def value(pts: list | None, t: float, d: float) -> float:
    """What a keyframed value is at a time, as in the preview."""
    if not pts:
        return d
    if t <= pts[0][0]:
        return pts[0][1]
    for a, b in zip(pts, pts[1:]):
        if t <= b[0]:
            return a[1] + (b[1] - a[1]) * studio._kf_ease(a, (t - a[0]) / (b[0] - a[0]) if b[0] > a[0] else 1)
    return pts[-1][1]


def cut(pts: list, at: float) -> tuple[list, list]:
    """Keyframes cut `at` seconds in: the part before and the part after. The curve between two of them keeps its shape."""
    pts = [list(p) for p in pts]
    v = round(value(pts, at, pts[0][1]), 5)
    left, right = [p for p in pts if p[0] < at], [p for p in pts if p[0] > at]
    same = next((p for p in pts if p[0] == at), None)
    a, b = left[-1] if left else None, [0, *same[1:]] if same else [0, v]
    if not same and a and right:
        if len(a) == 3:  # held
            b = [0, v, -1]
        elif len(a) >= 6:
            u, (x1, y1, x2, y2) = (at - a[0]) / (right[0][0] - a[0]), a[2:6]
            lo, hi = 0.0, 1.0
            for _ in range(40):
                m = (lo + hi) / 2
                lo, hi = (m, hi) if 3 * x1 * m * (1 - m) ** 2 + 3 * x2 * m * m * (1 - m) + m ** 3 < u else (lo, m)
            mid = lambda p, q: (p[0] + (q[0] - p[0]) * lo, p[1] + (q[1] - p[1]) * lo)  # noqa: E731
            A, B, C = mid((0, 0), (x1, y1)), mid((x1, y1), (x2, y2)), mid((x2, y2), (1, 1))
            D, E = mid(A, B), mid(B, C)
            P = mid(D, E)
            if abs(P[1]) > 1e-4 and P[0] > 1e-6:
                left[-1] = [a[0], a[1], *(round(n, 4) for n in (A[0] / P[0], A[1] / P[1], D[0] / P[0], D[1] / P[1]))]
            if abs(1 - P[1]) > 1e-4 and P[0] < 1 - 1e-6:
                b = [0, v, *(round(n, 4) for n in ((E[0] - P[0]) / (1 - P[0]), (E[1] - P[1]) / (1 - P[1]), (C[0] - P[0]) / (1 - P[0]), (C[1] - P[1]) / (1 - P[1])))]
    return [*left, [round(at, 4), v]], [b, *([round(p[0] - at, 4), *p[1:]] for p in right)]


def _num(o: dict, k: str, d: float | None, lo: float, hi: float) -> float | None:
    v = o.get(k)
    if v is None:
        return d
    try:
        v = float(v)
    except (TypeError, ValueError):
        raise Problem(f"“{k}” is a number.") from None
    if not lo <= v <= hi:
        raise Problem(f"“{k}” is a number from {lo:g} to {hi:g}.")
    return v


def move(c: dict, length: float, at: float, o: dict) -> dict:
    """The keyframes of the clip `c` with one more camera move, `at` seconds after the clip starts.
    x and y name the point of the picture that stays in its place while everything grows around it."""
    ease = str(o.get("ease") or "expo.out")
    if ease not in EASES:
        raise Problem(f"There is no ease called “{ease[:30]}”. There are: {', '.join(EASES)}.")
    kf = {k: [list(p) for p in v] for k, v in (c.get("kf") or {}).items() if v}
    tf = {"s": 1, "x": 0, "y": 0, **{k: v for k, v in (c.get("tf") or {}).items() if k in "sxy"}}
    now = {k: value(kf.get(k), at, tf[k]) for k in "sxy"}
    to = _num(o, "to_scale", 1.25, 0.1, 4)
    first = _num(o, "from_scale", None, 0.1, 4)
    px, py = _num(o, "x", 0.5, 0, 1) - 0.5, _num(o, "y", 0.5, 0, 1) - 0.5
    dur, back = _num(o, "duration", 0.5, 0, 3600), _num(o, "return_duration", 0.4, 0, 3600)
    hold = _num(o, "hold", 1.0 if back else 0.0, 0, 36000)
    room = length - at
    if room < 0.1 or dur + back > room + 0.001:
        raise Problem(f"Only {max(0, room):.2f} s of this clip are left from there. Start earlier, or make duration and return_duration shorter.")
    hold = min(hold, room - dur - back)
    b, r = at + dur, at + dur + hold  # there, and when the way back begins
    end = r + back

    def place(s: float) -> dict:
        k = s / max(0.01, now["s"])
        return {"s": s, "x": px - (px - now["x"]) * k, "y": py - (py - now["y"]) * k}

    lo, hi = (now if first is None else place(first)), place(to)
    if max(abs(v) for q in (lo, hi) for v in (q["x"], q["y"])) > 1.0001:
        raise Problem("With this size the point is too near the edge. Use a smaller to_scale, or a point nearer to the middle.")
    go = EASES[ease]
    if ease == "back.out" and to < lo["s"] and to - 0.1 * (lo["s"] - to) < 1 <= to:
        go = EASES["power3.out"]  # it would swing past the full picture and show its edges
    ret = EASES["power3.out" if ease == "back.out" else ease]
    for k in "sxy":
        pts = kf.get(k) or []
        if not pts and k != "s" and max(abs(q[k] - tf[k]) for q in (lo, hi)) < 1e-6:
            continue
        rest = lo[k] if first is not None else value(pts, end, tf[k])
        head = [p for p in cut(pts, at)[0][:-1]] if pts and pts[0][0] < at else []
        tail = [[round(p[0] + end, 4), *p[1:]] for p in cut(pts, end)[1]] if pts and pts[-1][0] > end else []
        new = [] if dur >= STEP and abs(lo[k] - now[k]) < 1e-9 or at < STEP else [[at - STEP, now[k]]]  # a jump, right before the first frame of the move
        new += [[at, lo[k], *go], [b, hi[k]]] if dur >= STEP else [[at, hi[k]]]
        if back >= STEP:
            if r - b >= STEP:
                new.append([r, hi[k], *ret])
            else:
                new[-1] = [r, hi[k], *ret]
            new.append([end, rest, *(tail[0][2:] if tail else [])])
        elif tail:
            new[-1] = [*new[-1][:2], -1]  # stays there until the next keyframe
        kf[k] = [[round(p[0], 4), round(p[1], 5), *p[2:]] for p in (*head, *new, *tail[1:])]
    return kf

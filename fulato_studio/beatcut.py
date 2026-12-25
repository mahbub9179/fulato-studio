"""Cuts on the beat of the music: every cut of the main track moves onto the nearest beat, the middle of a transition too, and a clip may push in a little
where it starts. Clips are only made shorter or longer inside their own file; titles, captions and sounds stay with the picture they belong to."""
from __future__ import annotations

from . import camera, studio
from .accounts import Problem

EVERY = (1, 2, 4, 8)
SHORTEST = 0.25  # seconds: a clip never gets shorter than this
PUNCH = 0.2  # the strongest push in


def song(pr: dict, want: str = "") -> str:
    """The media id of the music: the one asked for, else the longest sound of the timeline."""
    l = [a for a in pr.get("audio") or [] if not a.get("off")]
    if want:
        if not any(a["media"] == want for a in l):
            raise Problem("Put the music on the timeline first.")
        return want
    if not l:
        raise Problem("There is no music on the timeline. Add it first (add_audio), then cut to its beat.")
    long: dict[str, float] = {}
    for a in l:
        long[a["media"]] = long.get(a["media"], 0) + a["out"] - a["in"] + (1000 if a.get("duck") else 0)  # music that goes down under speech is the music
    return max(long, key=long.get)


def marks(pr: dict, media: str, beats: list, every: int = 1) -> list[float]:
    """The beats as times on the timeline; with `every`, only each 2nd, 4th or 8th one."""
    return sorted(round(a["start"] + t - a["in"], 4) for a in pr.get("audio") or [] if a["media"] == media and not a.get("off") for t in beats[::every] if a["in"] <= t <= a["out"])


def _length(c: dict) -> float:
    return (c["out"] - c["in"]) / (c.get("speed") or 1)


def _pull(clips: list, i: int) -> float:
    """How far before the end of clip i the middle of the change to the next clip lies."""
    return studio.overlap(clips, i + 1) / 2


def cut(pr: dict, beats: list, media: str, every: int = 1, punch: float = 0) -> dict:
    """Changes the project in place. Gives how many cuts are on a beat, how many of them were moved, and the clips that push in."""
    if every not in EVERY:
        raise Problem("every is 1, 2, 4 or 8 beats.")
    if not 0 <= punch <= PUNCH:
        raise Problem(f"punch is a number from 0 to {PUNCH:g}.")
    clips, files = pr["clips"], studio.media()
    if len(clips) < 2:
        raise Problem("There is only one clip, so there is no cut to move. Split it first, or add more clips.")
    at = marks(pr, media, beats, every)
    if not at:
        raise Problem("No beat was found in this sound.")
    old = studio.clip_starts(clips)
    olde = [s + _length(c) for s, c in zip(old, clips)]
    moved, on, start = 0, [], 0.0
    for i, c in enumerate(clips[:-1]):
        start -= studio.overlap(clips, i)
        speed, d = c.get("speed") or 1, _pull(clips, i)
        now = _length(c)
        it = files.get(c["media"]) or {}
        most = (it["duration"] - c["in"]) / speed if it.get("kind") == "video" and it.get("duration") else 1e9
        least = max(SHORTEST, studio.overlap(clips, i) + 2 * d + 0.05)
        fits = [] if c.get("ramp") else [t for t in at if least <= t + d - start <= most + 1e-6]
        if fits:
            best = min(fits, key=lambda t: abs(t + d - start - now))
            if at[0] - 0.02 <= start + now - d <= at[-1] + 0.02 or abs(best + d - start - now) < 0.6:  # before the music starts and after it ends cuts stay where they are
                new = best + d - start
                if abs(new - now) > 0.004:
                    c["out"] = round(c["in"] + new * speed, 4)
                    moved += 1
                on.append(i + 1)
        start += _length(c)
    new = studio.clip_starts(clips)
    for kind in ("texts", "overlays", "adjust", "audio", "marks"):  # what lies over a clip goes with it; the music stays
        key = "t" if kind == "marks" else "start"
        for x in pr.get(kind) or []:
            if kind == "audio" and (x["media"] == media or x.get("duck")):
                continue
            n = next((i for i in reversed(range(len(old))) if x[key] >= old[i] - 0.01), None)
            if n is None or x[key] > olde[-1] + 0.01:
                continue
            x[key] = round(max(0.0, new[n] + min(x[key] - old[n], max(0.0, _length(clips[n]) - 0.1))), 4)
            if kind == "texts" and x.get("cap"):  # a caption never runs into the next one
                x["dur"] = min(x["dur"], max(0.2, new[-1] + _length(clips[-1]) - x[key]))
    caps = sorted((x for x in pr.get("texts") or [] if x.get("cap") and not x.get("tr")), key=lambda x: x["start"])
    for a, b in zip(caps, caps[1:]):
        if a["start"] < b["start"] < a["start"] + a["dur"]:
            a["dur"] = round(max(0.1, b["start"] - a["start"]), 4)
    pushed = []
    if punch:
        for i in on:
            c = clips[i]
            if (c.get("kf") or {}).get("s") or c.get("off") or _length(c) < 0.3:  # a move that is there already is kept
                continue
            size = (c.get("tf") or {}).get("s") or 1
            c["kf"] = camera.move(c, _length(c), 0, {"from_scale": min(4, size * (1 + punch)), "to_scale": size, "duration": min(0.35, _length(c) * 0.8), "hold": 0, "return_duration": 0, "ease": "power3.out"})
            pushed.append(c["id"])
    return {"on_the_beat": len(on), "cuts": len(clips) - 1, "moved": moved, "pushed": pushed}

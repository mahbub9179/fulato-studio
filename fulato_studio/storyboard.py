"""A film planned scene by scene, and the timeline that comes out of it.

A board is plain data that the person and an AI app both edit: for every scene its length, what the picture shows, a headline, the spoken
words and a move of the camera; for the whole film the mood of the music and the voice. `plan` makes a first board from a script or a
topic with rules, not with a language model: it cuts at sentences, counts how long the words take to speak and picks search words. An AI
app that is connected writes the scenes itself and hands them over. `build` makes the voice, looks for pictures, composes the music and
lays everything out."""
from __future__ import annotations

import hashlib
import math
import re
import threading
import time
import uuid

from . import studio

MOVES = {"auto": "Automatic", "none": "Still", "zoom-in": "Push in", "zoom-out": "Pull back", "pan-left": "Pan left", "pan-right": "Pan right"}
PICTURES = ("mine", "free")
MOST, LONGEST = 60, 1800.0  # scenes, seconds
_TURN = ("zoom-in", "pan-right", "zoom-out", "pan-left")
# mood: words that ask for it, the design of the headlines, two colors for a scene without a picture
MOODS = {
    "vlog": ("day vlog morning routine weekend", "fresh", "#f59e0b", "#7c2d12"), "happy": ("happy fun celebrate birthday party joy smile", "candy", "#f472b6", "#7e22ce"),
    "funny": ("funny joke prank laugh silly meme", "blast", "#facc15", "#b91c1c"), "calm": ("calm relax nature sleep meditation tea garden peace", "minimal", "#5eead4", "#134e4a"),
    "lofi": ("study focus learn lesson school explain tutorial how", "tag", "#a5b4fc", "#312e81"), "love": ("love wedding couple heart anniversary mother", "rose", "#fda4af", "#881337"),
    "sad": ("sad loss lost goodbye alone memory died", "noir", "#94a3b8", "#1e293b"), "epic": ("history hero war mountain world empire ancient battle space", "epic", "#fbbf24", "#451a03"),
    "action": ("car race speed game launch new fast phone app technology product", "power", "#38bdf8", "#1e3a8a"), "mystery": ("mystery secret crime ghost night strange unsolved", "secret", "#64748b", "#0f172a"),
    "travel": ("travel trip island city beach journey country visit road", "map", "#22d3ee", "#164e63"), "fitness": ("fitness gym workout muscle run health training", "workout", "#f97316", "#431407"),
    "dreamy": ("dream future magic stars imagine art", "silk", "#c4b5fd", "#3b0764"), "kids": ("kids children baby toy animal story zoo", "sun", "#86efac", "#166534"),
}
_STOP = set("""a about above after again against all also am an and any are aren't as at be because been before being below between both but by can can't cannot could did do does doing
don't down during each even every few for from further get gets give go goes going good got had has have having he her here hers him his how i if in into is isn't it it's its itself
just know let let's like look lot make makes many may me might more most much must my need never new no nor not now of off often on once one only or other our ours out over own put
really same say see she should so some still such take than that that's the their them then there there's these they thing things this those three through to today too two under until up use
very want was way we we're were what when where which while who whom why will with won't would yes yet you you're your yours
almost already around away became become becomes began begin came come comes did ever every found happen happened happens left makes many minute minutes most nearly people popular second seconds
someone somebody nobody everybody everyone anyone something sometimes take takes thing thousand hundred million billion three four five six seven eight nine ten twenty today tomorrow wait whole without year years""".split())
_NOUN = re.compile(r"(even|morn|wedd|build|spr|clim|swimm|paint|draw|fish|danc|cook|runn|k|r|str|w)ing$|(famil|butterf|bel|jel|ital|f)ly$|(b|s|r|sh|f|br|spe)eed?$")
_NUM = re.compile(r"\d|^(one|two|three|four|five|six|seven|eight|nine|ten|twenty|hundred|thousand|million|billion|half|first|last)$", re.I)


def _s(v, n: int) -> str:
    return " ".join(str(v or "").split())[:n]


def clean(v) -> dict:
    """A board with only what belongs in it."""
    v = v if isinstance(v, dict) else {}
    out = []
    for x in [x for x in (v.get("scenes") if isinstance(v.get("scenes"), list) else []) if isinstance(x, dict)][:MOST]:
        s = {"id": x["id"] if re.fullmatch(r"[\w-]{4,40}", str(x.get("id") or "")) else uuid.uuid4().hex[:8], "secs": round(studio._num(x.get("secs"), 1, 120, 5), 1),
             "find": _s(x.get("find"), 80), "head": _s(x.get("head"), 90), "say": _s(x.get("say"), 1500), "move": x.get("move") if x.get("move") in MOVES else "auto"}
        if m := str(x.get("media") or ""):
            s["media"] = m[:40]
        if n := _s(x.get("note"), 200):
            s["note"] = n
        out.append(s)
    return {"topic": _s(v.get("topic"), 200), "mood": v.get("mood") if v.get("mood") in MOODS else "lofi", "voice": _s(v.get("voice") or "auto", 90), "captions": v.get("captions") is not False,
            "music": v.get("music") is not False, "pictures": v.get("pictures") if v.get("pictures") in PICTURES else "mine", "scenes": out}


# ── a first board from words ─────────────────────────────────────────────────
def speaking(text: str) -> float:
    """About how many seconds a voice needs for this text."""
    cjk = len(re.findall(r"[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]", text))
    rest = len(re.sub(r"\s+", " ", re.sub(r"[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]", "", text)).strip())
    return cjk / 4.5 + rest / (15 if re.search(r"[A-Za-z]", text) else 12.5) + 0.25 * len(re.findall(r"[.!?\u0964\u06d4\u061f\u3002]", text))


def _sentences(t: str) -> list[str]:
    return [x.strip() for x in re.findall(r".+?(?:[.!?\u0964\u06d4\u061f\u3002\uff01\uff1f]+[\"'\u201d\u2019)]*(?=\s|$)|[\u3002\uff01\uff1f]|$)", " ".join(t.split())) if x.strip()]


def words(t: str, n: int = 3, often=()) -> str:
    """The words of a text that a picture can be looked for with. `often`: words that the whole script keeps coming back to."""
    l, seen = [], set()
    for i, w in enumerate(re.findall(r"[^\W\d_][\w'\u2019\u0980-\u09ff\u0900-\u097f-]*", t)):
        k = w.lower().replace("\u2019", "'")
        if k in _STOP or len(w) < 3 or k in seen:
            continue
        seen.add(k)
        l.append((min(len(w), 8) + (4 if w[0].isupper() and i else 0) + (5 if k in often else 0) - (3 if re.search(r"(ly|ing|ed)$", k) and not _NOUN.match(k) else 0), -i, w))
    best = sorted(l, reverse=True)[:n]
    return " ".join(w for _, _, w in sorted(best, key=lambda x: -x[1]))


def headline(t: str) -> str:
    """The few words of a text that can stand on the picture: its clearest short part."""
    parts = [x.strip(" \"'\u201c\u201d\u2018\u2019") for x in re.split(r"[,;:\u2014\u2013.!?\u0964\u06d4\u061f\u3002()]+|\s-\s", t)]
    parts = [y for y in (re.sub(r"^(and|but|so|then|or|because|also)\s+", "", x, flags=re.I) for x in parts) if y]
    fit = [(sum(w.lower() not in _STOP for w in x.split()) / len(x.split()) + (0.2 if i == 0 else 0), x) for i, x in enumerate(parts) if 2 <= len(x.split()) <= 6 and len(x) <= 42]
    if fit:
        x = max(fit)[1]
    else:  # a few words out of the middle that can stand alone: they begin and end with a word that says something
        l = (parts or [t])[0].split()
        says = lambda w: w.lower() not in _STOP or bool(_NUM.search(w))  # noqa: E731
        runs = [(sum(says(w) for w in l[i:i + k]) + 2 * any(_NUM.search(w) for w in l[i:i + k]) - 0.6 * sum(not says(w) for w in l[i:i + k]), i, " ".join(l[i:i + k]))
                for k in (2, 3, 4) for i in range(len(l) - k + 1) if says(l[i]) and l[i + k - 1].lower() not in _STOP]
        x = (max(runs)[2] if runs else " ".join(l[:5]))[:42].strip()
    return x[:1].upper() + x[1:]


def mood_of(t: str) -> str:
    l = re.findall(r"[a-z]+", t.lower())
    score = {k: sum(l.count(w) for w in v[0].split()) for k, v in MOODS.items()}
    best = max(score, key=lambda k: score[k])
    return best if score[best] else "lofi"


def _scene(say: str, head: str = "", find: str = "", note: str = "", secs: float = 0) -> dict:
    return {"secs": round(max(2.5, secs, speaking(say) + 0.7 if say else 0), 1), "say": say, "head": head, "find": find, "note": note, "move": "auto"}


def from_script(text: str, secs: float = 0) -> list[dict]:
    """Scenes of 4 to 10 seconds, cut between sentences. A heading (# Title, SCENE 2, INT. KITCHEN) starts a new one and names it."""
    out, head, count = [], "", {}
    for w in re.findall(r"[^\W\d_][\w'-]+", text.lower()):
        count[w] = count.get(w, 0) + 1
    often = sorted((w for w, c in count.items() if c > 1 and w not in _STOP and len(w) > 2), key=lambda w: -count[w])[:3]
    aim = 7.0
    for block in re.split(r"\n\s*\n|\n(?=#|scene\s*\d|int\.|ext\.)", text.replace("\r", ""), flags=re.I):
        lines = [x.strip() for x in block.split("\n") if x.strip()]
        if lines and (m := re.match(r"(?:#+\s*|(?:scene\s*\d+\s*[:.\-\u2013\u2014]?\s*))(.*)$|((?:int|ext)\..*)$", lines[0], re.I)):
            head, lines = _s(m[1] or m[2], 60), lines[1:]
        run = ""
        for s in _sentences(" ".join(re.sub(r"^\s*(?:[-*\u2022]|\d+[.)])\s+", "", x) for x in lines)):
            if run and speaking(f"{run} {s}") > aim + 2:
                out.append(_scene(run, head or headline(run), words(f"{head} {run}", often=often)))
                run, head = "", ""
            run = f"{run} {s}".strip()
        if run:
            out.append(_scene(run, head or headline(run), words(f"{head} {run}", often=often)))
            head = ""
        elif head and not lines:
            continue
    out = out[:MOST]
    if secs and out:  # more time than the words need goes to the pictures; less is not possible without cutting words
        more = secs - sum(x["secs"] for x in out)
        if more > 0:
            for x in out:
                x["secs"] = round(x["secs"] + min(4, more / len(out)), 1)
    return out


def from_topic(topic: str, secs: float = 45) -> list[dict]:
    """The shape of a short film about a topic. What only the person knows is asked for in the note of its scene, not made up."""
    t = _s(topic, 90).rstrip(".!?")
    how = bool(re.match(r"how (to|i|we)\b", t, re.I))
    find, n = words(t), max(4, min(12, round(secs / 6)))
    middle = ([("What you need", "Name the things you need."), *[(f"Step {i}", "Say what happens in this step, in one sentence.") for i in range(1, 9)]] if how
              else [("What it is", "Say in one sentence what it is."), ("Why it matters", "Say why somebody should care."), *[(f"Point {i}", "One fact or moment, in one sentence.") for i in range(1, 8)]])[:n - 2]
    if n > 6:
        middle[-1] = ("A common mistake", "Say what people often get wrong.") if how else ("The surprise", "The part nobody expects.")
    each = max(3.0, secs / n)
    return [_scene("", t[:1].upper() + t[1:], find, "Open with a question or the strongest moment.", each),
            *[_scene("", h, find, note, each) for h, note in middle],
            _scene("", "See the result" if how else "Remember this", find, "End with one line that stays, or ask for a comment.", each)]


def plan(topic: str = "", script: str = "", secs: float = 0) -> dict:
    """The first board. A longer text given as the topic is taken for a script."""
    script, topic = str(script or "").strip()[:60000], str(topic or "").strip()
    if not script and (len(topic.split()) > 24 or "\n" in topic):
        script, topic = topic, ""
    if not script and not topic:
        raise studio.Problem("Give a topic or a script.")
    secs = studio._num(secs, 0, LONGEST, 0)
    l = from_script(script, secs) if script else from_topic(topic, secs or 45)
    if not l:
        raise studio.Problem("No sentences were found in this script.")
    return clean({"topic": topic or l[0]["head"], "mood": mood_of(f"{topic} {script}"), "scenes": l})


# ── the timeline ─────────────────────────────────────────────────────────────
class Stopped(Exception):
    pass


def _own(uid: str, admin: bool, want: str, used: set, more: str = "") -> str:
    """A video or picture of the person whose name or tags fit the words: My Libraries first, then the files that were added before.
    `more`: other words of the scene; they decide when none of the wanted ones is found."""
    from . import libraries
    l = [w for w in libraries._split(want) if len(w) > 2 and w not in _STOP]
    if not l:
        return ""
    found = []
    rows = [(x["id"], True, [(1.0, libraries._split(x["name"])), (1.0, libraries._split(" ".join(x.get("tags") or []))), (0.7, libraries._split(x.get("about") or ""))])
            for w in l for k in ("video", "picture") for x in libraries.find(uid, w, k, count=20)["found"]]
    rows += [(i, False, [(1.0, libraries._split(m["name"].rsplit(".", 1)[0]))]) for i, m in studio.media().items() if m["kind"] in ("video", "image") and not m.get("ai") and not m.get("made") and studio.may_use(i, uid, admin)]
    for i, lib, fields in rows:
        fit = sum(bool(libraries._score([w], fields)) for w in l) / len(l)
        if fit * len(l) >= max(1, len(l) // 6):  # one word is enough, more words win
            found.append((fit, lib, i))
    for _, lib, i in sorted(found, key=lambda x: (-x[0], not x[1])):
        try:
            mid = libraries.take(uid, i) if lib else i
        except studio.Problem:
            continue
        if mid not in used:
            return mid
    return _own(uid, admin, more, used) if more else ""


def _free(uid: str, want: str, secs: float, used: set, credit: list) -> str:
    """The first video that is long enough and free for every film, else a picture."""
    from . import free_media
    for kind in ("video", "picture"):
        try:
            l = free_media.search(uid, {"kind": kind, "search": want, "count": 12})["found"]
        except (studio.Problem, RuntimeError, ValueError):
            continue
        if kind == "video":
            l = [x for x in l if min(3.0, secs * 0.6) <= float(x.get("seconds") or 0) <= 90]
        l = [x for x in l if int((x.get("size") or "0x0").split("x")[0]) >= 640 and x["id"] not in used]
        for x in l[:3]:
            used.add(x["id"])
            for mid, _, c in free_media.get(uid, [x["id"]])["got"]:
                if mid not in used:
                    if c.get("must"):
                        credit.append(free_media.line(c))
                    return mid
    return ""


def card(uid: str, mood: str, w: int, h: int, n: int) -> str:
    """A quiet picture in the colors of the mood, for a scene that has no picture of its own."""
    import numpy as np
    from PIL import Image
    _, _, a, b = MOODS[mood]
    folder = studio.DERIVED / "boards"
    folder.mkdir(parents=True, exist_ok=True)
    out = folder / f"Backdrop {mood} {n % 4 + 1} {hashlib.sha1(f'{mood}{w}x{h}{n % 4}'.encode()).hexdigest()[:6]}.png"
    if not out.exists():
        rgb = [np.array([int(c[i:i + 2], 16) for i in (1, 3, 5)], float) for c in (a, b)]
        y, x = np.mgrid[0:h, 0:w]
        x, y = x / w, y / h
        cx, cy = ((0.2, 0.15), (0.85, 0.2), (0.15, 0.9), (0.8, 0.85))[n % 4]
        d = np.clip(np.hypot((x - cx) * w / max(w, h), (y - cy) * h / max(w, h)) / 0.95, 0, 1)
        k = (d * d * (3 - 2 * d))[..., None]
        im = rgb[0] * 0.62 * (1 - k) + rgb[1] * 0.8 * k + np.random.default_rng(n).normal(0, 1.6, (h, w, 1))  # a little grain, so that no steps show
        Image.fromarray(np.clip(im, 0, 255).astype("uint8")).save(out)
    return studio.by_ai(studio.add_media(out, uid), "backdrop")["id"]


def lines(text: str, a: float, b: float, most: int = 5, wide: int = 30) -> list[tuple[str, float, float]]:
    """Captions of a spoken text between two moments: each gets the time that its letters take."""
    out, run = [], []
    for s in _sentences(text):
        for w in s.split():
            if run and (len(run) >= most or len(" ".join([*run, w])) > wide):
                out.append(" ".join(run))
                run = []
            run.append(w)
        if run:
            out.append(" ".join(run))
            run = []
    size, at, got = sum(len(x) + 2 for x in out), a, []
    for x in out:
        d = (b - a) * (len(x) + 2) / size
        got.append((x, at, d))
        at += d
    return got


def _letters(t: str) -> str:
    return re.sub(r"[\W_]+", "", t.lower())


def spoken_at(head: str, say: str) -> tuple[float, float] | None:
    """Where in the spoken text the headline is said, as two parts of its length."""
    h, s = _letters(head), _letters(say)
    i = s.find(h) if len(h) > 3 else -1
    return (i / len(s), (i + len(h)) / len(s)) if i >= 0 else None


def build(board: dict, w: int, h: int, fps: float, uid: str, admin: bool, tell=lambda pct, step: None) -> dict:
    """Makes the voices, pictures and music of a board and lays them out. Gives the lists of a timeline and what is worth knowing about it.
    `tell` hears how far it is, and stops the work by raising Stopped."""
    from . import ai_edit, ai_tools, cloud_voices, studio_tools, voices
    b = clean(board)
    if not b["scenes"]:
        raise studio.Problem("This storyboard has no scenes yet.")
    if b["voice"] != "none" and not cloud_voices.split(b["voice"])[0] and b["voice"] not in studio_tools.VOICES or b["voice"] == "clone":
        raise studio.Problem("Unknown voice.")
    media, used, credit, notes = studio.media(), set(), [], []
    talk = {}
    say = [s for s in b["scenes"] if s["say"]] if b["voice"] != "none" else []
    if say and not cloud_voices.split(b["voice"])[0] and b["voice"] != "bn":
        tell(1, "Getting the voices ready")
        while says := voices.need(studio.ROOT / voices.DIR, 1):
            if not voices.state["downloading"]:
                raise studio.Problem(says)
            tell(1, f"Loading the voices once: {voices.state['done'] / 1e6:.0f} of {voices.SIZE / 1e6:.0f} MB")
    for n, s in enumerate(say):
        tell(2 + 38 * n / len(say), f"Speaking scene {b['scenes'].index(s) + 1}")
        talk[s["id"]] = studio_tools.speak(s["say"], b["voice"], "", 1, uid, admin)
    used |= {s["media"] for s in b["scenes"] if s.get("media")}
    pr = {"w": w, "h": h, "fps": fps, "clips": [], "texts": [], "audio": [], "overlays": [], "adjust": [], "tracks": {}}
    tall, at, plain, texts, sounds = h > w, 0.0, 0, [], []
    design = MOODS[b["mood"]][1]
    for n, s in enumerate(b["scenes"]):
        tell(40 + 45 * n / len(b["scenes"]), f"Choosing the picture of scene {n + 1}")
        v = talk.get(s["id"])
        need = max(s["secs"], v["duration"] + 0.6) if v else s["secs"]
        need = round(math.ceil(need * fps) / fps, 4)
        mid, want = s.get("media") or "", s["find"] or s["head"]
        if mid and (mid not in media or media[mid]["kind"] == "audio" or not studio.may_use(mid, uid, admin)):
            notes.append(f"Scene {n + 1}: its picture is not in Media any more.")
            mid = ""
        mid = mid or (_own(uid, admin, want, used, words(s["say"], 8)) if want else "")
        if not mid and b["pictures"] == "free" and want:
            tell(40 + 45 * n / len(b["scenes"]), f"Looking for a free picture for scene {n + 1}: {want}")
            mid = _free(uid, want, need, used, credit)
        bare = not mid
        if bare:
            plain += 1
            mid = card(uid, b["mood"], w, h, n)
        used.add(mid)
        m = studio.media()[mid]
        move = _TURN[n % 4] if s["move"] == "auto" else s["move"]
        o = {"op": "add_clip", "media": mid, "volume": 0, **({"motion": move} if move != "none" else {})}
        if m["kind"] == "image":
            ai_edit.step(pr, {**o, "duration": need})
        else:
            left, d = need, float(m["duration"])
            slow = max(0.6, min(1.0, d / need))  # a little slow motion before a shot is shown twice
            while left > 0.02:
                part = min(left, max(0.1, d - 0.02) / slow)
                if 0 < left - part < 0.4:
                    part = left - 0.4 if left > 0.8 else left / 2
                first = min(d - part * slow, max(0.0, (d - need * slow) / 2)) if d > need * slow else 0.0  # the middle of a long shot is the calmest
                ai_edit.step(pr, {**o, "in": round(max(0, first), 3), "out": round(max(0, first) + part * slow, 3), "speed": round(slow, 4)})
                left -= part
        said = spoken_at(s["head"], s["say"]) if v and s["head"] else None
        if s["head"]:  # it comes when it is said, and stays long enough to be read
            a = at + (0.25 + said[0] * v["duration"] if said else 0.2)
            a = max(at + 0.1, min(a, at + need - 1.8))
            texts.append({"op": "add_text", "text": s["head"], "start": round(a, 3), "duration": round(min(at + need - 0.2 - a, 4.0 if v and b["captions"] else need), 3), "x": 0.5,
                          "y": 0.5 if bare and not (v and b["captions"]) else 0.24 if tall else 0.3, "size": 124 if tall else 140, "design": design})
        if v:
            sounds.append({"op": "add_audio", "media": v["id"], "start": round(at + 0.25, 3), "volume": 1, "track": "Voice"})
            if b["captions"]:
                texts += [{"op": "add_text", "text": t, "start": round(a, 3), "duration": round(d, 3), "captions": True, "style": "clean", "x": 0.5, "y": 0.74 if tall else 0.84, "size": 62 if tall else 54}
                          for t, a, d in lines(s["say"], at + 0.25, at + 0.25 + v["duration"], 5 if tall else 8, 30 if tall else 46) if not (said and _letters(t) in _letters(s["head"]))]  # never the same words twice
        at = ai_edit._film(pr)
    for o in [*texts, *sounds]:
        ai_edit.step(pr, o)
    if b["music"]:
        tell(88, "Composing the music")
        song = ai_tools._music({"mood": b["mood"], "seconds": max(5, min(600, at))})["media"]
        ai_edit.step(pr, {"op": "add_audio", "media": song["id"], "start": 0, "out": round(min(at, song["seconds"]), 3), "volume": 0.5 if sounds else 0.8, "fade_in": 0.5, "fade_out": min(2, at / 4), "track": "Music", **({"duck": 12} if sounds else {})})
    tell(97, "Laying out the timeline")
    if plain:
        notes.append(f"{plain} of {len(b['scenes'])} scenes have a plain backdrop, because no picture with these words was found. Give them a file, or other words.")
    ids = {x["media"] for k in ("clips", "audio") for x in pr[k]}
    from .studio_prod import _pub
    return {**{k: pr[k] for k in ("clips", "texts", "audio", "overlays", "adjust", "tracks")}, "media": [_pub({"id": i, **studio.media()[i]}) for i in ids], "secs": round(at, 2), "notes": notes, "credits": sorted(set(credit))}


# ── the work for the page ────────────────────────────────────────────────────
_jobs: dict[str, dict] = {}  # a line of its own: looking for pictures uses the studio's download line


def info(uid: str) -> dict:
    """What the window offers: moods and voices."""
    from . import cloud_voices, music_gen
    from .studio_tools import VOICES
    return {"moods": [[k, music_gen.MOODS[k][0]] for k in MOODS], "voices": [["none", "No voice"], *[[k, v[0]] for k, v in VOICES.items() if k != "clone"]], "own": cloud_voices.voices(uid)}


def start(uid: str, admin: bool, body: dict) -> dict:
    if (j := _jobs.get(uid)) and j["status"] == "running":
        raise studio.Problem("A storyboard is still being built.")
    w, h, fps = int(studio._num(body.get("w"), 64, 8192, 1080)), int(studio._num(body.get("h"), 64, 8192, 1920)), studio._num(body.get("fps"), 1, 120, 30)
    j = _jobs[uid] = {"status": "running", "pct": 0, "step": "Starting", "stop": False}

    def tell(pct, step):
        if j["stop"]:
            raise Stopped
        j.update(pct=round(pct, 1), step=step)

    def go():
        try:
            r = build(body.get("board"), w, h, fps, uid, admin, tell)
            j.update(result=r, pct=100, status="done")
        except Stopped:
            j.update(status="stopped")
        except (studio.Problem, ValueError, RuntimeError, OSError) as e:
            j.update(status="error", error=str(e) or "The storyboard could not be built.")
        except Exception:
            import logging
            logging.getLogger("storyboard").exception("build")
            j.update(status="error", error="The storyboard could not be built. The log of the studio has the reason.")
        j["at"] = time.time()
    threading.Thread(target=go, daemon=True, name="storyboard").start()
    return state(uid)


def state(uid: str) -> dict:
    j = _jobs.get(uid) or {"status": "none"}
    out = {k: v for k, v in j.items() if k in ("status", "pct", "step", "error", "result")}
    if j["status"] in ("done", "error", "stopped"):
        _jobs.pop(uid, None)
    return {"job": out}


def stop(uid: str) -> dict:
    if j := _jobs.get(uid):
        j["stop"] = True
    return {"ok": True}

"""Original background music, composed and played on this PC (no samples, no downloads, no one else's music).

Each track is a small recipe: key, tempo, chord progression and a style (drums, bass, arpeggio, lead).
`render(spec, path)` turns a recipe into a WAV file with numpy; asset_packs.py converts it to M4A.
The same recipe always gives the same music (the melody uses a fixed seed).
"""
from __future__ import annotations

import wave
from pathlib import Path

import numpy as np

SR = 44100
MAJOR = [0, 2, 4, 5, 7, 9, 11]
MINOR = [0, 2, 3, 5, 7, 8, 10]


def _f(midi: float) -> float:
    return 440.0 * 2 ** ((midi - 69) / 12)


def _tone(kind: str, freq: float, n: int, rng: np.random.Generator) -> np.ndarray:
    t = np.arange(n) / SR
    ph = 2 * np.pi * freq * t
    if kind == "sine":
        return np.sin(ph)
    if kind == "saw":  # soft saw: a few harmonics
        return sum(np.sin(ph * k) / k for k in range(1, 7)) * 0.55
    if kind == "square":
        return sum(np.sin(ph * k) / k for k in (1, 3, 5, 7)) * 0.7
    if kind == "keys":  # electric-piano-like: sine with a fading bright partial
        return np.sin(ph) + 0.35 * np.sin(2 * ph) * np.exp(-t * 6) + 0.12 * np.sin(3 * ph) * np.exp(-t * 9)
    if kind == "pluck":
        return (np.sin(ph) + 0.5 * np.sin(2 * ph) * np.exp(-t * 10) + 0.25 * np.sin(3 * ph) * np.exp(-t * 16))
    if kind == "bell":
        return np.sin(ph) + 0.4 * np.sin(ph * 2.76) * np.exp(-t * 3) + 0.2 * np.sin(ph * 5.4) * np.exp(-t * 6)
    if kind == "pad":  # three slightly detuned soft saws
        return sum(np.sin(2 * np.pi * freq * d * t * k) / k for d in (0.997, 1.0, 1.004) for k in range(1, 5)) * 0.25
    return np.sin(ph)


def _env(n: int, a: float, decay: float, sustain: float, rel: float) -> np.ndarray:
    t = np.arange(n) / SR
    e = np.minimum(1, t / max(a, 1e-3))
    e = e * (sustain + (1 - sustain) * np.exp(-t * decay))
    r = min(n, int(rel * SR))
    if r > 0:
        e[-r:] *= np.linspace(1, 0, r)
    return e


def _add(buf: np.ndarray, at: float, sig: np.ndarray, gain: float = 1.0, pan: float = 0.0) -> None:
    i = int(at * SR)
    if i >= buf.shape[1]:
        return
    s = sig[: buf.shape[1] - i] * gain
    buf[0, i:i + len(s)] += s * (1 - max(0, pan))
    buf[1, i:i + len(s)] += s * (1 + min(0, pan))


def _note(buf, at, dur, midi, kind, gain, rng, a=0.005, decay=3.0, sustain=0.4, rel=0.08, pan=0.0):
    n = int((dur + rel) * SR)
    _add(buf, at, _tone(kind, _f(midi), n, rng) * _env(n, a, decay, sustain, rel), gain, pan)


def _kick(rng):
    t = np.arange(int(0.45 * SR)) / SR
    return np.sin(2 * np.pi * (48 * t + 90 / 28 * (1 - np.exp(-t * 28)))) * np.exp(-t * 7)


def _snare(rng):
    t = np.arange(int(0.3 * SR)) / SR
    return (rng.uniform(-1, 1, len(t)) * 0.7 * np.exp(-t * 16) + 0.5 * np.sin(2 * np.pi * 185 * t) * np.exp(-t * 22))


def _hat(rng, open_: bool = False):
    t = np.arange(int((0.25 if open_ else 0.06) * SR)) / SR
    x = np.diff(rng.uniform(-1, 1, len(t) + 1))  # brighter noise
    return x * 0.5 * np.exp(-t * (14 if open_ else 70))


def _clap(rng):
    t = np.arange(int(0.25 * SR)) / SR
    env = sum(np.exp(-np.maximum(0, t - d) * 60) * (t >= d) for d in (0, 0.011, 0.022))
    return rng.uniform(-1, 1, len(t)) * env * 0.5


def _reverb(x: np.ndarray, mix: float, rng) -> np.ndarray:
    if mix <= 0:
        return x
    ln = int(1.6 * SR)
    t = np.arange(ln) / SR
    out = np.empty_like(x)
    for c in range(2):
        ir = rng.uniform(-1, 1, ln) * np.exp(-t * 3.2)
        ir[: int(0.012 * SR)] = 0
        m = len(x[c]) + ln - 1
        size = 1 << (m - 1).bit_length()
        wet = np.fft.irfft(np.fft.rfft(x[c], size) * np.fft.rfft(ir, size), size)[: len(x[c])]
        wet /= np.max(np.abs(wet)) + 1e-9
        out[c] = x[c] + wet * mix * np.max(np.abs(x[c]))
    return out


DRUMS = {  # 16 steps per bar: K kick, S snare, C clap, h hat, o open hat
    "four": ["K...K...K...K...", "..h...h...h...ho"],
    "pop": ["K.h.S.h.K.hKS.h.", ""],
    "hiphop": ["K..h..K.S..h.K..", ""],
    "halftime": ["K.......S.......", "h.h.h.h.h.h.h.h."],
    "march": ["K.S.K.S.K.S.KSSS", ""],
    "drive": ["KhhhKhhhKhhhKhho", "....S.......S..."],
    "shuffle": ["K..h.hS..h.hK.hS", ""],
    "soft": ["K.......K.......", "....h.......h..."],
    "none": ["", ""],
}


def render(spec: dict, path: Path, seconds: float = 42.0) -> Path:
    """Write the track described by `spec` to `path` as 16-bit stereo WAV."""
    rng = np.random.default_rng(spec.get("seed", 1))
    bpm, root = spec["bpm"], spec["root"]
    scale = MINOR if spec.get("minor") else MAJOR
    beat = 60 / bpm
    bar = beat * 4
    bars = max(8, int(round(seconds / bar / 4)) * 4)
    total = bars * bar + 2.5
    buf = np.zeros((2, int(total * SR)))
    prog = spec["prog"]
    swing = spec.get("swing", 0.0)
    pat = DRUMS[spec.get("drums", "pop")]
    lead, arp, bass = spec.get("lead", "keys"), spec.get("arp", "up"), spec.get("bass", "root")

    def deg(d: int, octave: int = 0) -> int:
        return root + 12 * (octave + d // 7) + scale[d % 7]

    def step_t(b: int, s: int) -> float:
        return b * bar + s * beat / 4 + (swing * beat / 4 if s % 2 else 0)

    melody_pool = [rng.integers(0, 8, 4) for _ in range(4)]  # a few repeating motifs
    for b in range(bars):
        d0 = prog[b % len(prog)]
        chord = [deg(d0), deg(d0 + 2), deg(d0 + 4)] + ([deg(d0 + 6)] if spec.get("sevenths") else [])
        intro, outro = b < 2, b >= bars - 2
        brk = spec.get("break", True) and bars >= 16 and b in (bars // 2, bars // 2 + 1)
        t0 = b * bar
        # pad / chords
        for k, m in enumerate(chord):
            _note(buf, t0, bar, m, spec.get("pad", "pad"), 0.07, rng, a=0.25, decay=0.6, sustain=0.75, rel=0.4, pan=(k - 1) * 0.3)
        if intro:
            continue
        # bass
        if bass != "none" and not brk:
            r = chord[0] - 24
            if bass == "root":
                hits = [(0, 1.8), (2, 1.8)]
            elif bass == "octave":
                hits = [(i * 0.5, 0.4) for i in range(8)]
            elif bass == "walk":
                hits = [(i, 0.9) for i in range(4)]
            else:  # "bounce"
                hits = [(0, 0.6), (1.5, 0.4), (2, 0.6), (3.5, 0.4)]
            for i, (bt, ln) in enumerate(hits):
                m = r + (12 if bass == "octave" and i % 2 else 0) + (scale[[0, 2, 4, 2][i % 4]] if bass == "walk" else 0)
                _note(buf, t0 + bt * beat, ln * beat, m, "saw" if spec.get("bright_bass") else "sine", 0.24, rng, decay=4, sustain=0.5, rel=0.05)
        # arpeggio
        if arp != "off":
            seq = chord + [chord[0] + 12] if arp == "up" else (chord + chord[-2:0:-1] if arp == "updown" else chord[::-1] + [chord[0] - 12])
            rate = spec.get("arp_rate", 2)  # notes per beat
            for i in range(4 * rate):
                if brk and i % 2:
                    continue
                _note(buf, t0 + i * beat / rate + (swing * beat / rate if i % 2 else 0), beat / rate * 0.9, seq[i % len(seq)] + 12,
                      spec.get("arp_sound", "pluck"), 0.09, rng, decay=7, sustain=0.1, rel=0.05, pan=0.35 if i % 2 else -0.35)
        # lead melody (from the motifs, on the scale around the chord)
        if lead != "off" and not outro and b >= 4 and (b // 4) % 2 == 1:
            mot = melody_pool[(b // 2) % len(melody_pool)]
            rhythm = spec.get("rhythm", [0, 1, 2, 3])
            for i, bt in enumerate(rhythm):
                m = deg(d0 + int(mot[i % 4]), 1 + spec.get("lead_oct", 0))
                ln = (rhythm[i + 1] - bt) if i + 1 < len(rhythm) else 4 - bt
                _note(buf, t0 + bt * beat, max(0.2, ln * beat * 0.92), m, lead, 0.13, rng, a=0.01, decay=2.5, sustain=0.5, rel=0.12)
        # drums
        if not brk and not outro:
            for s in range(16):
                for row in pat:
                    c = row[s] if s < len(row) else "."
                    if c == "K":
                        _add(buf, step_t(b, s), _kick(rng), 0.55)
                    elif c == "S":
                        _add(buf, step_t(b, s), _snare(rng), 0.25)
                    elif c == "C":
                        _add(buf, step_t(b, s), _clap(rng), 0.3)
                    elif c in "ho":
                        _add(buf, step_t(b, s), _hat(rng, c == "o"), 0.12, pan=0.2)
            if spec.get("clap"):
                for bt in (1, 3):
                    _add(buf, t0 + bt * beat, _clap(rng), 0.22)
    buf = _reverb(buf, spec.get("reverb", 0.25), rng)
    fade = int(2.5 * SR)
    buf[:, -fade:] *= np.linspace(1, 0, fade) ** 2
    buf[:, : int(0.02 * SR)] *= np.linspace(0, 1, int(0.02 * SR))
    buf = np.tanh(buf / (np.max(np.abs(buf)) + 1e-9) * 1.3) * 0.89
    pcm = (buf.T * 32767).astype("<i2")
    with wave.open(str(path), "wb") as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(pcm.tobytes())
    return path


# The recipes: 10 moods x 3 tracks. Keys as MIDI note numbers (60 = middle C).
MOODS = {
    "vlog": ("Vlog", [
        ("Sunny Walk", dict(root=60, bpm=108, prog=[0, 4, 5, 3], drums="pop", bass="bounce", arp="up", lead="pluck", seed=11)),
        ("City Diary", dict(root=55, bpm=94, prog=[0, 5, 3, 4], drums="hiphop", bass="root", arp="updown", lead="keys", swing=0.18, seed=12)),
        ("Weekend Plans", dict(root=62, bpm=118, prog=[3, 4, 0, 5], drums="four", bass="octave", arp="up", lead="pluck", clap=True, seed=13)),
    ]),
    "happy": ("Happy", [
        ("Bright Side", dict(root=60, bpm=124, prog=[0, 3, 4, 3], drums="four", bass="octave", arp="up", lead="bell", clap=True, seed=21)),
        ("Good News", dict(root=65, bpm=112, prog=[0, 4, 5, 3], drums="pop", bass="bounce", arp="updown", lead="pluck", seed=22)),
        ("Little Wins", dict(root=57, bpm=100, prog=[3, 0, 4, 0], drums="shuffle", bass="walk", arp="up", lead="keys", swing=0.2, seed=23)),
    ]),
    "funny": ("Funny", [
        ("Silly Steps", dict(root=58, bpm=128, prog=[0, 3, 4, 0], drums="march", bass="walk", arp="off", lead="square", rhythm=[0, 0.5, 1.5, 2, 3], seed=31)),
        ("Oops", dict(root=60, bpm=112, prog=[0, 4, 0, 4], drums="shuffle", bass="bounce", arp="off", lead="square", rhythm=[0, 1.5, 2, 3.5], swing=0.3, seed=32)),
        ("Cartoon Chase", dict(root=62, bpm=158, prog=[0, 3, 4, 3], drums="march", bass="walk", arp="up", arp_sound="square", lead="pluck", seed=33)),
    ]),
    "calm": ("Calm", [
        ("Still Water", dict(root=60, bpm=70, prog=[0, 5, 3, 4], drums="none", bass="root", arp="up", arp_sound="bell", lead="off", reverb=0.45, seed=41)),
        ("Morning Tea", dict(root=65, bpm=76, prog=[0, 3, 5, 4], drums="soft", bass="root", arp="updown", arp_sound="keys", lead="keys", sevenths=True, reverb=0.35, seed=42)),
        ("Soft Rain", dict(root=57, bpm=66, minor=True, prog=[0, 5, 3, 6], drums="none", bass="root", arp="down", arp_sound="bell", lead="off", reverb=0.5, seed=43)),
    ]),
    "lofi": ("Lo-fi", [
        ("Late Study", dict(root=57, bpm=80, minor=True, prog=[0, 3, 6, 5], drums="hiphop", bass="root", arp="off", lead="keys", sevenths=True, swing=0.28, pad="keys", seed=51)),
        ("Rooftop Night", dict(root=62, bpm=76, prog=[1, 4, 0, 5], drums="hiphop", bass="root", arp="updown", arp_sound="keys", arp_rate=1, lead="keys", sevenths=True, swing=0.3, seed=52)),
        ("Slow Bus", dict(root=60, bpm=84, prog=[3, 2, 1, 4], drums="hiphop", bass="walk", arp="off", lead="bell", sevenths=True, swing=0.25, pad="keys", seed=53)),
    ]),
    "love": ("Love", [
        ("First Look", dict(root=64, bpm=72, prog=[0, 4, 5, 3], drums="soft", bass="root", arp="updown", arp_sound="keys", lead="keys", sevenths=True, reverb=0.4, seed=61)),
        ("Two Cups", dict(root=60, bpm=88, prog=[0, 5, 1, 4], drums="shuffle", bass="walk", arp="up", arp_sound="pluck", lead="bell", swing=0.2, seed=62)),
        ("Golden Hour", dict(root=67, bpm=78, prog=[3, 4, 2, 5], drums="soft", bass="root", arp="up", arp_sound="bell", lead="keys", sevenths=True, reverb=0.4, seed=63)),
    ]),
    "sad": ("Sad", [
        ("Letters", dict(root=57, bpm=66, minor=True, prog=[0, 5, 2, 6], drums="none", bass="root", arp="updown", arp_sound="keys", arp_rate=1, lead="keys", reverb=0.45, seed=71)),
        ("Empty Room", dict(root=62, bpm=70, minor=True, prog=[0, 3, 5, 4], drums="soft", bass="root", arp="down", arp_sound="bell", lead="keys", reverb=0.5, seed=72)),
        ("Grey Sky", dict(root=55, bpm=74, minor=True, prog=[5, 3, 0, 4], drums="none", bass="root", arp="up", arp_sound="keys", lead="sine", sevenths=True, reverb=0.45, seed=73)),
    ]),
    "epic": ("Epic", [
        ("Rise Up", dict(root=50, bpm=90, minor=True, prog=[0, 5, 2, 6], drums="halftime", bass="octave", arp="up", arp_sound="saw", lead="saw", lead_oct=-1, reverb=0.4, seed=81)),
        ("Last Stand", dict(root=52, bpm=96, minor=True, prog=[0, 6, 5, 6], drums="drive", bass="octave", arp="updown", arp_sound="saw", lead="saw", lead_oct=-1, reverb=0.35, seed=82)),
        ("Mountain", dict(root=48, bpm=84, prog=[0, 4, 5, 3], drums="halftime", bass="root", arp="up", arp_sound="bell", lead="saw", lead_oct=-1, reverb=0.45, seed=83)),
    ]),
    "action": ("Action", [
        ("Fast Lane", dict(root=52, bpm=140, minor=True, prog=[0, 0, 5, 6], drums="drive", bass="octave", bright_bass=True, arp="up", arp_sound="saw", arp_rate=4, lead="off", seed=91)),
        ("Chase", dict(root=50, bpm=150, minor=True, prog=[0, 5, 6, 4], drums="four", bass="octave", bright_bass=True, arp="updown", arp_sound="square", arp_rate=4, lead="saw", clap=True, seed=92)),
        ("Pulse", dict(root=55, bpm=128, minor=True, prog=[0, 3, 5, 4], drums="four", bass="octave", arp="up", arp_sound="pluck", arp_rate=4, lead="square", clap=True, seed=93)),
    ]),
    "mystery": ("Mystery", [
        ("Shadows", dict(root=50, bpm=84, minor=True, prog=[0, 1, 0, 6], drums="soft", bass="root", arp="down", arp_sound="bell", lead="sine", reverb=0.55, seed=101)),
        ("Secret Door", dict(root=53, bpm=92, minor=True, prog=[0, 5, 1, 4], drums="hiphop", bass="walk", arp="updown", arp_sound="bell", lead="off", swing=0.15, reverb=0.45, seed=102)),
        ("Night Clues", dict(root=57, bpm=76, minor=True, prog=[0, 3, 0, 4], drums="none", bass="root", arp="up", arp_sound="keys", arp_rate=1, lead="bell", sevenths=True, reverb=0.55, seed=103)),
    ]),
}


# ── more tracks per mood ─────────────────────────────────────────────────────
# Each mood has a style (tempo range, key, drums, sounds); new recipes are drawn from it with a fixed
# seed, so the list and the music are the same on every PC. The three hand-written tracks stay first.
PER_MOOD = 32
_STYLE = {  # bpm range, minor?, drums, bass, arp, sounds (arp / lead / pad), swing, reverb, progressions
    "vlog": ((92, 122), False, ["pop", "hiphop", "four", "shuffle"], ["bounce", "root", "octave"], ["up", "updown"], ["pluck", "keys", "bell"], (0, .2), (.2, .3)),
    "happy": ((104, 132), False, ["four", "pop", "shuffle"], ["octave", "bounce", "walk"], ["up", "updown"], ["bell", "pluck", "keys"], (0, .2), (.2, .3)),
    "funny": ((108, 160), False, ["march", "shuffle", "pop"], ["walk", "bounce"], ["off", "up"], ["square", "pluck"], (0, .3), (.15, .25)),
    "calm": ((62, 80), None, ["none", "soft"], ["root"], ["up", "updown", "down"], ["bell", "keys", "sine"], (0, .1), (.35, .5)),
    "lofi": ((72, 88), None, ["hiphop"], ["root", "walk"], ["off", "updown"], ["keys", "bell"], (.22, .32), (.25, .35)),
    "love": ((68, 92), False, ["soft", "shuffle"], ["root", "walk"], ["up", "updown"], ["keys", "bell", "pluck"], (0, .2), (.3, .42)),
    "sad": ((60, 76), True, ["none", "soft"], ["root"], ["updown", "down", "up"], ["keys", "bell", "sine"], (0, .05), (.4, .52)),
    "epic": ((80, 100), True, ["halftime", "drive"], ["octave", "root"], ["up", "updown"], ["saw", "bell"], (0, 0), (.35, .45)),
    "action": ((126, 156), True, ["drive", "four"], ["octave"], ["up", "updown"], ["saw", "square", "pluck"], (0, 0), (.15, .25)),
    "mystery": ((70, 94), True, ["soft", "hiphop", "none"], ["root", "walk"], ["down", "updown", "up"], ["bell", "keys", "sine"], (0, .15), (.45, .55)),
    "travel": ((96, 120), False, ["pop", "four", "shuffle"], ["bounce", "octave"], ["up", "updown"], ["pluck", "bell", "keys"], (0, .15), (.25, .35)),
    "fitness": ((124, 140), None, ["four", "drive"], ["octave"], ["up"], ["saw", "square", "pluck"], (0, 0), (.15, .22)),
    "dreamy": ((64, 84), False, ["none", "soft"], ["root"], ["updown", "up"], ["bell", "keys", "sine"], (0, .1), (.45, .55)),
    "kids": ((100, 128), False, ["march", "pop", "shuffle"], ["walk", "bounce"], ["up", "off"], ["bell", "square", "pluck"], (0, .25), (.2, .3)),
}
_PROGS_MAJ = [[0, 4, 5, 3], [0, 5, 3, 4], [3, 4, 0, 5], [0, 3, 4, 3], [0, 4, 0, 3], [5, 3, 0, 4], [0, 1, 3, 4], [3, 0, 4, 5], [0, 2, 3, 4], [1, 4, 0, 5]]
_PROGS_MIN = [[0, 5, 2, 6], [0, 3, 5, 4], [0, 6, 5, 6], [5, 3, 0, 4], [0, 3, 6, 5], [0, 5, 3, 6], [0, 1, 0, 6], [0, 4, 5, 3]]
_WORDS = {  # original two-word titles: first word x second word
    "vlog": (["Sunny", "Easy", "Open", "Little", "Lazy", "Bright", "Fresh", "Daily", "Coffee", "Street", "Window", "Simple"], ["Morning", "Route", "Diary", "Errand", "Stroll", "Moments", "Corner", "Notes", "Ride", "Market", "Day", "Plans"]),
    "happy": (["Bright", "Happy", "Bouncy", "Golden", "Lucky", "Sweet", "Big", "Jolly", "Sunny", "Fizzy", "Shiny", "Clap"], ["Days", "Feet", "Smile", "Party", "Break", "Hours", "Balloon", "Parade", "Hello", "Jump", "Spark", "Hands"]),
    "funny": (["Silly", "Wobbly", "Sneaky", "Goofy", "Clumsy", "Tiny", "Bumpy", "Wacky", "Sleepy", "Rubber", "Noodle", "Bouncy"], ["Steps", "Chase", "Mistake", "Penguin", "Hiccup", "Detour", "Socks", "Duck", "Waltz", "Ball", "Trip", "Plan"]),
    "calm": (["Still", "Quiet", "Slow", "Soft", "Open", "Gentle", "Clear", "Warm", "Pale", "Silver", "Low", "Deep"], ["Water", "Field", "Breath", "Clouds", "Morning", "Shore", "Light", "Garden", "Lake", "Hours", "Air", "Forest"]),
    "lofi": (["Late", "Rainy", "Slow", "Dusty", "Night", "Sleepy", "Old", "Quiet", "Faded", "Warm", "Blue", "Paper"], ["Study", "Tape", "Bus", "Window", "Notes", "Cafe", "Records", "Lamp", "Room", "Walk", "Pages", "Tea"]),
    "love": (["First", "Golden", "Sweet", "Two", "Soft", "Secret", "Little", "Warm", "Pink", "Slow", "Paper", "Summer"], ["Look", "Hour", "Letters", "Cups", "Promise", "Hearts", "Dance", "Glow", "Sky", "Kiss", "Rings", "Evening"]),
    "sad": (["Grey", "Empty", "Long", "Cold", "Broken", "Lost", "Distant", "Last", "Fading", "Lonely", "Old", "Silent"], ["Room", "Letters", "Rain", "Road", "Goodbye", "Photos", "Train", "Winter", "Echo", "Chair", "Shore", "Night"]),
    "epic": (["Rising", "Iron", "Last", "Burning", "Great", "Fallen", "Storm", "Ancient", "Brave", "Endless", "Northern", "Golden"], ["Kingdom", "Stand", "Mountain", "Banner", "Legend", "Empire", "Horizon", "Gate", "March", "Throne", "Skies", "Oath"]),
    "action": (["Fast", "Hard", "Red", "Full", "Night", "Zero", "Turbo", "Steel", "Rapid", "Final", "Hot", "Neon"], ["Lane", "Chase", "Pulse", "Throttle", "Runner", "Drift", "Escape", "Line", "Impact", "Round", "Pursuit", "Engine"]),
    "mystery": (["Secret", "Hidden", "Dark", "Silent", "Strange", "Midnight", "Foggy", "Locked", "Shadow", "Velvet", "Cold", "Hollow"], ["Door", "Clues", "Hallway", "Signal", "Mirror", "Files", "Garden", "Key", "Steps", "Library", "Case", "Attic"]),
    "travel": (["Open", "Long", "Coast", "Island", "Mountain", "Desert", "Window", "Wide", "Ocean", "Train", "Sunset", "Far"], ["Road", "Journey", "Highway", "Breeze", "Passport", "Station", "Views", "Map", "Trail", "Horizon", "Harbour", "Route"]),
    "fitness": (["Power", "Heavy", "Fast", "Strong", "High", "Iron", "Full", "Burn", "Hard", "Peak", "Rush", "Max"], ["Reps", "Sprint", "Circuit", "Lift", "Cardio", "Mode", "Set", "Drive", "Workout", "Energy", "Track", "Push"]),
    "dreamy": (["Floating", "Soft", "Starry", "Cloud", "Velvet", "Hazy", "Pastel", "Moon", "Glass", "Sleepy", "Silver", "Endless"], ["Dreams", "Sky", "Lights", "Waves", "Garden", "Drift", "Haze", "Sea", "Petals", "Night", "Wings", "Mist"]),
    "kids": (["Happy", "Little", "Toy", "Silly", "Rainbow", "Puppy", "Candy", "Bubble", "Tiny", "Sunny", "Jelly", "Crayon"], ["Train", "Parade", "Garden", "Robot", "Party", "Picnic", "Steps", "Song", "Clouds", "Zoo", "Bear", "Bounce"]),
}
MOODS.update({
    "travel": ("Travel", []), "fitness": ("Fitness", []), "dreamy": ("Dreamy", []), "kids": ("Kids", []),
})


def _grow() -> None:
    import random
    for key, (label, tracks) in MOODS.items():
        (bpm0, bpm1), minor, drums, bass, arps, sounds, (sw0, sw1), (rv0, rv1) = _STYLE[key]
        first, second = _WORDS[key]
        rnd = random.Random(f"fulato-{key}")
        names = {n for n, _ in tracks}
        pairs = [f"{a} {b}" for a in first for b in second]
        rnd.shuffle(pairs)
        i = 0
        while len(tracks) < PER_MOOD:
            name = pairs[i]
            i += 1
            if name in names:
                continue
            mn = rnd.random() < 0.5 if minor is None else minor
            arp = rnd.choice(arps)
            spec = dict(root=rnd.randint(50 if mn else 55, 64 if mn else 67), bpm=rnd.randint(bpm0, bpm1), minor=mn,
                        prog=rnd.choice(_PROGS_MIN if mn else _PROGS_MAJ), drums=rnd.choice(drums), bass=rnd.choice(bass), arp=arp,
                        arp_sound=rnd.choice(sounds), lead=rnd.choice(sounds + (["off"] if key in ("calm", "dreamy", "sad") else [])),
                        swing=round(rnd.uniform(sw0, sw1), 2), reverb=round(rnd.uniform(rv0, rv1), 2), sevenths=rnd.random() < 0.4,
                        clap=key in ("happy", "fitness", "action") and rnd.random() < 0.5, seed=1000 + len(names) * 7 + rnd.randint(0, 999))
            if key in ("action", "fitness"):
                spec.update(arp_rate=4, bright_bass=rnd.random() < 0.6)
            if key in ("epic", "action"):
                spec["lead_oct"] = -1
            if key in ("lofi",):
                spec["pad"] = "keys"
            tracks.append((name, spec))
            names.add(name)


_grow()

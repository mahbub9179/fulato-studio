"""Automatic video edit: transcribe on the GPU, cut silences and fillers, then style it and render with NVENC.

    python autoedit.py INPUT.mp4 [--style clean|vlog|2d|cinematic|reel|podcast] [--opts '{"zoom": true}']
                                 [--lang auto|bn|en] [--out OUT.mp4] [--reuse]

Styles (each one is only a starting point; --opts changes any part):
  clean      silences cut, word captions
  vlog       tight jump cuts, punch-in zooms, warm colour, pop captions, soft music under the voice
  2d         flat cartoon / 2D comic look with outlines, vivid colour, pop captions, music
  cinematic  calm pacing, teal-orange grade, black bars, music, no captions
  reel       9:16 vertical, very tight cuts, zooms, big captions, music
  podcast    natural pauses kept, clean captions

Options (--opts JSON): gap, captions, caption_style (classic|pop), caption_size (0.6-1.8), caption_pos (bottom|middle),
  zoom, grade (none|warm|vivid|cool|cinematic|bw), cartoon, aspect (original|9:16|16:9|1:1), letterbox,
  music (true|false|"C:\\path\\song.mp3"), music_volume (0-1), title, speed (0.8-1.5), cut (true|false),
  quality (1080p default | 4k | 720p).

Writes OUT.mp4 (default Videos\\Edited\\<name>-<style>.mp4; the original is never touched) and OUT.json with the
transcript, cuts and options. --reuse takes the transcript from OUT.json, so a change re-renders in seconds.
"""
from __future__ import annotations

import argparse
import json
import os
import random
import re
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0)
BN_DIGITS = str.maketrans("0123456789", "\u09e6\u09e7\u09e8\u09e9\u09ea\u09eb\u09ec\u09ed\u09ee\u09ef")
FILLERS = {"\u0989\u09ae", "\u0989\u09ae\u09ae", "\u0986", "\u0986\u09b9", "\u098f", "um", "uh", "umm", "uhh", "er", "ah", "hmm"}
STYLES = {
    "clean": {"gap": 0.6, "captions": True, "caption_style": "classic", "zoom": False, "grade": "none", "music": False},
    "vlog": {"gap": 0.35, "captions": True, "caption_style": "pop", "zoom": True, "grade": "warm", "music": True,
             "music_volume": 0.14},
    "2d": {"gap": 0.45, "captions": True, "caption_style": "pop", "zoom": True, "grade": "vivid", "cartoon": True,
           "music": True, "music_volume": 0.14},
    "cinematic": {"gap": 0.8, "captions": False, "zoom": False, "grade": "cinematic", "letterbox": True, "music": True,
                  "music_volume": 0.12},
    "reel": {"gap": 0.3, "captions": True, "caption_style": "pop", "caption_size": 1.2, "caption_pos": "middle",
             "zoom": True, "grade": "vivid", "aspect": "9:16", "music": True, "music_volume": 0.12},
    "podcast": {"gap": 0.9, "captions": True, "caption_style": "classic", "zoom": False, "grade": "none", "music": False},
}
DEFAULTS = {"gap": 0.6, "captions": True, "caption_style": "classic", "caption_size": 1.0, "caption_pos": "bottom",
            "zoom": False, "grade": "none", "cartoon": False, "aspect": "original", "letterbox": False, "music": False,
            "music_volume": 0.14, "title": "", "speed": 1.0, "cut": True, "quality": "1080p"}
GRADES = {
    "none": "",
    "warm": "eq=contrast=1.05:saturation=1.18:gamma=1.02,colorbalance=rs=0.05:gs=0.01:bs=-0.05:rh=0.03:bh=-0.03",
    "vivid": "eq=contrast=1.08:saturation=1.38",
    "cool": "eq=contrast=1.04:saturation=1.08,colorbalance=rs=-0.04:bs=0.06",
    "cinematic": "eq=contrast=1.1:saturation=0.92,colorbalance=rs=-0.05:gs=0.0:bs=0.06:rh=0.06:gh=0.01:bh=-0.05",
    "bw": "hue=s=0,eq=contrast=1.18",
}


def sh(cmd: list[str], **kw) -> subprocess.CompletedProcess:
    return subprocess.run(cmd, capture_output=True, text=True, errors="replace", **kw)


def say(step: str) -> None:
    print(step, flush=True)


def probe(path: Path) -> dict:
    out = sh(["ffprobe", "-v", "error", "-show_entries", "format=duration:stream=width,height,codec_type",
              "-of", "json", str(path)]).stdout
    d = json.loads(out or "{}")
    v = next((s for s in d.get("streams", []) if s.get("codec_type") == "video"), {})
    a = any(s.get("codec_type") == "audio" for s in d.get("streams", []))
    return {"duration": float(d.get("format", {}).get("duration", 0)), "w": v.get("width", 1080),
            "h": v.get("height", 1920), "audio": a}


def _cuda_folders() -> list[Path]:
    """Where the CUDA libraries of this computer can be: PyTorch's own, NVIDIA's Python packages, or the CUDA toolkit."""
    out = []
    for base in dict.fromkeys(Path(p) for p in sys.path if p.endswith("site-packages") or p.endswith("dist-packages")):
        out += [base / "torch" / "lib", *(base / "nvidia" / k / d for k in ("cublas", "cudnn", "cuda_runtime", "cuda_nvrtc") for d in ("bin", "lib"))]
    out += [Path(v) / "bin" for k, v in os.environ.items() if k.startswith("CUDA_PATH")]
    out += [Path(d) for d in os.environ.get("LD_LIBRARY_PATH", "").split(os.pathsep) if d]
    return [d for d in out if d.is_dir()]


def graphics_card() -> bool:
    """True when CTranslate2 can listen on the graphics card. It is asked itself, and only the libraries it needs are opened:
    PyTorch does not have to be there, and is not started."""
    if os.environ.get("FULATO_STT_DEVICE") == "cpu":
        return False
    import ctypes
    folders = _cuda_folders()
    if os.name == "nt":
        for d in folders:  # must stay open for as long as the model lives, so the handles are kept
            _dll_folders.append(os.add_dll_directory(str(d)))
            os.environ["PATH"] = f"{d}{os.pathsep}{os.environ.get('PATH', '')}"
    try:
        import ctranslate2
        if not ctranslate2.get_cuda_device_count():
            return False
    except Exception:  # no driver, or a build without CUDA
        return False
    for win, linux in (("cublas64_12.dll", "libcublas.so.12"), ("cudnn64_9.dll", "libcudnn.so.9")):
        name = win if os.name == "nt" else linux
        for at in [str(d / name) for d in folders if (d / name).is_file()] + [name]:
            try:
                ctypes.CDLL(at) if os.name == "nt" else ctypes.CDLL(at, mode=ctypes.RTLD_GLOBAL)
                break
            except OSError:
                continue
        else:
            return False
    return True


_dll_folders: list = []
RATE = 16000  # what Whisper hears
QUIET = 0.0012  # about -58 dB: below this there is nothing to hear
# What Whisper writes when it hears music or wind: lines from the videos it learned from. Dropped only when they are all there is.
VOICE = {"threshold": 0.3, "min_silence_duration_ms": 700, "speech_pad_ms": 400}  # what counts as somebody speaking
PHANTOMS = re.compile(r"(thank(s| you)( so much| very much)?( for (watching|listening))?|please (like|subscribe).*|(like and )?subscribe.*|subtitles? by.*|you|bye( bye)?)[.!। ]*", re.I)


def listen_to(path: Path, clean: bool = True):
    """The sound as Whisper wants it. `clean` takes off rumble and evens out steady noise such as traffic, wind and fans, lightly:
    strong noise reduction hurts the words more than the noise does."""
    import numpy as np
    r = subprocess.run(["ffmpeg", "-v", "error", "-i", str(path), "-vn", "-ac", "1", "-ar", str(RATE), *(["-af", "highpass=f=90,afftdn=nr=8:nf=-35:tn=1,dynaudnorm=f=250:g=15:m=8:p=0.7"] if clean else []), "-f", "f32le", "-"],
                       capture_output=True, creationflags=NO_WINDOW)
    x = np.frombuffer(r.stdout[: len(r.stdout) // 4 * 4], np.float32)
    if r.returncode and not len(x):
        raise RuntimeError("The sound of this file could not be read.")
    return x


def heard(segments: list, guard: bool) -> list[dict]:
    """The words of the segments that hold real speech. `guard` is for the second try, which listens to everything:
    there a model that hears no voice starts to invent sentences, or repeats itself."""
    good = []
    for s in segments:
        words = [w for w in s.words or [] if w.word.strip()]
        if not words:
            continue
        sure = sum(w.probability for w in words) / len(words)
        if s.no_speech_prob > 0.85 and sure < 0.6 or s.compression_ratio > 2.6:
            continue
        if guard and (s.no_speech_prob > 0.5 and sure < 0.7 or sure < 0.42 or s.avg_logprob < -1.1):
            continue
        good.append((s.text.strip(), words))
    if good and all(PHANTOMS.fullmatch(t) for t, _ in good):
        return [] if guard or len(good) == 1 and sum(w.probability for w in good[0][1]) / len(good[0][1]) < 0.8 else _flat(good)
    if guard and len(good) > 2 and len({t.lower() for t, _ in good}) == 1:
        return []
    return _flat(good)


BROKEN = "\ufffd"  # half a letter: what is left when the model stops in the middle of one
FULL = 224  # Whisper writes at most this many tokens for one piece of sound. That is enough for 30 seconds of English, but Bengali, Hindi and
#             others need up to three for one letter: their text ended after some seven seconds, in the middle of a word.


def _flat(good: list) -> list[dict]:
    out = [{"w": w.word.replace(BROKEN, "").strip(), "s": float(w.start), "e": float(w.end)} for _, words in good for w in words]
    return [w for w in out if w["w"]]


def pieces(sound, most: float = 13.0) -> list[float]:
    """Where somebody speaks, in pieces of at most `most` seconds: [start, end, start, end, ...]. A piece ends at a pause, and long speech is
    cut where it is quietest."""
    import numpy as np
    from faster_whisper.vad import VadOptions, get_speech_timestamps
    step = RATE // 100
    lvl = (sound[: len(sound) // step * step].reshape(-1, step).astype(np.float64) ** 2).mean(1)
    lvl = np.convolve(lvl, np.ones(12) / 12, "same") if len(lvl) > 12 else lvl
    out: list[list[float]] = []
    for t in get_speech_timestamps(sound, VadOptions(**VOICE)):
        a, b = t["start"] / RATE, t["end"] / RATE
        while b - a > most:
            i, j = int((a + most / 2) * 100), int((a + most) * 100)
            cut = (i + int(np.argmin(lvl[i:j]))) / 100
            out.append([a, cut])
            a = cut
        if out and b - out[-1][0] <= most and a - out[-1][1] < 0.5:
            out[-1][1] = b
        else:
            out.append([a, b])
    return [round(x, 2) for p in out for x in p]


def on_time(words: list[dict], sound) -> list[dict]:
    """Whisper is up to half a second wrong about the first word after a pause, mostly too early. Its start is moved to where the voice
    really begins, but only when the voice stands out from what is heard in the pauses; in loud noise the time stays as it was."""
    import numpy as np
    step = RATE // 50
    lvl = np.sqrt(np.maximum((sound[: len(sound) // step * step].reshape(-1, step).astype(np.float64) ** 2).mean(1), 1e-12))
    if len(lvl) < 25 or not words:
        return words
    floor, out, end = float(np.percentile(lvl, 10)), [], 0.0
    for w in words:
        w = dict(w)
        first = w["s"] - end > 0.3 or not out
        i, stop = int(w["s"] * 50), min(max(int(w["s"] * 50) + 5, int(w["e"] * 50)), len(lvl) - 1)
        voice = float(np.sort(lvl[i:stop])[-3:].min()) if i + 3 < stop else 0
        need = max(floor * 3, voice * 0.12)
        loud = [k for k in range(i, stop) if lvl[k] > need and lvl[k + 1] > need] if voice > need else []
        if loud:
            if loud[-1] / 50 < w["e"] - 0.25:  # the word was stretched over the pause after it
                w["e"] = round(max(loud[-1] / 50 + 0.08, w["s"] + 0.08), 3)
            if loud[0] > i + (2 if first else 10):  # still quiet where the word is said to begin
                w["s"] = round(min(loud[0] / 50, w["e"] - 0.04), 3)
            elif first:
                low, j, quiet = max(int(end * 50) + 2, i - 25, 0), i, i
                while j > low and quiet - j < 6:  # a closed sound such as p or t may be silent for a tenth of a second
                    j -= 1
                    if lvl[j] > need:
                        quiet = j
                if quiet > low + 1 or low == 0:
                    w["s"] = round(min(w["s"], quiet / 50), 3)
        out.append(w)
        end = w["e"]
    return out


def model_here(name: str) -> str:
    """The folder of a speech model that was loaded before, so that nobody is asked for it again. The first time: its name, and it is loaded."""
    from faster_whisper import download_model
    try:
        return download_model(name, local_files_only=True)
    except Exception:
        return name


def transcribe(path: Path, lang: str):
    """Returns (words for timing/cuts from large-v3, words for caption text, language)."""
    import numpy as np
    gpu = graphics_card()
    from faster_whisper import WhisperModel
    how = os.environ.get("FULATO_STT", "")  # the Video Studio's choice: fast or exact
    raw = listen_to(path, False)
    if not len(raw) or float(np.sqrt(np.percentile(raw[: len(raw) // 400 * 400].reshape(-1, 400).astype(np.float64).var(1), 99.5) if len(raw) >= 400 else 0)) < QUIET:
        return [], [], "" if lang == "auto" else lang
    sound = listen_to(path)
    models = {}

    def run(model_path: str, language, apart: bool = False):
        """`apart`: sentence by sentence. The Bengali model leaves out whole sentences when it gets several at once."""
        nonlocal gpu
        if model_path not in models:
            try:
                models[model_path] = WhisperModel(model_path, device="cuda", compute_type="int8_float16") if gpu else WhisperModel(model_path, device="cpu", compute_type="int8")
            except RuntimeError:  # the card is there but too old or too full
                if not gpu:
                    raise
                gpu = False
                models[model_path] = WhisperModel(model_path, device="cpu", compute_type="int8")
        model = models[model_path]
        ask = dict(language=language, word_timestamps=True, beam_size={"fast": 1, "exact": 10}.get(how, 5), condition_on_previous_text=False)
        parts, segs, got = pieces(sound) if apart else [], [], []
        if not parts:
            segs, info = model.transcribe(sound, vad_filter=True, vad_parameters=VOICE, **ask)
            segs = list(segs)
            got = heard(segs, False)
            if any(len(s.tokens) >= FULL for s in segs):  # it had more to write than it can: once more, in shorter pieces
                parts = pieces(sound)
        if parts:
            before, model.max_length = model.max_length, 880  # all the room there is: CTranslate2 gives half of this number
            try:
                again, said = model.transcribe(sound, vad_filter=False, clip_timestamps=parts, **{**ask, "language": language or info.language})
                again = heard(list(again), False)
            finally:
                model.max_length = before
            if not segs:
                info = said
            if sum(len(w["w"]) for w in again) >= 0.8 * sum(len(w["w"]) for w in got):  # not when it understood much less that way
                got = again
        if not got:  # a voice in the street, behind music or far away: listen to everything once more
            segs, info = model.transcribe(sound, vad_filter=False, hallucination_silence_threshold=2, **ask)
            got = heard(list(segs), True)
        return on_time(got, raw), info

    local = ROOT / "models" / "stt" / "faster-whisper-large-v3"
    bengali = ROOT / "models" / "stt" / "whisper-turbo-bn-ct2"  # Bengali fine-tune: far better spelling
    small = ROOT / "models" / "stt" / "faster-whisper-small"
    # large-v3 needs a graphics card: on the processor alone the small model listens (many times faster), unless "exact" is asked
    first = local if gpu or how == "exact" else small
    timing, info = run(str(first) if first.exists() else model_here(first.name.removeprefix("faster-whisper-")), None if lang == "auto" else lang)
    if timing and info.language == "bn" and bengali.exists():
        text_words, _ = run(str(bengali), "bn", True)
        return timing, text_words or timing, "bn"
    return timing, timing, info.language


def keep_ranges(words: list[dict], dur: float, gap: float, pad: float = 0.12) -> list[tuple[float, float]]:
    spoken = [w for w in words if re.sub(r"[^\w]", "", w["w"].lower()) not in FILLERS]
    if not spoken:
        return [(0.0, dur)]
    ranges: list[list[float]] = []
    for w in spoken:
        s, e = max(0.0, w["s"] - pad), min(dur, w["e"] + pad)
        if ranges and s - ranges[-1][1] <= gap:
            ranges[-1][1] = max(ranges[-1][1], e)
        else:
            ranges.append([s, e])
    return [(round(a, 3), round(b, 3)) for a, b in ranges if b - a > 0.25]


def remap(t: float, ranges: list[tuple[float, float]], speed: float = 1.0) -> float | None:
    acc = 0.0
    for a, b in ranges:
        if a <= t <= b:
            return (acc + (t - a)) / speed
        acc += b - a
    return None


def ass_time(t: float) -> str:
    h, r = divmod(max(t, 0), 3600)
    m, s = divmod(r, 60)
    return f"{int(h)}:{int(m):02d}:{s:05.2f}"


def work_size(info: dict, quality: str) -> tuple[int, int]:
    """Frame size the filters work at: the source, capped at 1080p unless "4k" is asked (4x faster to edit)."""
    w, h = info["w"], info["h"]
    cap = {"4k": 3840, "720p": 1280}.get(str(quality).lower(), 1920)
    if max(w, h) > cap:
        k = cap / max(w, h)
        w, h = int(w * k), int(h * k)
    return w - w % 2, h - h % 2


def out_size(info: dict, aspect: str, quality: str = "1080p") -> tuple[int, int]:
    w, h = work_size(info, quality)
    if aspect == "9:16":
        return 1080, 1920
    if aspect == "16:9":
        return (1920, 1080) if max(w, h) >= 1500 else (1280, 720)
    if aspect == "1:1":
        return 1080, 1080
    return w - w % 2, h - h % 2


def subtitles(words, ranges, lang: str, w: int, h: int, o: dict, path: Path) -> bool:
    """Word captions (karaoke highlight) and an optional animated title, as one ASS file."""
    pop = o["caption_style"] == "pop"
    size = int(min(w, h) * (0.085 if pop else 0.072) * max(0.6, min(1.8, float(o["caption_size"]))))
    font = "Nirmala UI" if lang == "bn" or re.search(r"[\u0980-\u09ff]", o["title"]) else "Segoe UI Black" if pop \
        else "Segoe UI Semibold"
    margin = int(h * 0.42) if o["caption_pos"] == "middle" else int(h * (0.2 if o["letterbox"] else 0.16))
    outline = max(3, size // (9 if pop else 12))
    head = (f"[Script Info]\nScriptType: v4.00+\nPlayResX: {w}\nPlayResY: {h}\nWrapStyle: 0\n\n[V4+ Styles]\n"
            "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, "
            "Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, "
            "MarginR, MarginV, Encoding\n"
            f"Style: Cap,{font},{size},&H00FFFFFF,&H0000E5FF,&H00101010,&H78000000,1,0,0,0,100,100,0,0,1,"
            f"{outline},{3 if pop else 2},2,60,60,{margin},1\n"
            f"Style: Title,{font},{int(min(w, h) * 0.11)},&H00FFFFFF,&H00FFFFFF,&H00202020,&H90000000,1,0,0,0,100,100,"
            f"2,0,1,{max(4, size // 8)},4,5,80,80,0,1\n\n[Events]\n"
            "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n")
    lines, chunk, sp = [], [], float(o["speed"])
    if o["title"]:
        t = o["title"].translate(BN_DIGITS) if lang == "bn" else o["title"]
        lines.append(f"Dialogue: 1,0:00:00.10,0:00:02.80,Title,,0,0,0,,{{\\fad(250,350)\\fscx70\\fscy70"
                     f"\\t(0,350,\\fscx100\\fscy100)}}{t}")

    def flush():
        if not chunk:
            return
        s, e = remap(chunk[0]["s"], ranges, sp), remap(chunk[-1]["e"], ranges, sp)
        if s is not None and e is not None and e > s:
            k = "".join(f"{{\\k{max(1, int((c['e'] - c['s']) * 100 / sp))}}}{c['w']} " for c in chunk).strip()
            if lang == "bn":
                k = k.translate(BN_DIGITS)
            anim = "\\fscx85\\fscy85\\t(0,120,\\fscx100\\fscy100)" if pop else ""
            lines.append(f"Dialogue: 0,{ass_time(s)},{ass_time(e + 0.05)},Cap,,0,0,0,,{{\\fad(60,40){anim}}}{k}")
        chunk.clear()

    if o["captions"]:
        per = 3 if pop else 4
        for wd in words:
            if remap(wd["s"], ranges) is None:
                continue
            chunk.append(wd)
            if len(chunk) >= per or (chunk[-1]["e"] - chunk[0]["s"]) > 1.8 or wd["w"].endswith((".", "?", "!", "।")):
                flush()
        flush()
    if not lines:
        return False
    path.write_text(head + "\n".join(lines) + "\n", encoding="utf-8-sig")
    return True


def pick_music(o: dict, seed: str) -> str:
    m = o["music"]
    if isinstance(m, str) and m not in ("true", "auto") and Path(m).is_file():
        return m
    dirs = [Path.home() / "Music" / "Fulato Studio", Path.home() / "Desktop" / "NCS MUSIC"]
    files = [p for d in dirs if d.is_dir() for p in d.iterdir()
             if p.suffix.lower() in (".mp3", ".m4a", ".wav", ".aac", ".ogg", ".mp4")
             and (d.name == "Fulato Studio" or "ncs" in p.name.lower())]  # only music that is free to use
    if files:
        return str(random.Random(seed).choice(sorted(files)))
    return make_bed(seed)


def make_bed(seed: str) -> str:
    """No music file: make a soft, royalty-free background bed (warm chords + a light pulse)."""
    import numpy as np
    out = Path.home() / "Videos" / "Edited" / ".music" / f"bed-{abs(hash(seed)) % 997}.wav"
    if out.exists():
        return str(out)
    out.parent.mkdir(parents=True, exist_ok=True)
    sr, bpm = 44100, 92
    beat = 60 / bpm
    prog = [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]]  # Am F C G
    rng = random.Random(seed)
    rng.shuffle(prog)
    bar = int(sr * beat * 4)
    t = np.arange(bar) / sr
    env = np.minimum(1, t / 0.4) * np.exp(-t / 5)
    music = []
    for chord in prog * 4:
        x = sum(np.sin(2 * np.pi * 440 * 2 ** ((n - 69) / 12) * t) + 0.3 * np.sin(4 * np.pi * 440 * 2 ** ((n - 69) / 12) * t)
                for n in chord) * env * 0.12
        bass = np.sin(2 * np.pi * 440 * 2 ** ((chord[0] - 81) / 12) * t) * 0.18 * env
        pulse = np.zeros(bar)
        for b in range(4):
            i = int(b * beat * sr)
            k = np.arange(min(int(0.12 * sr), bar - i)) / sr
            pulse[i:i + len(k)] += np.sin(2 * np.pi * (90 - 300 * k) * k) * np.exp(-k * 30) * 0.35
        music.append(x + bass + pulse)
    y = np.concatenate(music)
    y = y / (np.max(np.abs(y)) + 1e-6) * 0.6
    import soundfile as sf
    sf.write(out, np.stack([y, y], axis=1).astype(np.float32), sr)
    return str(out)


def build_graph(ranges, info, o, W, H, subs: bool, music: bool) -> str:
    parts, labels = [], ""
    zw, zh = work_size(info, o["quality"])
    for i, (a, b) in enumerate(ranges):
        z = f",crop=iw/1.12:ih/1.12,scale={zw}:{zh}" if o["zoom"] and i % 2 == 1 else ""  # punch-in on every other cut
        parts.append(f"[0:v]trim={a}:{b},setpts=PTS-STARTPTS,scale={zw}:{zh}{z},setsar=1[v{i}];[0:a]atrim={a}:{b},"
                     f"asetpts=PTS-STARTPTS,afade=t=in:d=0.02,afade=t=out:st={max(0, b - a - 0.03):.3f}:d=0.03[a{i}]")
        labels += f"[v{i}][a{i}]"
    g = ";".join(parts) + f";{labels}concat=n={len(ranges)}:v=1:a=1[cv0][ca0]"
    sp = float(o["speed"])
    g += f";[cv0]setpts=PTS/{sp}[cv1];[ca0]atempo={sp}[ca]" if abs(sp - 1) > 0.01 else ";[cv0]null[cv1];[ca0]anull[ca]"
    chain = []
    if GRADES.get(o["grade"]):
        chain.append(GRADES[o["grade"]])
    if o["aspect"] != "original":
        chain.append(f"crop='min(iw,ih*{W}/{H})':'min(ih,iw*{H}/{W})',scale={W}:{H}")
    else:
        chain.append(f"scale={W}:{H}")
    g += f";[cv1]{','.join(chain)}[cv2]"
    if o["cartoon"]:  # flat colours + ink outlines = a 2D comic look
        g += (";[cv2]split[c1][c2];[c1]hqdn3d=8:8:10:10,format=rgb24,"
              "lutrgb=r='floor(val/36)*36+18':g='floor(val/36)*36+18':b='floor(val/36)*36+18',eq=saturation=1.25,"
              "format=gbrp[flat];[c2]format=gray,edgedetect=low=0.06:high=0.2,negate,format=gbrp[ink];"
              "[flat][ink]blend=all_mode=multiply,format=yuv420p[cv3]")  # blend in RGB: in YUV it turns green
    else:
        g += ";[cv2]null[cv3]"
    box = ",drawbox=x=0:y=0:w=iw:h=ih*0.11:color=black:t=fill,drawbox=x=0:y=ih*0.89:w=iw:h=ih*0.11:color=black:t=fill" \
        if o["letterbox"] else ""
    g += f";[cv3]null{box}[cv4]"
    g += ";[cv4]subtitles=caps.ass[ov]" if subs else ";[cv4]null[ov]"
    if music:
        vol = max(0.0, min(1.0, float(o["music_volume"])))
        g += (f";[1:a]volume={vol},aformat=channel_layouts=stereo[m0];[ca]asplit[s1][s2];"
              "[m0][s1]sidechaincompress=threshold=0.02:ratio=10:attack=15:release=450[duck];"
              "[s2][duck]amix=inputs=2:duration=first:normalize=0,afade=t=out:st=0:d=0[mix];"
              "[mix]loudnorm=I=-14:TP=-1.5:LRA=11[oa]")
    else:
        g += ";[ca]loudnorm=I=-14:TP=-1.5:LRA=11[oa]"
    return g


def render(src: Path, graph: str, out: Path, music: str | None, gpu: bool) -> None:
    enc = (["-c:v", "h264_nvenc", "-preset", "p5", "-cq", "20", "-b:v", "0"] if gpu
           else ["-c:v", "libx264", "-preset", "medium", "-crf", "20"])
    gf = out.parent / "graph.txt"
    gf.write_text(graph, encoding="utf-8")
    extra = ["-stream_loop", "-1", "-i", music] if music else []

    def run(opt: str):
        return sh(["ffmpeg", "-y", "-i", str(src), *extra, opt, gf.name, "-map", "[ov]", "-map", "[oa]", *enc,
                   "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k", "-shortest", "-movflags", "+faststart",
                   out.name], cwd=out.parent)
    r = run("-/filter_complex")  # FFmpeg 7+: read the filter graph from a file
    if r.returncode and "Unrecognized option" in r.stderr:
        r = run("-filter_complex_script")  # older FFmpeg
    if r.returncode and gpu:
        say("NVENC failed, using the CPU encoder")
        return render(src, graph, out, music, gpu=False)
    gf.unlink(missing_ok=True)
    if r.returncode:
        raise SystemExit("ffmpeg failed:\n" + r.stderr[-1500:])


def main() -> None:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    ap = argparse.ArgumentParser()
    ap.add_argument("input")
    ap.add_argument("--style", default="clean", choices=list(STYLES))
    ap.add_argument("--opts", default="{}", help="JSON options that change the style")
    ap.add_argument("--lang", default="auto")
    ap.add_argument("--out", default="")
    ap.add_argument("--reuse", action="store_true", help="use the transcript saved next to --out")
    # older options, still accepted
    ap.add_argument("--gap", type=float)
    ap.add_argument("--no-cut", action="store_true")
    ap.add_argument("--no-captions", action="store_true")
    a = ap.parse_args()
    if not shutil.which("ffmpeg"):
        raise SystemExit("ffmpeg is not installed")
    o = {**DEFAULTS, **STYLES[a.style], **json.loads(a.opts or "{}")}
    if a.gap is not None:
        o["gap"] = a.gap
    if a.no_cut:
        o["cut"] = False
    if a.no_captions:
        o["captions"] = False
    o["speed"] = max(0.8, min(1.5, float(o["speed"])))
    src = Path(a.input).resolve()
    out = Path(a.out).resolve() if a.out else Path.home() / "Videos" / "Edited" / f"{src.stem}-{a.style}.mp4"
    if out == src:
        raise SystemExit("Refusing to overwrite the original video")
    out.parent.mkdir(parents=True, exist_ok=True)
    info = probe(src)
    if not info["audio"]:
        raise SystemExit("This video has no sound track, so there is nothing to cut by speech.")
    meta_file = out.with_suffix(".json")
    old = json.loads(meta_file.read_text(encoding="utf-8")) if a.reuse and meta_file.exists() else {}
    if old.get("input") == str(src) and old.get("timing"):
        timing, words, lang = old["timing"], old["words"], old["language"]
        say(f"[1/3] Using the saved transcript ({lang})")
    else:
        say(f"[1/3] Listening to {src.name} ({info['duration']:.0f} s) on the GPU…")
        timing, words, lang = transcribe(src, a.lang)
    ranges = keep_ranges(timing, info["duration"], float(o["gap"])) if o["cut"] else [(0.0, info["duration"])]
    kept = sum(b - x for x, b in ranges)
    say(f"[2/3] {a.style} edit, language {lang}: keeping {kept:.0f} s of {info['duration']:.0f} s in {len(ranges)} parts")
    W, H = out_size(info, o["aspect"], o["quality"])
    has_subs = subtitles(words, ranges, lang, W, H, o, out.parent / "caps.ass")
    music = None
    if o["music"]:
        music = old.get("music") if old.get("music") and o["music"] in (True, "true", "auto") and Path(old["music"]).exists() \
            else pick_music(o, src.name)
    say("[3/3] Rendering on the GPU…")
    render(src, build_graph(ranges, info, o, W, H, has_subs, bool(music)), out, music, gpu=True)
    (out.parent / "caps.ass").unlink(missing_ok=True)
    final = kept / o["speed"]
    meta = {"input": str(src), "output": str(out), "style": a.style, "options": o, "language": lang,
            "duration_in": info["duration"], "duration_out": round(final, 2), "cuts": ranges, "music": music,
            "timing": timing, "words": words, "text": " ".join(w["w"] for w in words)}
    meta_file.write_text(json.dumps(meta, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"DONE {out}  ({info['duration']:.0f}s → {final:.0f}s)", flush=True)


if __name__ == "__main__":
    main()

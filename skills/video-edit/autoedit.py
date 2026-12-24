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


def transcribe(path: Path, lang: str):
    """Returns (words for timing/cuts from large-v3, words for caption text, language)."""
    try:
        import torch  # noqa: F401  (loads the CUDA libraries CTranslate2 needs)
        gpu = torch.cuda.is_available()
    except ImportError:
        gpu = False  # without torch the CUDA libraries are not there either
    from faster_whisper import WhisperModel
    how = os.environ.get("FULATO_STT", "")  # the Video Studio's choice: fast or exact

    def run(model_path: str, language):
        model = WhisperModel(model_path, device="cuda", compute_type="int8_float16") if gpu else WhisperModel(model_path, device="cpu", compute_type="int8")
        segs, info = model.transcribe(str(path), language=language, word_timestamps=True, vad_filter=True,
                                      beam_size={"fast": 1, "exact": 10}.get(how, 5), condition_on_previous_text=False)
        return [{"w": w.word.strip(), "s": w.start, "e": w.end} for s in segs for w in (s.words or [])
                if w.word.strip()], info

    local = ROOT / "models" / "stt" / "faster-whisper-large-v3"
    bangla = ROOT / "models" / "stt" / "whisper-turbo-bn-ct2"  # Bengali fine-tune: far better spelling
    small = ROOT / "models" / "stt" / "faster-whisper-small"
    # large-v3 needs a graphics card: on the processor alone the small model listens (many times faster), unless "exact" is asked
    first = local if gpu or how == "exact" else small
    timing, info = run(str(first) if first.exists() else first.name.removeprefix("faster-whisper-"), None if lang == "auto" else lang)
    if info.language == "bn" and bangla.exists():
        text_words, _ = run(str(bangla), "bn")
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

"""Video Studio AI tools that run on this PC: split a voice from its music, make a clip sharper and bigger,
remove a painted-over thing (AI remove), give a clip a new shape (AI expand), make a clip from text (AI video), and read text aloud (or in a voice copied from a clip). Models download only when asked, from pinned
addresses, and are checked with SHA-256 before they are used. Results are new media items; originals stay."""
from __future__ import annotations

import logging
import os
import subprocess
import sys
import threading
import types
import urllib.request
from pathlib import Path

from .config import DATA, ROOT
from . import sandbox, say_lang, studio, voices

log = logging.getLogger(__name__)
MODELS = ROOT / "data" / "models"
NO_WINDOW = 0x08000000 if os.name == "nt" else 0
OUT = studio.DERIVED

# name: (folder, file, url, sha256, bytes, licence note)
PACKS = {
    "separate": ("demucs", "htdemucs.th",
                 "https://dl.fbaipublicfiles.com/demucs/hybrid_transformer/955717e8-8726e21a.th",
                 "8726e21a993978c7ba086d3872e7608d7d5bfca646ca4aca459ffda844faa8b4", 84141911,
                 "Hybrid Transformer Demucs by Meta AI, MIT licence"),
    "upscale": ("realesrgan", "realesr-general-x4v3.pth",
                "https://github.com/xinntao/Real-ESRGAN/releases/download/v0.2.5.0/realesr-general-x4v3.pth",
                "8dc7edb9ac80ccdc30c3a5dca6616509367f05fbc184ad95b731f05bece96292", 4885111,
                "Real-ESRGAN general v3 by Xintao Wang et al., BSD-3-Clause licence"),
    "remove": ("lama", "lama_fp32.onnx",
               "https://huggingface.co/Carve/LaMa-ONNX/resolve/main/lama_fp32.onnx",
               "1faef5301d78db7dda502fe59966957ec4b79dd64e16f03ed96913c7a4eb68d6", 208044816,
               "LaMa inpainting by Samsung AI (Suvorov et al.), ONNX export by Carve, Apache-2.0 licence"),
}
_lock = threading.Lock()
_state = {k: {"downloading": False, "done": 0, "error": ""} for k in PACKS}
_models: dict = {}
_gpu = threading.Lock()


def _file(k: str) -> Path:
    folder, name, *_ = PACKS[k]
    return MODELS / folder / name


def _sha(p: Path) -> str:
    import hashlib
    h = hashlib.sha256()
    with open(p, "rb") as f:
        for b in iter(lambda: f.read(1 << 20), b""):
            h.update(b)
    return h.hexdigest()


def status() -> dict:
    out = {}
    for k, (_, _, _, _, size, note) in PACKS.items():
        out[k] = {**_state[k], "installed": _file(k).exists(), "size": size, "about": note}
    for k in FOLDERS:
        out[k] = {**_fstate[k], "installed": _fhave(k), "size": _fsize(k), "done": _fdone(k) if _fstate[k]["downloading"] else 0,
                  "about": FOLDERS[k][4]}
    out["speak"] = {"installed": True, "ready": voices.ready(studio.ROOT / voices.DIR), "size": voices.SIZE, **voices.state, "about": "Voices that speak your text on this PC"}
    return out


def _download(k: str) -> None:
    _, _, url, sha, size, _ = PACKS[k]
    dest = _file(k)
    part = dest.with_suffix(".part")
    try:
        dest.parent.mkdir(parents=True, exist_ok=True)
        if not (part.exists() and part.stat().st_size == size):
            with urllib.request.urlopen(url, timeout=60) as r, open(part, "wb") as f:
                while True:
                    b = r.read(1 << 20)
                    if not b:
                        break
                    f.write(b)
                    _state[k]["done"] += len(b)
        if _sha(part) != sha:
            part.unlink(missing_ok=True)
            raise RuntimeError("The download did not match its checksum, so it was thrown away.")
        os.replace(part, dest)
        (dest.parent / "LICENCE.txt").write_text(PACKS[k][5] + "\nSource: " + url + "\n", encoding="utf-8")
    except Exception as e:  # noqa: BLE001 - shown in the app
        _state[k]["error"] = str(e)[:200]
    finally:
        _state[k]["downloading"] = False


def install(k: str) -> dict:
    if k in FOLDERS:
        install_folder(k)
        return status()
    if k not in PACKS:
        raise studio.Problem("Unknown tool.")
    with _lock:
        if not _state[k]["downloading"] and not _file(k).exists():
            _state[k].update(downloading=True, done=0, error="")
            threading.Thread(target=_download, args=(k,), daemon=True).start()
    return status()


def _checked(k: str) -> Path:
    p = _file(k)
    if not p.exists():
        raise studio.Problem("Download this AI tool first.")
    if _sha(p) != PACKS[k][3]:
        raise studio.Problem("The model file was changed; remove it and download it again.")
    return p


def _media(mid: str, uid: str, admin: bool) -> dict:
    if not studio.may_use(mid, uid, admin):
        raise studio.Problem("Media not found.")
    it = studio.media().get(mid)
    if not it:
        raise studio.Problem("Media not found.")
    return it


def _run(cmd: list, what: str) -> None:
    r = subprocess.run(cmd, capture_output=True, text=True, creationflags=NO_WINDOW)
    if r.returncode:
        raise studio.Problem(f"Could not {what}: " + (r.stderr.strip()[-200:] or "ffmpeg failed"))


# ── voice and music apart (Demucs) ───────────────────────────────────────────
def _dora_stub() -> None:
    """demucs imports one helper from its training kit (dora); it is never called when separating."""
    if "dora.log" not in sys.modules:
        dora, dlog = types.ModuleType("dora"), types.ModuleType("dora.log")
        dlog.fatal = lambda *a, **k: (_ for _ in ()).throw(RuntimeError(" ".join(map(str, a))))
        dora.log = dlog
        sys.modules.update({"dora": dora, "dora.log": dlog})


def _demucs():
    if "separate" not in _models:
        import torch
        _dora_stub()
        from demucs.states import load_model
        pkg = torch.load(_checked("separate"), map_location="cpu", weights_only=False)  # checksum checked above
        m = load_model(pkg).eval()
        _models["separate"] = m.to("cuda" if torch.cuda.is_available() else "cpu")
    return _models["separate"]


def separate(mid: str, uid: str, admin: bool) -> dict:
    """Two new sound items: the voice alone and the music alone."""
    it = _media(mid, uid, admin)
    if it["kind"] == "image" or (it["kind"] == "video" and not it.get("has_audio")):
        raise studio.Problem("This clip has no sound.")
    if float(it.get("duration") or 0) > 1200:
        raise studio.Problem("Use a clip shorter than 20 minutes.")
    src, stem = Path(it["path"]), Path(it["name"]).stem[:60]
    folder = OUT / mid
    folder.mkdir(parents=True, exist_ok=True)
    outs = {"vocals": folder / f"{stem} voice only.m4a", "music": folder / f"{stem} music only.m4a"}
    if not all(p.exists() for p in outs.values()):
        import numpy as np
        import soundfile as sf
        import torch
        _dora_stub()
        from demucs.apply import apply_model
        r = subprocess.run(["ffmpeg", "-v", "error", "-i", str(src), "-vn", "-ac", "2", "-ar", "44100", "-f", "f32le", "-"],
                           capture_output=True, creationflags=NO_WINDOW)
        if r.returncode or not r.stdout:
            raise studio.Problem("Could not read the sound of this clip.")
        wav = torch.from_numpy(np.frombuffer(r.stdout, dtype=np.float32).reshape(-1, 2).T.copy())
        with _gpu:
            m = _demucs()
            ref = wav.mean(0)
            mean, std = ref.mean(), ref.std() + 1e-8
            with torch.no_grad():
                src_ = apply_model(m, ((wav - mean) / std)[None], device=next(m.parameters()).device,
                                   split=True, overlap=0.25, progress=False)[0]
            src_ = (src_ * std + mean).cpu()
        vi = m.sources.index("vocals")
        parts = {"vocals": src_[vi], "music": src_.sum(0) - src_[vi]}
        for k, p in outs.items():
            tmp = folder / f"sep-{k}.wav"
            sf.write(str(tmp), parts[k].numpy().T, 44100, subtype="FLOAT")
            try:
                _run(["ffmpeg", "-v", "error", "-y", "-i", str(tmp), "-c:a", "aac", "-b:a", "192k", str(p)], "save the sound")
            finally:
                tmp.unlink(missing_ok=True)
    return {k: studio.by_ai(studio.add_media(p, uid), "stems") for k, p in outs.items()}


# ── sharper and bigger (Real-ESRGAN general v3, compact network) ─────────────
def _esrgan():
    if "upscale" not in _models:
        import torch
        from torch import nn

        class Compact(nn.Module):
            """3x3 convolutions with PReLU, then pixel shuffle; adds the input scaled up (nearest)."""
            def __init__(self, n=32, ch=64, scale=4):
                super().__init__()
                layers = [nn.Conv2d(3, ch, 3, 1, 1), nn.PReLU(ch)]
                for _ in range(n):
                    layers += [nn.Conv2d(ch, ch, 3, 1, 1), nn.PReLU(ch)]
                layers += [nn.Conv2d(ch, 3 * scale * scale, 3, 1, 1)]
                self.body, self.up, self.scale = nn.Sequential(*layers), nn.PixelShuffle(scale), scale

            def forward(self, x):
                return self.up(self.body(x)) + nn.functional.interpolate(x, scale_factor=self.scale, mode="nearest")

        sd = torch.load(_checked("upscale"), map_location="cpu", weights_only=True)
        m = Compact()
        m.load_state_dict(sd.get("params", sd))
        dev = "cuda" if torch.cuda.is_available() else "cpu"
        m = m.to(dev).eval()
        _models["upscale"] = m.half() if dev == "cuda" else m
    return _models["upscale"]


def _sharpen(frames, tw: int, th: int):
    """uint8 N,H,W,3 -> uint8 N,th,tw,3: four times bigger by the model, then down to the target size."""
    import torch
    import torch.nn.functional as F
    m = _esrgan()
    p = next(m.parameters())
    x = frames.to(p.device).permute(0, 3, 1, 2).to(p.dtype) / 255.0
    with torch.no_grad():
        y = m(x).float().clamp(0, 1)
        y = F.interpolate(y, size=(th, tw), mode="bicubic", antialias=True, align_corners=False)
    return (y * 255).round().clamp(0, 255).to(torch.uint8).permute(0, 2, 3, 1).contiguous().cpu()


def upscale(mid: str, uid: str, admin: bool) -> dict:
    """A copy twice as big (longest side at most 3840) with sharper detail and less blur and noise."""
    import numpy as np
    import torch
    it = _media(mid, uid, admin)
    if it["kind"] not in ("video", "image"):
        raise studio.Problem("Pick a video or picture clip.")
    src, stem = Path(it["path"]), Path(it["name"]).stem[:60]
    r = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height,r_frame_rate",
                        "-of", "csv=p=0", str(src)], capture_output=True, text=True, creationflags=NO_WINDOW)
    try:
        w, h, fr = r.stdout.strip().split("\n")[0].split(",")[:3]
        w, h = int(w), int(h)
    except ValueError:
        raise studio.Problem("Could not read this clip.")
    if max(w, h) > 1920:
        raise studio.Problem("This clip is already 4K-size; upscale works on clips up to 1920 pixels wide.")
    tw, th = (w * 2) // 2 * 2, (h * 2) // 2 * 2
    folder = OUT / mid
    folder.mkdir(parents=True, exist_ok=True)
    if it["kind"] == "image":
        out = folder / f"{stem} upscaled.png"
        if not out.exists():
            from PIL import Image
            im = np.asarray(Image.open(src).convert("RGB"))
            with _gpu:
                y = _sharpen(torch.from_numpy(im.copy())[None], tw, th)[0].numpy()
            Image.fromarray(y).save(out)
        return studio.by_ai(studio.add_media(out, uid), "upscale")
    if float(it.get("duration") or 0) > 600:
        raise studio.Problem("Use a clip shorter than 10 minutes.")
    out = folder / f"{stem} upscaled.mp4"
    if not out.exists():
        tmp = folder / "upscale.part.mp4"
        dec = subprocess.Popen(["ffmpeg", "-v", "error", "-i", str(src), "-f", "rawvideo", "-pix_fmt", "rgb24", "-"],
                               stdout=subprocess.PIPE, creationflags=NO_WINDOW)
        enc = subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{tw}x{th}", "-r", fr,
                                "-i", "-", "-i", str(src), "-map", "0:v", "-map", "1:a?", "-c:v", "libx264", "-preset", "veryfast",
                                "-crf", "17", "-pix_fmt", "yuv420p", "-c:a", "copy", "-shortest", str(tmp)],
                               stdin=subprocess.PIPE, stderr=subprocess.PIPE, creationflags=NO_WINDOW)
        n = w * h * 3
        try:
            with _gpu:
                while True:
                    b = dec.stdout.read(n)
                    if len(b) < n:
                        break
                    f = torch.frombuffer(bytearray(b), dtype=torch.uint8).view(1, h, w, 3)
                    enc.stdin.write(_sharpen(f, tw, th).numpy().tobytes())
            enc.stdin.close()
            err = enc.stderr.read().decode("utf-8", "ignore")
            if enc.wait() or not tmp.exists():
                raise studio.Problem("Could not save the upscaled video: " + err[-200:])
            os.replace(tmp, out)
        finally:
            sandbox.kill(dec)
            sandbox.kill(enc)
            tmp.unlink(missing_ok=True)
    return studio.by_ai(studio.add_media(out, uid), "upscale")


# ── text to speech, and a voice copied from a clip ───────────────────────────
VOICES = {  # id: (name, Kokoro voice, Kokoro language)
    "auto": ("Match the text's language", "", ""),
    "af_heart": ("Heart (US, female)", "af_heart", "en-us"), "af_bella": ("Bella (US, female)", "af_bella", "en-us"),
    "af_nicole": ("Nicole (US, soft)", "af_nicole", "en-us"), "am_michael": ("Michael (US, male)", "am_michael", "en-us"),
    "am_adam": ("Adam (US, male)", "am_adam", "en-us"), "am_fenrir": ("Fenrir (US, deep)", "am_fenrir", "en-us"),
    "bf_emma": ("Emma (UK, female)", "bf_emma", "en-gb"), "bf_isabella": ("Isabella (UK, female)", "bf_isabella", "en-gb"),
    "bm_george": ("George (UK, male)", "bm_george", "en-gb"), "bm_lewis": ("Lewis (UK, male)", "bm_lewis", "en-gb"),
    "ef_dora": ("Dora (Spanish, female)", "ef_dora", "es"), "em_alex": ("Alex (Spanish, male)", "em_alex", "es"),
    "ff_siwis": ("Siwis (French, female)", "ff_siwis", "fr-fr"),
    "if_sara": ("Sara (Italian, female)", "if_sara", "it"), "im_nicola": ("Nicola (Italian, male)", "im_nicola", "it"),
    "pf_dora": ("Dora (Portuguese, female)", "pf_dora", "pt-br"), "pm_alex": ("Alex (Portuguese, male)", "pm_alex", "pt-br"),
    "hf_alpha": ("Alpha (Hindi, female)", "hf_alpha", "hi"), "hm_omega": ("Omega (Hindi, male)", "hm_omega", "hi"),
    "bn": ("Bengali voice", "", ""),
}
if (studio.ROOT / "vendor" / "chatterbox-finetuning").is_dir():  # only with a model that does not come with the studio
    VOICES["clone"] = ("Copy a voice from a clip", "", "")
_speaker = None


def _speak_engine():
    global _speaker
    if _speaker is None:
        from . import config
        from .voice_out import Speaker
        _speaker = Speaker(config.load())
    return _speaker


def _bengali(sp, text: str):
    """Bengali: its own model where there is one, else a Kokoro voice."""
    from .voice_out import normalize, sentences
    if (studio.ROOT / "vendor" / "chatterbox-finetuning").is_dir():
        sp.bn_ready.wait(240)
        if sp.bn is not None:
            import numpy as np
            parts = [sp._synth_bn(s) for s in sentences(text) or [text]]
            return np.concatenate([x.reshape(-1) for x, _ in parts]), parts[0][1]
    return sp._load_kokoro().create(normalize(text), voice="hf_alpha", speed=1, lang="bn")


def speak(text: str, voice: str, ref: str, speed: float, uid: str, admin: bool) -> dict:
    import hashlib
    import numpy as np
    import soundfile as sf
    text = " ".join(str(text or "").split())[:2000]
    if not text:
        raise studio.Problem("Type what to say.")
    from . import cloud_voices
    cloud = bool(cloud_voices.split(voice)[0])
    voice = voice if cloud or voice in VOICES else "auto"
    speed = max(0.6, min(1.6, float(speed or 1)))
    sp = None if cloud else _speak_engine()
    key = hashlib.sha1(f"{voice}|{ref}|{speed}|{text}".encode()).hexdigest()[:12]
    folder = OUT / "speech"
    folder.mkdir(parents=True, exist_ok=True)
    out = folder / f"Voice {text[:28].strip()} {key}.m4a".replace("/", " ").replace("\\", " ").replace(":", " ")
    if cloud:
        if not out.exists():  # the same words with the same voice are never paid for twice
            cloud_voices.speak(uid, voice, text, speed, out)
    elif not out.exists():
        if voice == "clone":
            sp.bn_ready.wait(240)
            if sp.bn is None:
                raise studio.Problem("The on-device voice model is not ready: " + (sp.bn_error or "still loading"))
            it = _media(ref, uid, admin)
            if it["kind"] == "image":
                raise studio.Problem("Pick a clip where the person talks.")
            prompt = folder / f"ref-{key}.wav"  # 12 seconds of the voice is enough
            _run(["ffmpeg", "-v", "error", "-y", "-i", it["path"], "-vn", "-t", "12", "-ac", "1", "-ar", "24000", str(prompt)], "read that voice")
            from .voice_out import sentences
            import torch
            chunks = []
            try:
                with sp._gpu:
                    for s in sentences(text) or [text]:
                        torch.manual_seed(1234)
                        w = sp.bn.generate(s, audio_prompt_path=str(prompt), exaggeration=0.5, cfg_weight=0.5, temperature=0.8)
                        chunks += [w.squeeze(0).cpu().numpy().astype(np.float32), np.zeros(int(sp.bn.sr * 0.18), np.float32)]
            finally:
                prompt.unlink(missing_ok=True)
            wav, sr = np.concatenate(chunks), sp.bn.sr
        elif voice == "bn" or voice == "auto" and (lang := say_lang.guess(text)) == "bn":
            wav, sr = _bengali(sp, text)
        elif voice == "auto":
            if lang not in DUB:
                raise studio.Problem(f"The voices on this computer do not speak {say_lang.NAMES.get(lang, 'this language')}. They speak {', '.join(say_lang.SPOKEN.values())}. With your own ElevenLabs or OpenAI account you get voices for more languages.")
            wav, sr = sp._load_kokoro().create(text, voice=DUB[lang][0], speed=speed, lang=DUB[lang][2])
        else:
            _, kv, lang = VOICES[voice]
            wav, sr = sp._load_kokoro().create(text, voice=kv, speed=speed, lang=lang)
        wav = sp._master(np.asarray(wav, dtype=np.float32))
        tmp = folder / f"tts-{key}.wav"
        sf.write(str(tmp), wav, sr)
        try:
            atempo = [] if voice != "clone" and not (voice in ("bn", "auto") and say_lang.guess(text) == "bn") or abs(speed - 1) < 0.01 else ["-af", f"atempo={speed}"]
            _run(["ffmpeg", "-v", "error", "-y", "-i", str(tmp), *atempo, "-c:a", "aac", "-b:a", "160k", str(out)], "save the voice")
        finally:
            tmp.unlink(missing_ok=True)
    return studio.by_ai(studio.add_media(out, uid), "voice")


# ── voice translation: what is said in the captions, spoken in another language at the same moments ──
DUB = {  # language: (woman's voice, man's voice, Kokoro language); Bengali has its own on-device voice
    "en": ("af_heart", "am_michael", "en-us"), "es": ("ef_dora", "em_alex", "es"), "fr": ("ff_siwis", "", "fr-fr"),
    "hi": ("hf_alpha", "hm_omega", "hi"), "it": ("if_sara", "im_nicola", "it"), "pt": ("pf_dora", "pm_alex", "pt-br"),
    "bn": ("", "", "bn"),
}


def dub_groups(lines: list) -> list[dict]:
    """Captions are a few words each. Whole sentences translate and sound far better, so neighbours are joined."""
    out: list[dict] = []
    items = []
    for x in lines[:1500]:
        a, b = float(x.get("start") or 0), float(x.get("end") or 0)
        text = " ".join(str(x.get("text") or "").split())
        if text and 0 <= a < b:
            items.append({"text": text[:300], "start": a, "end": b})
    for x in sorted(items, key=lambda i: i["start"]):
        g = out[-1] if out else None
        if (g and x["start"] - g["end"] < 0.7 and g["text"][-1] not in ".?!।。？！" and x["end"] - g["start"] < 12
                and len(g["text"]) + len(x["text"]) < 220):
            g["text"] += " " + x["text"]
            g["end"] = max(g["end"], x["end"])
        else:
            out.append(dict(x))
    return out


def dub_place(groups: list[dict], lengths: list[float]) -> list[tuple[float, float]]:
    """(start, speed) of every spoken line: at its own moment, a little faster when it is longer than its room, and
    never on top of the line before it."""
    out, free = [], 0.0
    for i, (g, n) in enumerate(zip(groups, lengths)):
        at = max(g["start"], free)
        room = (groups[i + 1]["start"] if i + 1 < len(groups) else g["end"] + 3) - at - 0.08
        speed = min(1.35, max(1.0, n / room)) if room > 0.2 else 1.35
        out.append((round(at, 3), round(speed, 3)))
        free = at + n / speed + 0.05
    return out


def say_line(target: str, text: str, man: bool) -> bytes:
    """One translated line as sound, to listen to before the whole voice is made."""
    import io
    import numpy as np
    import soundfile as sf
    if target not in DUB:
        raise studio.Problem("There is no on-device voice for this language yet.")
    text = " ".join(str(text or "").split())[:400]
    if not text:
        raise studio.Problem("This line is empty.")
    sp = _speak_engine()
    woman, his, code = DUB[target]
    if target == "bn":
        w, r = _bengali(sp, text)
    else:
        w, r = sp._load_kokoro().create(text, voice=(man and his) or woman, speed=1, lang=code)
    b = io.BytesIO()
    sf.write(b, np.asarray(w, np.float32).reshape(-1), r, format="WAV", subtype="PCM_16")
    return b.getvalue()


def dub(asst, lines: list, target: str, name: str, man: bool, uid: str, admin: bool, ready: bool = False) -> dict:
    """The captions translated and spoken: one sound as long as the video, plus the translated lines."""
    import hashlib
    import numpy as np
    import soundfile as sf
    from . import studio_ai
    if target not in DUB:
        raise studio.Problem("There is no on-device voice for this language yet.")
    groups = dub_groups(lines)
    if not groups:
        raise studio.Problem("Make captions first: they say what is spoken and when.")
    if groups[-1]["end"] > 3 * 3600:
        raise studio.Problem("The video is too long for this.")
    # ready: the lines were translated and corrected by the user already
    said = {"lines": [g["text"] for g in groups], "by": ""} if ready else studio_ai.translate_lines(asst, [g["text"] for g in groups], target, name)
    folder = OUT / "speech"
    folder.mkdir(parents=True, exist_ok=True)
    key = hashlib.sha1(repr((target, man, groups, said["lines"])).encode()).hexdigest()[:12]
    out = folder / f"Dubbed {target} {key}.m4a"
    if not out.exists():
        sp, sr = _speak_engine(), 24000
        woman, his, code = DUB[target]
        wavs, tmp = [], folder / f"dub-{key}.wav"
        try:
            for text in said["lines"]:
                if not text:
                    wavs.append(np.zeros(1, np.float32))
                    continue
                if target == "bn":
                    w, r = _bengali(sp, text)
                else:
                    w, r = sp._load_kokoro().create(text, voice=(man and his) or woman, speed=1, lang=code)
                w = np.asarray(w, np.float32).reshape(-1)
                if r != sr:
                    import librosa
                    w = librosa.resample(w, orig_sr=r, target_sr=sr)
                loud = np.flatnonzero(np.abs(w) > 0.01)  # silence at the ends would push the next line back
                wavs.append(w[max(0, loud[0] - 600):loud[-1] + 1800] if len(loud) else np.zeros(1, np.float32))
            places = dub_place(groups, [len(w) / sr for w in wavs])
            total = np.zeros(int(sr * (max(at + len(w) / sr / v for (at, v), w in zip(places, wavs)) + 0.3)), np.float32)
            for (at, v), w in zip(places, wavs):
                if v > 1.01 and len(w) > 2048:
                    sf.write(str(tmp), w, sr)
                    fast = tmp.with_suffix(".fast.wav")
                    _run(["ffmpeg", "-v", "error", "-y", "-i", str(tmp), "-af", f"atempo={v}", str(fast)], "fit the voice")
                    w = sf.read(str(fast), dtype="float32")[0]
                    fast.unlink(missing_ok=True)
                i = int(at * sr)
                n = min(len(w), len(total) - i)
                total[i:i + n] += w[:n]
            sf.write(str(tmp), sp._master(total), sr)
            _run(["ffmpeg", "-v", "error", "-y", "-i", str(tmp), "-c:a", "aac", "-b:a", "160k", str(out)], "save the voice")
        finally:
            tmp.unlink(missing_ok=True)
            tmp.with_suffix(".fast.wav").unlink(missing_ok=True)
    return {"media": studio.by_ai(studio.add_media(out, uid), "dub"), "by": said["by"],
            "lines": [{**g, "text": t} for g, t in zip(groups, said["lines"])]}


# ── AI remove: paint over a thing, it is filled in from what is around it (LaMa) ──
def _lama():
    if "remove" not in _models:
        import onnx
        import onnx2torch
        import torch
        m = onnx2torch.convert(onnx.load(str(_checked("remove"))))
        dev = "cuda" if torch.cuda.is_available() else "cpu"
        _models["remove"] = m.to(dev).eval()
    return _models["remove"]


def still(mid: str, t: float, uid: str, admin: bool) -> Path:
    """One frame of a video (or the picture itself) at t seconds, at most 960 pixels wide, to paint on."""
    it = _media(mid, uid, admin)
    if it["kind"] == "audio":
        raise studio.Problem("Pick a video or picture clip.")
    t = max(0.0, min(float(t or 0), max(0.0, float(it.get("duration") or 0) - 0.05)))
    folder = OUT / mid
    folder.mkdir(parents=True, exist_ok=True)
    out = folder / f"still-{t:.2f}.jpg"
    if not out.exists():
        _run(["ffmpeg", "-v", "error", "-y", *([] if it["kind"] == "image" else ["-ss", f"{t:.3f}"]), "-i", it["path"],
              "-frames:v", "1", "-vf", "scale='min(960,iw)':-2", "-q:v", "3", str(out)], "read that frame")
    return out


def _area(mask_png: bytes, w: int, h: int):
    """The painted picture as a 0/1 array the size of the clip, a little wider so edges go too, and its box."""
    import io
    import numpy as np
    from PIL import Image, ImageFilter
    try:
        im = Image.open(io.BytesIO(mask_png))
        im.load()
    except Exception:  # noqa: BLE001 - any broken picture
        raise studio.Problem("Paint over what to remove first.")
    if im.width * im.height > 4096 * 4096:
        raise studio.Problem("The painted area is too big.")
    # a transparent PNG: painted = opaque; otherwise painted = white
    m = np.asarray(im.convert("RGBA"))[..., 3] if "A" in im.getbands() else np.asarray(im.convert("L"))
    m = Image.fromarray(((m > 40) * 255).astype(np.uint8)).resize((w, h), Image.NEAREST)
    grow = max(3, round(max(w, h) / 160)) | 1
    m = np.asarray(m.filter(ImageFilter.MaxFilter(grow))) > 127
    ys, xs = np.nonzero(m)
    if not len(xs):
        raise studio.Problem("Paint over what to remove first.")
    if m.mean() > 0.6:
        raise studio.Problem("Paint a smaller area: AI remove fills in from what is around it.")
    return m, (xs.min(), ys.min(), xs.max() + 1, ys.max() + 1)


def _window(box, w: int, h: int):
    """A square-ish part of the frame around the painted box, with room around it to borrow from."""
    x0, y0, x1, y1 = box
    side = min(max(w, h), max(x1 - x0, y1 - y0) * 2 + 96, max(512, max(x1 - x0, y1 - y0) + 64))
    side = max(side, min(w, h, 256))
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
    sw, sh = min(w, side), min(h, side)
    ax = int(max(0, min(w - sw, cx - sw / 2)))
    ay = int(max(0, min(h - sh, cy - sh / 2)))
    return ax, ay, ax + int(sw), ay + int(sh)


def _fill(frames, m, win):
    """uint8 N,H,W,3 (torch, cpu) -> the same frames with the painted area filled in."""
    import torch
    import torch.nn.functional as F
    model = _lama()
    dev = next((p.device for p in model.parameters()), torch.device("cpu"))
    ax, ay, bx, by = win
    part = frames[:, ay:by, ax:bx].to(dev).permute(0, 3, 1, 2).float() / 255.0
    mk = torch.from_numpy(m[ay:by, ax:bx].astype("float32"))[None, None].to(dev)
    hh, ww = part.shape[2:]
    x = F.interpolate(part, size=(512, 512), mode="bilinear", align_corners=False, antialias=True)
    k = (F.interpolate(mk, size=(512, 512), mode="bilinear", align_corners=False) > 0.01).float().expand(len(x), 1, 512, 512)
    with torch.no_grad():
        y = model(x, k).float() / 255.0
    y = F.interpolate(y.clamp(0, 1), size=(hh, ww), mode="bicubic", align_corners=False).clamp(0, 1)
    soft = F.avg_pool2d(mk, 7, 1, 3).clamp(0, 1)  # soft edge so the seam does not show
    soft = torch.maximum(soft, mk)
    out = part * (1 - soft) + y * soft
    frames = frames.clone()
    frames[:, ay:by, ax:bx] = (out * 255).round().clamp(0, 255).to(torch.uint8).permute(0, 2, 3, 1).cpu()
    return frames


def remove(mid: str, mask_png: bytes, a: float, b: float, uid: str, admin: bool) -> dict:
    """A copy with the painted area filled in from its surroundings, on every frame from a to b seconds."""
    import hashlib
    import numpy as np
    import torch
    it = _media(mid, uid, admin)
    if it["kind"] not in ("video", "image"):
        raise studio.Problem("Pick a video or picture clip.")
    src, stem = Path(it["path"]), Path(it["name"]).stem[:50]
    r = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height,r_frame_rate",
                        "-of", "csv=p=0", str(src)], capture_output=True, text=True, creationflags=NO_WINDOW)
    try:
        w, h, fr = r.stdout.strip().split("\n")[0].split(",")[:3]
        w, h = int(w), int(h)
    except ValueError:
        raise studio.Problem("Could not read this clip.")
    m, box = _area(mask_png, w, h)
    win = _window(box, w, h)
    dur = float(it.get("duration") or 0)
    a, b = max(0.0, float(a or 0)), float(b or dur or 0)
    if it["kind"] == "video":
        if dur > 600:
            raise studio.Problem("Use a clip shorter than 10 minutes.")
        b = min(dur, b) if b > a else dur
    key = hashlib.sha1(m.tobytes() + f"{w}x{h}|{a:.3f}|{b:.3f}".encode()).hexdigest()[:8]
    folder = OUT / mid
    folder.mkdir(parents=True, exist_ok=True)
    if it["kind"] == "image":
        out = folder / f"{stem} removed {key}.png"
        if not out.exists():
            from PIL import Image
            im = np.asarray(Image.open(src).convert("RGB"))
            with _gpu:
                y = _fill(torch.from_numpy(im.copy())[None], m, win)[0].numpy()
            Image.fromarray(y).save(out)
        return studio.by_ai(studio.add_media(out, uid), "remove")
    out = folder / f"{stem} removed {key}.mp4"
    if not out.exists():
        try:
            num, den = (fr.split("/") + ["1"])[:2]
            fps = float(num) / float(den or 1)
        except (ValueError, ZeroDivisionError):
            fps = 30.0
        f0, f1 = int(a * fps), int(np.ceil(b * fps))
        tmp = folder / "remove.part.mp4"
        dec = subprocess.Popen(["ffmpeg", "-v", "error", "-i", str(src), "-f", "rawvideo", "-pix_fmt", "rgb24", "-"],
                               stdout=subprocess.PIPE, creationflags=NO_WINDOW)
        enc = subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{w}x{h}", "-r", fr,
                                "-i", "-", "-i", str(src), "-map", "0:v", "-map", "1:a?", "-c:v", "libx264", "-preset", "veryfast",
                                "-crf", "16", "-pix_fmt", "yuv420p", "-c:a", "copy", "-shortest", str(tmp)],
                               stdin=subprocess.PIPE, stderr=subprocess.PIPE, creationflags=NO_WINDOW)
        n, i, batch = w * h * 3, 0, []

        def flush():
            if batch:
                f = torch.from_numpy(np.frombuffer(b"".join(batch), dtype=np.uint8).reshape(len(batch), h, w, 3).copy())
                enc.stdin.write(_fill(f, m, win).numpy().tobytes())
                batch.clear()
        try:
            with _gpu:
                while True:
                    buf = dec.stdout.read(n)
                    if len(buf) < n:
                        break
                    if f0 <= i <= f1:
                        batch.append(buf)
                        if len(batch) >= 8:
                            flush()
                    else:
                        flush()
                        enc.stdin.write(buf)
                    i += 1
                flush()
            enc.stdin.close()
            err = enc.stderr.read().decode("utf-8", "ignore")
            if enc.wait() or not tmp.exists():
                raise studio.Problem("Could not save the video: " + err[-200:])
            os.replace(tmp, out)
        finally:
            sandbox.kill(dec)
            sandbox.kill(enc)
            tmp.unlink(missing_ok=True)
    return studio.by_ai(studio.add_media(out, uid), "remove")


# ── models that are a whole folder (diffusers pipelines), pinned to one commit and checked file by file ──
FOLDERS = {  # name: (folder, Hugging Face repo, commit, {file: (sha256, bytes)}, licence note)
    "expand": ("sdxl-inpaint", "diffusers/stable-diffusion-xl-1.0-inpainting-0.1", "115134f363124c53c7d878647567d04daf26e41e", {
        "model_index.json": ("308a792b15086bf89807b88729ef80d33d5b8264b14a96b57d2c92b5ab7f5a53", 690),
        "scheduler/scheduler_config.json": ("a8e9a8517e8739938ea85819012bad195d41ccb3e11e2501cf196da64099b1f6", 479),
        "text_encoder/config.json": ("46ae51fa8bde7817168d97faa0556cc0ac42ec0a7a53248bab4a52f8f5866f13", 746),
        "text_encoder/model.fp16.safetensors": ("fc83cf401d930147807e7c44021c164bcc5508c9d4cc0ff35f4e354685ca9cd0", 246144867),
        "text_encoder_2/config.json": ("fbcd3aad07a99e28d4c51550bd798903922083527ec69ad026f25699518af82d", 758),
        "text_encoder_2/model.fp16.safetensors": ("a8622bd41f8d359df484fdf9de091edb9337a2fd747f0a5c9c320a62e24d1fd3", 1389382884),
        "tokenizer/merges.txt": ("9fd691f7c8039210e0fced15865466c65820d09b63988b0174bfe25de299051a", 524619),
        "tokenizer/special_tokens_map.json": ("c4864a9376a8401918425bed71fc14fc0e81f9b59ec45c1cf96cccb2df508eac", 472),
        "tokenizer/tokenizer_config.json": ("19d7b034cb0cc3ce9766c2231373ab8aa8991fc72e2c8f76558bfaae3de0d563", 737),
        "tokenizer/vocab.json": ("e089ad92ba36837a0d31433e555c8f45fe601ab5c221d4f607ded32d9f7a4349", 1059962),
        "tokenizer_2/merges.txt": ("9fd691f7c8039210e0fced15865466c65820d09b63988b0174bfe25de299051a", 524619),
        "tokenizer_2/special_tokens_map.json": ("f118ab3a983206e4f32583448de6bd6aae4ee21869135cef1f5848a753cdaab6", 460),
        "tokenizer_2/tokenizer_config.json": ("c9d23941f76a41cbd50eda9290f57be7828f0a7a677939e9ef181f7e12bd1bdf", 725),
        "tokenizer_2/vocab.json": ("e089ad92ba36837a0d31433e555c8f45fe601ab5c221d4f607ded32d9f7a4349", 1059962),
        "unet/config.json": ("aaedf41fbcb29d2d8725241413b8525bd97005dea3f86d8056199469032537e9", 1932),
        "unet/diffusion_pytorch_model.fp16.safetensors": ("6470840731e98cc16713ddf3ac7ee458c9fdbcb881a98c6727cd4a938f227d3f", 5135178560),
        "vae/config.json": ("b822341e6125efedebffb8e3f35e7288aab06bb4c49853d50a16964bf104a727", 659),
        "vae/diffusion_pytorch_model.fp16.safetensors": ("4ad62825e5c8b31eefb77355ba6693785619bf7d669d9b1a6fd9f19dec6d65b3", 167335338)
    }, "Stable Diffusion XL inpainting 0.1 by Hugging Face diffusers / Stability AI, CreativeML Open RAIL++-M licence"),
    "video": ("wan2.1-t2v-1.3b", "Wan-AI/Wan2.1-T2V-1.3B-Diffusers", "0fad780a534b6463e45facd96134c9f345acfa5b", {
        "model_index.json": ("b8b28e022329acf975e027579a1d2dc3de44dba28f4c909b98a880fbf5b0de7d", 400),
        "scheduler/scheduler_config.json": ("3fed2abbd9bbc301a74db01947198057ec5049808910dccab320925bf27bea6e", 751),
        "text_encoder/config.json": ("4087b6192155a4643f6d29fd326c4610103130674011ef4d0a53f8bce5de967d", 854),
        "text_encoder/model-00001-of-00005.safetensors": ("c0ef3a140898e228a3520c9adec60743d2e8e5b3d229651bb37f1a3921919f99", 4972389712),
        "text_encoder/model-00002-of-00005.safetensors": ("75e6adf309abcdcf32790fd68a11fc2def120edc1bc821e3420c397b10eabf5a", 4899225672),
        "text_encoder/model-00003-of-00005.safetensors": ("0ad3c38fa02074fa6435e820b5438baa704a33189d4df7304cf41d2168f914d4", 4966309504),
        "text_encoder/model-00004-of-00005.safetensors": ("a29979c05ecbed98c3845aa85db4535b83e024863d80fc79a1132bc1ddc70b3b", 4999880704),
        "text_encoder/model-00005-of-00005.safetensors": ("7e76e18d224531b8197a46231cb53daf7f2f6ca707130252becf933026ac4eea", 2885866152),
        "text_encoder/model.safetensors.index.json": ("8af791f24a6447aa30c95786f40adf23d3c9df97470d2f36159c8f1113f120b4", 22476),
        "tokenizer/special_tokens_map.json": ("456b58fd240a06c743a7c2cf8008bec501240d68ebd1fc4018ea569505fea270", 7079),
        "tokenizer/spiece.model": ("e3909a67b780650b35cf529ac782ad2b6b26e6d1f849d3fbb6a872905f452458", 4548313),
        "tokenizer/tokenizer.json": ("20a46ac256746594ed7e1e3ef733b83fbc5a6f0922aa7480eda961743de080ef", 16837459),
        "tokenizer/tokenizer_config.json": ("1d8d2a216bf8e70ac15b7ddcea566c4dd0433c024b39a58ca5e4c66bd78defbd", 61758),
        "transformer/config.json": ("0b093fa072e9ff28763febe9b964ee582f566733a6d6709deb9dfba1bde16b81", 465),
        "transformer/diffusion_pytorch_model-00001-of-00002.safetensors": ("d64ea94d7baf5756f16b5b12f3910bffee04409f2de013e9242ceac4bd97edc6", 4998781576),
        "transformer/diffusion_pytorch_model-00002-of-00002.safetensors": ("b92ec2309b1f239af6f746431815a881afcc938abb26a4f08d9a2fd6c892f872", 677289072),
        "transformer/diffusion_pytorch_model.safetensors.index.json": ("dcbcf3497134a3f50557ff069dd7d2c84b5c4d8c5932472f6bdb780fb4016589", 73296),
        "vae/config.json": ("f0c1cc1d7decb5badc384f54691746a27a9aeff49f7ebca974e583389342d527", 724),
        "vae/diffusion_pytorch_model.safetensors": ("d6e524b3fffede1787a74e81b30976dce5400c4439ba64222168e607ed19e793", 507591892)
    }, "Wan2.1 text-to-video 1.3B by the Wan team (Alibaba), Apache-2.0 licence"),
}
_fstate = {k: {"downloading": False, "error": ""} for k in FOLDERS}


def _fdir(k: str) -> Path:
    return MODELS / FOLDERS[k][0]


def _fsize(k: str) -> int:
    return sum(n for _, n in FOLDERS[k][3].values())


def _fhave(k: str) -> bool:
    d = _fdir(k)
    return all((d / f).is_file() and (d / f).stat().st_size == n for f, (_, n) in FOLDERS[k][3].items())


def _fdone(k: str) -> int:
    d = _fdir(k)
    done = sum((d / f).stat().st_size for f in FOLDERS[k][3] if (d / f).is_file())
    cache = d / ".cache" / "huggingface" / "download"
    if cache.is_dir():
        done += sum(p.stat().st_size for p in cache.rglob("*.incomplete"))
    return min(done, _fsize(k))


def _fdownload(k: str) -> None:
    folder, repo, rev, files, note = FOLDERS[k]
    try:
        from huggingface_hub import snapshot_download
        snapshot_download(repo, revision=rev, local_dir=str(_fdir(k)), allow_patterns=list(files))
        _fchecked(k)
        (_fdir(k) / "LICENCE.txt").write_text(f"{note}\nSource: https://huggingface.co/{repo} (commit {rev})\n", encoding="utf-8")
    except Exception as e:  # noqa: BLE001 - shown in the app
        _fstate[k]["error"] = str(e)[:200]
    finally:
        _fstate[k]["downloading"] = False


def _fchecked(k: str) -> Path:
    """The model folder, after every file matched its pinned SHA-256 (remembered until a file changes)."""
    import json
    d = _fdir(k)
    if not _fhave(k):
        raise studio.Problem("Download this AI tool first.")
    seen_p = d / ".checked.json"
    try:
        seen = json.loads(seen_p.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        seen = {}
    changed = False
    for f, (sha, n) in FOLDERS[k][3].items():
        st = (d / f).stat()
        mark = f"{st.st_size}:{st.st_mtime_ns}:{sha}"
        if seen.get(f) != mark:
            if _sha(d / f) != sha:
                raise studio.Problem("A model file was changed; remove the model folder and download it again.")
            seen[f], changed = mark, True
    if changed:
        seen_p.write_text(json.dumps(seen), encoding="utf-8")
    return d


def install_folder(k: str) -> None:
    with _lock:
        if not _fstate[k]["downloading"] and not _fhave(k):
            _fstate[k].update(downloading=True, error="")
            threading.Thread(target=_fdownload, args=(k,), daemon=True).start()


# ── AI expand: a bigger frame for a new shape, the new space made up to match (SDXL inpainting) ──
SHAPES = {"9:16": 9 / 16, "16:9": 16 / 9, "1:1": 1.0, "4:5": 4 / 5, "4:3": 4 / 3, "3:4": 3 / 4}
EXPAND_PROMPT = "the same scene continued naturally, same light and colours, photorealistic, highly detailed"
EXPAND_NEG = "text, letters, watermark, logo, border, frame, split screen, collage, blurry, distorted, extra people, duplicate"


def _sizes(w: int, h: int, ar: float):
    """Output canvas (longest side at most 1920, even), where the original sits in it, and the size to generate at."""
    cw, ch = (round(h * ar), h) if ar > w / h else (w, round(w / ar))
    s = min(1.0, 1920 / max(cw, ch))
    ow, oh = int(cw * s) // 2 * 2, int(ch * s) // 2 * 2
    iw, ih = int(w * s) // 2 * 2, int(h * s) // 2 * 2
    ix, iy = (ow - iw) // 2, (oh - ih) // 2
    g = (1024 * 1024 / (ow * oh)) ** 0.5
    gw, gh = max(512, min(1536, round(ow * g / 8) * 8)), max(512, min(1536, round(oh * g / 8) * 8))
    return (ow, oh), (ix, iy, iw, ih), (gw, gh)


def _feather(w: int, h: int, edge: int):
    """A white rectangle that fades to black over `edge` pixels at its sides."""
    import numpy as np
    from PIL import Image
    x = np.minimum(np.arange(w), np.arange(w)[::-1]) / max(1, edge)
    y = np.minimum(np.arange(h), np.arange(h)[::-1]) / max(1, edge)
    a = np.clip(np.minimum(x[None, :], y[:, None]), 0, 1)
    return Image.fromarray((a * 255).astype(np.uint8), "L")


def _outpaint(frame, out, inner, gen, prompt: str):
    """frame: the original picture (PIL). Returns the full new canvas (PIL, `out` size) with the original in place."""
    import numpy as np
    import torch
    from PIL import Image, ImageFilter
    (ow, oh), (ix, iy, iw, ih), (gw, gh) = out, inner, gen
    sx, sy = gw / ow, gh / oh
    gx, gy, giw, gih = round(ix * sx), round(iy * sy), max(8, round(iw * sx)), max(8, round(ih * sy))
    small = frame.resize((giw, gih), Image.LANCZOS)
    # start the new space from the stretched, blurred edge colours, so the model continues them
    arr = np.asarray(small)
    pad = np.pad(arr, ((gy, gh - gy - gih), (gx, gw - gx - giw), (0, 0)), mode="edge")
    base = Image.fromarray(pad).filter(ImageFilter.GaussianBlur(max(gw, gh) / 40))
    base.paste(small, (gx, gy))
    ov = max(8, round(min(giw, gih) * 0.06))
    mask = Image.new("L", (gw, gh), 255)
    mask.paste(0, (gx + ov, gy + ov, gx + giw - ov, gy + gih - ov))
    mask = mask.filter(ImageFilter.GaussianBlur(ov / 2))
    from diffusers import StableDiffusionXLInpaintPipeline
    pipe = StableDiffusionXLInpaintPipeline.from_pretrained(str(_fchecked("expand")), torch_dtype=torch.float16, variant="fp16",
                                                            local_files_only=True, use_safetensors=True)
    try:
        pipe.set_progress_bar_config(disable=True)
        pipe = pipe.to("cuda" if torch.cuda.is_available() else "cpu")
        res = pipe(prompt=(prompt.strip() + ", " if prompt.strip() else "") + EXPAND_PROMPT, negative_prompt=EXPAND_NEG,
                   image=base, mask_image=mask, width=gw, height=gh, num_inference_steps=30, guidance_scale=7.0, strength=0.99,
                   generator=torch.Generator("cpu").manual_seed(7)).images[0]
    finally:
        del pipe
        if torch.cuda.is_available():
            torch.cuda.empty_cache()
    big = res.resize((ow, oh), Image.LANCZOS)
    big.paste(frame.resize((iw, ih), Image.LANCZOS), (ix, iy), _feather(iw, ih, max(6, round(min(iw, ih) * 0.05))))
    return big


def expand(mid: str, shape: str, prompt: str, t: float, uid: str, admin: bool) -> dict:
    """A copy in a new shape: the original in the middle and the new space around it made up by AI.
    A video keeps moving in the middle; the space around it is made once, from the frame at t seconds."""
    import hashlib
    from PIL import Image
    it = _media(mid, uid, admin)
    if it["kind"] not in ("video", "image"):
        raise studio.Problem("Pick a video or picture clip.")
    if shape not in SHAPES:
        raise studio.Problem("Pick a shape.")
    prompt = " ".join(str(prompt or "").split())[:300]
    src, stem = Path(it["path"]), Path(it["name"]).stem[:50]
    r = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height",
                        "-of", "csv=p=0", str(src)], capture_output=True, text=True, creationflags=NO_WINDOW)
    try:
        w, h = map(int, r.stdout.strip().split("\n")[0].split(",")[:2])
    except ValueError:
        raise studio.Problem("Could not read this clip.")
    ar = SHAPES[shape]
    if abs(ar - w / h) / ar < 0.03:
        raise studio.Problem(f"This clip is already {shape}.")
    if it["kind"] == "video" and float(it.get("duration") or 0) > 600:
        raise studio.Problem("Use a clip shorter than 10 minutes.")
    out_sz, inner, gen = _sizes(w, h, ar)
    key = hashlib.sha1(f"v2|{shape}|{prompt}|{float(t or 0):.1f}".encode()).hexdigest()[:8]
    folder = OUT / mid
    folder.mkdir(parents=True, exist_ok=True)
    tag = shape.replace(":", "x")
    if it["kind"] == "image":
        out = folder / f"{stem} expanded {tag} {key}.png"
        if not out.exists():
            with _gpu:
                _outpaint(Image.open(src).convert("RGB"), out_sz, inner, gen, prompt).save(out)
        return studio.by_ai(studio.add_media(out, uid), "expand")
    out = folder / f"{stem} expanded {tag} {key}.mp4"
    if not out.exists():
        frame_p = folder / f"expand-frame-{key}.png"
        _run(["ffmpeg", "-v", "error", "-y", "-ss", f"{max(0.0, min(float(t or 0), float(it.get('duration') or 0) - 0.05)):.3f}",
              "-i", str(src), "-frames:v", "1", str(frame_p)], "read that frame")
        bg_p, mask_p, tmp = folder / f"expand-bg-{key}.png", folder / f"expand-mask-{key}.png", folder / "expand.part.mp4"
        try:
            with _gpu:
                _outpaint(Image.open(frame_p).convert("RGB"), out_sz, inner, gen, prompt).save(bg_p)
            (ow, oh), (ix, iy, iw, ih) = out_sz, inner
            _feather(iw, ih, max(6, round(min(iw, ih) * 0.05))).save(mask_p)
            dur = f"{float(it.get('duration') or 0) + 0.1:.3f}"  # looped pictures must end, or ffmpeg waits for them forever
            _run(["ffmpeg", "-v", "error", "-y", "-loop", "1", "-t", dur, "-i", str(bg_p), "-i", str(src), "-loop", "1", "-t", dur, "-i", str(mask_p),
                  "-filter_complex", f"[1:v]scale={iw}:{ih},format=rgba[v];[2:v]format=gray[m];[v][m]alphamerge[fg];"
                                     f"[0:v][fg]overlay={ix}:{iy}:shortest=1,format=yuv420p[o]",
                  "-map", "[o]", "-map", "1:a?", "-c:v", "libx264", "-preset", "veryfast", "-crf", "17", "-c:a", "copy", str(tmp)],
                 "make the expanded video")
            os.replace(tmp, out)
        finally:
            for p in (frame_p, mask_p, tmp):
                p.unlink(missing_ok=True)
            bg_p.unlink(missing_ok=True)
    return studio.by_ai(studio.add_media(out, uid), "expand")


# ── AI video: text to a short clip (Wan2.1 1.3B), in its own process with a newer diffusers ──
RUNTIME = DATA / "runtime" / "wan"
RUNTIME_PKGS = [  # pinned with the wheel hashes from PyPI; installed with --no-deps (the rest is already in .venv)
    ("diffusers==0.35.2", "d50d5e74fdd6dcf55e5c1d304bc52cc7c2659abd1752740d736d7b54078b4db5"),
    ("accelerate==1.10.1", "3621cff60b9a27ce798857ece05e2b9f56fcc71631cfb31ccf71f0359c311f11"),
    ("ftfy==6.3.1", "7c70eb532015cd2f9adb53f101fb6c7945988d023a085d127d1573dc49dd0083"),
    ("wcwidth==0.2.13", "3da69048e4540d84af32131829ff948f1e022c1c6bdb8d6102117aac784f6859"),
]
VIDEO_SIZES = {"16:9": (832, 480), "9:16": (480, 832), "1:1": (624, 624)}
VIDEO_FRAMES = {2: 33, 3: 49, 5: 81}  # 16 frames a second
VIDEO_NEG = ("blurry, low quality, worst quality, distorted, deformed, bad anatomy, extra limbs, text, letters, watermark, "
             "logo, static picture, still frame, overexposed, jpeg artifacts")
_vjobs: dict[str, dict] = {}


def _runtime_ok() -> bool:
    import importlib.metadata as md
    try:
        found = {d.metadata["Name"].lower(): d.version for d in md.distributions(path=[str(RUNTIME)])}
    except Exception:  # noqa: BLE001
        return False
    return all(found.get(p.split("==")[0]) == p.split("==")[1] for p, _ in RUNTIME_PKGS)


def _runtime() -> Path:
    """The newer diffusers for Wan, in data/runtime/wan (only this video process uses it)."""
    if _runtime_ok():
        return RUNTIME
    import shutil
    uv = shutil.which("uv") or next((str(p) for p in (Path.home() / ".local" / "bin" / "uv.exe",
                                                    Path(os.environ.get("LOCALAPPDATA", "")) / "Programs" / "uv" / "uv.exe") if p.is_file()), "")
    if not uv:
        raise studio.Problem("The AI video helper needs uv (it comes with Fulato Studio's installer). Run the installer again.")
    RUNTIME.mkdir(parents=True, exist_ok=True)
    req = RUNTIME.parent / "wan-requirements.txt"
    req.write_text("".join(f"{p} --hash=sha256:{h}\n" for p, h in RUNTIME_PKGS), encoding="utf-8")
    r = subprocess.run([uv, "pip", "install", "--python", sys.executable, "--target", str(RUNTIME), "--no-deps", "--require-hashes",
                        "-r", str(req)], capture_output=True, text=True, creationflags=NO_WINDOW)
    if r.returncode or not _runtime_ok():
        raise studio.Problem("Could not set up the AI video helper: " + (r.stderr.strip()[-200:] or "unknown error"))
    return RUNTIME


def video_job(uid: str) -> dict | None:
    j = _vjobs.get(uid)
    return {k: v for k, v in j.items() if k != "proc"} if j else None


def make_video(prompt: str, shape: str, seconds: int, uid: str, admin: bool) -> dict:
    """Start making a clip from text; poll video_job for progress. One at a time on this PC."""
    import hashlib
    import json
    import secrets
    import time
    prompt = " ".join(str(prompt or "").split())[:500]
    if len(prompt) < 3:
        raise studio.Problem("Describe the video first.")
    if shape not in VIDEO_SIZES or int(seconds) not in VIDEO_FRAMES:
        raise studio.Problem("Pick a shape and a length.")
    if any(j["status"] == "running" for j in _vjobs.values()):
        raise studio.Problem("Another AI video is being made on this PC. Try again when it is done.")
    model = _fchecked("video")
    rt = _runtime()
    w, h = VIDEO_SIZES[shape]
    frames, steps = VIDEO_FRAMES[int(seconds)], 25
    key = hashlib.sha1(f"{prompt}|{shape}|{seconds}".encode()).hexdigest()[:8]
    folder = OUT / "aivideo"
    folder.mkdir(parents=True, exist_ok=True)
    name = "".join(ch if ch.isalnum() or ch in " -" else " " for ch in prompt[:32]).strip() or "clip"
    out = folder / f"AI video {name} {key}.mp4"
    job = {"id": secrets.token_hex(6), "status": "running", "step": 0, "n": steps, "seconds": int(seconds), "prompt": prompt,
           "error": "", "media": None, "started": time.time()}
    _vjobs[uid] = job

    def run():
        try:
            if not out.exists():
                tmp = folder / f"{key}.part.mp4"
                env = {**os.environ, "PYTHONPATH": str(rt) + os.pathsep + os.environ.get("PYTHONPATH", ""), "HF_HUB_OFFLINE": "1",
                       "PYTHONIOENCODING": "utf-8"}
                with _gpu:
                    proc = subprocess.Popen([sys.executable, "-m", "fulato_studio.wan_run"], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                            stderr=subprocess.PIPE, text=True, env=env, cwd=str(Path(__file__).resolve().parent.parent),
                                            creationflags=NO_WINDOW)
                    proc.stdin.write(json.dumps({"model": str(model), "prompt": prompt, "negative": VIDEO_NEG, "w": w, "h": h,
                                                 "frames": frames, "steps": steps, "seed": int(key, 16) % 100000, "out": str(tmp)}))
                    proc.stdin.close()
                    for line in proc.stdout:
                        bits = line.split()
                        if len(bits) == 3 and bits[0] == "step":
                            job["step"], job["n"] = int(bits[1]), int(bits[2])
                    err = proc.stderr.read()
                    if proc.wait() or not tmp.exists():
                        tmp.unlink(missing_ok=True)
                        raise studio.Problem("Could not make the video: " + (err.strip().splitlines() or ["unknown error"])[-1][:200])
                os.replace(tmp, out)
            job["media"] = studio.by_ai(studio.add_media(out, uid), "video")
            job["status"] = "done"
        except Exception as e:  # noqa: BLE001 - shown in the app
            job["status"], job["error"] = "error", (str(e) or "Could not make the video.")[:240]
    threading.Thread(target=run, daemon=True).start()
    return video_job(uid)

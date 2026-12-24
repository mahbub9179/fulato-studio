"""Mouth: offline text-to-speech. Bengali uses chatterbox-bangla on the GPU, English uses Kokoro."""
from __future__ import annotations

import importlib
import logging
import queue
import re
import sys
import threading
import time
import types

import numpy as np

from . import compat  # noqa: F401  (pkg_resources shim: the Bengali voice's watermarker needs it)
from .bn_text import normalize
from .config import ROOT, path

log = logging.getLogger("fulato_studio.mouth")
ONLINE_TTS_TIMEOUT = 3.0
ONLINE_COOLDOWN = 300.0
BN_CHARS = re.compile(r"[\u0980-\u09ff]")
LATIN = re.compile(r"[A-Za-z]")


SCRIPTS = [("bn", "\u0980-\u09ff"), ("hi", "ऀ-ॿ"), ("ar", "؀-ۿ"), ("ja", "぀-ヿ"),
           ("ko", "가-힯"), ("zh", "一-鿿"), ("ru", "Ѐ-ӿ"), ("th", "฀-๿"),
           ("ta", "஀-௿"), ("te", "ఀ-౿"), ("gu", "઀-૿"), ("pa", "਀-੿"),
           ("el", "Ͱ-Ͽ"), ("he", "֐-׿"), ("kn", "ಀ-೿"), ("ml", "ഀ-ൿ")]
SCRIPT_RE = [(code, re.compile(f"[{rng}]")) for code, rng in SCRIPTS]
# Offline Kokoro voices for languages other than English: (voice, language code)
KOKORO_LANG = {"es": ("ef_dora", "es"), "fr": ("ff_siwis", "fr-fr"), "hi": ("hf_alpha", "hi"), "it": ("if_sara", "it"),
               "pt": ("pf_dora", "pt-br"), "ja": ("jf_alpha", "ja"), "zh": ("zf_xiaobei", "cmn")}


def text_lang(text: str, hint: str = "") -> str:
    """Language of a reply from its script; Latin text uses the language the user last spoke (or English)."""
    counts = [(len(rx.findall(text)), code) for code, rx in SCRIPT_RE]
    n, code = max(counts)
    if n and n >= len(LATIN.findall(text)) * 0.5:
        if code == "ar" and hint in ("ur", "fa", "ps"):
            return hint
        if code == "zh" and hint == "ja":
            return "ja"
        return code
    return hint if hint and hint not in dict(SCRIPTS) else "en"


def is_bangla(text: str) -> bool:
    b, l = len(BN_CHARS.findall(text)), len(LATIN.findall(text))
    return b > 0 and b >= l * 0.5


def sentences(text: str) -> list[str]:
    parts = [p.strip() for p in re.split(r"(?<=[।!?.])\s+|(?<=[。！？])|\n+", text) if p.strip()]
    out = []
    for p in parts:  # chatterbox works best on pieces under ~180 characters
        while len(p) > 180:
            cut = max(p.rfind(",", 0, 180), p.rfind(" ", 0, 180))
            cut = cut if cut > 40 else 180
            out.append(p[:cut + 1].strip())
            p = p[cut + 1:].strip()
        if p:
            out.append(p)
    return out


class Speaker:
    def __init__(self, cfg: dict, listener=None):
        self.cfg, self.listener = cfg, listener
        self.kokoro = None
        self.bn = None
        self.bn_error = ""
        self.bn_ready = threading.Event()
        self._stop = threading.Event()
        self._playing = threading.Event()
        self.saying = ""  # the last words sent to the speakers
        self.interrupted = None  # called when somebody talks over an answer (core.Assistant.interrupted)
        self._gpu = threading.Lock()
        self._online_down_until: float = 0.0
        threading.Thread(target=self._load_bn, daemon=True, name="load-bangla-voice").start()
        threading.Thread(target=self._preload_kokoro, daemon=True, name="load-kokoro-voice").start()

    # ── loading ─────────────────────────────────────────────────────────────
    def _load_bn(self):
        kit = ROOT / "vendor" / "chatterbox-finetuning" / "src" / "chatterbox_"
        if not kit.is_dir():
            self.bn_error = "its code is not installed"
            self.bn_ready.set()
            return
        try:
            import torch
            pkg = types.ModuleType("cbx")
            pkg.__path__ = [str(kit)]
            sys.modules["cbx"] = pkg
            tts_mod = importlib.import_module("cbx.tts")
            from cbx.models.t3.modules.t3_config import T3Config
            from safetensors.torch import load_file

            ck = path(self.cfg["tts"]["bn"]["model"])
            dev = "cuda" if torch.cuda.is_available() else "cpu"
            ve = tts_mod.VoiceEncoder()
            ve.load_state_dict(load_file(ck / "ve.safetensors"))
            ve.to(dev).eval()
            st = load_file(ck / "t3_cfg.safetensors")
            if "model" in st:
                st = st["model"][0]
            t3 = tts_mod.T3(hp=T3Config(text_tokens_dict_size=st["text_emb.weight"].shape[0]))
            t3.load_state_dict(st)
            t3.to(dev).eval()
            s3 = tts_mod.S3Gen()
            s3.load_state_dict(load_file(ck / "s3gen.safetensors"), strict=False)
            s3.to(dev).eval()
            tok = tts_mod.EnTokenizer(str(ck / "tokenizer.json"))
            conds = tts_mod.Conditionals.load(ck / "conds.pt", map_location=None if dev == "cuda" else "cpu").to(dev)
            self.bn = tts_mod.ChatterboxTTS(t3, s3, ve, tok, dev, conds=conds)
            log.info("Bengali voice ready")
        except Exception as e:
            self.bn_error = f"{type(e).__name__}: {e}"
            log.exception("Bengali voice failed to load")
        finally:
            self.bn_ready.set()

    def _preload_kokoro(self) -> None:
        from . import voices
        try:
            if voices.ready(path(self.cfg["tts"]["en"]["model"])):  # what is not there yet loads when somebody wants to hear it
                self._load_kokoro()
        except Exception as e:
            log.warning("Kokoro voice preload skipped: %s", e)

    def _load_kokoro(self):
        if self.kokoro is None:
            import onnxruntime
            from kokoro_onnx import Kokoro

            from . import studio, voices
            onnxruntime.disable_telemetry_events()
            d = path(self.cfg["tts"]["en"]["model"])
            if says := voices.need(d):
                raise studio.Problem(says)
            self.kokoro = Kokoro(str(d / "kokoro-v1.0.onnx"), str(d / "voices-v1.0.bin"))
        return self.kokoro

    # ── synthesis ───────────────────────────────────────────────────────────
    def pronounce(self, text: str) -> str:
        """Say the assistant's name the right way: its Bengali spelling in Bengali, a phonetic spelling in English."""
        name = str(self.cfg.get("name", "")).strip()
        if not name:
            return text
        say = self.cfg.get("name_bn") if is_bangla(text) else self.cfg.get("name_say_en")
        if say:
            text = re.sub(r"(?i)(?<![A-Za-z])" + re.escape(name) + r"(?![A-Za-z])", say, text)
        return text

    def synth(self, text: str, online: bool = False) -> tuple[np.ndarray, int]:
        text = re.sub(r"[*#`_>~]+", "", text)
        text = re.sub(r"[\U0001F000-\U0001FAFF\u2600-\u27BF\uFE0F]", "", text).strip()  # emoji are not spoken
        if not text:
            return np.zeros(1200, dtype=np.float32), 24000
        wav, sr = self._synth_raw(text, online)
        return self._master(wav), sr

    def _master(self, wav: np.ndarray) -> np.ndarray:
        """Make every voice equally loud and clear: level to about -15 dBFS, then a soft limiter for the peaks."""
        wav = np.asarray(wav, dtype=np.float32).reshape(-1)
        if wav.size < 10:
            return wav
        wav = wav - float(wav.mean())
        rms = float(np.sqrt(np.mean(wav ** 2)))
        gain = max(0.4, min(2.0, float(self.cfg.get("voice_gain", 100)) / 100))
        if rms > 1e-5:
            wav = wav * (10 ** (-15 / 20) * gain / rms)
        wav = np.tanh(wav * 1.15) / np.tanh(1.15)
        peak = float(np.max(np.abs(wav)))
        return (wav * (0.97 / peak) if peak > 0.97 else wav).astype(np.float32)

    def _rate(self) -> int:
        """How much faster than normal to speak, in percent (Settings > Voice)."""
        return max(-20, min(40, int(self.cfg.get("voice_rate", 8))))

    def _gemini_key(self) -> str:
        if not self.cfg.get("premium_voice"):
            return ""
        from . import providers
        p = next((p for p in providers._load()["providers"] if p.get("preset") == "gemini" and p.get("api_key")), None)
        return p["api_key"] if p else ""

    def _synth_gemini(self, text: str, key: str) -> tuple[np.ndarray, int]:
        """Google's expressive voice (needs a Gemini API key in Settings > APIs; has a free tier)."""
        import base64
        import json as _json
        import urllib.request
        model = self.cfg.get("premium_voice_model", "gemini-2.5-flash-preview-tts")
        voice = self.cfg.get("premium_voice_name", "Puck")
        body = {"contents": [{"parts": [{"text": "Say this like a warm, lively friend talking naturally, with real "
                                          "feeling and a quick conversational pace: " + text}]}],
                "generationConfig": {"responseModalities": ["AUDIO"], "speechConfig": {
                    "voiceConfig": {"prebuiltVoiceConfig": {"voiceName": voice}}}}}
        req = urllib.request.Request(f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent",
                                     data=_json.dumps(body).encode(), headers={"Content-Type": "application/json",
                                                                               "x-goog-api-key": key})
        with urllib.request.urlopen(req, timeout=25) as r:
            d = _json.loads(r.read())
        pcm = base64.b64decode(d["candidates"][0]["content"]["parts"][0]["inlineData"]["data"])
        return np.frombuffer(pcm, dtype="<i2").astype(np.float32) / 32768.0, 24000

    def _synth_raw(self, text: str, online: bool = False) -> tuple[np.ndarray, int]:
        text = self.pronounce(text)
        o = self.cfg.get("online", {})
        lang = text_lang(text, getattr(self, "lang_hint", ""))
        offline_ok = lang in ("bn", "en") or lang in KOKORO_LANG
        key = self._gemini_key() if online else ""
        if key:
            try:
                return self._synth_gemini(text, key)
            except Exception as e:
                log.warning("premium voice failed, using the normal voice: %s", e)
        online_ready = online and (not offline_ok or time.monotonic() >= self._online_down_until)
        if online_ready and (o.get("voices") or not offline_ok):
            try:
                voice = {"bn": o.get("bn_voice"), "en": o.get("en_voice")}.get(lang) or self._edge_voice(lang)
                if voice:
                    wav, sr = self._synth_online(text, voice)
                    self._online_down_until = 0.0
                    return wav, sr
            except Exception as e:
                if offline_ok:
                    self._online_down_until = time.monotonic() + ONLINE_COOLDOWN
                    log.warning("online voice failed (cooling down %ds), using offline voice: %s", int(ONLINE_COOLDOWN), e)
                else:
                    log.warning("online voice failed, using offline voice: %s", e)
        if lang in KOKORO_LANG:
            try:
                voice, code = KOKORO_LANG[lang]
                samples, sr = self._load_kokoro().create(text, voice=voice, speed=1 + self._rate() / 100, lang=code)
                return samples.astype(np.float32), sr
            except Exception as e:
                log.warning("offline %s voice failed: %s", lang, e)
        if lang == "bn":
            self.bn_ready.wait(180)
            if self.bn is not None:
                return self._synth_bn(text)
            log.info("Bengali voice not here (%s); a Kokoro voice reads it", self.bn_error)
            try:  # an English voice can't read these letters at all
                samples, sr = self._load_kokoro().create(normalize(text), voice="hf_alpha", speed=1 + self._rate() / 100, lang="bn")
                return samples.astype(np.float32), sr
            except Exception as e:
                log.warning("offline bn voice failed: %s", e)
        return self._synth_en(text)

    def _synth_bn(self, text):
        import torch
        text = normalize(text).strip()
        if text and text[-1] not in "।.?!,;:":
            text += "।"  # without an end mark the voice swallows the last word or goes on with made-up ones
        for attempt in range(3):
            torch.manual_seed(1234 + attempt * 13)
            try:
                with self._gpu:
                    wav = self.bn.generate(text, exaggeration=0.5, cfg_weight=0.5, temperature=0.8)
                return wav.squeeze(0).cpu().numpy().astype(np.float32), self.bn.sr
            except RuntimeError as err:  # very short text can give no speech tokens
                if "Kernel size" not in str(err):
                    raise
        return np.zeros(2400, dtype=np.float32), 24000

    def _synth_en(self, text):
        voice = self.cfg["tts"]["en"].get("voice", "bm_george")
        lang = "en-gb" if voice[:1] == "b" else "en-us"
        samples, sr = self._load_kokoro().create(text, voice=voice, speed=1 + self._rate() / 100, lang=lang)
        return samples.astype(np.float32), sr

    _edge_cache: list = []

    def _edge_voice(self, lang: str) -> str | None:
        """An online neural voice for any language (Edge has 100+ languages)."""
        import asyncio

        import edge_tts
        if not Speaker._edge_cache:
            Speaker._edge_cache = asyncio.run(edge_tts.list_voices())
        vs = [v for v in Speaker._edge_cache if v["Locale"].lower().startswith(lang.lower() + "-")]
        return (vs[0]["ShortName"] if vs else None)

    def _synth_online(self, text, voice):
        import asyncio
        import io

        import edge_tts
        import soundfile as sf

        async def grab():
            data = b""
            r = self._rate()
            async for chunk in edge_tts.Communicate(text, voice, rate=f"{r:+d}%").stream():
                if chunk["type"] == "audio":
                    data += chunk["data"]
            return data

        raw = asyncio.run(asyncio.wait_for(grab(), timeout=ONLINE_TTS_TIMEOUT))
        if not raw:
            raise RuntimeError("empty online audio")
        wav, sr = sf.read(io.BytesIO(raw), dtype="float32")
        return (wav.mean(axis=1) if wav.ndim > 1 else wav), sr

    def render(self, text: str, online: bool = False) -> bytes:
        """The whole reply as WAV bytes (for the phone app)."""
        import io

        import soundfile as sf
        sr_out, parts = 24000, []
        for s in sentences(text):
            wav, sr = self.synth(s, online)
            if sr != sr_out:
                import librosa
                wav = librosa.resample(wav, orig_sr=sr, target_sr=sr_out)
            parts += [wav, np.zeros(int(0.15 * sr_out), dtype=np.float32)]
        buf = io.BytesIO()
        sf.write(buf, np.concatenate(parts) if parts else np.zeros(10, dtype=np.float32), sr_out, format="WAV")
        return buf.getvalue()

    # ── speaking ────────────────────────────────────────────────────────────
    def stop(self):
        """Silent at once, also in the middle of a sentence."""
        self._stop.set()
        if self._playing.is_set():
            import sounddevice as sd
            sd.stop()

    def say(self, text: str, online: bool = False) -> None:
        """Speak text. The next sentence is generated while the current one plays."""
        parts = sentences(text)
        if parts:
            self._speak(iter(parts), online)

    def say_stream(self, chunks: "queue.Queue", online: bool = False, on_start=None) -> None:
        """Speak a reply while it is still being written: each finished sentence is spoken right away.
        chunks gives pieces of text and then None."""
        def pieces():
            buf, first = "", True
            while True:
                c = chunks.get()
                if c is None:
                    break
                buf += c
                while True:
                    m = re.search(r"[।。！？]+|[!?.]+[\s\"')\]]+|\n+", buf)
                    cut = m.end() if m else 0
                    if not cut and first and len(buf) > 55:  # start talking sooner: break a long first sentence
                        c2 = re.search(r"[,;:—]\s", buf[25:])
                        cut = c2.end() + 25 if c2 else 0
                    if not cut:
                        break
                    part, buf = buf[:cut].strip(), buf[cut:]
                    if part:
                        first = False
                        yield from sentences(part)
            if buf.strip():
                yield from sentences(buf)
        self._speak(pieces(), online, on_start)

    def _speak(self, parts, online: bool, on_start=None) -> None:
        import sounddevice as sd

        self._stop.clear()
        q: queue.Queue = queue.Queue(maxsize=3)

        def produce():
            for p in parts:
                if self._stop.is_set():
                    break
                try:
                    q.put((p, *self.synth(p, online)))
                except Exception:
                    log.exception("speech synthesis failed for %r", p)
            q.put(None)

        threading.Thread(target=produce, daemon=True).start()
        if self.listener:
            self.listener.mute(guard=(lambda: self.saying, self.interrupted) if self.interrupted else None)
        self.saying = ""
        try:
            while True:
                item = q.get()
                if item is None or self._stop.is_set():
                    break
                text, wav, sr = item
                self.saying = f"{self.saying} {text}"[-600:]  # what the microphone may be hearing back
                if on_start:
                    on_start()
                    on_start = None
                self._playing.set()
                sd.play(wav, sr)
                if self._stop.is_set():  # stopped in the moment between the two
                    break
                sd.wait()
        finally:
            self._playing.clear()
            sd.stop()
            time.sleep(0.3)  # let the room echo die down before listening again
            if self.listener:
                self.listener.unmute()

"""Draws a page or a whole film into a video file.

One encoder gets every frame in order. Where a frame comes from is decided moment by moment:
  base   plain footage, straight from FFmpeg, with or without a short dissolve;
  under  see-through videos that only stand there, such as scenes: FFmpeg reads them and they are laid over the base;
  page   a picture of the whole page, for moments with effects, moves or blending;
  top    transparent pictures of the titles only, laid over the base. A title that stands still is drawn once.
Several browser tabs draw different moments at the same time. Nothing is written to disk on the way."""
from __future__ import annotations

import base64
import io
import json
import math
import os
import queue
import re
import secrets
import subprocess
import threading
import time
import urllib.parse
from collections import deque
from fractions import Fraction
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from socketserver import TCPServer
from pathlib import Path

import numpy as np

from .. import sandbox, studio_fast
from .browser import NO_WINDOW, Browser, BrowserError, NoAnswer, Page, kill

CLOCK = "\n;".join(Path(__file__).with_name(f"{n}.js").read_text(encoding="utf-8") for n in ("clock", "mount", "kit"))  # the clock, pages inside a page, and what blocks are made with
FONTS = Path(__file__).resolve().parents[1] / "fonts"
MIME = {".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
        ".webp": "image/webp", ".gif": "image/gif", ".avif": "image/avif", ".woff2": "font/woff2", ".woff": "font/woff", ".ttf": "font/ttf", ".otf": "font/otf", ".glb": "model/gltf-binary", ".gltf": "model/gltf+json", ".wasm": "application/wasm", ".hdr": "application/octet-stream"}
MEDIA = {".mp4", ".mov", ".webm", ".mkv", ".m4v", ".mp3", ".wav", ".m4a", ".aac", ".ogg", ".flac"}  # the engine reads these itself, the page never does
UNDER = 240  # frames of the base in one part while see-through videos lie on it, so that several are mixed at the same time
CHUNK, CHUNK_VIDEO = 12, 30  # pictures one worker makes in a row: few, so that all end at nearly the same time; more where a video has to be opened again for each part
FIRST = 15  # seconds until a page that gives no first picture is opened again in another browser
ENC_STILL, ALL_STILL = 180, 600  # seconds: an encoder that takes no picture for so long, or a film that gets none, is stopped. Nothing waits for ever
SHARE = 3  # workers that share one browser: each has its own page, and while one waits for its picture the others draw


def many(gpu: bool = True) -> int:
    """How many workers draw at the same time. With graphics hardware they mostly wait for the picture, without it each one fills a processor core and more."""
    n = os.cpu_count() or 4
    return max(1, min(8, n // 2)) if gpu else max(1, min(6, n // 3))


class Stopped(Exception):
    pass


def rate(fps: float) -> Fraction:
    """29.97 means 30000/1001, and so on."""
    for n in (24, 30, 48, 60, 120):
        if abs(fps - n * 1000 / 1001) < 0.006:
            return Fraction(n * 1000, 1001)
    return Fraction(fps).limit_denominator(1000)


def ffprobe(path: Path) -> dict:
    r = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=codec_name,width,height,pix_fmt,color_space,color_transfer,color_range,sample_aspect_ratio,avg_frame_rate,duration:format=duration:stream_tags=alpha_mode:stream_side_data=rotation", "-of", "json", str(path)],
                       capture_output=True, text=True, errors="ignore", creationflags=NO_WINDOW, timeout=60)
    d = json.loads(r.stdout or "{}")
    s = (d.get("streams") or [{}])[0]
    a, _, b = str(s.get("avg_frame_rate") or "").partition("/")
    w, h = int(s.get("width") or 0), int(s.get("height") or 0)
    if not w or not h:
        raise RuntimeError(f"{path.name} has no picture that can be read.")
    if any(abs(float(d.get("rotation") or 0)) % 180 == 90 for d in s.get("side_data_list") or []):
        w, h = h, w
    turn = next((round(-float(d["rotation"])) % 360 for d in s.get("side_data_list") or [] if d.get("rotation")), 0)  # clockwise
    hdr = s.get("color_transfer") in ("arib-std-b67", "smpte2084")  # its frames come as normal colors, see Feed
    pix = s.get("pix_fmt") or ""
    vp = s.get("codec_name") in ("vp8", "vp9") and (s.get("tags") or {}).get("alpha_mode") == "1"
    space = s.get("color_space") or "unknown"
    return {"w": w, "h": h, "codec": s.get("codec_name"), "clear": vp or bool(re.match(r"yuva|rgba|argb|bgra|abgr|gbrap|ya\d|pal8", pix)), "vp": vp, "rgb": bool(re.match(r"rgb|bgr|gbr|argb|abgr|pal8", pix)),
            "hdr": hdr, "turn": turn, "matrix": "bt709" if hdr else "bt601" if space in ("smpte170m", "bt470bg") or (space == "unknown" and min(w, h) < 720) else "bt2020" if space.startswith("bt2020") else "bt709", "full": not hdr and (s.get("color_range") == "pc" or pix.startswith("yuvj")),
            "dur": float(next((x for x in (s.get("duration"), (d.get("format") or {}).get("duration")) if x and x != "N/A"), 0)), "step": float(b or 1) / float(a) if a.strip("0") else 0.04}


class Pix:
    """How a frame lies in memory: planes of numbers, as the encoder wants them."""

    def __init__(self, name: str, w: int, h: int):
        self.name, self.w, self.h = name, w, h
        self.deep = 10 if "10le" in name else 8
        self.type = np.uint16 if self.deep > 8 else np.uint8
        self.sx, self.sy = (2, 2) if "420" in name else (2, 1) if "422" in name else (1, 1)
        self.packed = name == "rgba"
        a, b = w * h, (w // self.sx) * (h // self.sy)
        self.size = (a * 4 if self.packed else (a + 2 * b) * (2 if self.deep > 8 else 1))
        self.cut = (a, a + b, a + 2 * b)

    def planes(self, f: np.ndarray) -> list:
        x = f.view(self.type)
        a, b, c = self.cut
        return [x[:a].reshape(self.h, self.w), x[a:b].reshape(self.h // self.sy, self.w // self.sx), x[b:c].reshape(self.h // self.sy, self.w // self.sx)]


def tv(pix: str, matrix: str = "auto", full: bool | None = None) -> str:
    """The end of a filter chain: BT.709, TV range, in the encoder's layout."""
    if pix == "rgba":
        return "format=rgba"
    src = "" if matrix == "auto" else f":in_color_matrix={matrix}" + ("" if full is None else f":in_range={'pc' if full else 'tv'}")
    return f"scale=out_color_matrix=bt709:out_range=tv{src}:flags=bicubic+accurate_rnd+full_chroma_int,format={pix}"


class Feed:
    """The frames of one file, one after another, at the film's own rate."""

    def __init__(self, job: "Job", src: Path, info: dict, at: float, speed: float, vf: str, pix: str, size: int, still: bool = False, to: tuple = ()):
        self.size, self.n, self.last, self.job, self.ways = size, -1, None, job, []
        back = 0 if still else min(at, 2.5 * info["step"] + 0.004)  # opened a little earlier: the picture that is on the screen at `at` began before it
        big = info["w"] * info["h"] > 2100000 and not info["clear"]
        # a thousandth late: a picture halfway between two frames (60 in a second, a film of 30) then always goes to the same side, however its file rounds times.
        # Single pictures are asked for in much finer steps (stills.FINE): each is the one the film itself has at that moment, so they come half a frame of the film sooner
        sooner = (0.5 / job.film_fps - 0.5 / float(job.fps)) * speed if job.fps > 240 else 0
        when = "" if still else f"settb=1/90000,setpts=(PTS-{back + sooner - 0.001:.6f}/TB)/{speed:.6f},fps=fps={job.fps}:start_time=0:round=near"
        if info.get("hdr") and not still:  # in normal colors, at the size it is shown, and only the frames of the film
            w, h = (min(to[0], info["w"]), min(to[1], info["h"])) if to else (info["w"], info["h"])
            self.ways = [["ffmpeg", "-v", "error", "-nostdin", *pre, "-ss", f"{at - back:.6f}", "-i", str(src), "-map", "0:v:0", "-an", "-sn", "-vf", f"{chain},{vf}", "-f", "rawvideo", "-pix_fmt", pix, "pipe:1"]
                         for pre, chain in studio_fast.hdr_ways(w, h, info["turn"], when, job.pix.deep > 8)]
            self.p = None
            return self.open()
        self.p = job.start(["ffmpeg", "-v", "error", "-nostdin", *(["-hwaccel", "auto"] if big and not still else []), *(["-c:v", {"vp8": "libvpx", "vp9": "libvpx-vp9"}[info["codec"]]] if info["vp"] else []),
                            *([] if still else ["-ss", f"{at - back:.6f}"]), "-i", str(src), "-map", "0:v:0", "-an", "-sn",
                            "-vf", when + ("," if when else "") + vf, *(["-frames:v", "1"] if still else []), "-f", "rawvideo", "-pix_fmt", pix, "pipe:1"], stdout=subprocess.PIPE, cwd=job.folder)

    def open(self) -> None:
        self.p = self.job.start(self.ways[min(self.job.hdr_way, len(self.ways) - 1)], stdout=subprocess.PIPE, cwd=self.job.folder)

    def next(self) -> np.ndarray:
        f = np.empty(self.size, np.uint8)
        v, got = memoryview(f), 0
        while self.p and got < self.size:
            k = self.p.stdout.readinto(v[got:])
            if not k:
                if self.n < 0 and not got and self.ways and not self.job.halt.is_set():  # this computer can't do it that way: the next one, for the rest of the film too
                    way = self.ways.index(self.p.args)
                    self.close()
                    if way + 1 < len(self.ways):
                        self.job.hdr_way = max(self.job.hdr_way, way + 1)
                        self.open()
                        continue
                break
            got += k
        self.n += 1
        if got < self.size:  # the file is shorter than its place in the film: the last picture stays
            self.close()
            if self.last is None:
                raise RuntimeError("A video could not be read: " + Path(str(self.job.said.get(id(self), ""))).name)
            self.last = self.last.copy()  # titles are laid over it in place
            return self.last
        self.last = f
        return f

    def get(self, n: int) -> np.ndarray:
        while self.n < n:
            self.next()
        return self.last

    def close(self) -> None:
        if self.p:
            self.job.end(self.p)
            self.p = None


class Layer:
    """One transparent picture, ready to be laid over a frame: only the part of it that shows something."""

    def __init__(self, png: bytes, pix: Pix):
        from PIL import Image
        im = Image.open(io.BytesIO(png))
        box = im.getchannel("A").getbbox() if im.mode == "RGBA" else (0, 0, *im.size)
        self.empty = not box
        if self.empty:
            return
        x0, y0, x1, y1 = box[0] // 2 * 2, box[1] // 2 * 2, min(pix.w, -(-box[2] // 2) * 2), min(pix.h, -(-box[3] // 2) * 2)
        a = np.asarray(im.convert("RGBA").crop((x0, y0, x1, y1)), np.float32)
        al, up = a[..., 3] / 255, 1 << (pix.deep - 8)
        r, g, b = (a[..., i] * al for i in range(3))
        y = 0.2126 * r + 0.7152 * g + 0.0722 * b
        self.wide = np.uint32 if pix.deep > 8 else np.uint16
        self.parts = [self._part(16 * al + y * (219 / 255), al, up, x0, y0)]
        for c in (128 * al + (b - y) / 1.8556 * (224 / 255), 128 * al + (r - y) / 1.5748 * (224 / 255)):
            self.parts.append(self._part(self._half(c, pix), self._half(al, pix), up, x0 // pix.sx, y0 // pix.sy))

    @staticmethod
    def _half(v: np.ndarray, pix: Pix) -> np.ndarray:
        if pix.sx == 2:
            v = (v[:, ::2] + v[:, 1::2]) / 2
        return (v[::2] + v[1::2]) / 2 if pix.sy == 2 else v

    def _part(self, v, al, up, x, y):
        ia = np.rint((1 - al) * 256)
        return x, y, ia.astype(self.wide), np.clip(np.rint(v * up * 256), 0, None).astype(self.wide)

    def over(self, planes: list) -> None:
        for pl, (x, y, ia, c) in zip(planes, self.parts):
            q = pl[y:y + ia.shape[0], x:x + ia.shape[1]]
            t = q * ia
            t += c
            t >>= 8
            q[...] = t


SAFE = 30  # seconds: a long film is written in parts of this length, so that an export that was stopped goes on where it was


class EncoderStopped(RuntimeError):
    """The graphics card gave up. The processor can still make the film."""


class Job:
    def __init__(self, folder: Path, out: Path, fps: float = 30, a: float = 0, b: float | None = None, scale: float = 1, fmt: str = "mp4", alpha: bool = False, quality: str = "looks", profile: str = "", tabs: int = 0, gpu: bool = True, tell=None, codec: str = "h264", bits: str = "", keep: Path | None = None, mark: str = "", soft: bool = False, only: tuple = ()):
        self.folder, self.out, self.fps, self.scale, self.fmt, self.alpha, self.quality, self.profile, self.gpu = Path(folder).resolve(), Path(out), rate(fps), scale, fmt, alpha, quality, profile, gpu
        self.codec, self.bits, self.keep, self.mark, self.soft, self.only, self.kept, self.using = codec, bits, keep, mark, soft, tuple(only), 0, ""
        self.tell, self.halt, self.procs, self.lock, self.said, self.errors = tell or (lambda *_: None), threading.Event(), set(), threading.Lock(), {}, []
        page = (self.folder / "index.html").read_text(encoding="utf-8")
        f = self.folder / "film.json"
        self.film = json.loads(f.read_text(encoding="utf-8")) if f.is_file() else None
        size = self.film or root_of(page)
        self.w, self.h, self.total = int(size["w"]), int(size["h"]), float(size["total"])
        self.film_fps = float(m[1]) if (m := re.search(r'data-fps="(\d+(?:\.\d+)?)"', page)) else 30.0
        self.chunk = CHUNK_VIDEO if "<video" in page else CHUNK
        self.a, self.b = max(0.0, a), min(self.total, b) if b else self.total
        self.count = max(1, round((self.b - self.a) * self.fps))
        self.W, self.H = round(self.w * scale) // 2 * 2, round(self.h * scale) // 2 * 2
        see = alpha or fmt in ("webm-alpha", "png")
        self.pix = Pix("rgba" if see else "yuv422p10le" if fmt == "mov" else "yuv420p", self.W, self.H)
        self.tabs = tabs or many(gpu)
        self.again = False  # a page gave no picture and was opened again: from then on with more patience
        self.token, self.feeds, self.info = secrets.token_hex(8), {}, {}
        self.hdr_way = 0  # the first of studio_fast.hdr_ways that works here
        self.took = {"base": 0, "page": 0, "top": 0, "drawn": 0}

    # ── programs and files ──
    def start(self, args: list, **kw) -> subprocess.Popen:
        if self.halt.is_set():
            raise Stopped
        p = subprocess.Popen(args, creationflags=NO_WINDOW, **{"stderr": subprocess.DEVNULL, "stdin": subprocess.DEVNULL, **kw})
        try:
            sandbox.end_with_us(p)
        except Exception:
            pass
        with self.lock:
            self.procs.add(p)
        return p

    def end(self, p: subprocess.Popen) -> None:
        with self.lock:
            self.procs.discard(p)
        try:
            sandbox.kill(p)
            p.wait(10)
        except (OSError, subprocess.TimeoutExpired):
            pass
        for s in (p.stdout, p.stdin):
            try:
                s and s.close()
            except OSError:
                pass

    def probe(self, src: Path) -> dict:
        with self.lock:
            got = self.info.get(src)
        if not got:
            got = ffprobe(src)
            with self.lock:
                self.info[src] = got
        return got

    def steady(self, look):
        """Runs `look`, which reads files of this page. A page whose files can be replaced meanwhile has its own (scene_link)."""
        return look()

    def file(self, rel: str) -> Path | None:
        """A file of this page and nothing else on the computer."""
        p = self.folder / urllib.parse.unquote(rel.split("?")[0].split("#")[0]).lstrip("/")
        return p if ".." not in p.relative_to(self.folder).parts and p.is_file() else None

    # ── what is drawn how ──
    def recipe(self, n: int) -> tuple:
        f = self.film
        t = self.a + n / self.fps
        if not f or self.pix.packed:
            return ("page",)
        e = 1e-4
        if any(x - e <= t < y - e for x, y in f["page"]):
            return ("page",)
        on = [c for c in f["clips"] if c["a"] - e <= t < c["b"] - e and not c["off"]]
        if not on:
            return ("base",)
        c = on[-1]
        both = c.get("fade") and t < c["a"] + c["fade"] - e
        need = on[-2:] if both else [c]
        if any(not x["simple"] or (x["drawn"] and not x.get("table")) for x in need):
            return ("page",)
        return ("base", *(x["i"] for x in need), *(["fade"] if both else []))

    def tops(self, n: int) -> int:
        """0: nothing over the clips, 1: titles, 2: titles or pictures that move by themselves."""
        t = self.a + n / self.fps
        return max((2 if m else 1 for x, y, m in self.film["top"] if x - 1e-4 <= t < y - 1e-4), default=0) if self.film else 0

    def unders(self, n: int) -> tuple:
        """The see-through videos that lie on the clips now, the lowest first."""
        t = self.a + n / self.fps
        return tuple(k for k, x in enumerate(self.film.get("under", ())) if x["a"] - 1e-4 <= t < x["b"] - 1e-4) if self.film else ()

    def sheet(self, x: dict, n0: int) -> Feed:
        """One of them as whole frames, its colors already weakened by how see-through it is."""
        src = self.file(x["src"])
        i, W, H = self.probe(src), self.W, self.H
        w = x["w"] * W / self.w
        h = w * i["h"] / i["w"]
        left, up = x["x"] * W / self.w - w / 2, x["y"] * H / self.h - h / 2
        mat = f":in_color_matrix={i['matrix']}:in_range={'pc' if i['full'] else 'tv'}" if not i["rgb"] else ""
        vf = f"scale=out_range=pc{mat}:flags=bicubic+accurate_rnd+full_chroma_int,format=gbrap,premultiply=inplace=1"
        if (i["w"], i["h"]) != (W, H) or max(abs(w - W), abs(h - H), 2 * abs(left), 2 * abs(up)) > max(W, H) * 0.004:  # else it is the frame itself; a hair larger is only there to cover the edges
            w, h, left, up = max(2, round(w)), max(2, round(h)), round(left), round(up)
            x0, y0, x1, y1 = max(0, -left), max(0, -up), min(w, W - left), min(h, H - up)
            if x1 <= x0 or y1 <= y0:  # outside of the picture
                x0, y0, x1, y1, left, up, vf = 0, 0, 2, 2, 0, 0, vf + ",colorchannelmixer=aa=0:rr=0:gg=0:bb=0"
            vf += f",scale={w}:{h}:flags=bicubic+accurate_rnd,crop={x1 - x0}:{y1 - y0}:{x0}:{y0}:exact=1,pad={W}:{H}:{left + x0}:{up + y0}:color=black@0"
        pix = self.pix.name.replace("yuv", "yuva", 1)
        vf += f",scale=out_color_matrix=bt709:out_range=tv:flags=bicubic+accurate_rnd+full_chroma_int,format={pix}"
        return Feed(self, src, i, max(0.0, x["in"] + float(self.a + n0 / self.fps) - x["a"]), 1, vf, pix, self.pix.size + W * H * (2 if self.pix.deep > 8 else 1))

    def lay(self, f: np.ndarray, g: np.ndarray, much: float) -> None:
        """Lays such a frame over a frame of the film. Few rows at a time, so that the numbers stay in the processor's own fast memory."""
        p, up = self.pix, self.pix.deep - 8
        W, H, wide = self.W, self.H, np.uint32 if up else np.uint16
        al = g[p.size:].view(p.type).reshape(H, W)
        o, step = round(much * 256), 32
        planes = list(zip(p.planes(f), p.planes(g[:p.size]), (1, p.sx, p.sx), (1, p.sy, p.sy), (16 << up, 128 << up, 128 << up)))
        for r in range(0, H, step):
            a = al[r:r + step]
            if not a.any():
                continue
            a = a.astype(wide)
            for pl, sr, sx, sy, zero in planes:
                if sx == 2 and pl is planes[1][0]:  # both color planes use the same smaller mask
                    a = (a[:, ::2] + a[:, 1::2] + 1) >> 1
                    if sy == 2:
                        a = (a[::2] + a[1::2] + 1) >> 1
                m = a >> up if up else a
                keep = 256 - (((m + (m >> 7)) * o) >> 8 if o < 256 else m + (m >> 7))  # of 256, how much of what is under it stays
                q, s = pl[r // sy:(r + step) // sy], sr[r // sy:(r + step) // sy]
                t = np.clip(q, 1, (256 << up) - 2).astype(wide)  # sums may pass through numbers below zero; they come out right, because the end always fits
                t -= zero
                t *= keep.astype(wide)
                t += (s.astype(wide) - wide(zero)) * wide(o)
                t += wide((zero << 8) + 128 & np.iinfo(wide).max)
                t >>= 8
                q[...] = t

    def bake(self) -> None:
        """Looks that only change colors become a color table, so that FFmpeg can do those clips without a browser. The page itself proves that a look is one of these."""
        todo = [c for c in (self.film or {}).get("clips", []) if c["drawn"] and c["simple"] and not c["off"] and c["b"] > self.a and c["a"] < self.b]
        if not todo or self.pix.packed:
            return
        N = 52
        with Browser(self.gpu) as b:
            tab = Tab(self, b, False)
            try:
                for c in todo:
                    got = tab.page.run(f"__fulato.bake({c['i']},{N})", 60)
                    if got:
                        t = np.frombuffer(base64.b64decode(got), np.uint8).reshape(-1, 3) / 255
                        c["table"] = f"run-look-{c['i']}.cube"
                        (self.folder / c["table"]).write_text(f"LUT_3D_SIZE {N}\n" + "\n".join("%.5f %.5f %.5f" % tuple(x) for x in t.tolist()) + "\n", encoding="ascii")
            finally:
                tab.close()

    # ── the parts ──
    def base(self, r: tuple, n0: int, n1: int, put, over: tuple = ()) -> None:
        if over:
            sheets = [(self.film["under"][k], self.sheet(self.film["under"][k], n0)) for k in over]

            def laid(n, f, shared):
                f = f.copy() if shared else f
                for x, feed in sheets:
                    self.lay(f, feed.get(n - n0), x["o"])
                put(n, f, False)
            try:
                return self.base(r, n0, n1, laid)
            finally:
                for _, feed in sheets:
                    feed.close()
        clips = {c["i"]: c for c in self.film["clips"]}
        ids = [i for i in r[1:] if i != "fade"]
        ground = np.empty(self.pix.size, np.uint8)
        y, u, v = yuv(self.film["bg"], self.pix.deep)
        for pl, val in zip(self.pix.planes(ground), (y, u, v)):
            pl[...] = val
        feeds = []
        try:
            for i in ids:
                c = clips[i]
                src = self.file(c["src"])
                info = self.probe(src)
                w, h, W, H = info["w"], info["h"], self.W, self.H
                k = min(W / w, H / h) if c["fit"] == "contain" else max(W / w, H / h)
                sw, sh = (W, H) if c["fit"] == "fill" else (max(2, round(w * k / 2) * 2), max(2, round(h * k / 2) * 2))
                mat = f":in_color_matrix={info['matrix']}:in_range={'pc' if info['full'] else 'tv'}" if not info["rgb"] else ""
                vf = f"scale={sw}:{sh}:out_color_matrix=bt709:out_range=tv{mat}:flags=bicubic+accurate_rnd+full_chroma_int,setsar=1"
                if sw > W or sh > H:
                    vf += f",crop={min(sw, W)}:{min(sh, H)}:{round((sw - min(sw, W)) * c['fx'])}:{round((sh - min(sh, H)) * c['fy'])}"
                cw, ch = min(sw, W), min(sh, H)
                if c.get("table"):
                    vf += f",scale=in_color_matrix=bt709:in_range=tv:out_range=pc:flags=bicubic+accurate_rnd+full_chroma_int,format=gbrp10le,lut3d=file={c['table']}:interp=tetrahedral,scale=out_color_matrix=bt709:out_range=tv:flags=bicubic+accurate_rnd+full_chroma_int"
                pic = Pix(self.pix.name, cw, ch)
                still = c["kind"] == "image"
                t = self.a + n0 / self.fps
                feeds.append((c, Feed(self, src, info, max(0.0, c["in"] + float(t - c["a"]) * c["rate"]), c["rate"], vf + f",format={pic.name}", pic.name, pic.size, still, (sw, sh)), pic, still,
                              round((W - cw) * c["fx"]) // 2 * 2, round((H - ch) * c["fy"]) // 2 * 2))
            for n in range(n0, n1):
                if len(feeds) == 1 and feeds[0][2].size == self.pix.size:
                    f = feeds[0][1].get(0 if feeds[0][3] else n - n0)
                    put(n, f, feeds[0][3])
                    continue
                f = ground.copy()
                for c, feed, pic, still, x, y in feeds:
                    g = feed.get(0 if still else n - n0)
                    o = min(1.0, max(0.0, float(self.a + n / self.fps - c["a"]) / c["fade"])) if len(feeds) == 2 and c is feeds[1][0] else 1.0
                    for a, b, sx, sy in zip(self.pix.planes(f), pic.planes(g), (1, self.pix.sx, self.pix.sx), (1, self.pix.sy, self.pix.sy)):
                        q = a[y // sy:y // sy + b.shape[0], x // sx:x // sx + b.shape[1]]
                        if o >= 1:
                            q[...] = b
                        else:
                            k = round(o * 256)
                            wide = np.uint32 if self.pix.deep > 8 else np.uint16
                            q[...] = (q.astype(wide) * (256 - k) + b.astype(wide) * k + 128) >> 8
                put(n, f, False)
        finally:
            for x in feeds:
                x[1].close()

    def page(self, tab: "Tab", n0: int, n1: int, put) -> None:
        """Pictures of the whole page. They go through one FFmpeg, which turns them into the encoder's layout."""
        if self.fmt == "png":
            was = None
            for n in range(n0, n1):
                was = tab.shot(n, "png") or was  # nothing changed: the picture before is this one too
                put(n, was, False)
            return
        kind = "png" if self.pix.packed or self.pix.deep > 8 else "jpeg"
        p = self.start(["ffmpeg", "-v", "error", "-threads", "1", "-f", "image2pipe", "-c:v", "png" if kind == "png" else "mjpeg", "-framerate", "30", "-i", "pipe:0", "-vf", (f"scale={self.W}:{self.H}," if self.scale != 1 else "") + tv(self.pix.name), "-f", "rawvideo", "-pix_fmt", self.pix.name, "pipe:1"],
                       stdin=subprocess.PIPE, stdout=subprocess.PIPE)
        order: queue.Queue = queue.Queue()
        bad: list = []

        def read():
            try:
                while (item := order.get()) is not None:
                    ns = item
                    f = np.empty(self.pix.size, np.uint8)
                    v, got = memoryview(f), 0
                    while got < self.pix.size:
                        k = p.stdout.readinto(v[got:])
                        if not k:
                            raise RuntimeError("A picture of the page could not be read.")
                        got += k
                    for n in ns:
                        put(n, f, True)
            except BaseException as e:
                bad.append(e)
        th = threading.Thread(target=read, daemon=True)
        th.start()
        try:
            n = n0
            shot = None
            held: list = []
            while n < n1:
                new = tab.shot(n, kind, 96)
                if new is None and shot:  # nothing on the page has changed
                    held.append(n)
                else:
                    if held:
                        order.put(held)
                    shot, held = new or shot, [n]
                    p.stdin.write(shot)
                if bad:
                    raise bad[0]
                n += 1
            order.put(held)
            order.put(None)
            p.stdin.close()
            while th.is_alive():  # as long as it takes: it may be waiting for a page that is slow, and a picture given up here would be missed for ever
                if self.halt.is_set():
                    raise Stopped
                th.join(0.5)
            if bad:
                raise bad[0]
        except OSError as e:
            raise bad[0] if bad else RuntimeError(f"A picture of the page could not be handed over. {e}") from None
        finally:
            order.put(None)
            self.end(p)

    def top(self, tab: "Tab", n0: int, n1: int, put) -> None:
        last = None
        for n in range(n0, n1):
            png = tab.shot(n, "png", moving=self.tops(n) == 2)
            if png is not None or last is None:
                last = Layer(png, self.pix) if png else None
            put(n, last, False)

    # ── all together ──
    def run(self) -> dict:
        t0 = time.time()
        self.server = None
        if self.film and any(c["drawn"] for c in self.film["clips"]):
            self.server = serve(self)
            self.bake()
        safe, first = self.parts_kept()
        self.kept = first
        parts = []  # [kind, recipe, first, last, what lies over the base]
        for n in range(first, self.count):
            r = self.recipe(n)
            k = r[0]
            u = self.unders(n) if k == "base" else ()
            if parts and parts[-1][1] == r and parts[-1][4] == u and (n - parts[-1][2] < (UNDER if u else self.count) if k == "base" else n - parts[-1][2] < self.chunk):
                parts[-1][3] = n + 1
            else:
                parts.append([k, r, n, n + 1, u])
        over = []
        for k, _, a, b, _ in parts:
            if k == "base":
                for n in range(a, b):
                    if self.tops(n):
                        if over and over[-1][3] == n and n - over[-1][2] < CHUNK:
                            over[-1][3] = n + 1
                        else:
                            over.append(["top", None, n, n + 1])
        drawn = [x for x in parts if x[0] == "page"] + over
        drawn.sort(key=lambda x: x[2])
        frames: dict = {}
        layers: dict = {}
        room = threading.Condition()
        self.at = first
        ahead = max(24, min(240, int(1.2e9 / self.pix.size)))  # frames that may wait in memory

        def putter(where):
            def put(n, f, shared):
                with room:
                    while n > self.at + ahead and not self.halt.is_set():
                        room.wait(0.5)
                    if self.halt.is_set():
                        raise Stopped
                    where[n] = (f, shared)
                    self.moved = time.time()
                    room.notify_all()
            return put
        todo, bases = deque(drawn), deque(x for x in parts if x[0] == "base")

        def fail(e):
            if not isinstance(e, Stopped):
                self.errors.append(e)
            self.halt.set()
            with room:
                room.notify_all()

        self.moved, self.handing = time.time(), 0.0  # when the last picture came; since when the encoder has been taking one
        over_now = threading.Event()

        def watch():
            """Ends what stands still, so that an export always ends: with a film, or with a reason."""
            while not over_now.wait(1):
                now, since = time.time(), self.handing
                if since and now - since > ENC_STILL:
                    e = EncoderStopped(f"The encoder took no picture for {ENC_STILL} seconds. {self._why()}")
                elif not since and now - self.moved > ALL_STILL:
                    e = RuntimeError(f"No picture was finished for {ALL_STILL // 60} minutes, so the export was stopped. Try it again.")
                else:
                    continue
                fail(e)
                for p in list(self.procs):
                    self.end(p)
                return

        browsers: dict = {}  # number of the group: [browser, workers that still use it]
        starts = [threading.Lock() for _ in range(-(-min(self.tabs, len(drawn)) // SHARE))]

        def draw(me):
            tabs = {}
            mine, group = None, me % len(starts)
            try:
                while not self.halt.is_set():
                    with self.lock:
                        x = todo.popleft() if todo else None
                    if not x:
                        break
                    if x[2] > self.at + ahead:  # too early for this part
                        with self.lock:
                            todo.appendleft(x)
                        time.sleep(0.01)
                        continue
                    if not mine:
                        with starts[group]:
                            b = browsers.get(group)
                            if not b or b[0].dead or b[0].stuck:
                                b = browsers[group] = [Browser(self.gpu), 0]
                            b[1] += 1
                            mine = b
                    if x[0] not in tabs:
                        tabs[x[0]] = Tab(self, mine[0], x[0] == "top")
                    tabs[x[0]].last = None  # the first picture of a part is always taken, also when the page stands still
                    (self.top if x[0] == "top" else self.page)(tabs[x[0]], x[2], x[3], putter(layers if x[0] == "top" else frames))
            except BaseException as e:
                fail(e)
            finally:
                for t in tabs.values():
                    t.close()
                if mine:
                    with starts[group]:
                        mine[1] -= 1
                        last = not mine[1]
                        if last and browsers.get(group) is mine:
                            del browsers[group]
                    if last:
                        mine[0].close()

        def basic():
            try:
                while not self.halt.is_set():
                    with self.lock:
                        x = bases.popleft() if bases else None
                    if not x:
                        return
                    self.base(x[1], x[2], x[3], putter(frames), x[4])
            except BaseException as e:
                fail(e)
        self.server = self.server or (serve(self) if drawn else None)
        threads = [threading.Thread(target=draw, args=(i,), daemon=True) for i in range(min(self.tabs, len(drawn)))] + [threading.Thread(target=basic, daemon=True) for _ in range(min(3, len(bases)))]
        self.out.parent.mkdir(parents=True, exist_ok=True)
        enc, pics = None, self.out if self.fmt == "png" else None
        try:
            for t in (*threads, threading.Thread(target=watch, daemon=True)):
                t.start()
            if pics:
                pics.mkdir(parents=True, exist_ok=True)
            said, closing = 0.0, None
            for n in range(first, self.count):
                if not pics and not enc:
                    enc = self.encoder(safe[n] if safe else self.out)
                top = self.recipe(n)[0] == "base" and self.tops(n)
                with room:
                    while (n not in frames or (top and n not in layers)) and not self.halt.is_set():
                        room.wait(0.5)
                    if self.halt.is_set():
                        break
                    f, shared = frames.pop(n)
                    lay = layers.pop(n)[0] if top else None
                    self.at = n
                    room.notify_all()
                if pics:
                    (pics / f"frame_{n + 1:06d}.png").write_bytes(f)
                else:
                    if lay and not lay.empty:
                        if shared:
                            f = f.copy()
                        lay.over(self.pix.planes(f))
                    self.handing = time.time()
                    enc.stdin.write(f)
                    self.moved, self.handing = time.time(), 0.0
                if safe and n + 1 in safe:  # this part is complete: it is closed beside the work, and only then gets its name
                    if closing:
                        closing.join()
                    closing = threading.Thread(target=self.close_part, args=(enc, safe[self.first_of(safe, n)], fail), daemon=True)
                    closing.start()
                    enc = None
                if time.time() - said > 0.4:
                    said = time.time()
                    self.tell("capture", 95 * (n + 1) / self.count)
            over_now.set()
            if self.halt.is_set():
                raise self.errors[0] if self.errors else Stopped()
            if enc or safe:
                self.tell("encode", 96)
            if closing:
                closing.join()
            if enc:
                self.close(enc)
            if self.errors:
                raise self.errors[0]
            if safe:
                self.join(list(safe.values()))
        except Stopped:
            raise self.errors[0] if self.errors else Stopped() from None
        except OSError as e:
            raise self.errors[0] if self.errors else EncoderStopped(f"The encoder stopped. {self._why() or e}") from None
        finally:
            over_now.set()
            self.halt.set()
            with room:
                room.notify_all()
            for p in list(self.procs):
                self.end(p)
            for t in threads:
                t.join(20)
            if self.server:
                self.server.shutdown()
                self.server.server_close()
        return {"frames": self.count, "kept": self.kept, "encoder": self.using, "seconds": round(time.time() - t0, 2), "base": sum(b - a for k, _, a, b, _ in parts if k == "base"), "under": sum(b - a for _, _, a, b, u in parts if u), "page": sum(b - a for k, _, a, b, _ in parts if k == "page"), "top": sum(b - a for _, _, a, b in over), "tables": sum(1 for c in (self.film or {}).get("clips", []) if c.get("table")), "drawn": self.took["drawn"]}

    def _why(self) -> str:
        try:
            return (self.log.read_text(encoding="utf-8", errors="ignore")).strip()[-300:]
        except (AttributeError, OSError):
            return ""

    # ── a long film in parts ──
    def card(self) -> str:
        """The encoder for the finished file: a key of studio_fast.H264, or the only one there is for this kind of file."""
        if self.fmt in ("mov", "webm", "png"):
            return {"mov": "prores_ks", "webm": "libvpx-vp9"}.get(self.fmt, "")
        return studio_fast.encoder(self.codec, self.W, self.H, self.only) if self.gpu and not self.soft else "libx264"

    def parts_kept(self) -> tuple[dict, int]:
        """{first frame: file} of the parts, and the first frame that is not there yet. Nothing for a short film."""
        from . import keep
        size = round(float(SAFE * self.fps))
        if not self.keep or self.fmt == "png" or self.count < size * 2.5 or not keep.room(self.keep):
            return {}, 0
        self.home = keep.home(self.keep, [self.mark, str(self.fps), self.a, self.b, self.W, self.H, self.fmt, self.alpha, self.quality, self.profile, self.codec, self.bits, self.card()])
        starts = list(range(0, self.count, size))
        if self.count - starts[-1] < size // 2:
            starts.pop()
        safe = {n: self.home / f"{i:05}{self.out.suffix}" for i, n in enumerate(starts)}
        return safe, next((n for n, f in safe.items() if not f.is_file()), self.count)

    def first_of(self, safe: dict, n: int) -> int:
        return max(x for x in safe if x <= n)

    def close(self, enc: subprocess.Popen) -> None:
        enc.stdin.close()
        if enc.wait(600):
            raise EncoderStopped("The video could not be encoded. " + self._why())
        with self.lock:
            self.procs.discard(enc)

    def close_part(self, enc: subprocess.Popen, f: Path, fail) -> None:
        try:
            self.close(enc)
            f.with_name("new-" + f.name).replace(f)
        except BaseException as e:
            fail(e)

    def join(self, files: list) -> None:
        last = files[-1]
        if not last.is_file():
            last.with_name("new-" + last.name).replace(last)
        lst = self.home / "all.txt"
        lst.write_text("".join(f"file '{f.name}'\n" for f in files), encoding="utf-8")
        p = self.start(["ffmpeg", "-v", "error", "-y", "-f", "concat", "-safe", "0", "-i", str(lst), "-map", "0:v:0", "-c", "copy", *(["-tag:v", "hvc1"] if self.codec == "hevc" and self.fmt == "mp4" else []),
                        *(["-movflags", "+faststart"] if self.fmt != "webm" else []), str(self.out)], stderr=subprocess.PIPE)
        said = p.communicate()[1]
        if p.returncode:
            raise RuntimeError("The parts of the film could not be put together. " + said.decode("utf-8", "ignore").strip()[-200:])
        with self.lock:
            self.procs.discard(p)

    def encoder(self, out: Path) -> subprocess.Popen:
        self.log = self.folder / "encoder.log"
        head = ["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", self.pix.name, "-s", f"{self.W}x{self.H}", "-framerate", str(self.fps)]
        if not self.pix.packed:
            head += ["-color_range", "tv", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709"]
        head += ["-i", "pipe:0", "-an"]
        tags = ["-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv"]
        if self.fmt == "mov":
            n = {"proxy": 0, "lt": 1, "422": 2, "standard": 2, "hq": 3, "4444": 4}.get(self.profile or ("4444" if self.alpha else "hq"), 3)
            c = ["-c:v", "prores_ks", "-profile:v", str(n), "-vendor", "apl0", "-pix_fmt", "yuva444p10le" if self.alpha else "yuv444p10le" if n == 4 else "yuv422p10le", *tags]
            if self.pix.packed:
                c = ["-vf", "scale=out_color_matrix=bt709:out_range=tv:flags=bicubic+accurate_rnd+full_chroma_int", *c]
        elif self.fmt == "webm":
            c = ["-c:v", "libvpx-vp9", "-crf", {"draft": "36", "looks": "24", "delivery": "18"}[self.quality], "-b:v", "0", "-g", str(max(1, round(self.fps * 2))), "-row-mt", "1", "-cpu-used", "4", "-pix_fmt", "yuva420p" if self.alpha else "yuv420p", *(["-auto-alt-ref", "0"] if self.alpha else []), *tags]
            if self.pix.packed:
                c = ["-vf", "scale=out_color_matrix=bt709:out_range=tv", *c]
        else:
            name = self.card()
            pre, tail, q = studio_fast.H264[name]
            head[1:1] = pre
            how = q({"draft": 28, "looks": 19, "delivery": 16}[self.quality] + (3 if self.codec == "hevc" else 0), self.quality == "draft")
            if self.bits:
                how = [*(how[:2] if name in ("h264_nvenc", "libx264") else []), "-b:v", self.bits, "-maxrate", self.bits, "-bufsize", self.bits]
            if self.codec == "hevc":
                name = studio_fast.real(name, "hevc")
                tags += ["-tag:v", "hvc1"]
            c = [*(["-vf", tail.lstrip(",")] if tail else []), "-c:v", name, *how, "-g", str(max(1, round(self.fps * 2))), *([] if tail else ["-pix_fmt", "yuv420p"]), *tags, "-movflags", "+faststart"]
        self.using = c[c.index("-c:v") + 1]
        return self.start([*head, *c, str(out if out == self.out else out.with_name("new-" + out.name))], stdin=subprocess.PIPE, stderr=self.log.open("w", encoding="utf-8"))


class Tab:
    """One browser tab that shows the page at any frame."""

    def __init__(self, job: Job, browser: Browser, top: bool):
        self.job, self.top, self.own = job, top, None
        self.keys: list = []
        self.open(browser)

    def open(self, browser: Browser) -> None:
        job, top = self.job, self.top
        self.page = Page(browser, job.w, job.h, job.scale, clear=top or job.pix.packed or job.fmt == "png", scripts=(CLOCK,), first=60 if job.again else FIRST)
        self.page.open(f"http://127.0.0.1:{job.server.server_address[1]}/{job.token}/index.html", 90)
        if top:
            self.page.run("__fulato.onlyTop()")
        got = self.page.run("__fulato.ready()", 90)
        if top:
            self.page.run("__fulato.onlyTop()")
        self.still = not got["canvas"] and not got["videos"] and not self.page.run("document.getAnimations().length")
        self.last = None
        self.keys, feed = open_videos(job, got["videos"])
        self.page.run(f"__fulato.feed({json.dumps(feed)})")

    def shot(self, n: int, kind: str = "png", quality: int = 100, moving: bool = False) -> bytes | None:
        """The picture of frame n, or None when it is the same as the one before."""
        if self.job.halt.is_set():
            raise Stopped
        try:
            return self.take(n, kind, quality, moving)
        except NoAnswer:
            if self.own or self.job.halt.is_set():
                raise
        self.job.again = True
        self.leave()
        self.own = Browser(self.job.gpu)
        self.open(self.own)
        return self.take(n, kind, quality, moving)

    def take(self, n: int, kind: str, quality: int, moving: bool) -> bytes | None:
        t = float(self.job.a + n / self.job.fps)
        same = (self.still or self.top) and not moving
        got = self.page.run(f"__fulatoSeek({t!r},{n}).then(()=>{'__fulato.state()' if same else '0'})", 120)
        if same and got == self.last:
            return None
        self.last = got if same else None
        self.job.took["drawn"] += 1
        return self.page.shot(kind, quality)

    def close(self) -> None:
        self.leave()
        if self.own:
            self.own.close()

    def leave(self) -> None:
        self.job.errors_of = [*getattr(self.job, "errors_of", []), *self.page.errors][:20]
        for k in self.keys:
            f = self.job.feeds.pop(k, None)
            if f and f["feed"]:
                f["feed"].close()
        self.page.close()


def open_videos(job: Job, videos: list) -> tuple[list, dict]:
    """A place where the frames of each video wait, for one page. (keys, what the page is told)"""
    keys, feed = [], {}
    for v in videos:
        src = job.file(v["src"])
        if not src:
            continue
        i = job.probe(src)
        k = min(1.0, max(job.W / i["w"], job.H / i["h"]) * (1 if job.film else 1.5))  # never more pixels than can be seen
        w, h = max(2, round(i["w"] * k / 2) * 2), max(2, round(i["h"] * k / 2) * 2)
        key = secrets.token_hex(6)
        job.feeds[key] = {**v, "file": src, "info": i, "w": w, "h": h, "feed": None, "n": -1}
        keys.append(key)
        feed[v["id"]] = {"key": key, "w": w, "h": h, "clear": i["clear"], "shownW": i["w"], "shownH": i["h"]}
    for k in keys:
        job.feeds[k]["page"] = keys
    return keys, feed


def yuv(css: str, deep: int) -> tuple:
    m = re.fullmatch(r"#([0-9a-fA-F]{6})", css or "")
    r, g, b = (int(m[1][i:i + 2], 16) for i in (0, 2, 4)) if m else (0, 0, 0)
    y = 0.2126 * r + 0.7152 * g + 0.0722 * b
    return tuple(round(v * (1 << (deep - 8))) for v in (16 + y * 219 / 255, 128 + (b - y) / 1.8556 * 224 / 255, 128 + (r - y) / 1.5748 * 224 / 255))


def root_of(page: str) -> dict:
    m = re.search(r"<[^>]*\bdata-composition-id=[^>]*>", page)
    if not m:
        raise RuntimeError("index.html has no stage: one element needs data-composition-id, data-width, data-height and data-duration.")
    g = lambda k, d: float(x[1]) if (x := re.search(rf'\bdata-{k}="([\d.]+)"', m[0])) else d  # noqa: E731
    return {"w": g("width", 1920), "h": g("height", 1080), "total": g("duration", 5)}


# A scene inside the editor (scene_link.py): the editor says the time, the page answers when its picture is there.
LIVE = """(()=>{let sel='',held=null,shown=0
const at=(p)=>{try{return p&&document.querySelector(p)}catch(e){return null}},mid=(e)=>{const r=e.getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]},rect=(e)=>{const r=e.getBoundingClientRect();return [r.left,r.top,r.width,r.height]}
const read=(e)=>{const g=getComputedStyle(e),t=g.translate==='none'?[]:g.translate.split(' '),n=(v,i)=>!v?0:v.endsWith('%')?parseFloat(v)/100*([e.offsetWidth,e.offsetHeight][i]||0):+v.replace(/px$/,'')
  const v={x:n(t[0],0),y:n(t[1],1),scale:g.scale==='none'?1:+g.scale,rotate:g.rotate==='none'?0:+g.rotate.replace(/deg$/,''),inline:g.display==='inline'};return t.length<3&&[v.x,v.y,v.scale,v.rotate].every(Number.isFinite)?v:null}
const put=(e,v)=>{const s=(k,x)=>e.style.setProperty(k,x,'important');s('transition','none');if(v.inline)s('display','inline-block');s('translate',v.x+'px '+v.y+'px');s('rotate',v.rotate+'deg');s('scale',String(v.scale))}
const where=()=>{const e=at(sel);if(e)say('box',{path:sel,box:rect(e)})}
const grab=()=>{const e=at(sel);held=null;if(!e)return;const was=read(e);if(!was)return say('no',{path:sel});put(e,was);const c=mid(e);put(e,{...was,x:was.x+100});const a=mid(e);put(e,{...was,y:was.y+100});const b=mid(e);put(e,was)
  const m=[(a[0]-c[0])/100,(a[1]-c[1])/100,(b[0]-c[0])/100,(b[1]-c[1])/100],d=m[0]*m[3]-m[1]*m[2];if(!d)return say('no',{path:sel});held={e,was,now:was,c,m,d}}
const move=([dx,dy,k,r])=>{const h=held;if(!h)return;const n={...h.was,scale:h.was.scale*k,rotate:h.was.rotate+r};put(h.e,n);const c=mid(h.e),x=h.c[0]+dx-c[0],y=h.c[1]+dy-c[1],m=h.m,f=(v,q)=>Math.round(v*q)/q
  h.now={...n,x:f(n.x+(m[3]*x-m[2]*y)/h.d,10),y:f(n.y+(-m[1]*x+m[0]*y)/h.d,10),scale:f(n.scale,1000),rotate:f(n.rotate,10)};put(h.e,h.now);where()}
const hit=([x,y],l)=>{let best='',most=Infinity;for(const p of l){const e=at(p);if(!e||e.checkVisibility&&!e.checkVisibility({opacityProperty:true,visibilityProperty:true,checkOpacity:true,checkVisibilityCSS:true}))continue;const r=rect(e),a=r[2]*r[3];if(a>0&&a<most&&x>=r[0]&&y>=r[1]&&x<=r[0]+r[2]&&y<=r[1]+r[3]){best=p;most=a}}say('hit',{path:best,t:shown})}
addEventListener('message',(e)=>{const d=e.data;if(e.source!==parent||!d)return;if(typeof d.sel==='string'){sel=d.sel;held=null;where()}if(d.hit)hit(d.hit,d.among);if(d.grab)grab();if(d.move)move(d.move);if(d.drop&&held)say('put',{path:sel,was:held.was,now:held.now,box:rect(held.e)})})
let up=false,busy=false,want=null;const say=(k,x)=>parent.postMessage({fulato:k,...x},'*')
const show=async()=>{if(busy||!up)return;busy=true;while(want!==null){const t=want;want=null;shown=t;try{await window.__fulatoSeek(t,Math.round(t*30))}catch(e){say('bad',{why:String(e).slice(0,300)})}}busy=false;where();say('at')}
addEventListener('message',(e)=>{if(e.source===parent&&e.data&&Number.isFinite(e.data.t)){want=Math.max(0,e.data.t);show()}})
const said=(v)=>{try{return typeof v==='string'?v:v instanceof Error?String(v):typeof v==='object'&&v?JSON.stringify(v):String(v)}catch{return String(v)}};let many=0;const log=(k,l,x)=>{if(many++<400)say('log',{kind:k,text:l.map(said).join(' ').slice(0,600),t:shown,...x})}
for(const k of ['log','info','warn','error']){const was=console[k];console[k]=(...l)=>{was.apply(console,l);log(k,l)}}
const why=(e)=>{const m=String(e.message||e.reason||'').slice(0,300),f=String(e.filename||'').split('?')[0].split('/').slice(4).join('/');log('error',[m],{file:f,line:e.lineno||0});return m}
addEventListener('unhandledrejection',why);addEventListener('error',(e)=>{if(e.message)say('bad',{why:why(e)})})
addEventListener('load',async()=>{try{const g=await window.__fulato.ready();window.__fulato.feed(await(await fetch('open?'+encodeURIComponent(JSON.stringify(g.videos)))).json());up=true;if(want===null)want=0;await show();say('ready')}catch(e){say('bad',{why:String(e).slice(0,300)})}})})()"""


def _my_fonts() -> tuple[list, Path]:
    """The font files the person added in the studio: any scene can name them."""
    from ..studio_kit_stock import FONTS as own
    try:
        idx = json.loads((own / "index.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return [], own
    return [{"family": v["family"], "file": k + v["ext"], "weight": "100 900" if v.get("var") else v.get("weight", 400), "style": "italic" if v.get("italic") else "normal"} for k, v in idx.items() if (own / (k + v["ext"])).is_file()], own


def _font(rest: list) -> bytes | None:
    name = Path(rest[-1]).name
    if rest == ["_fonts", "mine.json"]:
        return json.dumps(_my_fonts()[0]).encode()
    if rest[1:2] == ["mine"]:
        l, own = _my_fonts()
        return (own / name).read_bytes() if any(x["file"] == name for x in l) else None
    return (FONTS / name).read_bytes() if (FONTS / name).is_file() else None


def serve(job: Job, port: int = 0) -> ThreadingHTTPServer:
    """The page's files and the frames of its videos, for our own browser only: nobody else knows the address."""
    try:  # what a scene may load is written in its page; said here as well, so that no part of the page can come before it
        m = re.search(r'<meta http-equiv="Content-Security-Policy" content="([^"\r\n]+)">', (job.folder / "index.html").read_text(encoding="utf-8"))
        rule = m[1] if m and m[1].isascii() else ""
    except (OSError, ValueError):
        rule = ""

    class H(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"
        log_message = lambda *_: None  # noqa: E731

        def answer(self, code: int, body: bytes = b"", kind: str = "text/plain") -> None:
            self.send_response(code)
            self.send_header("Content-Type", kind)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            if rule and kind == MIME[".html"]:
                self.send_header("Content-Security-Policy", rule)
            self.end_headers()
            self.wfile.write(body)

        def player(self, rest: list) -> bool:
            """The exact preview in the person's browser (player.py)."""
            job.used = time.time()
            what, _, more = rest[0].partition("?")
            if len(rest) != 1 or what not in ("play", "open", "sound", "rev") and not re.fullmatch(r"index\.html\?(?:clock|live)(?:&\d+)?", rest[0]):
                return False
            if what == "play":
                self.answer(200, job.play.encode(), MIME[".html"])
            elif what == "rev":
                self.answer(200, str(getattr(job, "rev", 1)).encode())
            elif what == "open":
                self.answer(200, json.dumps(open_videos(job, json.loads(urllib.parse.unquote(more)))[1]).encode(), MIME[".json"])
            elif what == "sound":
                f = job.sound
                if not f or not f.is_file():
                    self.answer(202 if f else 404)
                elif more:
                    self.answer(200)
                else:
                    raw, m = f.read_bytes(), re.fullmatch(r"bytes=(\d+)-(\d*)", self.headers.get("Range") or "")
                    a, b = (int(m[1]), min(int(m[2] or len(raw) - 1), len(raw) - 1)) if m else (0, len(raw) - 1)
                    self.send_response(206 if m else 200)
                    for k, v in (("Content-Type", "audio/mp4"), ("Accept-Ranges", "bytes"), ("Content-Length", str(b - a + 1)), *([("Content-Range", f"bytes {a}-{b}/{len(raw)}")] if m else [])):
                        self.send_header(k, v)
                    self.end_headers()
                    self.wfile.write(raw[a:b + 1])
            else:
                page = job.steady(lambda: (job.folder / "index.html").read_text(encoding="utf-8"))
                tag = f"<script>{CLOCK}</script>" + (f"<script>{LIVE}</script>" if more == "live" else "")
                self.answer(200, (re.sub(r"<head[^>]*>", lambda m: m[0] + tag, page, count=1, flags=re.I) if re.search(r"<head[\s>]", page, re.I) else tag + page).encode(), MIME[".html"])
            return True

        def do_GET(self):
            try:
                _, token, *rest = self.path.split("/")
                if token != job.token:
                    return self.answer(404)
                if rest[0] == "v":
                    f = job.feeds.get(rest[1])
                    return self.answer(200, frame(job, f, int(rest[2])), "application/octet-stream") if f else self.answer(404)
                if hasattr(job, "play") and (got := self.player(rest)):
                    return got
                if rest[0] == "_fonts":
                    got = _font(rest)
                    return self.answer(200, got, MIME.get(Path(rest[-1]).suffix.lower(), "application/octet-stream")) if got is not None else self.answer(404)
                kind = Path(urllib.parse.unquote("/".join(rest).split("?")[0].split("#")[0])).suffix.lower()

                def raw() -> bytes:
                    if not (p := job.file("/".join(rest))):
                        raise FileNotFoundError
                    return p.read_bytes()
                try:
                    got = None if kind in MEDIA else job.steady(raw)
                except FileNotFoundError:
                    got = None
                self.answer(404) if got is None else self.answer(200, got, MIME.get(kind, "application/octet-stream"))
            except (ConnectionError, Stopped):
                self.close_connection = True
            except Exception as e:
                if not job.halt.is_set():
                    job.said["serve"] = str(e)
                try:
                    self.answer(500, str(e).encode())
                except OSError:
                    pass

    class S(ThreadingHTTPServer):
        server_bind = TCPServer.server_bind  # Python's own also looks up the name of the address, which takes half a minute on some Macs
        daemon_threads, request_queue_size = True, 64
        handle_error = lambda *_: None  # noqa: E731  # a tab that closes in the middle of an answer
    s = S(("127.0.0.1", port), H)
    threading.Thread(target=s.serve_forever, kwargs={"poll_interval": 0.05}, daemon=True).start()
    return s


AHEAD = 40  # a video is read on over this many pictures; further away it is opened again


def frame(job: Job, f: dict, n: int):
    """Frame n of the film as it is in this video. Frames are asked for in order; after a jump the file is opened again at the right place."""
    with job.lock:  # what this page showed before and shows no more: a long film would otherwise keep a program running for every clip of it
        f["last"] = n
        gone = [g for k in f["page"] if (g := job.feeds.get(k)) and g["feed"] and abs(g["last"] - n) > AHEAD]
        shut = [g["feed"] for g in gone]
        for g in gone:
            g["feed"] = None
    for x in shut:
        x.close()
    fd, i = f["feed"], f["info"]
    at = max(0.0, f["from"] + max(0.0, float(job.a + n / job.fps) - f["start"]) * f["rate"])
    end = max(0.0, i["dur"] - i["step"])  # the last picture starts here
    lap, at = (int(at // i["dur"]), min(at % i["dur"], end)) if f.get("loop") and i["dur"] > i["step"] else (0, min(at, end) if i["dur"] else at)
    if fd is None or f.get("lap") != lap or n < f["first"] + fd.n or n > f["first"] + fd.n + AHEAD:
        if fd:
            fd.close()
        f["lap"], clear = lap, i["clear"]
        mat = f":in_color_matrix={i['matrix']}:in_range={'pc' if i['full'] else 'tv'}" if not i["rgb"] else ""
        vf = f"scale={f['w']}:{f['h']}{mat}:flags=bicubic+accurate_rnd+full_chroma_int" + (",format=rgba" if clear else ":out_color_matrix=bt709:out_range=tv,format=yuv420p")
        size = f["w"] * f["h"] * 4 if clear else f["w"] * f["h"] * 3 // 2
        f["feed"], f["first"] = Feed(job, f["file"], i, at, f["rate"], vf, "rgba" if clear else "yuv420p", size, to=(f["w"], f["h"])), n
        fd = f["feed"]
    return memoryview(fd.get(n - f["first"]))

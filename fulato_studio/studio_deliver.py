"""The Video Studio's Deliver page: master formats, picture sequences, sound files, burnt-in information and a render queue.

The film is still rendered by studio.export; this module says what to ask the renderer for and turns its result into the
chosen file. Everything runs on this PC with FFmpeg."""
from __future__ import annotations

import html
import json
import re
import shutil
import subprocess
from pathlib import Path

NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0)
PRORES = ("proxy", "lt", "422", "hq", "4444")
DNX = {"lb": "yuv422p", "sq": "yuv422p", "hq": "yuv422p", "hqx": "yuv422p10le"}
# format: (extension, "" = a folder of pictures)
FMTS = {"prores": ".mov", "dnxhr": ".mov", "av1": ".mp4", "png": "", "tiff": "", "exr": "", "dpx": "", "wav": ".wav", "mp3": ".mp3", "flac": ".flac"}
SOUND = {"wav": ["-c:a", "pcm_s24le"], "mp3": ["-c:a", "libmp3lame", "-b:a", "320k"], "flac": ["-c:a", "flac"], "audio": ["-c:a", "aac", "-b:a", "320k", "-movflags", "+faststart"]}
PLACES = {"tl": "left:2%;top:2.5%", "tc": "left:50%;top:2.5%;transform:translateX(-50%)", "tr": "right:2%;top:2.5%", "bl": "left:2%;bottom:2.5%",
          "bc": "left:50%;bottom:2.5%;transform:translateX(-50%)", "br": "right:2%;bottom:2.5%"}
BURNS = ("tc", "clip", "name", "date", "text")


def opts(v) -> dict:
    """The Deliver page's own settings; empty for an ordinary export."""
    v = v if isinstance(v, dict) else {}
    o: dict = {}
    if v.get("fmt") in FMTS or v.get("fmt") == "audio":
        o["fmt"] = v["fmt"]
    if o.get("fmt") in ("wav", "flac", "audio") and v.get("ch") in (1, 6):
        o["ch"] = v["ch"]
    if v.get("fmt") == "prores":
        o["profile"] = v.get("profile") if v.get("profile") in PRORES else "hq"
    if v.get("fmt") == "dnxhr":
        o["profile"] = v.get("profile") if v.get("profile") in DNX else "hq"
    if v.get("alpha") and v.get("fmt") in ("prores", "webm", "png", "tiff", "exr"):
        o["alpha"] = True
        if v["fmt"] == "prores":
            o["profile"] = "4444"
    burn = []
    for b in (v.get("burn") if isinstance(v.get("burn"), list) else [])[:6]:
        if isinstance(b, dict) and b.get("k") in BURNS and b.get("at") in PLACES:
            t = str(b.get("text") or "").strip()[:120]
            if b["k"] != "text" or t:
                burn.append({"k": b["k"], "at": b["at"], **({"text": t} if b["k"] == "text" else {})})
    if burn:
        o["burn"] = burn
        o["size"] = round(max(1.0, min(8.0, float(v["size"]))), 2) if isinstance(v.get("size"), (int, float)) else 2.6
    if name := re.sub(r'[<>:"/\\|?*\x00-\x1f]+', "", str(v.get("name") or "")).strip(" .")[:120]:
        o["name"] = name
    if re.fullmatch(r"\d\d:[0-5]\d:[0-5]\d", str(v.get("tc0") or "")):
        o["tc0"] = v["tc0"]
    return o


def speakers(x: dict, gain: list[str]) -> list[str]:
    """The sound filter: the loudness gain given, and the mix folded to one speaker or spread over 5.1 (dialogue to the
    centre, room to the back). The mix itself is stereo, so 5.1 is worked out from it, not mixed by hand."""
    more = {1: "pan=mono|c0=0.5*c0+0.5*c1", 8: "surround=chl_out=7.1:level_out=0.9,aformat=channel_layouts=7.1", 6: "surround=chl_out=5.1:level_out=0.9,aformat=channel_layouts=5.1"}.get(x.get("ch"))
    if not more:
        return gain
    return ["-af", (gain[1] + "," if len(gain) == 2 else "") + more]


def is_sound(x: dict) -> bool:
    return x.get("fmt") in SOUND


def ext(x: dict, normal: str) -> str:
    return FMTS.get(x.get("fmt", ""), normal)


def rendered(x: dict) -> tuple[str, list[str]]:
    """What the renderer makes first: its extension ("" for a folder) and arguments."""
    f = x.get("fmt")
    if f == "prores":
        return ".mov", ["--format", "mov", "--profile", x["profile"]]
    if f == "dnxhr":
        return ".mov", ["--format", "mov", "--profile", "hq"]
    if f in ("png", "tiff", "exr", "dpx"):
        return "", ["--format", "png"]
    return ".mp4", []


def needs_post(x: dict, small: bool) -> bool:
    return x.get("fmt") in ("dnxhr", "av1", "tiff", "exr", "dpx") or (small and x.get("fmt") in ("prores", "png"))


def _ff(args: list, timeout: int = 7200) -> str:
    r = subprocess.run(["ffmpeg", "-v", "error", "-y", *args], capture_output=True, text=True, errors="ignore", creationflags=NO_WINDOW, timeout=timeout)
    return "" if not r.returncode else (r.stderr.strip()[-250:] or "FFmpeg failed.")


def post(src: Path, final: Path, x: dict, w: int, h: int, small: int = 0, rate: str = "") -> None:
    """Turns the renderer's file (or folder of pictures) into the chosen format."""
    scale = [f"scale={small}:-2:flags=lanczos" if w <= h else f"scale=-2:{small}:flags=lanczos"] if small else []
    f = x["fmt"]
    if f in ("png", "tiff", "exr", "dpx"):
        pics = sorted(p for p in src.iterdir() if p.suffix.lower() == ".png")
        if not pics:
            raise RuntimeError("The renderer made no pictures.")
        final.mkdir(parents=True, exist_ok=True)
        lst = src / "list.txt"
        lst.write_text("ffconcat version 1.0\n" + "".join(f"file '{p.name}'\nduration 1\n" for p in pics), encoding="utf-8")
        vf = [*scale, *(["format=gbrap16le", "premultiply=inplace=1"] if x.get("alpha") and x.get("premul") else [])]
        if f == "dpx":
            vf += ["format=gbrp10be"]
        if f == "exr":  # scene-linear, half float, as compositing programs expect it
            vf += ["format=gbrapf32le" if x.get("alpha") else "format=gbrpf32le", "zscale=transferin=iec61966-2-1:transfer=linear:primariesin=709:primaries=709:matrixin=gbr:matrix=gbr:rangein=full:range=full"]
        codec = {"png": ["-c:v", "png"], "tiff": ["-c:v", "tiff", "-compression_algo", "lzw"], "exr": ["-c:v", "exr", "-format", "half", "-compression", "zip16"], "dpx": ["-c:v", "dpx"]}[f]
        bad = _ff(["-f", "concat", "-safe", "0", "-i", str(lst), "-fps_mode", "passthrough", *(["-vf", ",".join(vf)] if vf else []), *codec, str(final / f"frame_%06d.{'tif' if f == 'tiff' else f}")])
        if bad:
            shutil.rmtree(final, ignore_errors=True)
            raise RuntimeError(bad)
        for q in src.glob("audio.*"):  # the sound goes beside the pictures
            shutil.copy2(q, final / q.name)
        return
    vf = ["-vf", ",".join(scale)] if scale else []
    if f == "dnxhr":
        tries = [["-c:v", "dnxhd", "-profile:v", f"dnxhr_{x['profile']}", "-pix_fmt", DNX[x["profile"]], "-c:a", "pcm_s24le"]]
    elif f == "prores":
        n = {"proxy": 0, "lt": 1, "422": 2, "hq": 3, "4444": 4}[x["profile"]]
        tries = [["-c:v", "prores_ks", "-profile:v", str(n), "-pix_fmt", "yuva444p10le" if n == 4 else "yuv422p10le", "-vendor", "apl0", "-c:a", "pcm_s24le"]]
    else:  # av1
        rt = ["-b:v", rate] if rate else []
        tail = ["-pix_fmt", "yuv420p", "-c:a", "copy", "-movflags", "+faststart"]
        tries = [["-c:v", "av1_nvenc", "-preset", "p5", *(rt or ["-cq", "28", "-b:v", "0"]), *tail], ["-c:v", "libsvtav1", "-preset", "7", *(rt or ["-crf", "28"]), *tail]]
    bad = ""
    for t in tries:
        bad = _ff(["-i", str(src), *vf, *t, str(final)])
        if not bad and final.exists() and final.stat().st_size:
            return
        final.unlink(missing_ok=True)
    raise RuntimeError(bad or "Could not convert the video.")


def _lay_over(index: Path) -> None:
    """Tells the engine that something now lies over the picture for the whole film."""
    f = index.with_name("film.json")
    if f.is_file():
        film = json.loads(f.read_text(encoding="utf-8"))
        film["top"].append([0, film["total"], False])
        f.write_text(json.dumps(film), encoding="utf-8")


def burn(index: Path, x: dict, pr: dict, fps: float, names: list, day: str, drop: bool = False) -> None:
    """Puts timecode, clip names or a text over the picture of the export only; the project does not change."""
    if not x.get("burn"):
        return
    px = round(min(pr["w"], pr["h"]) * x["size"] / 100, 1)
    els = []
    for i, b in enumerate(x["burn"]):
        t = {"name": pr["name"], "date": day, "text": b.get("text", "")}.get(b["k"], "")
        els.append(f'<div id="burn{i}" style="position:absolute;z-index:99990;{PLACES[b["at"]]};margin-{"top" if b["at"][0] == "t" else "bottom"}:{sum(px * 1.9 for q in x["burn"][:i] if q["at"] == b["at"])}px;'
                   f'padding:.25em .6em;border-radius:.2em;background:rgba(0,0,0,.6);color:#fff;font:600 {px}px/1.2 Consolas,\'Courier New\',monospace;white-space:pre">{html.escape(t)}</div>')
    h, m, s = (int(q) for q in x.get("tc0", "00:00:00").split(":"))
    live = [[i, b["k"]] for i, b in enumerate(x["burn"]) if b["k"] in ("tc", "clip")]
    table = json.dumps(names).replace("</", "<\\/")
    js = f"""<script>(function () {{
  var F = {fps}, R = Math.round(F), Z = {h * 3600 + m * 60 + s} * R - {(2 if fps < 45 else 4) * (h * 60 + m - (h * 60 + m) // 10) if drop else 0}, C = {table}, L = {json.dumps(live)}, v = 0
  var two = function (n) {{ return (n < 10 ? '0' : '') + n }}
  function put() {{
    var n = Math.floor(v * F + 0.001) + Z, d = {2 if fps < 45 else 4}, m
    if ({'true' if drop else 'false'}) {{ m = n % (R * 600 - d * 9); n += d * 9 * Math.floor(n / (R * 600 - d * 9)) + (m > d ? d * Math.floor((m - d) / (R * 60 - d)) : 0) }}
    var s = Math.floor(n / R), c = ''
    for (var i = 0; i < C.length; i++) if (v >= C[i][0] - 1e-4 && v < C[i][1] - 1e-4) {{ c = C[i][2]; break }}
    L.forEach(function (l) {{ document.getElementById('burn' + l[0]).textContent = l[1] === 'tc' ? [two(Math.floor(s / 3600)), two(Math.floor(s / 60) % 60), two(s % 60), two(n % R)].join(':'){".replace(/:(..)$/, ';$1')" if drop else ""} : c }})
  }}
  var o = {{}}; Object.defineProperty(o, 't', {{ get: function () {{ return v }}, set: function (x) {{ v = +x || 0; put() }} }})
  var tl = window.__timelines['main'], d = {max(names[-1][1] if names else 0, 1)}
  d = Math.max(d, tl.duration()); tl.fromTo(o, {{ t: 0 }}, {{ t: d, duration: d, ease: 'none' }}, 0); put()
}})()</script>"""
    page = index.read_text(encoding="utf-8")
    at = page.index("</div>\n<script>")
    page = page[:at] + "\n".join(els) + "\n" + page[at:]
    k = page.rindex("tl.seek(0);\n</script>") + len("tl.seek(0);\n</script>")
    index.write_text(page[:k] + "\n" + js + page[k:], encoding="utf-8")
    _lay_over(index)


# ── screeners: the name of the reviewer on the picture, and a faint pattern that tells copies apart ──
GRID = (64, 36)


def _pattern(code: str):
    """The pattern of one copy: a light or dark step for every field of the grid, worked out from its code."""
    import hashlib

    import numpy as np
    seed = int.from_bytes(hashlib.sha256(("fulato-screener:" + code).encode()).digest()[:8], "big")
    return np.random.default_rng(seed).integers(0, 2, (GRID[1], GRID[0])) * 2 - 1


def _png(rgba) -> bytes:
    import struct
    import zlib
    h, w = rgba.shape[:2]
    part = lambda k, d: struct.pack(">I", len(d)) + k + d + struct.pack(">I", zlib.crc32(k + d))  # noqa: E731
    return b"\x89PNG\r\n\x1a\n" + part(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 6, 0, 0, 0)) + part(b"IDAT", zlib.compress(b"".join(b"\0" + r.tobytes() for r in rgba))) + part(b"IEND", b"")


def screener(index: Path, x: dict, pr: dict) -> None:
    """Writes who this copy was made for across the picture of the export."""
    import base64
    import time

    import numpy as np
    px = round(min(pr["w"], pr["h"]) * 0.042, 1)
    line = html.escape("  ".join(q for q in (x["name"], x["mail"], time.strftime("%Y-%m-%d %H:%M")) if q))
    big = pr["w"] + pr["h"]
    rows = "".join(f'<div style="margin-left:{-(i % 2) * 9}em">{(line + "&nbsp;" * 8) * 8}</div>' for i in range(12))
    els = [f'<div id="scr" style="position:absolute;z-index:99980;left:50%;top:50%;width:{big}px;transform:translate(-50%,-50%) rotate(-24deg);color:#fff;opacity:.13;text-shadow:0 0 2px #000;font:600 {px}px/4.6 Arial,sans-serif;white-space:pre">{rows}</div>']
    if x["code"]:
        k = _pattern(x["code"])
        pic = np.zeros((*k.shape, 4), np.uint8)
        pic[..., :3] = np.where(k > 0, 255, 0)[..., None]
        pic[..., 3] = 3  # about one step in eighty: not seen, but it can be measured
        els.append(f'<img id="scrp" alt="" src="data:image/png;base64,{base64.b64encode(_png(pic)).decode()}" style="position:absolute;z-index:99981;inset:0;width:100%;height:100%;image-rendering:pixelated">')
    page = index.read_text(encoding="utf-8")
    at = page.index("</div>\n<script>")
    index.write_text(page[:at] + "\n".join(els) + "\n" + page[at:], encoding="utf-8")
    _lay_over(index)


def whose(film: Path, codes: dict, secs: float) -> list:
    """Compares a film with the pattern of every copy that was handed out: [[code, strength]], strongest first. Above 5 is a clear match."""
    import numpy as np
    w, h = GRID[0] * 6, GRID[1] * 6
    r = subprocess.run(["ffmpeg", "-v", "error", "-i", str(film), "-vf", f"fps={max(0.05, min(5, 80 / max(secs, 1))):.4f},scale={w}:{h}:flags=area,format=gray", "-frames:v", "90", "-f", "rawvideo", "-"], capture_output=True, creationflags=NO_WINDOW, timeout=900)
    n = len(r.stdout) // (w * h)
    if not n:
        raise RuntimeError("This file has no picture that can be read.")
    f = np.frombuffer(r.stdout[:n * w * h], np.uint8).reshape(n, GRID[1], 6, GRID[0], 6).astype(np.float32)
    g = f[:, :, 1:5, :, 1:5].mean((2, 4))  # the middle of every field
    q = np.pad(g, ((0, 0), (1, 1), (1, 1)), mode="edge")
    d = g - (q[:, :-2, 1:-1] + q[:, 2:, 1:-1] + q[:, 1:-1, :-2] + q[:, 1:-1, 2:]) / 4
    d = np.clip(d, -6, 6).mean(0)  # strong edges of the film do not count more than the pattern
    out = []
    for c in codes:
        k = _pattern(c).astype(np.float32)
        z = np.pad(k, 1, mode="edge")
        e = k - (z[:-2, 1:-1] + z[2:, 1:-1] + z[1:-1, :-2] + z[1:-1, 2:]) / 4
        out.append([c, round(float((d * e).sum() / (np.sqrt((d * d).sum() * (e * e).sum()) + 1e-9) * np.sqrt(d.size)), 1)])
    return sorted(out, key=lambda x: -x[1])

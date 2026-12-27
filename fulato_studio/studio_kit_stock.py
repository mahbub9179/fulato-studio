"""Stock libraries and fonts. A part of studio_kit.py."""
from __future__ import annotations

import hashlib
import os
import re
import secrets
import shutil
import time
from pathlib import Path

from . import secure, studio, studio_kit, studio_media


class Busy(studio_kit.Problem):
    """The library asks for a longer pause than a person waits for."""


_rest: dict[str, float] = {}  # a library that asked for a pause -> when it may be asked again
TRIES, LONGEST = 5, 20.0


def _pause(n: int, r=None) -> float:
    """How long to wait before try n + 1: what the library says, or 1.5, 3, 6, 12 seconds and a little more, so that not everybody comes back at once."""
    said = str(r.headers.get("retry-after") or "") if r is not None else ""
    return float(said) if re.fullmatch(r"\d{1,6}", said) and float(said) else 1.5 * 2 ** n * (1 + secrets.randbelow(250) / 1000)


def _wait(host: str, secs: float, last: bool, j: dict | None = None) -> None:
    if last or secs > LONGEST:
        mins = round(secs / 60)
        raise Busy(f"{host} is busy and asks to wait {f'about {mins} minutes' if mins > 1 else 'a little'}.")
    end = time.time() + secs
    while (left := end - time.time()) > 0:
        if j and j.get("stop"):
            raise studio_kit.Problem("Stopped.")
        time.sleep(min(0.5, left) if j else left)


def _open(url: str, j: dict | None = None, **kw):
    """Asks a library as its rules want it: with the studio's name, and again after a pause when it is busy."""
    import requests
    from urllib.parse import urlsplit
    host = urlsplit(url).hostname or ""
    for n in range(TRIES):
        if (left := _rest.get(host, 0) - time.time()) > 0:
            studio_kit._wait(host, left, False, j)
        try:
            r = requests.get(url, **{"timeout": 20, **kw, "headers": {"User-Agent": studio_kit.AGENT, **(kw.get("headers") or {})}})
        except requests.RequestException:
            if n:  # no connection: once more, then say so
                raise
            studio_kit._wait(host, _pause(0), False, j)
            continue
        if r.status_code not in (429, 500, 502, 503, 504):
            return r
        secs = _pause(n, r)
        r.close()
        if r.status_code == 429:
            _rest[host] = time.time() + secs
        elif n == TRIES - 1:
            return r
        studio_kit._wait(host, secs, n == TRIES - 1, j)


def _get(url: str, params: dict | None = None, headers: dict | None = None) -> dict:
    import requests
    try:
        r = _open(url, params=params, headers=headers)
    except requests.RequestException:
        raise studio_kit.Problem("The library did not answer. Check the internet connection.")
    if r.status_code in (401, 403):
        raise studio_kit.Problem("The library did not accept this key." if "Authorization" in (headers or {}) or "key" in (params or {}) else f"The library refused the question ({r.status_code}).")
    if r.status_code != 200:
        raise studio_kit.Problem(f"The library answered with an error ({r.status_code}).")
    try:
        return r.json()
    except ValueError:
        raise studio_kit.Problem("The library sent something unreadable.")


def stock_state(uid: str) -> dict:
    c = studio_kit.conf(uid)
    return {"l": [{"id": k, "name": v["name"], "kinds": v["kinds"], "site": v["site"], "key": v["key"], "ready": not v["key"] or bool(c.get("stock_" + k))} for k, v in studio_kit.STOCK.items()]}


def stock_key(uid: str, who: str, key: str) -> dict:
    if not studio_kit.STOCK.get(who, {}).get("key"):
        raise studio_kit.Problem("This library needs no key.")
    key = key.strip()
    if key and not re.fullmatch(r"[\w.-]{10,120}", key):
        raise studio_kit.Problem("This does not look like a key.")
    studio_kit._keep(uid, **{"stock_" + who: secure.seal(key) if key else ""})
    return stock_state(uid)


def _commons(q: str, page: int) -> dict:
    """The files of one page of results of Wikimedia Commons. It has two searches: the newer one is hardly ever busy but only counts from
    the start, the older one answers "too busy" more often than not."""
    api = "https://commons.wikimedia.org/w/api.php"
    about = {"action": "query", "format": "json", "prop": "imageinfo", "iiprop": "url|size|mime|extmetadata", "iiurlwidth": 330, "iiextmetadatafilter": "Artist|LicenseShortName"}
    if page <= 5:
        try:
            l = [x for x in studio_kit._get("https://commons.wikimedia.org/w/rest.php/v1/search/page", {"q": q, "limit": page * 20}).get("pages") or [] if str(x.get("key", "")).startswith("File:")][(page - 1) * 20:]
            if not l:
                return {}
            r = studio_kit._get(api, {**about, "pageids": "|".join(str(x["id"]) for x in l)})
            for n, x in enumerate(l):
                r.get("query", {}).get("pages", {}).get(str(x["id"]), {})["index"] = n
            if not r.get("error"):
                return r
        except Busy:
            raise
        except (studio_kit.Problem, KeyError):
            pass  # the older search
    for n in range(TRIES):
        r = studio_kit._get(api, {**about, "generator": "search", "gsrnamespace": 6, "gsrlimit": 20, "gsroffset": (page - 1) * 20, "gsrsearch": q})
        if not r.get("error"):
            break
        said = str(r["error"].get("code"))[:60]
        if "busy" not in said and "ratelimited" not in said:
            raise studio_kit.Problem(f"The library answered with an error ({said}).")
        studio_kit._wait("commons.wikimedia.org", _pause(n), n == TRIES - 1)
    return r


def stock(uid: str, who: str, kind: str, q: str, page: int) -> dict:
    p = studio_kit.STOCK.get(who)
    if not p or kind not in p["kinds"]:
        raise studio_kit.Problem("This library does not have that kind of file.")
    q = " ".join(q.split())[:100]
    if not q:
        raise studio_kit.Problem("Type what to look for.")
    key = secure.unseal(studio_kit.conf(uid).get("stock_" + who) or "") if p["key"] else ""
    if p["key"] and not key:
        raise studio_kit.Problem(f"Add your free {p['name']} key first.")
    page, l = max(1, min(50, page)), []

    def put(i, name, thumb, url, w=0, h=0, secs=0, by="", lic="", page_url="", ext=""):
        if url and str(url).startswith("https://"):
            l.append({"id": f"{who}-{kind}-{i}", "name": (str(name or q))[:80], "thumb": thumb if str(thumb or "").startswith("https://") else "", "url": url, "w": int(w or 0), "h": int(h or 0), "secs": round(float(secs or 0), 1),
                      "by": str(by or "")[:80], "lic": str(lic or "")[:60], "page": str(page_url or "")[:300], "ext": ext, "kind": kind, "who": who})
    if who == "openverse":
        r = studio_kit._get(f"https://api.openverse.org/v1/{'audio' if kind == 'audio' else 'images'}/", {"q": q, "page": page, "page_size": 20, "license_type": "commercial,modification", **({"extension": "png", "category": "illustration,digitized_artwork"} if kind == "cutout" else {})})
        for x in r.get("results") or []:
            put(x.get("id"), x.get("title"), x.get("thumbnail") if kind != "audio" else "", x.get("url"), x.get("width"), x.get("height"), (x.get("duration") or 0) / 1000, x.get("creator"), f"CC {str(x.get('license') or '').upper()} {x.get('license_version') or ''}".strip(), x.get("foreign_landing_url"))
    elif who == "commons":
        r = _commons(f"{q} filetype:{'bitmap' if kind == 'image' else kind}", page)
        for x in sorted((r.get("query") or {}).get("pages", {}).values(), key=lambda x: x.get("index", 0)):
            i = (x.get("imageinfo") or [{}])[0]
            m, plain = i.get("extmetadata") or {}, lambda v: re.sub(r"<[^>]+>", "", str((v or {}).get("value") or "")).strip()
            put(x.get("pageid"), re.sub(r"^File:|\.\w+$", "", x.get("title") or ""), i.get("thumburl"), i.get("url"), i.get("width"), i.get("height"), i.get("duration"), plain(m.get("Artist")), plain(m.get("LicenseShortName")), i.get("descriptionurl"))
    elif who == "pexels":
        h = {"Authorization": key}
        if kind == "video":
            for x in studio_kit._get("https://api.pexels.com/videos/search", {"query": q, "page": page, "per_page": 20}, h).get("videos") or []:
                f = sorted((v for v in x.get("video_files") or [] if v.get("file_type") == "video/mp4" and min(v.get("width") or 0, v.get("height") or 0) <= 1100), key=lambda v: -(v.get("width") or 0))
                if f:
                    put(x.get("id"), str(x.get("url") or "").rstrip("/").split("/")[-1].replace("-", " "), x.get("image"), f[0]["link"], f[0].get("width"), f[0].get("height"), x.get("duration"), (x.get("user") or {}).get("name"), "Pexels license", x.get("url"), ".mp4")
        else:
            for x in studio_kit._get("https://api.pexels.com/v1/search", {"query": q, "page": page, "per_page": 20}, h).get("photos") or []:
                put(x.get("id"), x.get("alt"), (x.get("src") or {}).get("medium"), (x.get("src") or {}).get("large2x"), x.get("width"), x.get("height"), 0, x.get("photographer"), "Pexels license", x.get("url"), ".jpg")
    else:
        r = studio_kit._get("https://pixabay.com/api/" + ("videos/" if kind == "video" else ""), {"key": key, "q": q, "page": page, "per_page": 20, "safesearch": "true", **({"colors": "transparent"} if kind == "cutout" else {})})
        for x in r.get("hits") or []:
            v = ((x.get("videos") or {}).get("medium") or {}) if kind == "video" else {}
            put(x.get("id"), x.get("tags"), v.get("thumbnail") or x.get("webformatURL"), v.get("url") or x.get("largeImageURL"), v.get("width") or x.get("imageWidth"), v.get("height") or x.get("imageHeight"), x.get("duration"), x.get("user"), "Pixabay license", x.get("pageURL"), ".mp4" if kind == "video" else "")
    with studio_kit._lock:
        while len(studio_kit._found) > 2000:
            studio_kit._found.pop(next(iter(studio_kit._found)))
        for x in l:
            studio_kit._found[f"{uid}:{x['id']}"] = x
    return {"l": [{k: v for k, v in x.items() if k not in ("url", "ext")} for x in l], "more": len(l) >= 18}


_MIME = {"image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp", "image/gif": ".gif", "video/mp4": ".mp4", "video/webm": ".webm", "video/quicktime": ".mov", "audio/mpeg": ".mp3", "audio/mp3": ".mp3", "audio/ogg": ".ogg", "application/ogg": ".ogg",
         "audio/wav": ".wav", "audio/x-wav": ".wav", "audio/flac": ".flac", "audio/x-flac": ".flac", "video/ogg": ".ogv", "audio/mp4": ".m4a"}


def _public(url: str) -> bool:
    """An https address on the open internet, not a machine in this house."""
    import ipaddress
    import socket
    from urllib.parse import urlsplit
    u = urlsplit(url)
    if u.scheme != "https" or not u.hostname:
        return False
    try:
        return all(ipaddress.ip_address(i[4][0].split("%")[0]).is_global for i in socket.getaddrinfo(u.hostname, 443, proto=socket.IPPROTO_TCP))
    except (OSError, ValueError):
        return False


def _fetch(url: str, out: Path, most: int, j: dict | None = None, again: bool = False) -> str:
    """Downloads one file, following redirects only to public addresses; returns its type."""
    import requests
    from urllib.parse import urljoin
    for _ in range(5):
        if not _public(url):
            raise studio_kit.Problem("This address cannot be used.")
        try:
            r = _open(url, j, timeout=30, stream=True, allow_redirects=False)
        except requests.RequestException:
            raise studio_kit.Problem("The file could not be downloaded.")
        if r.is_redirect:
            url = urljoin(url, r.headers["location"])
            continue
        if r.status_code != 200:
            raise studio_kit.Problem(f"The file could not be downloaded ({r.status_code}).")
        n, all_ = 0, int(r.headers.get("content-length") or 0)
        try:
            with out.open("wb") as f:
                for part in r.iter_content(1 << 18):
                    n += len(part)
                    if n > most or (j and j.get("stop")):
                        break
                    f.write(part)
                    if j is not None and all_:
                        j["pct"] = round(min(95, 95 * n / all_), 1)
        except requests.RequestException:
            if again:
                raise studio_kit.Problem("The connection was lost during the download.")
            return studio_kit._fetch(url, out, most, j, True)
        if n > most:
            out.unlink(missing_ok=True)
            raise studio_kit.Problem(f"The file is larger than {most >> 20} MB.")
        return r.headers.get("content-type", "").split(";")[0].strip().lower()
    raise studio_kit.Problem("The file could not be downloaded.")


def stock_add(uid: str, i: str) -> dict:
    x = studio_kit._found.get(f"{uid}:{i}")
    if not x:
        raise studio_kit.Problem("Search again, then add it.")

    def work(j):
        j["step"] = "Downloading"
        d = studio.DERIVED / "stock"
        d.mkdir(parents=True, exist_ok=True)
        name = studio_kit._safe(x["name"], 50) or x["kind"]
        tmp = d / (secrets.token_hex(6) + ".part")
        try:
            t = studio_kit._fetch(x["url"], tmp, 600 << 20, j)
            if j["stop"]:
                raise studio_kit.Problem("Stopped.")
            ext = x["ext"] or _MIME.get(t) or Path(x["url"].split("?")[0]).suffix.lower()
            if ext not in studio.VIDEO_EXT | studio.AUDIO_EXT | studio.IMAGE_EXT | {".ogv"}:
                raise studio_kit.Problem("This kind of file cannot be opened here.")
            out = d / f"{name} {hashlib.sha1(x['url'].encode()).hexdigest()[:6]}{ext}"
            if ext in (".webm", ".ogv") and x["kind"] == "video":
                j["step"], out = "Making it easy to edit", out.with_suffix(".mp4")
                studio_kit._ff(j, ["-i", str(tmp), "-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-pix_fmt", "yuv420p", "-vf", "scale=trunc(iw/2)*2:trunc(ih/2)*2", "-c:a", "aac", "-b:a", "192k", str(out)], x["secs"], 0, 98)
            else:
                os.replace(tmp, out)
        finally:
            tmp.unlink(missing_ok=True)
        return {"media": studio_kit._add(out, uid), "credit": {"name": x["name"], "by": x["by"], "lic": x["lic"], "page": x["page"], "who": studio_kit.STOCK[x["who"]]["name"]}}
    return studio_media._start(uid, "stock", work)


# ── fonts ────────────────────────────────────────────────────────────────────
FONTS = studio_kit.ROOT / "fonts"
_FONT_EXT = (".ttf", ".otf", ".woff2", ".woff", ".ttc")


def _font_info(p: Path, number: int = 0) -> dict | None:
    from fontTools.ttLib import TTFont
    try:
        f = TTFont(str(p), fontNumber=number, lazy=True)
        n = f["name"]
        fam = n.getDebugName(16) or n.getDebugName(1)
        o = {"family": str(fam or "").strip()[:60], "style": str(n.getDebugName(17) or n.getDebugName(2) or "")[:40], "weight": int(f["OS/2"].usWeightClass) if "OS/2" in f else 400,
             "italic": bool(f["OS/2"].fsSelection & 1) if "OS/2" in f else False, "embed": not (f["OS/2"].fsType & 0x0002) if "OS/2" in f else True, "var": "fvar" in f}
        f.close()
        return o if re.fullmatch(r"[\w .&+'-]{1,60}", o["family"]) else None
    except Exception:
        return None


def fonts(uid: str) -> dict:
    """The fonts this person added, and the font families of this PC."""
    idx = studio._read(FONTS / "index.json") or {}
    fams: set[str] = set()
    if os.name == "nt":
        import winreg
        for root in (winreg.HKEY_LOCAL_MACHINE, winreg.HKEY_CURRENT_USER):
            try:
                with winreg.OpenKey(root, r"SOFTWARE\Microsoft\Windows NT\CurrentVersion\Fonts") as k:
                    for i in range(winreg.QueryInfoKey(k)[1]):
                        n = re.sub(r"\s*\((TrueType|OpenType|All res|VGA res|Type 1)\)\s*$", "", winreg.EnumValue(k, i)[0])
                        for one in n.split(" & "):
                            one = re.sub(r"(\s+(Thin|Extra|Ultra|Light|Semi|Demi|Regular|Medium|Bold|Heavy|Black|Italic|Oblique|Semibold|SemiBold|ExtraBold|ExtraLight|Semilight|Extrabold|Book))+$", "", one).strip()
                            if one and not re.search(r"\d,\d|^\W", one):
                                fams.add(one)
            except OSError:
                pass
    mine = [{"id": k, **{q: v[q] for q in ("family", "style", "weight", "italic", "embed", "file")}} for k, v in idx.items() if v.get("owner") == uid]
    return {"mine": sorted(mine, key=lambda v: (v["family"].lower(), v["weight"])), "pc": sorted(fams, key=str.lower)}


def font_add(uid: str, name: str, data: bytes, how: str = "") -> dict:
    ext = Path(name).suffix.lower()
    if ext not in _FONT_EXT or not 100 < len(data) < 30 << 20:
        raise studio_kit.Problem("Choose a TTF, OTF or WOFF font under 30 MB.")
    FONTS.mkdir(parents=True, exist_ok=True)
    i = hashlib.sha1(data + uid.encode()).hexdigest()[:12]
    f = FONTS / (i + ext)
    f.write_bytes(data)
    o = _font_info(f)
    if not o:
        f.unlink(missing_ok=True)
        raise studio_kit.Problem("This font could not be read.")
    with studio_kit._lock:
        idx = studio._read(FONTS / "index.json") or {}
        if sum(1 for v in idx.values() if v.get("owner") == uid) >= 300:
            raise studio_kit.Problem("There are already 300 fonts here. Remove some first.")
        idx[i] = {**o, "owner": uid, "file": studio_kit._safe(Path(name).name, 80), "ext": ext, "from": how, "at": round(time.time(), 1)}
        studio._write(FONTS / "index.json", idx)
    return fonts(uid)


def font_remove(uid: str, i: str) -> dict:
    with studio_kit._lock:
        idx = studio._read(FONTS / "index.json") or {}
        if idx.get(i, {}).get("owner") != uid:
            raise studio_kit.Problem("Not found.")
        v = idx.pop(i)
        studio._write(FONTS / "index.json", idx)
    (FONTS / (i + v["ext"])).unlink(missing_ok=True)
    return fonts(uid)


def font_google(uid: str, family: str) -> dict:
    """Gets one family (normal and bold) from Google Fonts. Google sees the name of the font, nothing of the project."""
    import requests
    family = " ".join(family.split())
    if not re.fullmatch(r"[A-Za-z0-9 ]{2,40}", family):
        raise studio_kit.Problem("Type the name of a Google font, for example Poppins.")
    got = None
    for wght in (":wght@400;700", ""):
        try:
            r = requests.get("https://fonts.googleapis.com/css2?family=" + family.replace(" ", "+") + wght, headers={"User-Agent": studio_kit.AGENT}, timeout=20)
        except requests.RequestException:
            raise studio_kit.Problem("Google Fonts did not answer. Check the internet connection.")
        urls = re.findall(r"url\((https://fonts\.gstatic\.com/[^)]+\.(?:ttf|otf|woff2?))\)", r.text) if r.status_code == 200 else []
        for u in dict.fromkeys(urls):
            tmp = studio_kit._made("font" + Path(u).suffix)
            studio_kit._fetch(u, tmp, 30 << 20)
            got = font_add(uid, f"{family}{Path(u).suffix}", tmp.read_bytes(), "Google Fonts")
            tmp.unlink(missing_ok=True)
        if got:
            return got
    raise studio_kit.Problem(f"Google Fonts has no font named {family}.")


def font_file(i: str, uid: str | None = None) -> Path | None:
    """A person's own font. The file's name comes from our list, never from the request."""
    for k, v in (studio._read(FONTS / "index.json") or {}).items():
        if k == i and studio_kit._ID.fullmatch(k) and (uid is None or v.get("owner") == uid):
            f = FONTS / (k + v["ext"])
            return f if f.is_file() else None
    return None


def fonts_of(pr: dict) -> set[str]:
    """Every font family a project's texts and graphics ask for by name."""
    out = {t.get("font") for t in pr.get("texts") or []}

    def walk(v):
        if isinstance(v, dict):
            if v.get("k") in ("text", "show") and isinstance(v.get("p"), dict):
                out.add(v["p"].get("fn"))
            for x in v.values():
                walk(x)
        elif isinstance(v, list) and v and isinstance(v[0], (dict, list)):
            for x in v:
                walk(x)
    for k in ("clips", "overlays", "adjust", "groups", "gtl", "gshare"):
        walk(pr.get(k))
    return {f for f in out if f and f not in studio.FONTS}


def font_files(pr: dict) -> list[tuple[dict, Path]]:
    fams, uid = fonts_of(pr), pr.get("owner", "")
    idx = studio._read(FONTS / "index.json") or {} if fams else {}
    return [(v, FONTS / (k + v["ext"])) for k, v in idx.items() if v.get("owner") == uid and v["family"] in fams and (FONTS / (k + v["ext"])).is_file()]


def font_css(pr: dict, folder: Path) -> str:
    """@font-face rules for the export page: a person's own fonts come from their files, others from this PC."""
    out, have = "", set()
    for v, f in font_files(pr):
        (folder / "assets").mkdir(parents=True, exist_ok=True)
        shutil.copy2(f, folder / "assets" / f"font_{f.name}")
        have.add(v["family"])
        out += f"@font-face{{font-family:\"{v['family']}\";font-weight:{'100 900' if v.get('var') else v['weight']};font-style:{'italic' if v['italic'] else 'normal'};src:url('assets/font_{f.name}')}}"
    from .studio_text import NAMED_FONTS, named_font
    ours = (fonts_of(pr) - have) & set(NAMED_FONTS)
    out += "".join(named_font(fam, folder) for fam in sorted(ours))
    for fam in sorted(fonts_of(pr) - have - ours):
        for w, name in ((400, ""), (700, " Bold")):
            out += f"@font-face{{font-family:\"{fam}\";font-weight:{w};src:local('{fam}{name}')" + (f",local('{fam}')" if name else "") + "}"
    return out

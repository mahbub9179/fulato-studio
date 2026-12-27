"""The Video Studio's web routes (/api/video/...), used by Fulato Studio's server and by the separate Fulato Studio app.

The caller's own middleware signs the person in and puts the account in request.state.user before a route runs."""
from __future__ import annotations

import asyncio
import os
import re
import subprocess
import time
from pathlib import Path

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, JSONResponse, Response

from . import workspace as wsp
from .accounts import Problem


def attach(app: FastAPI, asst, fail, wsfail, need_admin) -> None:
    # ── video edits ─────────────────────────────────────────────────────────
    from . import video

    @app.get("/api/video/jobs")
    def video_list():
        return {"jobs": [video.public(j) for j in video.jobs()[::-1] if video.mine(j)], "styles": video.STYLES}

    def upload_dir(request: Request) -> Path:
        """Admins upload into the shared folder; every customer gets a folder of their own."""
        u = request.state.user
        d = video.UPLOADS if u.get("role") == "admin" else video.UPLOADS / (re.sub(r"[^a-zA-Z0-9]", "", u["id"]) or "x")
        d.mkdir(parents=True, exist_ok=True)
        return d

    def own_upload(request: Request, path: str) -> str:
        """A customer may only point at files it uploaded itself, never at other files on the owner's PC.
        Returns the checked full path, or raises."""
        base = os.path.realpath(upload_dir(request))
        full = os.path.realpath(path)
        if not full.startswith(base + os.sep):
            raise Problem("Upload the video first.")
        return full

    @app.post("/api/video/edit")
    def video_edit(body: dict, request: Request):
        try:
            req = str(body.get("request", ""))
            path = str(body.get("path", ""))
            if not body.get("job") and request.state.user.get("role") != "admin":
                path = own_upload(request, path)
            if body.get("job"):
                j = video.change(str(body["job"]), req, str(body.get("style", "")), body.get("opts") or None)
            else:
                # the person says what they want; the style is read from their words (nothing picked in the UI)
                style = video.style_from(str(body.get("style", ""))) or video.style_from(req) or ("clean" if req.strip() else "vlog")
                j = video.submit(path, style,
                                 video.opts_from_request(req) | (body.get("opts") or {}), request=req)
            return {"job": video.public(j)}
        except Exception as e:
            return fail(Problem(wsp.safe_error(e)))

    # ── Video Studio editor (edit by hand, and export) ──────────
    from . import renders, rescue, studio

    def _who(request: Request):
        u = request.state.user
        return u["id"], u.get("role") == "admin"

    def own_media(request: Request, mid: str) -> str:
        """Stops one account from opening another account's media by guessing its id."""
        uid, admin = _who(request)
        if not studio.may_use(mid, uid, admin):
            raise HTTPException(404, "Media not found.")
        return mid

    def _sp(fn):
        try:
            return fn()
        except (studio.Problem, ValueError, FileNotFoundError) as e:
            return fail(Problem(wsp.safe_error(e)))

    @app.get("/api/video/studio/projects")
    def studio_list(request: Request, trash: int = 0):
        return {"projects": studio.projects(*_who(request), bool(trash))}

    @app.get("/api/video/studio/storage")
    def studio_storage(request: Request):
        return _sp(lambda: studio.storage_all(*_who(request)))

    @app.post("/api/video/studio/storage/clear")
    def studio_clear(body: dict, request: Request):
        return _sp(lambda: studio.clear_cache(*_who(request), str(body.get("project") or ""), bool(body.get("proxies"))))

    @app.post("/api/video/studio/projects/{pid}/meta")
    def studio_meta(pid: str, body: dict, request: Request):
        return _sp(lambda: {"project": studio.set_meta(pid, *_who(request), body)})

    @app.post("/api/video/studio/projects/{pid}/trash")
    def studio_trash(pid: str, request: Request):
        return _sp(lambda: studio.trash(pid, *_who(request)) or {"ok": True})

    @app.post("/api/video/studio/projects/{pid}/untrash")
    def studio_untrash(pid: str, request: Request):
        return _sp(lambda: studio.trash(pid, *_who(request), True) or {"ok": True})

    @app.post("/api/video/studio/projects")
    async def studio_new(body: dict, request: Request):
        uid, admin = _who(request)

        def make():
            job = video.get(body["job"]) if body.get("job") else None
            if body.get("job") and (not job or job.get("status") != "done"):
                raise studio.Problem("That edit is not finished yet.")
            return {"project": studio.create(uid, body.get("name", ""), body.get("aspect", "9:16"),
                                             [str(m) for m in body.get("media") or [] if studio.may_use(str(m), uid, admin)], job,
                                             str(body.get("template") or ""))}
        return await asyncio.to_thread(_sp, make)

    @app.get("/api/video/studio/templates")
    def studio_templates(request: Request):
        _who(request)  # signed in only, like the rest of the studio
        return {"templates": studio.templates()}

    @app.get("/api/video/studio/projects/{pid}")
    def studio_get(pid: str, request: Request):
        def load():
            uid, adm = _who(request)
            pr = studio.get(pid, uid, adm)
            return {"project": pr, "media": studio.media_for(uid, adm, pr)}
        return _sp(load)

    @app.post("/api/video/studio/projects/{pid}")
    def studio_save(pid: str, body: dict, request: Request):
        def store():
            uid, adm = _who(request)
            with studio._lock:
                # "seen" is the last AI change this page knows. A page that is behind takes the newer version in first and saves again
                if "seen" in body and (studio.get(pid, uid, adm).get("ai_at") or 0) != body["seen"]:
                    raise studio.Problem("This project was changed by an AI app.")
                return {"project": studio.save(pid, body, uid, adm)}
        return _sp(store)

    @app.post("/api/video/studio/projects/{pid}/code")
    def studio_code(pid: str, body: dict, request: Request):
        """The open film as one text, or that text as a film again. Nothing is saved here: the editor does that, with its own undo."""
        def go():
            from . import film_code
            uid, adm = _who(request)
            pr = studio.get(pid, uid, adm)
            cut = {**pr, **{k: v for k, v in (body.get("cut") or {}).items() if k in film_code.HEAD}}
            if "text" not in body:
                return {"text": film_code.write(cut)}
            m = {k: v for k, v in studio.media().items() if adm or v.get("owner") == uid or k in studio._used(pr)}
            ids, said = film_code.read(cut, str(body["text"])[:5_000_000], m)
            return {"cut": {k: cut[k] for k in film_code.HEAD if k in cut}, "ids": ids, "said": said, "text": film_code.write(cut)}
        return _sp(go)

    @app.delete("/api/video/studio/projects/{pid}")
    def studio_delete(pid: str, request: Request):
        return _sp(lambda: studio.delete(pid, *_who(request)) or {"ok": True})

    @app.post("/api/video/studio/projects/{pid}/export")
    def studio_export(pid: str, body: dict, request: Request):
        return _sp(lambda: {"export": studio.export(pid, *_who(request), body.get("quality", "looks"), body.get("range"), body.get("opts"))})

    @app.post("/api/video/studio/projects/{pid}/queue")
    def studio_queue(pid: str, body: dict, request: Request):
        return _sp(lambda: {"export": studio.export_jobs(pid, *_who(request), body.get("jobs"))})

    @app.get("/api/video/studio/projects/{pid}/autosave")
    def studio_rescue(pid: str, request: Request):
        return _sp(lambda: rescue.found(pid, *_who(request)))

    @app.post("/api/video/studio/projects/{pid}/autosave")
    def studio_rescue_keep(pid: str, body: dict, request: Request):
        return _sp(lambda: (rescue.done if "done" in body else rescue.keep)(pid, *_who(request), body))

    @app.get("/api/video/studio/projects/{pid}/history")
    def studio_history(pid: str, request: Request):
        return _sp(lambda: {"versions": studio.history(pid, *_who(request))})

    @app.get("/api/video/studio/projects/{pid}/history/{hid}")
    def studio_history_read(pid: str, hid: str, request: Request):
        return _sp(lambda: {"project": studio.history_read(pid, hid, *_who(request))})

    @app.post("/api/video/studio/projects/{pid}/history/{hid}/restore")
    def studio_history_get(pid: str, hid: str, request: Request):
        return _sp(lambda: {"project": studio.history_get(pid, hid, *_who(request))})

    @app.post("/api/video/studio/projects/{pid}/versions")
    def studio_versions(pid: str, body: dict, request: Request):
        return _sp(lambda: {"export": studio.export_versions(pid, *_who(request), body.get("aspects"), body.get("quality", "looks"),
                                                             body.get("range"), body.get("opts"))})

    @app.post("/api/video/studio/projects/{pid}/cancel")
    def studio_cancel(pid: str, request: Request):
        return _sp(lambda: studio.cancel(pid, *_who(request)) or {"ok": True})

    @app.post("/api/video/studio/projects/{pid}/preview")
    async def studio_preview(pid: str, request: Request):
        return await asyncio.to_thread(_sp, lambda: {"url": studio.preview(pid, *_who(request))})

    @app.get("/api/video/studio/media")
    def studio_media(request: Request):
        return {"media": studio.media_for(*_who(request))}

    @app.get("/api/video/studio/encoders")
    async def studio_encoders(request: Request):
        from . import studio_render as R, studio_set
        uid = _who(request)[0]
        return {"encoders": await asyncio.to_thread(lambda: studio_set.allowed(uid, R.encoders()))}

    @app.get("/api/video/studio/prefs")
    def studio_prefs(request: Request):
        from . import studio_set
        return {"prefs": studio_set.prefs(_who(request)[0])}

    @app.post("/api/video/studio/prefs")
    def studio_prefs_save(body: dict, request: Request):
        from . import studio_set
        return _sp(lambda: {"prefs": studio_set.save_prefs(*_who(request), body.get("prefs") or {})})

    @app.get("/api/video/studio/system")
    async def studio_system(request: Request):
        """Memory, graphics cards and encoders of this PC, for the Preferences window."""
        from . import studio_set
        who = _who(request)
        return await asyncio.to_thread(_sp, lambda: studio_set.system(*who))

    @app.post("/api/video/studio/folders")
    def studio_folders(body: dict, request: Request):
        """Folder names on this PC, for the owner's folder picker."""
        from . import studio_set
        if not _who(request)[1]:
            raise HTTPException(403, "Only the owner of this PC can choose folders.")
        path = str(body.get("path") or "")
        return _sp(lambda: studio_set.new_folder(path, body["make"]) if body.get("make") else studio_set.folders(path, bool(body.get("files"))))

    @app.post("/api/video/studio/vst")
    async def studio_vst(body: dict, request: Request):
        from . import studio_set
        if not _who(request)[1]:
            raise HTTPException(403, "Only the owner of this PC can do this.")
        return await asyncio.to_thread(_sp, lambda: {"plugins": studio_set.plugins(body.get("dirs") or [])})

    @app.post("/api/video/studio/diagnostics")
    async def studio_diagnostics(request: Request):
        from . import studio_set
        who = _who(request)
        return await asyncio.to_thread(_sp, lambda: studio_set.desktop_log(*who))

    @app.post("/api/video/studio/projects/{pid}/sync")
    def studio_sync(pid: str, body: dict, request: Request):
        from . import studio_set
        return _sp(lambda: studio_set.sync(pid, *_who(request), bool(body.get("pull"))))

    @app.get("/api/video/studio/projects/{pid}/rq")
    def studio_rq(pid: str, request: Request):
        from . import studio_render as R
        return _sp(lambda: {"queue": R.queue(pid, *_who(request)), "busy": R.busy(pid), "now": time.time()})

    @app.post("/api/video/studio/projects/{pid}/rq/{what}")
    def studio_rq_do(pid: str, what: str, body: dict, request: Request):
        """The saved render queue: add, edit, remove, order, start, stop, reveal."""
        from . import studio_render as R
        who = _who(request)
        ids = [str(x) for x in body.get("ids") or []] if isinstance(body.get("ids"), list) else []
        job = str(body.get("id") or "")
        do = {"add": lambda: R.add(pid, *who, body.get("jobs")), "edit": lambda: R.edit(pid, *who, job, body.get("job") or {}),
              "remove": lambda: R.remove(pid, *who, ids), "order": lambda: R.order(pid, *who, ids),
              "start": lambda: R.start(pid, *who, ids or None), "stop": lambda: R.stop(pid, *who), "reveal": lambda: R.reveal(pid, *who, job)}.get(what)

        def go():
            if not do:
                raise studio.Problem("Unknown action.")
            do()
            return {"queue": R.queue(pid, *who), "busy": R.busy(pid), "now": time.time()}
        return _sp(go)

    @app.get("/api/video/studio/renders")
    async def studio_renders(request: Request, project: str = ""):
        """The exports made so far, newest first."""
        return await asyncio.to_thread(_sp, lambda: renders.every(*_who(request), project))

    @app.get("/api/video/studio/renders/{rid}/{what}")
    async def studio_render_file(rid: str, what: str, request: Request):
        if what not in ("file", "thumb"):
            raise HTTPException(404)
        who = _who(request)
        return await asyncio.to_thread(_sp, lambda: FileResponse(renders.path(rid, *who) if what == "file" else renders.thumb(rid, *who)))

    @app.post("/api/video/studio/renders/{what}")
    async def studio_renders_do(what: str, body: dict, request: Request):
        """reveal, media (use it in a film), again, remove (files: the films too)."""
        who, rid = _who(request), str(body.get("id") or "")
        if what == "reveal" and not who[1]:
            return fail(Problem("Only the owner of this computer can open folders."), 403)

        def go():
            if what == "reveal":
                return renders.reveal(rid, *who) or {"ok": True}
            if what == "media":
                return {"media": renders.take(rid, *who)}
            if what == "again":
                return renders.again(rid, *who) or {"ok": True}
            if what == "remove":
                return {"gone": renders.remove([str(x) for x in body.get("ids") or []], *who, bool(body.get("files")))}
            raise studio.Problem("Unknown.")
        return await asyncio.to_thread(_sp, go)

    @app.post("/api/video/studio/projects/{pid}/reveal")
    def studio_reveal(pid: str, request: Request):
        return _sp(lambda: studio.reveal(pid, *_who(request)) or {"ok": True})

    @app.post("/api/video/studio/media")
    async def studio_add(body: dict, request: Request):
        uid, admin = _who(request)

        def add():
            if body.get("job"):
                j = video.get(body["job"])
                if not j:
                    raise studio.Problem("That edit was not found.")
                return {"media": studio.add_media(j["output"] if body.get("which") != "source" else j["input"], uid)}
            if not admin:  # a path names a file on the owner's PC: only admins may pick those; customers upload
                raise studio.Problem("Upload the file to add it.")
            if body.get("file"):  # chosen in Media storage: the file stays where it is
                f = Path(str(body["file"]))
                if not f.is_absolute():
                    raise studio.Problem("Media not found.")
                return {"media": studio.add_media(f, uid)}
            return {"media": studio.add_media(video.find_video(str(body.get("path", ""))), uid)}
        return await asyncio.to_thread(_sp, add)

    @app.post("/api/video/studio/derive")
    async def studio_derive(body: dict, request: Request):
        """Reverse, stabilise or grab a still frame: a new media item."""
        uid, admin = _who(request)
        return await asyncio.to_thread(_sp, lambda: {"media": studio.derive(
            str(body.get("media", "")), str(body.get("op", "")), float(body.get("at") or 0), uid, admin, float(body.get("to") or 0))})

    @app.get("/api/video/studio/cutout")
    async def studio_cutout_status():
        """Is the on-device background-removal model downloaded?"""
        from . import cutout
        return await asyncio.to_thread(cutout.status)

    @app.post("/api/video/studio/cutout/install")
    async def studio_cutout_install(request: Request):
        """Download the background-removal model (pinned, SHA-256 checked). Admins only."""
        from . import cutout
        try:
            need_admin(request)
            return await asyncio.to_thread(cutout.start_install)
        except Exception as e:
            return wsfail(e)

    @app.get("/api/video/studio/tools")
    async def studio_tools_status(request: Request):
        """AI tools on this PC: which models are downloaded, and the voices for text to speech."""
        from . import cloud_voices, studio_tools
        uid, _ = _who(request)
        return {**await asyncio.to_thread(studio_tools.status),
                "voices": [{"id": k, "name": v[0]} for k, v in studio_tools.VOICES.items()] + await asyncio.to_thread(cloud_voices.voices, uid)}

    @app.post("/api/video/studio/tools/{name}/install")
    async def studio_tools_install(name: str, request: Request):
        """Download one AI tool's model (pinned address, SHA-256 checked). Admins only."""
        from . import studio_tools
        try:
            need_admin(request)
            return await asyncio.to_thread(_sp, lambda: studio_tools.install(name))
        except Exception as e:
            return wsfail(e)

    @app.post("/api/video/studio/tools/separate")
    async def studio_tools_separate(body: dict, request: Request):
        """Voice only and music only, as two new sound items."""
        from . import studio_tools
        uid, admin = _who(request)
        return await asyncio.to_thread(_sp, lambda: {"media": studio_tools.separate(str(body.get("media", "")), uid, admin)})

    @app.post("/api/video/studio/tools/upscale")
    async def studio_tools_upscale(body: dict, request: Request):
        """A sharper copy twice as big."""
        from . import studio_tools
        uid, admin = _who(request)
        return await asyncio.to_thread(_sp, lambda: {"media": studio_tools.upscale(str(body.get("media", "")), uid, admin)})

    @app.get("/api/video/studio/tools/still/{mid}")
    async def studio_tools_still(mid: str, request: Request, t: float = 0):
        """One frame of a clip to paint on for AI remove."""
        from . import studio_tools
        uid, admin = _who(request)
        return await asyncio.to_thread(_sp, lambda: FileResponse(studio_tools.still(mid, t, uid, admin), media_type="image/jpeg"))

    @app.post("/api/video/studio/tools/remove")
    async def studio_tools_remove(body: dict, request: Request):
        """A copy with the painted-over area filled in from around it (body.mask: a PNG data URL, white or opaque = remove)."""
        import base64
        from . import studio_tools
        uid, admin = _who(request)
        raw = str(body.get("mask") or "")
        if len(raw) > 12_000_000:
            return fail(Problem("The painted area is too big."))
        try:
            png = base64.b64decode(raw.split(",", 1)[-1], validate=False)
        except ValueError:
            return fail(Problem("Paint over what to remove first."))
        return await asyncio.to_thread(_sp, lambda: {"media": studio_tools.remove(
            str(body.get("media", "")), png, float(body.get("a") or 0), float(body.get("b") or 0), uid, admin)})

    @app.post("/api/video/studio/tools/expand")
    async def studio_tools_expand(body: dict, request: Request):
        """A copy in a new shape with the new space made up by AI around the original."""
        from . import studio_tools
        uid, admin = _who(request)
        return await asyncio.to_thread(_sp, lambda: {"media": studio_tools.expand(
            str(body.get("media", "")), str(body.get("shape", "")), str(body.get("prompt", "")), float(body.get("t") or 0), uid, admin)})

    @app.post("/api/video/studio/tools/video")
    async def studio_tools_video(body: dict, request: Request):
        """Start making a short video from text on this PC (a few minutes); GET the same address for progress."""
        from . import studio_tools
        uid, admin = _who(request)
        return await asyncio.to_thread(_sp, lambda: {"job": studio_tools.make_video(
            str(body.get("prompt", "")), str(body.get("shape", "")), int(body.get("seconds") or 3), uid, admin)})

    @app.get("/api/video/studio/tools/video")
    async def studio_tools_video_job(request: Request):
        from . import studio_tools
        uid, _ = _who(request)
        return {"job": studio_tools.video_job(uid)}

    @app.post("/api/video/studio/projects/{pid}/compound")
    async def studio_compound(pid: str, body: dict, request: Request):
        """Clips next to each other, with the titles, sounds and overlays chosen with them, as one video (compound clip)."""
        uid, admin = _who(request)
        return await asyncio.to_thread(_sp, lambda: studio.compound(pid, list(body.get("ids") or []), uid, admin, str(body.get("inside") or "")))

    @app.post("/api/video/studio/projects/{pid}/bounce")
    async def studio_bounce(pid: str, body: dict, request: Request):
        """The mixed sound, or one track of it, as a new sound file for the timeline."""
        uid, admin = _who(request)
        return await asyncio.to_thread(_sp, lambda: {"media": studio.bounce(pid, str(body.get("trk") or "main"), body.get("range"), uid, admin)})

    @app.post("/api/video/studio/track")
    async def studio_track(body: dict, request: Request):
        """Follow an object or a face through a video (motion tracking)."""
        uid, admin = _who(request)
        box = body.get("box")
        try:
            box = [min(1.0, max(0.0, float(v))) for v in box] if isinstance(box, list) and len(box) == 4 else None
        except (TypeError, ValueError):
            box = None
        return await asyncio.to_thread(_sp, lambda: studio.track(str(body.get("media") or ""), float(body.get("from") or 0),
                                                                  float(body.get("to") or 0), box, bool(body.get("face")), uid, admin))

    @app.post("/api/video/studio/multicam")
    async def studio_multicam(body: dict, request: Request):
        """Angles of one scene lined up by their sound (multicam)."""
        uid, admin = _who(request)
        return await asyncio.to_thread(_sp, lambda: studio.multicam(list(body.get("media") or []), uid, admin, body.get("sound") is True))

    @app.get("/api/video/studio/projects/{pid}/speech")
    async def studio_speech(pid: str, request: Request):
        """Where sound other than ducked music plays (for the editor's live auto ducking)."""
        uid, admin = _who(request)
        return await asyncio.to_thread(_sp, lambda: {"regions": studio.speech_regions(studio.get(pid, uid, admin))})

    @app.post("/api/video/studio/projects/{pid}/nest")
    async def studio_nest(pid: str, body: dict, request: Request):
        """Another project rendered into one clip for this project (a nested sequence)."""
        uid, admin = _who(request)
        return await asyncio.to_thread(_sp, lambda: studio.nest(pid, str(body.get("source") or ""), uid, admin))

    @app.post("/api/video/studio/tools/speak")
    async def studio_tools_speak(body: dict, request: Request):
        """Text read aloud on this PC (or in a voice copied from a clip): a new sound item."""
        from . import studio_tools
        uid, admin = _who(request)
        return await asyncio.to_thread(_sp, lambda: {"media": studio_tools.speak(
            str(body.get("text", "")), str(body.get("voice", "auto")), str(body.get("ref", "")), float(body.get("speed") or 1), uid, admin)})

    @app.post("/api/video/studio/tools/dub")
    async def studio_tools_dub(body: dict, request: Request):
        """The captions spoken in another language, at the same moments: a new sound item."""
        from . import studio_tools
        uid, admin = _who(request)
        lines = [x for x in (body.get("lines") or []) if isinstance(x, dict)]
        return await asyncio.to_thread(_sp, lambda: studio_tools.dub(asst, lines, str(body.get("target") or ""), str(body.get("name") or ""),
                                                                     bool(body.get("man")), uid, admin, body.get("ready") is True))

    @app.post("/api/video/studio/upload")
    async def studio_upload(request: Request):
        from urllib.parse import unquote
        name = Path(unquote(request.headers.get("x-filename", "file"))).name
        from . import studio_media
        if Path(name).suffix.lower() not in studio.VIDEO_EXT | studio.AUDIO_EXT | studio.IMAGE_EXT | studio_media.PHOTO_EXT:
            return fail(Problem("Choose a video, audio or picture file."))
        safe = re.sub(r'[^\w.\- ]', '_', name)
        dest = upload_dir(request) / f"{int(time.time())}-{safe}"
        size = 0
        with open(dest, "wb") as f:
            async for chunk in request.stream():
                size += len(chunk)
                if size > 4 * 1024 ** 3:
                    f.close()
                    dest.unlink(missing_ok=True)
                    return fail(Problem("The file is larger than 4 GB."))
                f.write(chunk)
        uid, _ = _who(request)
        return await asyncio.to_thread(_sp, lambda: {"media": studio.add_media(dest, uid)})

    @app.post("/api/video/studio/smart/{what}")
    async def studio_smart_do(what: str, body: dict, request: Request):
        """A rough cut from a script, multicam cuts that follow the speaker, face points, and a 3D camera solve."""
        from . import studio_smart as Q
        uid, admin = _who(request)
        num = lambda k, d=0.0: studio._num(body.get(k), -1e6, 1e6, d)  # noqa: E731
        mid = str(body.get("media") or "")

        def go():
            if what == "script":
                return {"job": Q.script(list(body.get("files") or []), str(body.get("text") or ""), str(body.get("lang") or "auto"), uid, admin)}
            if what == "switch":
                return Q.switch(list(body.get("angles") or []), num("start"), num("end"), num("least", 2), body.get("wide"), num("every"), uid, admin)
            if what == "face":
                return Q.face(mid, num("t0"), num("t1"), uid, admin)
            if what == "camera":
                return Q.camera(mid, num("t0"), num("t1"), uid, admin)
            raise Problem("Unknown tool.")
        return await asyncio.to_thread(_sp, go)

    @app.post("/api/video/studio/frames")
    async def studio_frames(request: Request, fps: float = 30):
        """PNG pictures one after another (a drawn animation) saved as a see-through video in Media."""
        from urllib.parse import unquote
        from . import studio_smart
        uid, _ = _who(request)
        name, parts, size = unquote(request.headers.get("x-filename", "Animation")), [], 0
        async for chunk in request.stream():
            size += len(chunk)
            if size > 1024 ** 3:
                return fail(Problem("This animation is too large."))
            parts.append(chunk)
        return await asyncio.to_thread(_sp, lambda: {"media": studio_smart.frames(b"".join(parts), fps, name, uid)})

    @app.get("/api/video/studio/library")
    def studio_library(request: Request):
        from . import studio_media
        return _sp(lambda: studio_media.library(_who(request)[0]))

    @app.post("/api/video/studio/library")
    async def studio_library_change(body: dict, request: Request):
        from . import studio_media
        uid, _ = _who(request)
        return await asyncio.to_thread(_sp, lambda: (studio_media.change(uid, body), {"ok": True})[1])

    @app.get("/api/video/studio/library/said")
    async def studio_library_said(request: Request, q: str = ""):
        from . import studio_media
        uid, admin = _who(request)
        return await asyncio.to_thread(_sp, lambda: {"found": studio_media.said(uid, admin, q)})

    @app.get("/api/video/studio/library/job")
    def studio_library_job(request: Request):
        from . import studio_media
        return {"job": studio_media.job(_who(request)[0])}

    @app.post("/api/video/studio/prod/{what}")
    async def studio_prod_do(what: str, body: dict, request: Request):
        """The Production menu: scans, plates, copies, the archive, sync tones, the project password, other programs."""
        from . import studio_prod
        uid, admin = _who(request)
        return await asyncio.to_thread(_sp, lambda: studio_prod.do(what, body, uid, admin))

    @app.post("/api/video/studio/kit/{what}")
    async def studio_kit_do(what: str, body: dict, request: Request):
        """The creator tools: stock, fonts, repairs, small files, watch folders, packs, live input, the phone view and the recording room."""
        from . import studio_kit
        uid, admin = _who(request)
        return await asyncio.to_thread(_sp, lambda: studio_kit.do(what, body, uid, admin, bool(getattr(request.state, "local", False)), asst))

    @app.get("/api/video/studio/kit/lib/{fid}")
    async def studio_kit_lib(fid: str, request: Request):
        """A small picture of a file of My Libraries."""
        from . import libraries
        b = await asyncio.to_thread(libraries.picture, _who(request)[0], fid)
        if not b:
            raise HTTPException(404, "Not found.")
        return Response(b, media_type="image/jpeg", headers={"Cache-Control": "private, max-age=3600"})

    @app.get("/api/video/studio/kit/font/{fid}")
    def studio_kit_font(fid: str, request: Request):
        from . import studio_kit
        f = studio_kit.font_file(fid, _who(request)[0])
        if not f:
            raise HTTPException(404, "Not found.")
        return FileResponse(f, headers={"Cache-Control": "private, max-age=86400"})

    @app.post("/api/video/studio/library/{what}")
    async def studio_library_do(what: str, body: dict, request: Request):
        """Long or heavy work on files: copy a card, gather a project's files, find cuts, look, details, attributes."""
        from . import studio_media as M
        uid, admin = _who(request)
        mid = str(body.get("media") or "")

        def go():
            if what == "stop":
                M.stop(uid)
                return {"ok": True}
            if what == "clone":
                return {"job": M.clone(str(body.get("from") or ""), str(body.get("to") or ""), uid, admin, bool(body.get("add")), str(body.get("sum") or "md5"))}
            if what == "find":
                return M.find(str(body.get("folder") or ""), uid, admin)
            if what == "watch":
                return M.watch(str(body.get("folder") or ""), studio._num(body.get("after"), 0, 1e11, 0), uid, admin)
            if what == "manage":
                return {"job": M.manage(str(body.get("project") or ""), str(body.get("how") or ""), studio._num(body.get("handle"), 0, 30, 1), uid, admin)}
            if what == "cuts":
                return {"cuts": M.cuts(mid, uid, admin, studio._num(body.get("level"), 0.05, 0.9, 0.3))}
            if what == "look":
                return {"meta": M.look_at(asst, mid, uid, admin)}
            if what == "details":
                return {"details": M.details(mid, uid, admin)}
            if what == "attributes":
                return {"media": M.attributes(mid, body, uid, admin)}
            raise studio.Problem("Unknown action.")
        return await asyncio.to_thread(_sp, go)

    @app.get("/api/video/studio/media/{mid}/file")
    def studio_media_file(mid: str, request: Request):
        return _sp(lambda: FileResponse(studio.media_path(own_media(request, mid))))

    @app.get("/api/video/studio/media/{mid}/proxy")
    def studio_media_proxy(mid: str, request: Request):
        """The small editing copy of a big video (the original while there is none)."""
        own_media(request, mid)
        f = studio.proxy_file(mid)
        return _sp(lambda: FileResponse(f if f.is_file() else studio.media_path(mid)))

    @app.post("/api/video/studio/media/{mid}/proxy")
    def studio_media_make_proxy(mid: str, request: Request):
        """Make the small editing copy of a video now."""
        q = request.query_params
        return _sp(lambda: {"proxy": studio.make_proxy(own_media(request, mid), q.get("fmt", "720"), q.get("again") == "1")})

    @app.post("/api/video/studio/media/{mid}/words")
    def studio_media_words(mid: str, body: dict, request: Request):
        """Finds the spoken words of a clip in the background, so its subtitles come at once later."""
        own_media(request, mid)
        from . import studio_ai
        return _sp(lambda: studio_ai.listen(mid, str(body.get("lang") or "auto"), str(body.get("engine") or "auto")))

    @app.get("/api/video/studio/media/{mid}/keyed")
    async def studio_keyed(mid: str, request: Request, color: str = "#00ff00", strength: float = 0.15):
        """The overlay with its background colour removed, for the live preview (the export makes the same file)."""
        own_media(request, mid)
        def go():
            if not re.fullmatch(r"#[0-9a-fA-F]{6}", color):
                raise Problem("Pick a colour like #00ff00.")
            it = studio.media().get(mid) or {}
            if it.get("kind") not in ("image", "video"):
                raise Problem("Media not found.")
            out = studio._keyed(studio.media_path(mid), mid, color, max(0.02, min(0.6, strength)), it["kind"])
            return FileResponse(out, media_type="image/png" if it["kind"] == "image" else "video/webm")
        return await asyncio.to_thread(_sp, go)

    @app.get("/api/video/studio/media/{mid}/clean")
    async def studio_clean(mid: str, request: Request):
        own_media(request, mid)
        from . import studio_ai
        return await asyncio.to_thread(_sp, lambda: FileResponse(studio_ai.clean(mid)))

    @app.get("/api/video/studio/media/{mid}/voice")
    async def studio_voice(mid: str, request: Request, fx: str = "", ch: str = "", loud: int = 0, clean: int = 0, lut: str = "", lamt: float = 1,
                           eq: str = "", comp: float = 0, rev: float = 0, echo: float = 0, lim: int = 0, vclean: int = 0):
        own_media(request, mid)
        from . import studio_ai
        uid, admin = _who(request)
        if lut and not any(x["id"] == lut for x in studio_ai.luts(uid, admin)):
            return fail(Problem("LUT not found."))
        mix = {"eq": eq.split(",")[:3] if eq else None, "comp": comp, "rev": rev, "echo": echo, "lim": bool(lim), "vclean": bool(vclean)}
        return await asyncio.to_thread(_sp, lambda: FileResponse(studio_ai.voice(mid, bool(clean), {"fx": fx, "ch": ch, "loud": bool(loud), **mix},
                                                                                 {"id": lut, "amt": lamt} if lut else None)))

    @app.get("/api/video/studio/luts")
    async def studio_luts(request: Request):
        from . import studio_ai
        uid, admin = _who(request)
        return {"luts": studio_ai.luts(uid, admin)}

    @app.post("/api/video/studio/luts")
    async def studio_lut_add(request: Request):
        from urllib.parse import unquote
        from . import studio_ai
        name = Path(unquote(request.headers.get("x-filename", "lut.cube"))).name
        if Path(name).suffix.lower() != ".cube":
            return fail(Problem("Choose a .cube LUT file."))
        data = await request.body()
        uid, _ = _who(request)
        return await asyncio.to_thread(_sp, lambda: {"lut": studio_ai.add_lut(name, data, uid)})

    @app.get("/api/video/studio/luts/{lid}/cube")
    async def studio_lut_file(lid: str, request: Request):
        from . import studio_ai
        uid, admin = _who(request)
        own = next((x["id"] for x in studio_ai.luts(uid, admin) if x["id"] == lid), None)  # the name from our list, not from the request
        if not own:
            return fail(Problem("LUT not found."), 404)
        f = await asyncio.to_thread(studio_ai.lut_file, own)
        return FileResponse(f, media_type="text/plain") if f else fail(Problem("LUT not found."), 404)

    @app.get("/api/video/studio/luts/small")
    async def studio_luts_small(request: Request):
        from . import studio_ai
        return await asyncio.to_thread(_sp, lambda: {"luts": studio_ai.small_luts(*_who(request))})

    @app.delete("/api/video/studio/luts/{lid}")
    async def studio_lut_del(lid: str, request: Request):
        from . import studio_ai
        uid, admin = _who(request)
        return await asyncio.to_thread(_sp, lambda: (studio_ai.delete_lut(lid, uid, admin), {"ok": True})[1])

    @app.get("/api/video/studio/shelf/{kind}")
    async def studio_shelf_list(kind: str, request: Request):
        from . import studio_shelf
        uid, _ = _who(request)
        return await asyncio.to_thread(_sp, lambda: {"items": studio_shelf.items(kind, uid)})

    @app.post("/api/video/studio/shelf/{kind}")
    async def studio_shelf_add(kind: str, request: Request):
        """Keeps a 3D model or a still for this account."""
        from urllib.parse import unquote
        from . import studio_shelf
        uid, _ = _who(request)
        name = Path(unquote(request.headers.get("x-filename", ""))).name
        if int(request.headers.get("content-length") or 0) > 80 * 1024 ** 2:
            return fail(Problem("The file is larger than 80 MB."))
        data = await request.body()
        return await asyncio.to_thread(_sp, lambda: {"item": studio_shelf.add(kind, name, data, uid)})

    @app.get("/api/video/studio/shelf/{kind}/{iid}")
    async def studio_shelf_file(kind: str, iid: str, request: Request):
        from . import studio_shelf
        uid, _ = _who(request)
        f = studio_shelf.path(kind, iid, uid)
        return FileResponse(f, media_type="application/json" if kind == "still" else "application/octet-stream") if f else fail(Problem("Not found."), 404)

    @app.post("/api/video/studio/shelf/{kind}/{iid}")
    async def studio_shelf_change(kind: str, iid: str, body: dict, request: Request):
        from . import studio_shelf
        uid, _ = _who(request)
        return await asyncio.to_thread(_sp, lambda: {"item": studio_shelf.change(kind, iid, uid, body)})

    @app.delete("/api/video/studio/shelf/{kind}/{iid}")
    async def studio_shelf_del(kind: str, iid: str, request: Request):
        from . import studio_shelf
        uid, _ = _who(request)
        return await asyncio.to_thread(_sp, lambda: (studio_shelf.remove(kind, iid, uid), {"ok": True})[1])

    @app.post("/api/video/studio/track_shape")
    async def studio_track_shape(body: dict, request: Request):
        """Follow a window through a clip: place, size and turn."""
        from . import studio_track
        uid, admin = _who(request)
        try:
            box = [float(v) for v in body.get("box") or []]
            t0, t1 = float(body.get("t0") or 0), float(body.get("t1") or 0)
        except (TypeError, ValueError):
            return fail(Problem("Choose what to follow first."))
        return await asyncio.to_thread(_sp, lambda: studio_track.shape(str(body.get("media") or ""), t0, t1, box, uid, admin))

    @app.get("/api/video/studio/packs")
    async def studio_packs(request: Request):
        from . import asset_packs
        _who(request)
        return {"packs": asset_packs.catalog()}

    @app.post("/api/video/studio/packs/{pid}")
    async def studio_pack_install(pid: str, request: Request):
        from . import asset_packs
        _who(request)
        return await asyncio.to_thread(_sp, lambda: {"pack": asset_packs.install(pid)})

    @app.delete("/api/video/studio/packs/{pid}")
    async def studio_pack_remove(pid: str, request: Request):
        from . import asset_packs
        _, admin = _who(request)
        if not admin:
            return fail(Problem("Only the PC owner can remove a pack."))
        return await asyncio.to_thread(_sp, lambda: {"pack": asset_packs.remove(pid)})

    @app.get("/api/video/studio/packs/{pid}/file/{name}")
    async def studio_pack_file(pid: str, name: str, request: Request):
        from . import asset_packs
        _who(request)
        f = asset_packs.item_path(pid, name)
        if not f:
            raise HTTPException(404, "Not found.")
        return FileResponse(f)

    @app.post("/api/video/studio/packs/{pid}/use")
    async def studio_pack_use(pid: str, request: Request):
        from . import asset_packs
        uid, _ = _who(request)
        body = await request.json()
        return await asyncio.to_thread(_sp, lambda: (lambda m: {"media": m})(asset_packs.use(pid, str(body.get("file", "")), uid)))

    @app.post("/api/video/studio/projects/{pid}/ai")
    async def studio_ai_start(pid: str, request: Request):
        from . import studio_ai
        uid, admin = _who(request)
        body = await request.json()
        return await asyncio.to_thread(_sp, lambda: {"ai": studio_ai.start(pid, uid, admin, body)})

    @app.post("/api/video/studio/camera")
    async def studio_camera(request: Request):
        """One more camera move on a clip: its keyframes with the move in them. Nothing is saved here."""
        from . import camera
        _who(request)
        b = await request.json()
        o = b.get("move") if isinstance(b.get("move"), dict) else {}
        d = studio._num(b.get("length"), 0, 36000, 0)
        clip = {"kf": studio._kf(b.get("kf"), d), "tf": studio._tf(b.get("tf"))}
        return _sp(lambda: {"kf": camera.move(clip, d, studio._num(b.get("at"), 0, 36000, 0), o)})

    @app.post("/api/video/studio/match")
    async def studio_match(request: Request):
        """Colour match: the grade that makes one clip look like another (worked out on this PC)."""
        from . import studio_fix
        uid, admin = _who(request)
        b = await request.json()
        f = lambda k: float(b.get(k) or 0)  # noqa: E731
        return await asyncio.to_thread(_sp, lambda: {"adjust": studio_fix.match(str(b.get("media", "")), f("in"), f("out"), str(b.get("ref", "")),
                                                                                 f("ref_in"), f("ref_out"), b.get("ref_adjust") if isinstance(b.get("ref_adjust"), dict) else {}, uid, admin)})

    @app.post("/api/video/studio/match_look")
    async def studio_match_look(request: Request):
        """The grade that makes clips look like a reference: something in Media or a file of My Libraries."""
        from . import looks
        uid, admin = _who(request)
        b = await request.json()

        def go():
            clips = [c for c in b.get("clips") or [] if isinstance(c, dict) and c.get("id") and studio.may_use(str(c.get("media")), uid, admin)][:500]
            if not clips:
                raise Problem("Pick a video or picture clip first.")
            got, said = looks.match({"clips": clips}, [c["id"] for c in clips], looks.source(uid, admin, str(b.get("ref") or "")), float(b.get("strength") if b.get("strength") is not None else 1))
            return {"looks": got, "said": said}
        return await asyncio.to_thread(_sp, go)

    @app.post("/api/video/studio/translate-lines")
    async def studio_translate_lines(request: Request):
        from . import studio_ai
        _who(request)
        body = await request.json()
        return await asyncio.to_thread(_sp, lambda: studio_ai.translate_lines(asst, body.get("lines") or [], str(body.get("target") or ""), str(body.get("name") or "")))

    @app.get("/api/video/studio/projects/{pid}/ai")
    async def studio_ai_state(pid: str, request: Request):
        from . import studio_ai
        uid, admin = _who(request)
        return _sp(lambda: {"ai": studio_ai.state(pid, uid, admin)})

    @app.get("/api/video/studio/media/{mid}/thumb")
    async def studio_thumb(mid: str, request: Request):
        own_media(request, mid)
        try:
            at = float(request.query_params["at"])
        except (KeyError, ValueError):
            at = -1.0
        if at >= 0 and (jpg := await asyncio.to_thread(studio.picture_at, mid, at)):  # the picture at one moment, for the viewer until the film is loaded
            return Response(jpg, media_type="image/jpeg", headers={"Cache-Control": "private, max-age=300"})
        return await asyncio.to_thread(_sp, lambda: FileResponse(studio.thumb(mid), media_type="image/jpeg"))

    @app.post("/api/video/upload")
    async def video_upload(request: Request):
        from urllib.parse import unquote
        name = Path(unquote(request.headers.get("x-filename", "video.mp4"))).name
        if Path(name).suffix.lower() not in video.VIDEO_EXT:
            return fail(Problem("Please choose a video file (mp4, mov, mkv, webm…)."))
        safe = re.sub(r'[^\w.\- ]', '_', name)
        dest = upload_dir(request) / f"{int(time.time())}-{safe}"
        size = 0
        with open(dest, "wb") as f:
            async for chunk in request.stream():
                size += len(chunk)
                if size > 4 * 1024 ** 3:
                    f.close()
                    dest.unlink(missing_ok=True)
                    return fail(Problem("The video is larger than 4 GB."))
                f.write(chunk)
        return {"path": str(dest)}

    @app.delete("/api/video/{jid}")
    def video_delete(jid: str):
        if not video.get(jid):
            return fail(Problem("No such video edit."), 404)
        try:
            return {"ok": video.delete(jid)}
        except Exception as e:
            return fail(Problem(wsp.safe_error(e)))

    @app.post("/api/video/{jid}/cancel")
    def video_cancel(jid: str):
        if not video.get(jid):
            return fail(Problem("No such video edit."), 404)
        return {"ok": video.cancel(jid)}

    @app.post("/api/video/{jid}/open")
    def video_open(jid: str, request: Request):
        if request.state.user.get("role") != "admin":  # opens Explorer on the PC: never for customers
            return fail(Problem("Only the admin can open files on the PC."), 403)
        j = video.get(jid)
        if not j or not Path(j["output"]).exists():
            return fail(Problem("That file isn't ready."), 404)
        studio.show_file(Path(j["output"]))
        return {"ok": True}

    @app.get("/api/video/{jid}/{which}")
    def video_file(jid: str, which: str):
        j = video.get(jid)
        p = Path(j["output"] if which == "file" else j["input"]) if j and which in ("file", "source") else None
        if not p or not p.is_file():
            return JSONResponse({"error": "not found"}, status_code=404)
        return FileResponse(p, media_type="video/mp4" if p.suffix.lower() in (".mp4", ".m4v") else None)

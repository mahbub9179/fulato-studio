"""python -m fulato_studio.engine render FOLDER -o FILE [--fps 30] [--start 0] [--end 5] [--scale 1] [--format mp4|mov|webm|png] [--alpha] [--quality draft|looks|delivery] [--profile hq] [--tabs 4] [--no-gpu]
Runs as a program of its own, so that an export can be stopped, or fail, without taking the studio with it."""
import argparse
import json
import shutil
import subprocess
import sys
import threading
from pathlib import Path


def main() -> int:
    p = argparse.ArgumentParser(prog="fulato_studio.engine")
    p.add_argument("what", choices=["render"])
    p.add_argument("folder", type=Path)
    p.add_argument("-o", "--out", type=Path, required=True)
    p.add_argument("--fps", type=float, default=30)
    p.add_argument("--start", type=float, default=0)
    p.add_argument("--end", type=float)
    p.add_argument("--scale", type=float, default=1)
    p.add_argument("--format", default="mp4", choices=["mp4", "mov", "webm", "png"])
    p.add_argument("--alpha", action="store_true")
    p.add_argument("--quality", default="looks", choices=["draft", "looks", "delivery"])
    p.add_argument("--profile", default="")
    p.add_argument("--codec", default="h264", choices=["h264", "hevc"])
    p.add_argument("--rate", default="", help="video bits per second, such as 8M")
    p.add_argument("--loud", type=float, help="loudness of the whole film in LUFS; without it the sound stays as it was mixed")
    p.add_argument("--no-sound", action="store_true")
    p.add_argument("--tabs", type=int, default=0)
    p.add_argument("--no-gpu", action="store_true")
    p.add_argument("--encoders", default="", help="only these kinds of encoder, such as nvenc,qsv,cpu; without it every one that works")
    p.add_argument("--keep", type=Path, help="a folder for the finished parts of a long film: a render that was stopped goes on where it was")
    a = p.parse_args()
    from .. import sandbox, studio_mix
    sandbox.all_end_with_me()
    from .loud import finish
    from . import keep
    from .render import EncoderStopped, Job

    def tell(code: str, pct: float) -> None:
        print("@progress " + json.dumps({"code": code, "pct": round(pct, 1)}), flush=True)
    tell("compile", 0)
    plan = a.folder / "plan.json"
    sounds = json.loads(plan.read_text(encoding="utf-8")) if plan.is_file() and not a.no_sound else {"items": []}
    seq = a.format == "png"
    pic = a.out if seq else a.out.with_name(a.out.stem + ".picture" + a.out.suffix)
    snd = a.out / "audio.wav" if seq else a.out.with_name(a.out.stem + ".sound" + {"mov": ".wav", "webm": ".webm"}.get(a.format, ".m4a"))
    mark = keep.key(a.folder) if a.keep else ""

    def new(soft: bool) -> Job:
        return Job(a.folder, pic, a.fps, a.start, a.end, a.scale, a.format, a.alpha, a.quality, a.profile, a.tabs, not a.no_gpu, tell, a.codec, a.rate, a.keep, mark, soft, [x for x in a.encoders.split(",") if x])
    try:
        job = new(False)
    except (RuntimeError, OSError, ValueError) as e:
        print(e, flush=True)
        return 1
    bad, th = [], None
    if sounds["items"]:
        def mix():
            try:
                snd.parent.mkdir(parents=True, exist_ok=True)
                codec = {"mov": ["-c:a", "pcm_s24le"], "png": ["-c:a", "pcm_s24le"], "webm": ["-c:a", "libopus", "-b:a", "192k"]}.get(a.format, ["-c:a", "aac", "-b:a", "320k"])
                raw = snd.with_name(snd.name + ".mix.wav")
                try:
                    loud = studio_mix.render(a.folder, sounds, job.a, job.a + float(job.count / job.fps), raw, ["-c:a", "pcm_f32le"])
                    loud.update(finish(raw, snd, codec, a.loud))
                finally:
                    raw.unlink(missing_ok=True)
                print("@sound " + json.dumps(loud), flush=True)
            except Exception as e:
                bad.append(e)
        th = threading.Thread(target=mix, daemon=True)
        th.start()
    try:
        try:
            did = job.run()
        except EncoderStopped as e:
            if job.using.startswith("lib"):
                raise
            print(f"{job.using} stopped, so the processor makes this film. {e}", flush=True)
            job = new(True)
            did = job.run()
        if th:
            tell("process_audio", 97)
            th.join()
        if bad:
            raise bad[0]
        if not seq:
            if th:
                tell("assemble", 98)
                r = subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(pic), "-i", str(snd), "-map", "0:v:0", "-map", "1:a:0", "-c", "copy", *(["-movflags", "+faststart"] if a.format != "webm" else []), str(a.out)],
                                   capture_output=True, text=True, errors="ignore", creationflags=studio_mix.NO_WINDOW)
                if r.returncode:
                    raise RuntimeError("Picture and sound could not be put together. " + r.stderr.strip()[-200:])
            else:
                pic.replace(a.out)
        if home := getattr(job, "home", None):  # the film is finished: its parts are not needed any more
            shutil.rmtree(home, ignore_errors=True)
        print("@done " + json.dumps(did), flush=True)
        for e in dict.fromkeys(getattr(job, "errors_of", [])):
            print("page: " + e, flush=True)
        return 0
    except BaseException as e:
        print(f"{type(e).__name__}: {e}" if not isinstance(e, RuntimeError) else str(e), flush=True)
        for x in dict.fromkeys(getattr(job, "errors_of", [])):
            print("page: " + x, flush=True)
        if not seq:
            a.out.unlink(missing_ok=True)
        return 1
    finally:
        if not seq:
            pic.unlink(missing_ok=True)
            snd.unlink(missing_ok=True)


if __name__ == "__main__":
    sys.exit(main())

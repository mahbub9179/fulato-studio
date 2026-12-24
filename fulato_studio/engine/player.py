"""The exact preview: the film's page in the person's own browser, on this computer only, with the pictures the export will have. It plays as fast
as this computer can draw and skips pictures when it can't keep up; the arrow keys show every single one."""
from __future__ import annotations

import json
import subprocess
import threading
import time
from pathlib import Path

from .. import studio_mix
from .render import Job, serve

PAGE = """<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Preview</title><style>
html,body{margin:0;height:100%;background:#0b0c10;color:#d7dae2;font:13px system-ui,sans-serif;overflow:hidden}
#s{position:absolute;inset:0 0 56px;overflow:hidden}#s iframe{position:absolute;border:0;transform-origin:0 0;background:#000}
#c{position:absolute;inset:auto 0 0;height:56px;display:flex;align-items:center;gap:14px;padding:0 18px;background:#14161c}
button{all:unset;cursor:pointer;width:34px;height:34px;border-radius:50%;background:#2b2f3a;text-align:center;line-height:34px}button:focus-visible{outline:2px solid #8ab4ff}
input{flex:1;accent-color:#8ab4ff}#t{font-variant-numeric:tabular-nums;min-width:128px;text-align:right}</style></head><body>
<div id="s"><iframe title="Film" src="index.html?clock"></iframe></div>
<div id="c"><button id="p" aria-label="Play">&#9654;</button><input id="r" type="range" min="0" step="1" value="0" aria-label="Time"><span id="t">Loading</span></div>
<audio id="a" preload="auto"></audio><script>
const F=FILM,q=(i)=>document.getElementById(i),f=document.querySelector('iframe'),r=q('r'),a=q('a'),N=Math.max(1,Math.round(F.total*F.fps));r.max=N-1
const live=()=>setInterval(async()=>{const x=await fetch('rev').catch(()=>0);if(!x||!x.ok)return;const v=await x.text();if(live.v&&v!==live.v){W=null;at=-1;busy=false;f.src='index.html?clock&'+v}live.v=v},400),fit=()=>{const b=q('s').getBoundingClientRect(),k=Math.min(b.width/F.w,b.height/F.h);f.style.cssText=`width:${F.w}px;height:${F.h}px;left:${(b.width-F.w*k)/2}px;top:${(b.height-F.h*k)/2}px;transform:scale(${k})`};fit();onresize=fit
const clock=(n)=>{const s=n/F.fps;return `${Math.floor(s/60)}:${String(Math.floor(s%60)).padStart(2,'0')}.${String(Math.round(n%F.fps)).padStart(2,'0')}`}
let W,at=-1,busy=false,want=0,on=false,t0=0,n0=0
async function show(){if(busy||!W)return;busy=true;while(at!==want){const n=want;try{await W.__fulatoSeek(n/F.fps,n)}catch(e){q('t').textContent='This moment can\\'t be shown'}at=n;r.value=n;q('t').textContent=clock(n)+' / '+clock(N)}busy=false}
const go=(n)=>{want=Math.max(0,Math.min(N-1,Math.round(n)));show()}
const stop=()=>{on=false;a.pause();q('p').innerHTML='&#9654;';q('p').setAttribute('aria-label','Play')}
const beat=()=>{if(!on)return;const s=a.src&&!a.paused&&a.readyState>1?a.currentTime:n0/F.fps+(performance.now()-t0)/1000;if(s*F.fps>=N-1){go(N-1);return stop()}if(!busy)go(s*F.fps);requestAnimationFrame(beat)}
const play=()=>{if(on)return stop();if(want>=N-1)go(0);on=true;n0=want;t0=performance.now();q('p').innerHTML='&#10074;&#10074;';q('p').setAttribute('aria-label','Pause');if(a.src){a.currentTime=want/F.fps;a.play().catch(()=>{})}beat()}
q('p').onclick=play;r.oninput=()=>{stop();go(+r.value)}
addEventListener('keydown',(e)=>{if(e.key===' '){e.preventDefault();play()}if(e.key==='ArrowRight'){stop();go(want+(e.shiftKey?10:1))}if(e.key==='ArrowLeft'){stop();go(want-(e.shiftKey?10:1))}})
f.onload=async()=>{W=f.contentWindow;const g=await W.__fulato.ready();W.__fulato.feed(await (await fetch('open?'+encodeURIComponent(JSON.stringify(g.videos)))).json());await show()
if(F.live&&!live.on){live.on=1;live()}
if(F.sound)for(;;){const x=await fetch('sound?ready');if(x.status===200){a.src='sound';break}if(x.status===404)break;await new Promise((z)=>setTimeout(z,400))}}
if(f.contentDocument&&f.contentDocument.readyState==='complete'&&f.contentWindow.__fulato)f.onload()
</script></body></html>"""

_now: dict = {"job": None}


def open_film(folder: Path, live: bool = False, port: int = 0) -> str:
    """The address where this film plays. One film at a time: the one before is closed. live: the page looks for a new state (`fresh`)."""
    close()
    job = Job(folder, folder / "still", fps=30, fmt="png", scale=1)
    k = min(1.0, 1080 / min(job.w, job.h))
    job = Job(folder, folder / "still", fps=30, fmt="png", scale=k)
    plan = folder / "plan.json"
    items = json.loads(plan.read_text(encoding="utf-8")) if plan.is_file() else {"items": []}
    job.sound = folder / "preview.m4a"
    job.sound.unlink(missing_ok=True)
    job.play = PAGE.replace("FILM", json.dumps({"w": job.w, "h": job.h, "total": job.total, "fps": 30, "sound": bool(items["items"]), "live": live}))
    job.rev = 1
    job.used = time.time()
    job.server = serve(job, port)
    _now["job"] = job

    def mix() -> None:
        try:
            studio_mix.render(folder, items, 0, job.total, job.sound.with_suffix(".part.m4a"), ["-c:a", "aac", "-b:a", "192k"])
            job.sound.with_suffix(".part.m4a").replace(job.sound)
        except (RuntimeError, OSError, subprocess.SubprocessError):
            job.sound = None
    if items["items"]:
        threading.Thread(target=mix, daemon=True).start()

    def tidy() -> None:
        while not job.halt.wait(30):
            if time.time() - job.used > 1800:
                close(job)
    threading.Thread(target=tidy, daemon=True).start()
    return f"http://127.0.0.1:{job.server.server_address[1]}/{job.token}/play"


def fresh() -> None:
    """The files of the open film were changed: the page shows them now, at the same moment."""
    if j := _now["job"]:
        j.rev += 1
        j.used = time.time()


def close(job: Job | None = None) -> None:
    j = _now["job"]
    if not j or (job and job is not j):
        return
    _now["job"] = None
    j.halt.set()
    for p in list(j.procs):
        j.end(p)
    j.server.shutdown()
    j.server.server_close()

"""Make a short video from text with Wan2.1 1.3B, in its own process.

Run by studio_tools.make_video with the newer diffusers from data/runtime/wan put first on the path
(the voice models need the older one). Reads one JSON object on stdin, prints "step i n" lines while it
works, and writes an MP4 (no sound). The GPU memory is freed when this process ends.
"""
from __future__ import annotations

import json
import sys


def main() -> None:
    job = json.loads(sys.stdin.read())
    import torch
    from diffusers import WanPipeline

    dev = "cuda" if torch.cuda.is_available() else "cpu"
    dt = torch.bfloat16 if dev == "cuda" else torch.float32
    pipe = WanPipeline.from_pretrained(job["model"], torch_dtype=dt, local_files_only=True)
    pipe.set_progress_bar_config(disable=True)
    print("step 0 1", flush=True)
    # the text encoder is big: use it, then take it off the GPU before the video model runs
    pipe.text_encoder.to(dev)
    with torch.no_grad():
        pe, ne = pipe.encode_prompt(prompt=job["prompt"], negative_prompt=job["negative"], do_classifier_free_guidance=True,
                                    num_videos_per_prompt=1, max_sequence_length=226, device=dev)
    pipe.text_encoder.to("cpu")
    pipe.text_encoder = None
    torch.cuda.empty_cache() if dev == "cuda" else None
    pipe.transformer.to(dev)
    pipe.vae.to(dev, dtype=torch.float32)
    n = int(job["steps"])

    def tick(_p, i, _t, kw):
        print(f"step {i + 1} {n}", flush=True)
        return kw

    out = pipe(prompt_embeds=pe.to(dt), negative_prompt_embeds=ne.to(dt), height=int(job["h"]), width=int(job["w"]),
               num_frames=int(job["frames"]), num_inference_steps=n, guidance_scale=5.0,
               generator=torch.Generator(dev).manual_seed(int(job["seed"])), callback_on_step_end=tick).frames[0]
    import subprocess
    import numpy as np
    frames = (np.clip(np.asarray(out), 0, 1) * 255).round().astype(np.uint8)  # N, H, W, 3
    h, w = frames.shape[1:3]
    r = subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{w}x{h}", "-r", "16", "-i", "-",
                        "-c:v", "libx264", "-preset", "medium", "-crf", "16", "-pix_fmt", "yuv420p", job["out"]],
                       input=frames.tobytes(), capture_output=True, creationflags=0x08000000 if sys.platform == "win32" else 0)
    if r.returncode:
        raise RuntimeError(r.stderr.decode("utf-8", "ignore")[-300:])
    print("done", flush=True)


if __name__ == "__main__":
    main()

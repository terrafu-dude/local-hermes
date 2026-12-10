---
name: local-media-studio
description: "Use when the user wants an image or a short video generated locally. Drives on-prem ComfyUI (FLUX.1-schnell images, Wan 2.1 T2V video). Never use a cloud media API."
---

# Local Media Studio

ComfyUI runs next to this Hermes on the same Docker network at `http://comfyui:8188`
(`POST /prompt`, `GET /history/{id}`, `GET /view?filename=`, `POST /free`).
It shares memory with the local LLM, so always free it after each job.

## Generate an image (FLUX.1-schnell, 1024x1024, 4 steps)
Workflow: `/work/workflows/flux-txt2img.json`.
1. Load it. Set node `"2"` `.inputs.text` = prompt; node `"3"` `.inputs.seed` = int.
2. POST `http://comfyui:8188/prompt` with `{"prompt": <the "prompt" object>, "client_id": "hermes"}` -> `{prompt_id}`.
3. Poll `/history/<prompt_id>` until an `outputs` entry exists.
4. GET `/view?filename=<outputs[*].images[0].filename>&type=output` -> PNG bytes.
5. Write to `/work/gallery/<name>.png` (create the dir); report the exact path.
6. Always POST `http://comfyui:8188/free` with `{"unload_models": true, "free_memory": true}`.

Concrete prompts (subject, medium, lighting, composition) work best. One POST per image; vary `seed` for options.

## Generate a video (Wan 2.1 T2V 1.3B, 480p)
Workflow: `/work/workflows/wan-t2v.json`.
1. Set node `"3"` `.inputs.text` = prompt; node `"6"` `.inputs.length` = `round(duration_s * fps)` down to a multiple of 4; node `"9"` `.inputs.fps` = 16 or 24; node `"7"` `.inputs.seed` = int.
2. POST `/prompt`, poll `/history/<prompt_id>` (takes minutes).
3. Read the filename from that history entry: `outputs["9"]["images"][0]["filename"]` (index auto-increments; never assume `_00001_`).
4. GET `/view?filename=<it>&type=output`; write to `/work/videos/<name>.webm`; report path and duration.
5. Always POST `/free` as above. Keep clips about 5-20 s.

## If ComfyUI fails
If `/prompt` errors or the job dies (out of memory), POST `/free`, tell the user, and retry once with a smaller size. Do not restart services.

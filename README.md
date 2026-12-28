# local-hermes — a fully local AI agent on AMD ROCm

Run **Hermes Agent** (Nous Research's agent framework) with its own local
inference, entirely in Docker, on an AMD GPU. No cloud model, no API keys,
no data leaves your machine.

The inference engine is **Lemonade Server** with the **Super Roc** backend
(`lemonade/Dockerfile`, built from a pinned commit) serving **Qwen4-35B-A3B**,
a 35B-param / 3B-active **MoE vision model** (Unsloth `UD-IQ4_XS` GGUF + BF16
vision projector), at **4 slots × 128K context each** with **MTP
speculative decoding**. Alongside it run **ComfyUI** for local image
(FLUX.1-schnell) and video (Wan 2.1 1.3B) generation, and fully-local **voice**
(faster-whisper speech-to-text, Piper text-to-speech). The agent is **Hermes
Agent v1.1.2** (`nousresearch/hermes-agent:v1.1.2`, pinned in
`hermes/Dockerfile`).

Verified on: **AMD Radeon 8060S/8050S ("Strix Halo"), 122 GB system RAM,
Linux + Docker**. Runs fully offline after first boot.

```
┌───────────────────────────────────────────────────────────────────┐
│  localhost                                                         │
│                                                                    │
│  ┌─────────────────── hermes-net (bridge) ──────────────────────┐  │
│  │  local-llama      local-hermes-agent    local-openwebui      │  │
│  │  Super Roc/ROCm   Hermes Agent          chat web UI          │  │
│  │  ├─ Qwen4-35B-A3B  ├─ /opt/data (config,                    │  │
│  │  │   UD-IQ4_XS     │   sessions, skills, hf-cache)          │  │
│  │  └─ BF16 mmproj    ├─ /work (host-workspace)                │  │
│  │  (vision)          └─ →http://llama:8080/v1                 │  │
│  │  4 × 128K slots    └─ voice: faster-whisper + piper         │  │
│  └────────────────────┴─────────────────────────────────────────┘  │
│           ▲               local-hub :8080 (services portal)      │
│   OpenAI API :8001 · web dashboard :9120 · Open WebUI :3000       │
└─────────────────────────────────────────────────────────────────────┘
```

## Prerequisites

1. **An AMD GPU that ROCm supports.** Verified on Radeon 8060S/8050S (Strix
   Halo, `gfx1151` — detected natively, no override needed). For another ASIC
   see "GPU not detected" in Troubleshooting.
2. **Docker** with GPU passthrough: your user must be in the `docker` group
   (`sudo usermod -aG docker $USER`, then re-login), and the container needs
   `/dev/kfd` and `/dev/dri`.
3. **Disk space** for the Qwen4 GGUFs (two-part `UD-IQ4_XS` + BF16 mmproj),
   the ComfyUI models volume, and the base images.

## Quick start

```bash
git clone git@github.com:terrafu-dude/local-hermes.git && cd local-hermes
cp .env.example .env              # optionally set HF_TOKEN to avoid rate limits
# 1) place the Qwen4 GGUFs under host-workspace/inkling-models/qwen4/
#    (see "Preparing the engine" below — the engine itself builds from source)
# 2) docker compose up -d   (first build compiles Super Roc from source)
curl -s http://localhost:8001/v1/models     # → qwen4 (served on-device)
docker compose exec hermes hermes chat -q "Hi, in one short sentence."   # agent answers via the local engine
```

Everything after the first boot is **fully offline**.

## Preparing the engine (models + binary)

The `llama` compose service expects two host directories (bind-mounted, and
**git-ignored** under `host-workspace/*`):

| Bind mount | Host path | Contents |
|---|---|---|
| `/models` | `host-workspace/inkling-models/` | `qwen4/`: the two-part `Qwen4-35B-A3B-UD-IQ4_XS-0000{1,2}-of-00002.gguf`, `mmproj-BF16.gguf`, and the Q8_0 MTP draft head |

The `inkling-models` name is historical: the previous engine's Inkling 2 Mini
GGUFs still sit beside `qwen4/`. On this workstation it is a symlink into a
scratch dir kept out of the repo; it can equally be a real directory.
Recreate it on any fresh clone. Weights are intentionally not committed.
(The old prebuilt llama.cpp dirs `host-workspace/llama-bin*` are no longer
used by compose — the engine builds from source.)

**Engine.** Built into the image: `lemonade/Dockerfile` (base
`rocm/dev-ubuntu-24.04`) compiles **Super Roc** (`gfx1151`/ROCm) from the
pinned commit `d0b94426` (kingjones30/superroc) and runs it behind **Lemonade
Server**, which exposes the OpenAI-compatible API and imports the GGUFs from
`/models`. No prebuilt binary to download — `docker compose build llama` does
it all (the first build takes a few minutes).

**Weights.** Unsloth's Qwen4-35B-A3B GGUF
([docs](https://unsloth.ai/docs/models/qwen4)): the `UD-IQ4_XS` split (2
files) and `mmproj-BF16.gguf`, in `host-workspace/inkling-models/qwen4/`, plus
the Q8_0 MTP draft head `mtp-Qwen4-35B-A3B-Q8_0.gguf` (ggml-org
`Qwen4-35B-A3B-GGUF`, quant-agnostic).

The compose `llama` service serves them as **`qwen4`** (alias
`qwen4-35b-a3b`) with **`LEMONADE_CTX_SIZE: "131072"`** (128K context tokens
*per slot*) and **`LEMONADE_PARALLEL_REQUESTS: "4"`** (4 decode slots →
`superroc serve -c 131072 -j 4`). The entrypoint persists the slot count into
Lemonade's `recipe_options.json` on every start, so a container recreate keeps
4 slots. MTP speculative drafting is on via `SUPERROC_EXTRA_ARGS`
(`--speculative mtp --draft-tokens 2`).

## Surfaces

| Surface | URL | Auth |
|---|---|---|
| **Services portal** (start here) | http://localhost:**8080** | none |
| **Web dashboard** | http://localhost:**9120** | `local` / `local-demo-pass` (override via `DASHBOARD_USER`/`DASHBOARD_PASS`) |
| **llama OpenAI API** | http://localhost:**8001** `/v1` | none (local) |
| **Open WebUI** (chat browser) | http://localhost:**3000** | set once, then open |
| **ComfyUI** (images/video) | http://127.0.0.1:**8188** (localhost only) | none |
| **CLI (tool calling)** | — | `docker compose exec hermes hermes chat -q "…"` |

Example call against the engine:

```bash
curl -s http://localhost:8001/v1/chat/completions \
  -H "Content-Type: application/json" \
  -d '{"model":"qwen4-35b-a3b","messages":[{"role":"user","content":"Hi."}],"max_tokens":120}'
```

### Desktop app ↔ gateway

The native Hermes desktop app dials the dashboard's live WebSocket
(`/api/ws`). Hermes only serves that socket's session token when the gateway
isn't behind the auth gate, and the default token rotates on every restart —
which is why a *stable* token is pinned here. Generate one, put it in `.env`,
and enter it in the desktop's gateway connection:

```bash
openssl rand -hex 24                      # then in .env:
# DASHBOARD_SESSION_TOKEN=<that value>
docker compose up -d hermes               # re-apply the env
```
**URL:** `http://localhost:9120` · **Token:** the `DASHBOARD_SESSION_TOKEN` value.

## Images and video (ComfyUI, fully local)

The `comfyui` service (`local-comfyui`, image
`ignatberesnev/comfyui-gfx1151:v0.2`, ComfyUI 0.15 on ROCm) renders images and
short videos on the same GPU. Its models live in the `comfyui_home` Docker
volume:

- **Images:** FLUX.1-schnell, workflow `host-workspace/workflows/flux-txt2img.json`
  (or `scripts/comfy-image.sh`).
- **Video:** Wan 2.1 T2V 1.3B, workflow `host-workspace/workflows/wan-t2v.json`.

The UI and API are bound to **127.0.0.1:8188** only. Hermes reaches ComfyUI
over `hermes-net` through the `local-media-studio` skill
(`hermes/skills/creative/local-media-studio`).

**Memory.** ComfyUI shares the GPU memory pool with llama, so it starts with
`--disable-mmap` and every job ends with `POST /free` (unload models, free
memory). Measured on this unit, a FLUX image peaks at about +38 GB of system
memory and drops back to about +4 GB after `/free`. The compose `mem_limit:
36g` does not cap GPU memory, so avoid long render batches while llama is
under heavy load.

## Voice (fully local, free)

The agent can listen and talk back with no cloud services.

- **Speech-to-text:** faster-whisper (`base`) — local, free.
- **Text-to-speech:** Piper (`en_US-lessac-medium`) — local neural voice.

```yaml
# hermes/config.yaml (shipped — the engines are baked into the image)
stt:
  enabled: true
  provider: local            # faster-whisper
  local:
    model: base              # tiny | base | small | medium | large-v3 | turbo
tts:
  provider: piper            # local neural TTS; set tts.piper.voice to switch
```

The Whisper model and Piper voice download **once** into the persistent,
service-writable `HF_HOME=/opt/data/hf-cache` (the `hermes` service user's own
writable data volume), then survive container recreates. Both engines are baked
into the image (`faster-whisper`, `piper-tts`, `av<19` — PyAV 19 dropped a kwarg
faster-whisper needs for audio decode).

Turn on voice-to-voice in a session with the slash command: **`/voice on`**
(`/voice tts` for always-voice, `/voice off` to stop). Verify with
`docker compose exec hermes hermes doctor` (reports `✓ stt` / `✓ tts`).
Change the speaking voice with `tts.piper.voice: en_US-lessac-medium`.

## How it works

Everything needed to deploy is in `docker-compose.yml` + the `./hermes` build
context — there is no manual `hermes setup` wizard.

| Piece | What it does |
|---|---|
| **`llama`** (`lemonade/Dockerfile`) | The model server: Lemonade Server + Super Roc (compiled from a pinned commit for `gfx1151`), serving Qwen4-35B-A3B `UD-IQ4_XS` + BF16 mmproj at 4 slots × 128K each, with MTP drafting. OpenAI-compatible at :8001. |
| **`hermes`** (`./hermes/Dockerfile`) | The agent + a stable always-on gateway, on `nousresearch/hermes-agent:v1.1.2`. The Dockerfile bakes `config.yaml` + `.env` into `/opt/data`, installs the fully-local voice engines (`faster-whisper`/`piper-tts`), ships the Services dashboard plugin, and patches the profile-reconciler cont-init script (the stock one could SIGTERM the foreground gateway). |
| **`openwebui`** | Browser front-end pointed at `llama`'s OpenAI API. |
| **`hub`** | The services portal page. |
| **`comfyui`** | Local image/video generation (FLUX.1-schnell, Wan 2.1) on 127.0.0.1:8188. |

The config that matters (`hermes/config.yaml`):

```yaml
model:                      # main agent model (via the local engine)
  provider: custom
  default: qwen4-35b-a3b   # Hermes reads .default (not .model) — keep both aligned
  model: qwen4-35b-a3b     # Qwen4-35B-A3B (UD-IQ4_XS + vision)
  base_url: http://llama:8080/v1
  api_key: "none"

delegation:                 # subagent tasks — same resident model
  model: qwen4-35b-a3b
  base_url: http://llama:8080/v1
  api_key: "none"
  max_concurrent_children: 2   # 4 × 128K slots, shared with the chats

agent:
  reasoning_effort: low        # shorter thinking per turn on the shared engine
```

### Context vs concurrency (the tradeoff that keeps things running)

Super Roc serves each parallel request with its **own context window**:
`LEMONADE_CTX_SIZE` is the per-slot token count and `LEMONADE_PARALLEL_REQUESTS`
is how many slots run at once (the shim logs "N requests at once, C context
tokens each"; the loader reports `sessions=N context_tokens=C`). The gateway,
chats and up to 2 delegated subagents share one engine, so context and
concurrency still trade off against the GPU memory pool — a bigger window per
slot leaves less room for slots.

This repo ships **`LEMONADE_CTX_SIZE: "131072"` + `LEMONADE_PARALLEL_REQUESTS:
"4"`** (4 × 128K): the entrypoint persists the slot count into Lemonade's
`recipe_options.json` on every start, so container recreates keep it (without
that the engine silently drops to 1 slot). To serve more concurrent sessions,
raise `LEMONADE_PARALLEL_REQUESTS` (and lower the per-slot context to fit the
memory budget); to give one session a bigger window, raise
`LEMONADE_CTX_SIZE`. Change the values in `docker-compose.yml`, then
`docker compose up -d llama`.

## Benchmarks — Qwen4-35B-A3B (measured on this unit)

100% local on Radeon 8060S (`gfx1151`), 122 GB RAM.

**Current engine (Super Roc + MTP drafting, `--draft-tokens 2`):** single-stream
decode ~73 tok/s (MTP lifts it from ~42 tok/s at 87–89% draft acceptance);
4-concurrent aggregate ~117 tok/s. The Q8_0 MTP head with `--draft-tokens 2`
measured 95.6 tok/s vs 83.6 without drafting (ROCmFP4 STRIX_LEAN page, this
hardware).

**Previous engine (Lemonade ROCm llama.cpp b1397), historical** — concurrency
sweep from Dec 4, 2026: fixed 315-token prompt, 256 output tokens, greedy
decoding, prompt cache off, median of 3 runs per level, on a temporary 16-slot
server:

| Concurrent sessions | Output tok/s per session | Output tok/s total | Prompt tok/s per session | Time to first token |
|--:|--:|--:|--:|--:|
| 1 | 46.5 | 44.1 | 1038 | 313 ms |
| 2 | 42.9 | 78.4 | 539 | 591 ms |
| 4 | 35.1 | 122.9 | 298 | 1.07 s |
| 8 | 23.6 | 157.4 | 197 | 2.17 s |
| 16 | 16.8 | 212.7 | 130 | 4.00 s |

"Total" is wall-clock throughput across all sessions; throughput kept climbing
with concurrency, so 4 slots leave room for chats and subagents without
starving one user.

#### Model weights & attributions

- **Qwen4-35B-A3B**, by the Qwen team. 35B params / 3B active MoE, text +
  image input.
- **GGUF quantization**: Unsloth Dynamic `UD-IQ4_XS`.
- **MTP draft head**: ggml-org `Qwen4-35B-A3B-GGUF` Q8_0 MTP head
  (quant-agnostic, pairs with any Qwen4-35B-A3B GGUF).
- **Engine**: Super Roc (kingjones30/superroc, pinned commit), built on ROCm
  for gfx1151 behind Lemonade Server.
- **ComfyUI models**: FLUX.1-schnell (Black Forest Labs) and Wan 2.1 T2V 1.3B,
  with their text encoders and VAEs.

> Weights are stored **outside the repository** (`host-workspace/`, gitignored,
> and the `comfyui_home` Docker volume) and keep their upstream licensors'
> terms. See "Preparing the engine" for provisioning.

## Screenshots (highlight reel)

Live captures — a fully-local Hermes (on the previous engine, Inkling 2 Mini) writing a story,
plus the services portal. The engine shown is the local model; no cloud calls
happen in any frame. (Images are stored with Git LFS.)

![The services portal — one page linking every local web UI](docs/screenshots/hub-portal.png)

![Hermes writing the 144-word "floating-island fox" story in the dashboard chat](docs/screenshots/chat-story-result.png)

![Dashboard Sessions/History view](docs/screenshots/sessions-history.png)

## Verifying it's local + on the GPU

```bash
curl -s http://localhost:8001/v1/models | grep -o '"parallel_requests":[0-9]*'
#   "parallel_requests":4                        ← 4 decode slots
docker logs local-llama 2>&1 | grep "requests at once"
#   super-roc shim: 4 requests at once, 131072 context tokens each
docker compose exec hermes hermes doctor        # checks deps incl. stt/tts
docker compose exec hermes grep -A4 '^model:' /opt/data/config.yaml
#   base_url: http://llama:8080/v1               ← the ONLY endpoint
```

## Customising

- **Context / concurrency:** edit `llama`'s `LEMONADE_CTX_SIZE` /
  `LEMONADE_PARALLEL_REQUESTS` in compose and `docker compose up -d llama`
  (see the tradeoff section above).
- **Engine rebuild:** `docker compose build llama` recompiles Super Roc from
  the pinned commit in `lemonade/Dockerfile`; only the weights bind mount
  assumes particular files.
- **Agent's working files:** whatever you drop in `./host-workspace` (mounted
  at `/work`) is what the agent can touch.
- **Whisper model size / Piper voice:** `stt.local.model` and `tts.piper.voice`
  in `hermes/config.yaml` (models download on first use).

## Troubleshooting

- **GPU not detected / falls back to CPU:** confirm `ls /dev/kfd /dev/dri`
  exists and the compose `group_add` IDs match (`getent group video render`).
- **Engine drops to 1 slot after a recreate:** the slot count is persisted by
  `lemonade/entrypoint.sh` into Lemonade's `recipe_options.json` — make sure
  `LEMONADE_PARALLEL_REQUESTS` is set in compose and the image was rebuilt
  after the entrypoint change.
- **Encountering KV/memory errors:** lower `LEMONADE_CTX_SIZE` and/or
  `LEMONADE_PARALLEL_REQUESTS` in compose (see the tradeoff section).
- **Local voice fails: `open() got an unexpected keyword argument
  'metadata_errors'`:** PyAV must be `<19` — it's pinned in the Dockerfile; a
  fresh image build restores it.
- **Voice model download fails (`Permission denied: ...`):** the service user's
  writable home is `/opt/data`; `HF_HOME=/opt/data/hf-cache` is set in compose.
- **Desktop drops its live socket after a restart:** set a stable
  `DASHBOARD_SESSION_TOKEN` (see Desktop section) so `/api/ws?token=` stays
  valid — the ephemeral token rotates on every gateway restart.
- **`docker: permission denied`** → add your user to the docker group and
  re-login (a fresh tab from an existing login session may keep stale groups —
  use `newgrp docker`).
- **Dashboard/API unreachable** → the gateway is the container's main process;
  `docker compose ps` should show `local-hermes-agent Up`. It restarts on
  crash automatically.

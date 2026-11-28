# local-hermes — a fully local AI agent on AMD ROCm

Run **Hermes Agent** (Nous Research's agent framework) with its own local
inference, entirely in Docker, on an AMD GPU. No cloud model, no API keys,
no data leaves your machine.

The inference engine is a bare **llama.cpp** server (HIP/ROCm build) serving
**Inkling 2 Mini** (Thinking Machines Lab) — a 26.4B-param / 3.4B-active
looped **MoE vision model** quantized to `Q4_K_M`, with the official
**DSpark Q8 speculative drafter** for faster decoding — plus fully-local
**voice**: faster-whisper for speech-to-text and Piper for text-to-speech.

Verified on: **AMD Radeon 8060S/8050S ("Strix Halo"), 122 GB system RAM,
Linux + Docker**. Runs fully offline after first boot.

```
┌───────────────────────────────────────────────────────────────────┐
│  localhost                                                         │
│                                                                    │
│  ┌─────────────────── hermes-net (bridge) ──────────────────────┐  │
│  │  local-llama      local-hermes-agent    local-openwebui      │  │
│  │  llama.cpp/ROCm   Hermes Agent          chat web UI          │  │
│  │  ├─ Inkling 2 Mini ├─ /opt/data (config,                    │  │
│  │  │   Q4_K_M        │   sessions, skills, hf-cache)          │  │
│  │  └─ DSpark Q8      ├─ /work (host-workspace)                │  │
│  │  draft (128K ctx)  └─ →http://llama:8080/v1                 │  │
│  │  3 slots           └─ voice: faster-whisper + piper         │  │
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
3. **~18 GB free** for the Inkling weights (Q4_K_M + DSpark Q8 + vision
   projector), plus the base images.

## Quick start

```bash
git clone git@github.com:terrafu-dude/local-hermes.git && cd local-hermes
cp .env.example .env              # optionally set HF_TOKEN to avoid rate limits
# 1) prepare the engine (see "Preparing the Inkling engine" below) — places
#    the Inkling GGUFs + the built HIP llama-server under host-workspace/
# 2) docker compose up -d
curl -s http://localhost:8001/v1/models     # → inkling-2-mini (served on-device)
docker compose exec hermes hermes chat -q "Hi, in one short sentence."   # agent answers via llama.cpp
```

Everything after the first boot is **fully offline**.

## Preparing the Inkling engine (models + build)

The `llama` compose service expects two host directories (bind-mounted, and
**git-ignored** under `host-workspace/*`):

| Bind mount | Host path | Contents |
|---|---|---|
| `/models` | `host-workspace/inkling-models/` | the 3 Inkling GGUFs (Q4_K_M, DSpark Q8, vision mmproj) |
| `/llama`  | `host-workspace/llama-bin/`     | the built `llama-server` **+ its HIP libs** (`libggml-*.so`, `libllama*.so`, …) |

On this workstation they are **symlinks** into a scratch dir the maintainer
keeps out-of-repo:

```bash
cd host-workspace
ln -sfn /abs/path/to/inkling-models  inkling-models   # 3 GGUFs
ln -sfn /abs/path/to/llama-build/bin llama-bin        # llama-server + libs
```

They can equally be real directories (download the GGUFs + build + place the
binaries there directly). Either way, **recreate them on any fresh clone** —
the weights and the engine binary are intentionally not committed.

**Build the engine (llama.cpp, DSpark support).** Inkling's DSpark draft is
served by llama.cpp **pull request #32218** at the pinned commit
**`0a9105d`** (the draft GGUF's format depends on that exact commit — newer
PR heads restructured it and won't load the released draft). Build for a
Radeon 8060S (`gfx1151`):

```bash
git clone https://github.com/ggml-org/llama.cpp && cd llama.cpp
git fetch origin 0a9105de42d2c3e3cbc72cb1f398c743ada4f342 && git checkout FETCH_HEAD
cmake -B build -DGGML_HIP=ON -DAMDGPU_TARGETS=gfx1151 -DCMAKE_BUILD_TYPE=Release
cmake --build build -j$(nproc) --target llama-server
# put the 3 GGUFs + the build/bin dir in place per the table above
```

The 3 GGUFs (from [`InterpreticAI/Inkling-2-Mini-GGUF`](https://huggingface.co/InterpreticAI/Inkling-2-Mini-GGUF)):

- `Inkling-2-Mini-Q4_K_M.gguf` (17.5 GB) — the model
- `mmproj-Inkling-2-Mini-F16.gguf` (0.64 GB) — vision projector
- `Inkling-2-Mini-DSpark-Q8_0.gguf` (0.35 GB) — DSpark speculative drafter

The compose `llama` service already wires the full DSpark flags
(`--spec-type draft-dspark --spec-draft-n-max 3 --spec-draft-sampling greedy
-ngd 999 -ngld 999`) and serves the model at **128K context × 3 slots**
(`-c 393216 --parallel 3`).

## Surfaces

| Surface | URL | Auth |
|---|---|---|
| **Services portal** (start here) | http://localhost:**8080** | none |
| **Web dashboard** | http://localhost:**9120** | `local` / `local-demo-pass` (override via `DASHBOARD_USER`/`DASHBOARD_PASS`) |
| **llama OpenAI API** | http://localhost:**8001** `/v1` | none (local) |
| **Open WebUI** (chat browser) | http://localhost:**3000** | set once, then open |
| **CLI (tool calling)** | — | `docker compose exec hermes hermes chat -q "…"` |

Example call against the engine:

```bash
curl -s http://localhost:8001/v1/chat/completions \
  -H "Content-Type: application/json" \
  -d '{"model":"inkling-2-mini","messages":[{"role":"user","content":"Hi."}],"max_tokens":120}'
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
| **`llama`** (`rocm/dev-ubuntu-24.04`) | The model server: the prebuilt HIP `llama-server` (mounted from `host-workspace/llama-bin`), serving `Inkling-2-Mini-Q4_K_M.gguf` + mmproj + the DSpark Q8 drafter at 128K ctx × 3 slots. OpenAI-compatible at :8001. |
| **`hermes`** (`./hermes/Dockerfile`) | The agent + a stable always-on gateway. The Dockerfile bakes `config.yaml` + `.env` into `/opt/data`, installs the fully-local voice engines (`faster-whisper`/`piper-tts`), ships the Services dashboard plugin, and removes the crashing profile-reconciler. |
| **`openwebui`** | Browser front-end pointed at `llama`'s OpenAI API. |
| **`hub`** | The services portal page. |

The config that matters (`hermes/config.yaml`):

```yaml
model:                      # main agent model (via the local llama server)
  provider: custom
  model: inkling-2-mini     # Inkling 2 Mini (Q4_K_M + DSpark Q8)
  base_url: http://llama:8080/v1
  api_key: "none"

delegation:                 # subagent tasks — same resident model
  model: inkling-2-mini
  base_url: http://llama:8080/v1
  api_key: "none"
  max_concurrent_children: 1   # 3 × 128K slots: gateway + main chat + 1 child
```

### Context vs concurrency (the tradeoff that keeps things running)

llama.cpp pre-allocates its KV cache **up front**: each slot is a fixed window
set by `--ctx-size`, and `--parallel` consecutive slots share the ~61 GB GPU
pool. So context and concurrency trade off; the window a session gets is fixed
at server start (no per-request expansion — a slot is 128K or 64K for the whole
life of the server).

| Per-slot context | Max slots | Total KV |
|---|---|---|
| 128K | 7 | ~896K |
| **128K (shipped)** | **3** | ~384K |
| 64K | 17 | ~1.1M |

This repo ships **`-c 393216 --parallel 3`** (3 × 128K): the gateway/desktop
uses one slot, the main chat another, leaving ~1 for a subagent — comfortably
under the memory ceiling. To serve more concurrent users, lower per-slot
context (e.g. `--ctx-size 1114112 --parallel 17` ≈ 17 × 64K); to give one user
a bigger window, reduce `--parallel`. Hermes rejects engines below 64K. Change
the values in `docker-compose.yml`, then `docker compose up -d llama`.

## Benchmarks — Inkling 2 Mini (measured on this unit)

100% local on Radeon 8060S (`gfx1151`), 122 GB RAM, the shipped `llama.cpp`
HIP build (PR #32218, commit `0a9105d`).

**Single user, decode tok/s:**

| Context | No draft | + DSpark (prose) | + DSpark (code) |
|---|---|---|---|
| 8K | ~26 | ~31 | ~34 |

**Aggregate throughput under concurrency (short prompts, no draft):**

| Config | Concurrent | Aggregate tok/s |
|---|---|---|
| 16 × 2K slots | 1 → 16 | ~25 → ~107 |
| 7 × 128K slots | 7 (max) | ~74 |
| 17 × 64K slots | 17 (max) | ~110 |

Inkling's MoE batches well — 17 concurrent 64K slots hit the iGPU's ~110 tok/s
ceiling. For a solo user-purpose the DSpark spec-drafter buys +20–30%; for
serving many users, concurrency is where throughput is (4×+).

#### Model weights & attributions

- **Inkling 2 Mini** — by Thinking Machines Lab (Apache 2.0). 26.4B params /
  3.4B active, looped MoE, text + image input, up to 1M context.
- **GGUF quantizations + DSpark draft** — [`InterpreticAI/Inkling-2-Mini-GGUF`](https://huggingface.co/InterpreticAI/Inkling-2-Mini-GGUF).
- **Engine** — llama.cpp [PR #32218](https://github.com/ggml-org/llama.cpp/pull/32218)
  (commit `0a9105d`), built with ROCm/HIP for gfx1151.

> Weights are downloaded and stored **outside the repository** (under
> `host-workspace/`, gitignored) and keep their upstream licensors' terms —
> see "Preparing the Inkling engine" for the exact provisioning steps.

## Screenshots (highlight reel)

Live captures — a fully-local Hermes (Inkling 2 Mini on ROCm) writing a story,
plus the services portal. The engine shown is the local model; no cloud calls
happen in any frame. (Images are stored with Git LFS.)

![The services portal — one page linking every local web UI](docs/screenshots/hub-portal.png)

![Hermes writing the 144-word "floating-island fox" story in the dashboard chat](docs/screenshots/chat-story-result.png)

![Dashboard Sessions/History view](docs/screenshots/sessions-history.png)

## Verifying it's local + on the GPU

```bash
docker compose logs llama | grep -iE "dspark|gfx1151|n_slots|model loaded" | tail
#   ... adding speculative implementation 'draft-dspark' ... n_slots = 3
docker compose exec hermes hermes doctor        # checks deps incl. stt/tts
docker compose exec hermes grep -A4 '^model:' /opt/data/config.yaml
#   base_url: http://llama:8080/v1               ← the ONLY endpoint
```

## Customising

- **Context / concurrency:** edit `llama`'s `--ctx-size` / `--parallel` in
  compose and `docker compose up -d llama` (see the tradeoff table above).
- **Engine swap / rebuild:** follow "Preparing the Inkling engine" — the bind
  mounts are the only thing that assumes a particular engine binary + weights.
- **Agent's working files:** whatever you drop in `./host-workspace` (mounted
  at `/work`) is what the agent can touch.
- **Whisper model size / Piper voice:** `stt.local.model` and `tts.piper.voice`
  in `hermes/config.yaml` (models download on first use).

## Troubleshooting

- **GPU not detected / falls back to CPU:** confirm `ls /dev/kfd /dev/dri`
  exists and the compose `group_add` IDs match (`getent group video render`).
- **`invalid argument: --context`:** llama.cpp's flag is **`--ctx-size`** (or
  `-c`), not `--context` — the compose ships the correct long form.
- **DSpark draft fails to load (`markov_w1` dim mismatch):** you're on the
  wrong llama.cpp commit. The draft GGUF requires PR #32218 at **exactly
  `0a9105d`**; newer PR heads restructured the format and won't load it.
- **Encountering `n_slots`/KV memory errors:** the KV cache is pre-allocated —
  lower `--ctx-size` and/or `--parallel` in compose.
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

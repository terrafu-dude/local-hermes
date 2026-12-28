#!/bin/bash
# Start Lemonade on :8080 with its llama.cpp ROCm slot pointed at the Super Roc shim,
# the local GGUF folder imported in place, and the qwen4-35b-a3b alias.
set -euo pipefail

CFG_DIR="${LEMONADE_CONFIG_DIR:-$HOME/.config/lemonade}"
CACHE_DIR="${LEMONADE_CACHE_DIR:-$HOME/.cache/lemonade}"
CTX="${LEMONADE_CTX_SIZE:-131072}"
MODELS="${LEMONADE_EXTRA_MODELS_DIR:-/models}"
PORT="${LEMONADE_PORT:-8080}"
# Parallel decode slots. lemond persists them in recipe_options.json (container
# layer), so re-pin them on every start; a recreate otherwise drops to 1 slot.
PARALLEL="${LEMONADE_PARALLEL_REQUESTS:-4}"
mkdir -p "$CFG_DIR" "$CACHE_DIR"

python3 - "$CFG_DIR/config.json" "$CACHE_DIR/aliases.json" "$CFG_DIR/recipe_options.json" "$CTX" "$MODELS" "$PARALLEL" <<'PY'
import json, os, sys
cfg_path, alias_path, recipe_path, ctx, models, parallel = sys.argv[1:7]
def load(p):
    try:
        with open(p) as f:
            return json.load(f)
    except Exception:
        return {}
cfg = load(cfg_path)
cfg["extra_models_dir"] = models
cfg["ctx_size"] = int(ctx)
ll = cfg.get("llamacpp") if isinstance(cfg.get("llamacpp"), dict) else {}
ll["backend"] = "rocm"
ll["rocm_bin"] = "/opt/superroc/lemonade"
cfg["llamacpp"] = ll
with open(cfg_path, "w") as f:
    json.dump(cfg, f, indent=2)
al = load(alias_path)
if not isinstance(al, dict):
    al = {}
# The qwen4 folder holds one split model plus mmproj, so Lemonade names it after the folder.
target = os.environ.get("LEMONADE_ALIAS_TARGET", "qwen4")
al[os.environ.get("LEMONADE_ALIAS", "qwen4-35b-a3b")] = target
with open(alias_path, "w") as f:
    json.dump(al, f, indent=2)
# Save the slot count into lemond's per-model recipe options; merge so other
# models' saved options (e.g. ctx_size overrides) survive.
ro = load(recipe_path)
if not isinstance(ro, dict):
    ro = {}
key = "extra." + target
entry = ro.get(key)
if not isinstance(entry, dict):
    entry = {}
entry["parallel_requests"] = int(parallel)
ro[key] = entry
with open(recipe_path, "w") as f:
    json.dump(ro, f, indent=2)
PY

exec /opt/lemonade/lemond --host 0.0.0.0 --port "$PORT"

#!/usr/bin/env bash
# render-bots.sh — stitch bots/SOUL.shared.md + bots/<bot>.md into
# rendered SOUL.md files under host-workspace/bots-rendered/<bot>/.
# Usage: ./render-bots.sh [bot...]   (default: render every persona card)
set -euo pipefail
cd "$(dirname "$0")"
OUT=host-workspace/bots-rendered
mkdir -p "$OUT"

SHARED=hermes/bots/SOUL.shared.md
# persona cards = every hermes/bots/*.md except the shared base, README, template
CARDS=( $(ls hermes/bots/*.md 2>/dev/null | grep -vE '/(SOUL\.shared|README|_bot\.template)\.md$') )

targets=("$@")
[ ${#targets[@]} -gt 0 ] || targets=( "${CARDS[@]}" )

for card in "${targets[@]}"; do
  name="$(basename "$card" .md)"
  printf -- '--- render %s ---\n' "$name"
  mkdir -p "$OUT/$name"
  { cat "$SHARED"; printf '\n'; cat "$card"; } \
    > "$OUT/$name/SOUL.md"
done
echo "rendered -> $OUT (gitignored). Copy a SOUL.md into /opt/data/profiles/<bot>/ to activate."

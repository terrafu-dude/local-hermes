# Qwen4-35B-A3B UD-IQ4_XS — Concurrency Benchmark (gfx1151, llama.cpp)

**Date:** 2026-12-04 (EST)
**Host:** AMD Ryzen AI Max+ 395 (Strix Halo), Radeon 8060S (gfx1151), 122 GB unified RAM
**Model:** `unsloth/Qwen4-35B-A3B-GGUF` — `UD-IQ4_XS` (4.25 bpw), 2 shards
**Engine:** llama.cpp `1.1.0-dev (build 12973, commit 59b716523)` — Lemonade SDK ROCm gfx1151 prebuilt (`llama-b1397-ubuntu-rocm-gfx1151-x64.zip`), self-contained ROCm 7.18 runtime
**Method:** `POST /completion`, fixed 315-token prompt, `n_predict=256`, `ignore_eos=true`, `temperature=0`, `top_k=1`, `seed=1`. N concurrent requests, 3 reps per level, median reported. Aggregate = N×256 / wall.

## Results (warm steady-state)

| N | Aggregate t/s | Wall (s) | TTFT (ms) | Per-request t/s | Peak RAM (GiB)* | Scaling vs N=1 |
|---|--------------:|---------:|----------:|----------------:|----------------:|---------------:|
| 1 | **44.95** | 5.69 | 297 | 47.29 | 2.67 | 1.00× |
| 2 | **78.31** | 6.54 | 585 | 42.87 | 2.67 | 1.74× |
| 3 | **95.39** | 8.05 | 785 | 35.12 | 2.67 | 2.12× |
| 4 | **120.00** | 8.53 | 1023 | 34.23 | 3.00 | 2.67× |

\* `docker stats --no-stream` container RSS only. The 32 GB of weights live in host page cache (mmap) + HIP unified memory and are not counted in container RSS (host showed ~80 GB available / 70 GB buff/cache during the run).

### Per-rep detail

| N | rep | wall (s) | agg t/s | TTFT (ms) | per-req t/s | RAM (GiB) |
|---|-----|---------:|--------:|----------:|------------:|----------:|
| 1 | 1 | 5.72 | 44.78 | 293.5 | 47.04 | 2.66 |
| 1 | 2 | 5.69 | 44.95 | 300.1 | 47.29 | 2.67 |
| 1 | 3 | 5.69 | 45.01 | 297.0 | 47.33 | 2.67 |
| 2 | 1 | 6.85 | 74.76 | 584.7 | 40.74 | 2.67 |
| 2 | 2 | 6.52 | 78.55 | 581.5 | 42.99 | 2.67 |
| 2 | 3 | 6.54 | 78.31 | 585.0 | 42.87 | 2.67 |
| 3 | 1 | 8.05 | 95.42 | 780.8 | 35.12 | 2.67 |
| 3 | 2 | 8.06 | 95.23 | 784.9 | 35.06 | 2.67 |
| 3 | 3 | 8.05 | 95.39 | 788.5 | 35.14 | 2.67 |
| 4 | 1 | 9.37 | 109.25 | 878.4 | 31.08 | 2.59 |
| 4 | 2 | 8.53 | 120.00 | 1023.0 | 34.23 | 3.00 |
| 4 | 3 | 8.19 | 125.03 | 1039.0 | 35.70 | 3.00 |

## Interpretation

- Continuous batching scales well: 4 concurrent sessions deliver **2.67×** the single-session throughput (120 vs 45 agg t/s).
- Per-request latency cost: TTFT grows ~linearly with concurrency (297 → 1023 ms for the 315-token prompt); per-request generation rate drops from 47.3 to 34.2 t/s as the batch fills.
- The GPU is not saturated at N=1–2; the batch decode at N=3–4 (35 t/s per slot) is the throughput plateau for this engine/config.

## Engine & placement

- **Old binary check:** existing `/llama/llama-server` (build 12622, commit 0a9105de4) fails to load the model:
  `error loading model: error loading model vocabulary: unknown pre-tokenizer type: 'qwen4'`
  → Qwen4 needs llama.cpp ≥ PR #33626 (released b12969). Used Lemonade prebuilt b1397 instead of building.
- **Engram placement:** `-ngl 999` (all transformer layers → GPU/HIP unified memory), `-ot per_layer_token_embd=CPU` (token embedding forced to CPU), `--load-mode mmap --lazy-mode on` (tensors mmap'd, faulted in on first use). 4 slots × 2048 ctx. Note: `blk.40` (last layer) tensors are reported **unused** by the qwen4exp graph in this build and ignored (~1.5 GB).
- **Server command:**
  ```
  /llama-qwen4/llama-server -m /models/qwen4/Qwen4-35B-A3B-UD-IQ4_XS-00001-of-00002.gguf \
    -c 8192 -np 4 --cont-batching -ngl 999 --load-mode mmap --lazy-mode on \
    -ot per_layer_token_embd=CPU --jinja --temp 0 --top-k 1 --seed 1 --no-warmup \
    --host 0.0.0.0 --port 8080
  ```
  (container `qwen4-bench`, image `rocm/dev-ubuntu-24.04:latest`, devices /dev/kfd+/dev/dri, group_add 44/990, `LD_LIBRARY_PATH=/llama-qwen4`, mounts `inkling-models:/models` + `llama-bin-qwen4:/llama-qwen4`, publish `8002→8080`.)

## Model files (verified against HF API)

| file | bytes on disk | HF API size | match |
|------|--------------:|------------:|:-----:|
| `Qwen4-35B-A3B-UD-IQ4_XS-00001-of-00002.gguf` | 20,516,282,464 | 20,516,282,464 | ✓ |
| `Qwen4-35B-A3B-UD-IQ4_XS-00002-of-00002.gguf` | 11,520,258,240 | 11,520,258,240 | ✓ |

Location: `/home/david/inkling-dspark/models/qwen4/` (container path `/models/qwen4/`). GGUF v3; shard1: 911 tensors, 70 KV entries.

## Anomaly note (transient, not in final numbers)

The first full run (cold mmap page cache, right after the 32 GB download) showed N=3 at **59 agg t/s** (21.0 t/s per request, 47.3 ms/token) — slower than both N=2 (78) and N=4 (120). Re-running N=3 after weights were resident in page cache gave **95 agg t/s** (35.1 t/s per request), consistent with the trend. The cold-run slowdown was transient (first-time 3-way batch faulting in a larger MoE expert working set from disk) and is not reproducible; the final dataset above is the warm steady state.

## Files

- `qwen4-4bit-concurrency.json` — full machine-readable dataset (all reps, medians, metadata, command line)
- `qwen4-4bit-concurrency.md` — this report

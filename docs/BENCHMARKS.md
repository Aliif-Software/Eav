# EAV Core Benchmarks

Measured results generated locally by running the reproducible benchmark suite. A Linux CI runner
baseline is published on release tags and weekly schedules by `.github/workflows/benchmarks.yml`.

## Environment

- Command: `pnpm run benchmark:report`
- Node.js: `v24.22.1`
- OS: `darwin 27.2.0 (arm64)`
- CPU: `Apple M3 Pro` (12 logical cores)

## Methodology

- Every suite runs an explicit untimed warm-up phase before recording samples so JIT compilation does not skew percentiles.
- `Samples (n)` records the sample count used to compute `p50`, `p95`, and `p99` for each row.
- `Setup Heap Delta` measures retained V8 heap delta (with `globalThis.gc()` via `node --expose-gc`) across schema compilation, initial collection materialization, or history stack population rather than isolated per-dispatch allocations.

## Published Bundle Sizes

Measured from production builds (`pnpm run build`) via `node scripts/verify-release.mjs` (Rolldown minified output + gzip level 9):

| Package Entrypoint | Minified | Gzipped |
| --- | --- | --- |
| `@aliifsoftware/eav-core` (ESM, `dist/index.mjs`) | 126.37 kB | 31.84 kB |
| `@aliifsoftware/eav-core` (CJS, `dist/index.js`) | 126.68 kB | 32.01 kB |
| `@aliifsoftware/eav-angular/runtime` (ESM, `dist/runtime.mjs`) | 115.83 kB | 19.60 kB |
| `@aliifsoftware/eav-react` (ESM, `dist/index.mjs`) | 16.14 kB | 5.25 kB |

## 1. Flat Dependency Graph (Single-Field Update vs Compile)

| Scale | Samples (n) | Compile | Single Edit p50 | Single Edit p95 | Single Edit p99 | Evaluated Nodes | Setup Heap Delta |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1,000 fields | 200 | 13.236 ms | 0.010 ms | 0.014 ms | 0.024 ms | 1 | 2.44 MB |
| 10,000 fields | 200 | 85.372 ms | 0.013 ms | 0.016 ms | 0.020 ms | 1 | 8.04 MB |
| 50,000 fields | 100 | 364.313 ms | 0.014 ms | 0.019 ms | 0.023 ms | 1 | 79.32 MB |

## 2. Deep Dependency Chain

| Depth | Samples (n) | Compile | Cascade p50 | Cascade p95 | Cascade p99 | Evaluated Nodes | Setup Heap Delta |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 100 levels | 100 | 1.908 ms | 0.182 ms | 0.209 ms | 0.227 ms | 100 | 1.46 MB |
| 1,000 levels | 100 | 11.621 ms | 1.049 ms | 1.276 ms | 1.712 ms | 1000 | 13.70 MB |
| 5,000 levels | 50 | 49.746 ms | 7.546 ms | 10.020 ms | 10.684 ms | 5000 | 60.50 MB |

## 3. Collections (`SUM(items[*].lineTotal)`)

| Rows | Operation | Samples (n) | p50 | p95 | p99 | Evaluated Nodes | Setup Heap Delta |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 100 | Single row edit | 100 | 0.041 ms | 0.045 ms | 0.063 ms | 2 | 6.51 MB |
| 100 | `appendItem` | 100 | 0.063 ms | 0.084 ms | 0.097 ms | 2 | n/a |
| 100 | `removeItemByKey` | 100 | 0.056 ms | 0.070 ms | 0.096 ms | 1 | n/a |
| 1,000 | Single row edit | 100 | 0.253 ms | 0.270 ms | 0.301 ms | 2 | 66.59 MB |
| 1,000 | `appendItem` | 100 | 0.334 ms | 0.346 ms | 0.376 ms | 2 | n/a |
| 1,000 | `removeItemByKey` | 100 | 0.333 ms | 0.368 ms | 0.542 ms | 1 | n/a |
| 10,000 | Single row edit | 50 | 4.783 ms | 5.043 ms | 6.734 ms | 2 | 163.67 MB |
| 10,000 | `appendItem` | 50 | 5.044 ms | 5.789 ms | 5.921 ms | 2 | n/a |
| 10,000 | `removeItemByKey` | 50 | 5.196 ms | 6.557 ms | 8.356 ms | 1 | n/a |

## 4. Nested Collections with Aggregates and `$parent` Scope (20 Groups x 50 Items = 1,000 Rows)

| Operation | Samples (n) | p50 | p95 | p99 | Evaluated Nodes | Setup Heap Delta |
| --- | --- | --- | --- | --- | --- | --- |
| Leaf row edit | 100 | 0.259 ms | 0.278 ms | 0.346 ms | 2 | 34.60 MB |
| Parent rate edit (50 child rows + aggregate) | 100 | 0.468 ms | 0.696 ms | 1.188 ms | 51 | n/a |

## 5. Batch Updates vs Individual Dispatches

| Commands | Samples (n) | Individual p50 | Individual p95 | Individual p99 | Batch p50 | Batch p95 | Batch p99 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 10 | 100 | 0.031 ms | 0.141 ms | 0.232 ms | 0.024 ms | 0.078 ms | 0.099 ms |
| 100 | 100 | 0.276 ms | 0.348 ms | 0.375 ms | 0.181 ms | 0.236 ms | 0.264 ms |
| 1,000 | 50 | 3.734 ms | 7.976 ms | 11.532 ms | 2.995 ms | 6.915 ms | 8.224 ms |

## 6. `EngineHistory` Checkpoints (100-Field Engine)

| Checkpoints | Operation | Samples (n) | p50 | p95 | p99 | Setup Heap Delta |
| --- | --- | --- | --- | --- | --- | --- |
| 100 | Record | 100 | 0.028 ms | 0.072 ms | 0.130 ms | 10.93 MB |
| 100 | Undo | 100 | 1.646 ms | 1.838 ms | 2.119 ms | n/a |
| 1,000 | Record | 1000 | 0.022 ms | 0.039 ms | 0.063 ms | 22.08 MB |
| 1,000 | Undo | 100 | 1.635 ms | 1.865 ms | 2.096 ms | n/a |

## 7. Incremental Visibility and Transactional `preview()`

| Visibility Rules | Operation | Samples (n) | p50 | p95 | p99 | Visibility Flips | Setup Heap Delta |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1,000 | Single toggle `dispatch` | 100 | 7.62 us | 8.67 us | 0.017 ms | 1 | 12.09 MB |
| 1,000 | Single toggle `preview` | 100 | 0.011 ms | 0.012 ms | 0.014 ms | 1 | n/a |
| 10,000 | Single toggle `dispatch` | 100 | 7.46 us | 8.42 us | 0.014 ms | 1 | 52.77 MB |
| 10,000 | Single toggle `preview` | 100 | 9.79 us | 0.011 ms | 0.012 ms | 1 | n/a |

## Notes

- Flat graph single-field updates stay near 10 to 14 microseconds p50 from 1,000 to 50,000 fields because execution planning, scoped dependency reads, and value-only transaction savepoints scale with affected nodes rather than total schema size.
- Incremental `visibilityChanges` and transactional `preview()` stay under 10 microseconds p50 at 10,000 visibility rules because only affected visibility paths are evaluated and rolled back.
- Collection updates recompute only the edited row and its wildcard aggregate (`SUM(items[*].lineTotal)`), so time scales with aggregate row count while structural append and remove avoid cloning unrelated schema entries.
- Re-run `pnpm run benchmark:report` locally to reproduce on your hardware.

# EAV Core Benchmarks

Measured results generated locally by running the reproducible benchmark suite.

## Environment

- Command: `pnpm run benchmark:report`
- Node.js: `v24.22.1`
- OS: `darwin 27.2.0 (arm64)`
- CPU: `Apple M3 Pro` (12 logical cores)

## Methodology

- Every suite runs an explicit untimed warm-up phase before recording samples so JIT compilation does not skew percentiles.
- `Samples (n)` records the sample count used to compute `p50`, `p95`, and `p99` for each row.
- `Setup Heap Delta` measures retained V8 heap delta (with `globalThis.gc()` via `node --expose-gc`) across schema compilation, initial collection materialization, or history stack population rather than isolated per-dispatch allocations.

## 1. Flat Dependency Graph (Single-Field Update vs Compile)

| Scale | Samples (n) | Compile | Single Edit p50 | Single Edit p95 | Single Edit p99 | Evaluated Nodes | Setup Heap Delta |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1,000 fields | 200 | 12.887 ms | 9.29 us | 0.018 ms | 0.044 ms | 1 | 2.16 MB |
| 10,000 fields | 200 | 75.309 ms | 0.011 ms | 0.016 ms | 0.028 ms | 1 | 14.21 MB |
| 50,000 fields | 100 | 334.593 ms | 0.012 ms | 0.040 ms | 0.094 ms | 1 | 73.67 MB |

## 2. Deep Dependency Chain

| Depth | Samples (n) | Compile | Cascade p50 | Cascade p95 | Cascade p99 | Evaluated Nodes | Setup Heap Delta |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 100 levels | 100 | 1.764 ms | 0.197 ms | 0.438 ms | 0.678 ms | 100 | 1.41 MB |
| 1,000 levels | 100 | 12.971 ms | 0.946 ms | 1.268 ms | 1.467 ms | 1000 | 13.37 MB |
| 5,000 levels | 50 | 54.170 ms | 7.073 ms | 9.226 ms | 10.431 ms | 5000 | 58.48 MB |

## 3. Collections (`SUM(items[*].lineTotal)`)

| Rows | Operation | Samples (n) | p50 | p95 | p99 | Evaluated Nodes | Setup Heap Delta |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 100 | Single row edit | 100 | 0.040 ms | 0.055 ms | 0.084 ms | 2 | 6.26 MB |
| 100 | `appendItem` | 100 | 0.065 ms | 0.103 ms | 0.147 ms | 2 | n/a |
| 100 | `removeItemByKey` | 100 | 0.054 ms | 0.101 ms | 0.178 ms | 1 | n/a |
| 1,000 | Single row edit | 100 | 0.246 ms | 0.297 ms | 0.364 ms | 2 | 61.07 MB |
| 1,000 | `appendItem` | 100 | 0.314 ms | 0.349 ms | 0.363 ms | 2 | n/a |
| 1,000 | `removeItemByKey` | 100 | 0.319 ms | 0.360 ms | 0.436 ms | 1 | n/a |
| 10,000 | Single row edit | 50 | 4.616 ms | 5.964 ms | 6.277 ms | 2 | 81.55 MB |
| 10,000 | `appendItem` | 50 | 4.766 ms | 6.593 ms | 18.733 ms | 2 | n/a |
| 10,000 | `removeItemByKey` | 50 | 4.978 ms | 6.829 ms | 18.347 ms | 1 | n/a |

## 4. Nested Collections with Aggregates and `$parent` Scope (20 Groups x 50 Items = 1,000 Rows)

| Operation | Samples (n) | p50 | p95 | p99 | Evaluated Nodes | Setup Heap Delta |
| --- | --- | --- | --- | --- | --- | --- |
| Leaf row edit | 100 | 0.254 ms | 0.261 ms | 0.276 ms | 2 | 6.14 MB |
| Parent rate edit (50 child rows + aggregate) | 100 | 0.428 ms | 0.453 ms | 0.546 ms | 51 | n/a |

## 5. Batch Updates vs Individual Dispatches

| Commands | Samples (n) | Individual p50 | Individual p95 | Individual p99 | Batch p50 | Batch p95 | Batch p99 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 10 | 100 | 0.028 ms | 0.048 ms | 0.050 ms | 0.018 ms | 0.033 ms | 0.039 ms |
| 100 | 100 | 0.261 ms | 0.295 ms | 0.715 ms | 0.156 ms | 0.180 ms | 0.224 ms |
| 1,000 | 50 | 3.103 ms | 3.733 ms | 3.974 ms | 2.047 ms | 3.009 ms | 4.830 ms |

## 6. `EngineHistory` Checkpoints (100-Field Engine)

| Checkpoints | Operation | Samples (n) | p50 | p95 | p99 | Setup Heap Delta |
| --- | --- | --- | --- | --- | --- | --- |
| 100 | Record | 100 | 0.029 ms | 0.056 ms | 0.067 ms | 10.85 MB |
| 100 | Undo | 100 | 1.626 ms | 1.719 ms | 1.916 ms | n/a |
| 1,000 | Record | 1000 | 0.020 ms | 0.038 ms | 0.042 ms | 21.10 MB |
| 1,000 | Undo | 100 | 1.586 ms | 1.682 ms | 1.836 ms | n/a |

## 7. Incremental Visibility and Transactional `preview()`

| Visibility Rules | Operation | Samples (n) | p50 | p95 | p99 | Visibility Flips | Setup Heap Delta |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1,000 | Single toggle `dispatch` | 100 | 6.67 us | 7.25 us | 0.012 ms | 1 | 11.93 MB |
| 1,000 | Single toggle `preview` | 100 | 9.00 us | 0.013 ms | 0.018 ms | 1 | n/a |
| 10,000 | Single toggle `dispatch` | 100 | 6.54 us | 7.29 us | 0.013 ms | 1 | 49.41 MB |
| 10,000 | Single toggle `preview` | 100 | 8.67 us | 9.87 us | 0.015 ms | 1 | n/a |

## Notes

- Flat graph single-field updates stay near 10 microseconds p50 from 1,000 to 50,000 fields because execution planning, scoped dependency reads, and value-only transaction savepoints scale with affected nodes rather than total schema size.
- Incremental `visibilityChanges` and transactional `preview()` stay under 10 microseconds p50 from 1,000 to 10,000 visibility rules because only affected visibility paths are evaluated and rolled back.
- Collection updates recompute only the edited row and its wildcard aggregate (`SUM(items[*].lineTotal)`), so time scales with aggregate row count while structural append and remove avoid cloning unrelated schema entries.
- Re-run `pnpm run benchmark:report` locally to reproduce on your hardware.

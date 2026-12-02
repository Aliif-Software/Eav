# EAV Core Benchmarks

Measured results generated locally by running the reproducible benchmark suite.

## Environment

- Command: `pnpm run benchmark:report`
- Node.js: `v24.22.1`
- OS: `darwin 27.2.0 (arm64)`
- CPU: `Apple M3 Pro` (12 logical cores)

## 1. Flat Dependency Graph (Single-Field Update vs Compile)

| Scale | Compile | Single Edit p50 | Single Edit p95 | Single Edit p99 | Evaluated Nodes | Heap Delta |
| --- | --- | --- | --- | --- | --- | --- |
| 1,000 fields | 8.947 ms | 6.50 us | 0.012 ms | 0.015 ms | 1 | 2.00 MB |
| 10,000 fields | 55.589 ms | 8.29 us | 0.019 ms | 0.026 ms | 1 | 28.44 MB |
| 50,000 fields | 251.769 ms | 7.79 us | 0.010 ms | 0.016 ms | 1 | 62.68 MB |

## 2. Deep Dependency Chain

| Depth | Compile | Cascade p50 | Cascade p95 | Cascade p99 | Evaluated Nodes | Heap Delta |
| --- | --- | --- | --- | --- | --- | --- |
| 100 levels | 1.373 ms | 0.124 ms | 0.195 ms | 0.208 ms | 100 | 1.38 MB |
| 1,000 levels | 9.507 ms | 0.943 ms | 1.654 ms | 1.686 ms | 1000 | 13.35 MB |
| 5,000 levels | 36.043 ms | 5.726 ms | 7.095 ms | 7.095 ms | 5000 | 57.68 MB |

## 3. Collections (`SUM(items[*].lineTotal)`)

| Rows | Operation | p50 | p95 | p99 | Evaluated Nodes | Collection Heap Delta |
| --- | --- | --- | --- | --- | --- | --- |
| 100 | Single row edit | 0.034 ms | 0.046 ms | 0.108 ms | 2 | 6.23 MB |
| 100 | `appendItem` | 0.047 ms | 0.063 ms | 0.161 ms | 2 | n/a |
| 100 | `removeItemByKey` | 0.043 ms | 0.075 ms | 0.361 ms | 1 | n/a |
| 1,000 | Single row edit | 0.180 ms | 0.215 ms | 0.582 ms | 2 | 64.60 MB |
| 1,000 | `appendItem` | 0.237 ms | 0.265 ms | 0.328 ms | 2 | n/a |
| 1,000 | `removeItemByKey` | 0.308 ms | 0.380 ms | 0.470 ms | 1 | n/a |
| 10,000 | Single row edit | 3.468 ms | 3.894 ms | 3.976 ms | 2 | 70.38 MB |
| 10,000 | `appendItem` | 3.437 ms | 3.940 ms | 4.491 ms | 2 | n/a |
| 10,000 | `removeItemByKey` | 3.861 ms | 5.040 ms | 6.469 ms | 1 | n/a |

## 4. Nested Collections with Aggregates and `$parent` Scope (20 Groups x 50 Items = 1,000 Rows)

| Operation | p50 | p95 | p99 | Evaluated Nodes | Heap Delta |
| --- | --- | --- | --- | --- | --- |
| Leaf row edit | 0.198 ms | 0.218 ms | 0.380 ms | 2 | 6.18 MB |
| Parent rate edit (50 child rows + aggregate) | 0.334 ms | 0.378 ms | 0.457 ms | 51 | n/a |

## 5. Batch Updates vs Individual Dispatches

| Commands | Individual p50 | Individual p95 | Individual p99 | Batch p50 | Batch p95 | Batch p99 |
| --- | --- | --- | --- | --- | --- | --- |
| 10 | 0.031 ms | 0.046 ms | 0.070 ms | 0.019 ms | 0.033 ms | 0.097 ms |
| 100 | 0.214 ms | 0.268 ms | 0.398 ms | 0.155 ms | 0.207 ms | 0.213 ms |
| 1,000 | 2.336 ms | 3.356 ms | 3.356 ms | 1.801 ms | 2.227 ms | 2.227 ms |

## 6. `EngineHistory` Checkpoints (100-Field Engine)

| Checkpoints | Record p50 | Record p95 | Record p99 | Undo p50 | Undo p95 | Undo p99 | Heap Delta |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 100 | 0.019 ms | 0.054 ms | 0.061 ms | 1.207 ms | 1.525 ms | 1.972 ms | 10.82 MB |
| 1,000 | 0.015 ms | 0.024 ms | 0.042 ms | 1.194 ms | 1.286 ms | 1.529 ms | 21.40 MB |

## Notes

- Flat graph single-field updates stay near 8 microseconds p50 from 1,000 to 50,000 fields because execution planning, scoped dependency reads, and value-only transaction savepoints scale with affected nodes rather than total schema size.
- Collection updates recompute only the edited row and its wildcard aggregate (`SUM(items[*].lineTotal)`), so time scales with aggregate row count while structural append and remove avoid cloning unrelated schema entries.
- Re-run `pnpm run benchmark:report` locally to reproduce on your hardware.

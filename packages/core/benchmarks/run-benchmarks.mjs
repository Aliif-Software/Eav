import os from 'node:os';
import { performance } from 'node:perf_hooks';
import process from 'node:process';

import { CommandOrigin, CommandType, EavEngine, EngineHistory } from '../dist/index.mjs';

const BENCHMARK_COMMAND = 'pnpm run benchmark:report';
const BYTES_PER_MIB = 1024 * 1024;
const P50 = 0.5;
const P95 = 0.95;
const P99 = 0.99;

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * p) - 1));
  return sorted[idx] ?? 0;
}

function summarize(samples) {
  const sorted = [...samples].sort((a, b) => a - b);
  return {
    p50: percentile(sorted, P50),
    p95: percentile(sorted, P95),
    p99: percentile(sorted, P99),
  };
}

function fmtMs(value) {
  if (value < 0.01) return `${(value * 1000).toFixed(2)} us`;
  return `${value.toFixed(3)} ms`;
}

function fmtMb(bytes) {
  const sign = bytes < 0 ? '-' : '';
  return `${sign}${(Math.abs(bytes) / BYTES_PER_MIB).toFixed(2)} MB`;
}

function maybeGc() {
  if (typeof globalThis.gc === 'function') {
    globalThis.gc();
  }
}

function benchmarkFlatGraph(fieldCount, samples) {
  const pairs = Math.floor(fieldCount / 2);
  const schema = {};
  for (let i = 0; i < pairs; i += 1) {
    schema[`in_${i}`] = { value: i };
    schema[`out_${i}`] = { rule: `in_${i} * 2 + 1` };
  }

  maybeGc();
  const heapBefore = process.memoryUsage().heapUsed;
  const engine = new EavEngine();
  const compileStart = performance.now();
  engine.compile(schema);
  const compileMs = performance.now() - compileStart;
  const heapAfter = process.memoryUsage().heapUsed;

  // Warmup
  for (let i = 0; i < 10; i += 1) {
    engine.dispatch({
      type: CommandType.SetValue,
      path: `in_${i % pairs}`,
      payload: i + 1000,
      origin: CommandOrigin.User,
    });
  }

  const timings = [];
  let evaluatedNodes = 0;
  for (let i = 0; i < samples; i += 1) {
    const idx = i % pairs;
    const start = performance.now();
    const cs = engine.dispatch({
      type: CommandType.SetValue,
      path: `in_${idx}`,
      payload: i + 10000,
      origin: CommandOrigin.User,
    });
    timings.push(performance.now() - start);
    evaluatedNodes = Math.max(0, Object.keys(cs.changes).length - 1);
  }

  engine.destroy();
  return {
    label: `${fieldCount.toLocaleString()} fields`,
    compileMs,
    ...summarize(timings),
    evaluatedNodes,
    heapDelta: heapAfter - heapBefore,
  };
}

function benchmarkDeepChain(depth, samples) {
  const schema = { n0: { value: 1 } };
  for (let i = 1; i <= depth; i += 1) {
    schema[`n${i}`] = { rule: `n${i - 1} + 1` };
  }

  maybeGc();
  const heapBefore = process.memoryUsage().heapUsed;
  const engine = new EavEngine();
  const compileStart = performance.now();
  engine.compile(schema);
  const compileMs = performance.now() - compileStart;
  const heapAfter = process.memoryUsage().heapUsed;

  for (let i = 0; i < 3; i += 1) {
    engine.dispatch({
      type: CommandType.SetValue,
      path: 'n0',
      payload: i + 10,
      origin: CommandOrigin.User,
    });
  }

  const timings = [];
  let evaluatedNodes = 0;
  for (let i = 0; i < samples; i += 1) {
    const start = performance.now();
    const cs = engine.dispatch({
      type: CommandType.SetValue,
      path: 'n0',
      payload: i + 1000,
      origin: CommandOrigin.User,
    });
    timings.push(performance.now() - start);
    evaluatedNodes = Math.max(0, Object.keys(cs.changes).length - 1);
  }

  engine.destroy();
  return {
    label: `${depth.toLocaleString()} levels`,
    compileMs,
    ...summarize(timings),
    evaluatedNodes,
    heapDelta: heapAfter - heapBefore,
  };
}

function benchmarkCollections(rowCount, samples) {
  maybeGc();
  const heapBefore = process.memoryUsage().heapUsed;
  const engine = new EavEngine();
  engine.compile({
    items: {
      collection: {
        itemSchema: {
          qty: { value: 1 },
          price: { value: 10 },
          lineTotal: { rule: 'qty * price' },
        },
      },
    },
    grandTotal: { rule: 'SUM(items[*].lineTotal)' },
  });

  engine.batch((dispatch) => {
    for (let i = 0; i < rowCount; i += 1) {
      dispatch({
        type: CommandType.AppendItem,
        path: 'items',
        payload: { qty: 1, price: (i % 50) + 1 },
      });
    }
  });
  const heapAfter = process.memoryUsage().heapUsed;

  const targetRow = Math.floor(rowCount / 2);
  const editTimings = [];
  let editEvaluatedNodes = 0;
  for (let i = 0; i < samples; i += 1) {
    const start = performance.now();
    const cs = engine.dispatch({
      type: CommandType.SetValue,
      path: `items[${targetRow}].qty`,
      payload: i + 2,
      origin: CommandOrigin.User,
    });
    editTimings.push(performance.now() - start);
    editEvaluatedNodes = Math.max(0, Object.keys(cs.changes).length - 1);
  }

  const appendTimings = [];
  const removeTimings = [];
  const structuralSamples = Math.min(samples, 40);
  for (let i = 0; i < structuralSamples; i += 1) {
    const appendStart = performance.now();
    engine.appendItem('items', { qty: 2, price: 25 });
    appendTimings.push(performance.now() - appendStart);

    const rows = engine.getCollectionRows('items');
    const lastKey = rows[rows.length - 1]?.key;
    if (lastKey) {
      const removeStart = performance.now();
      engine.removeItemByKey('items', lastKey);
      removeTimings.push(performance.now() - removeStart);
    }
  }

  engine.destroy();
  return {
    rowCount,
    heapDelta: heapAfter - heapBefore,
    edit: { ...summarize(editTimings), evaluatedNodes: editEvaluatedNodes },
    append: summarize(appendTimings),
    removeByKey: summarize(removeTimings),
  };
}

function benchmarkNestedCollections(groupCount, itemsPerGroup, samples) {
  maybeGc();
  const heapBefore = process.memoryUsage().heapUsed;
  const engine = new EavEngine();
  engine.compile({
    groups: {
      collection: {
        itemSchema: {
          rate: { value: 1.1 },
          items: {
            collection: {
              itemSchema: {
                qty: { value: 1 },
                price: { value: 10 },
                lineTotal: { rule: 'qty * price * $parent.rate' },
              },
            },
          },
        },
      },
    },
    grandTotal: { rule: 'SUM(groups[*].items[*].lineTotal)' },
  });

  engine.batch((dispatch) => {
    for (let g = 0; g < groupCount; g += 1) {
      dispatch({ type: CommandType.AppendItem, path: 'groups', payload: { rate: 1.05 } });
      for (let k = 0; k < itemsPerGroup; k += 1) {
        dispatch({
          type: CommandType.AppendItem,
          path: `groups[${g}].items`,
          payload: { qty: 1, price: (k % 20) + 1 },
        });
      }
    }
  });
  const heapAfter = process.memoryUsage().heapUsed;

  const targetGroup = Math.floor(groupCount / 2);
  const targetItem = Math.floor(itemsPerGroup / 2);

  const leafTimings = [];
  let leafEvaluatedNodes = 0;
  for (let i = 0; i < samples; i += 1) {
    const start = performance.now();
    const cs = engine.dispatch({
      type: CommandType.SetValue,
      path: `groups[${targetGroup}].items[${targetItem}].qty`,
      payload: i + 2,
      origin: CommandOrigin.User,
    });
    leafTimings.push(performance.now() - start);
    leafEvaluatedNodes = Math.max(0, Object.keys(cs.changes).length - 1);
  }

  const parentTimings = [];
  let parentEvaluatedNodes = 0;
  for (let i = 0; i < samples; i += 1) {
    const start = performance.now();
    const cs = engine.dispatch({
      type: CommandType.SetValue,
      path: `groups[${targetGroup}].rate`,
      payload: 1.05 + ((i % 10) + 1) * 0.01,
      origin: CommandOrigin.User,
    });
    parentTimings.push(performance.now() - start);
    parentEvaluatedNodes = Math.max(0, Object.keys(cs.changes).length - 1);
  }

  engine.destroy();
  return {
    totalItems: groupCount * itemsPerGroup,
    heapDelta: heapAfter - heapBefore,
    leaf: { ...summarize(leafTimings), evaluatedNodes: leafEvaluatedNodes },
    parent: { ...summarize(parentTimings), evaluatedNodes: parentEvaluatedNodes },
  };
}

function benchmarkBatchVsIndividual(commandCount, samples) {
  const schema = {};
  for (let i = 0; i < commandCount; i += 1) {
    schema[`f_${i}`] = { value: 0 };
    schema[`d_${i}`] = { rule: `f_${i} * 2` };
  }

  const engineA = new EavEngine();
  engineA.compile(schema);
  const engineB = new EavEngine();
  engineB.compile(schema);

  const individualTimings = [];
  const batchTimings = [];

  for (let s = 0; s < samples; s += 1) {
    const baseVal = (s + 1) * 10;

    const indStart = performance.now();
    for (let i = 0; i < commandCount; i += 1) {
      engineA.dispatch({
        type: CommandType.SetValue,
        path: `f_${i}`,
        payload: baseVal + i,
        origin: CommandOrigin.User,
      });
    }
    individualTimings.push(performance.now() - indStart);

    const batchStart = performance.now();
    engineB.batch((dispatch) => {
      for (let i = 0; i < commandCount; i += 1) {
        dispatch({
          type: CommandType.SetValue,
          path: `f_${i}`,
          payload: baseVal + i,
          origin: CommandOrigin.User,
        });
      }
    });
    batchTimings.push(performance.now() - batchStart);
  }

  engineA.destroy();
  engineB.destroy();

  return {
    commandCount,
    individual: summarize(individualTimings),
    batch: summarize(batchTimings),
  };
}

function benchmarkHistory(checkpointCount) {
  const schema = {};
  for (let i = 0; i < 50; i += 1) {
    schema[`in_${i}`] = { value: i };
    schema[`out_${i}`] = { rule: `in_${i} * 2` };
  }

  const engine = new EavEngine();
  engine.compile(schema);
  const history = new EngineHistory(engine, { maxDepth: checkpointCount });
  history.attach();

  maybeGc();
  const heapBefore = process.memoryUsage().heapUsed;
  const checkpointTimings = [];
  for (let i = 0; i < checkpointCount; i += 1) {
    const start = performance.now();
    engine.dispatch({
      type: CommandType.SetValue,
      path: `in_${i % 50}`,
      payload: i + 1000,
      origin: CommandOrigin.User,
    });
    checkpointTimings.push(performance.now() - start);
  }
  const heapAfter = process.memoryUsage().heapUsed;

  const undoTimings = [];
  const undoSamples = Math.min(checkpointCount, 50);
  for (let i = 0; i < undoSamples; i += 1) {
    const start = performance.now();
    history.undo();
    undoTimings.push(performance.now() - start);
  }

  history.detach();
  engine.destroy();

  return {
    checkpointCount,
    heapDelta: heapAfter - heapBefore,
    checkpoint: summarize(checkpointTimings),
    undo: summarize(undoTimings),
  };
}

function main() {
  const cpus = os.cpus();
  const cpuModel = cpus[0]?.model ?? 'unknown';

  const flatResults = [
    benchmarkFlatGraph(1_000, 100),
    benchmarkFlatGraph(10_000, 100),
    benchmarkFlatGraph(50_000, 100),
  ];

  const chainResults = [
    benchmarkDeepChain(100, 50),
    benchmarkDeepChain(1_000, 30),
    benchmarkDeepChain(5_000, 10),
  ];

  const collectionResults = [
    benchmarkCollections(100, 50),
    benchmarkCollections(1_000, 40),
    benchmarkCollections(10_000, 20),
  ];

  const nestedResult = benchmarkNestedCollections(20, 50, 30);

  const batchResults = [
    benchmarkBatchVsIndividual(10, 40),
    benchmarkBatchVsIndividual(100, 30),
    benchmarkBatchVsIndividual(1_000, 10),
  ];

  const historyResults = [benchmarkHistory(100), benchmarkHistory(1_000)];

  const lines = [
    '# EAV Core Benchmarks',
    '',
    'Measured results generated locally by running the reproducible benchmark suite.',
    '',
    '## Environment',
    '',
    `- Command: \`${BENCHMARK_COMMAND}\``,
    `- Node.js: \`${process.version}\``,
    `- OS: \`${os.platform()} ${os.release()} (${os.arch()})\``,
    `- CPU: \`${cpuModel}\` (${cpus.length} logical cores)`,
    '',
    '## 1. Flat Dependency Graph (Single-Field Update vs Compile)',
    '',
    '| Scale | Compile | Single Edit p50 | Single Edit p95 | Single Edit p99 | Evaluated Nodes | Heap Delta |',
    '| --- | --- | --- | --- | --- | --- | --- |',
    ...flatResults.map(
      (r) =>
        `| ${r.label} | ${fmtMs(r.compileMs)} | ${fmtMs(r.p50)} | ${fmtMs(r.p95)} | ${fmtMs(r.p99)} | ${r.evaluatedNodes} | ${fmtMb(r.heapDelta)} |`,
    ),
    '',
    '## 2. Deep Dependency Chain',
    '',
    '| Depth | Compile | Cascade p50 | Cascade p95 | Cascade p99 | Evaluated Nodes | Heap Delta |',
    '| --- | --- | --- | --- | --- | --- | --- |',
    ...chainResults.map(
      (r) =>
        `| ${r.label} | ${fmtMs(r.compileMs)} | ${fmtMs(r.p50)} | ${fmtMs(r.p95)} | ${fmtMs(r.p99)} | ${r.evaluatedNodes} | ${fmtMb(r.heapDelta)} |`,
    ),
    '',
    '## 3. Collections (`SUM(items[*].lineTotal)`)',
    '',
    '| Rows | Operation | p50 | p95 | p99 | Evaluated Nodes | Collection Heap Delta |',
    '| --- | --- | --- | --- | --- | --- | --- |',
    ...collectionResults.flatMap((r) => [
      `| ${r.rowCount.toLocaleString()} | Single row edit | ${fmtMs(r.edit.p50)} | ${fmtMs(r.edit.p95)} | ${fmtMs(r.edit.p99)} | ${r.edit.evaluatedNodes} | ${fmtMb(r.heapDelta)} |`,
      `| ${r.rowCount.toLocaleString()} | \`appendItem\` | ${fmtMs(r.append.p50)} | ${fmtMs(r.append.p95)} | ${fmtMs(r.append.p99)} | 2 | - |`,
      `| ${r.rowCount.toLocaleString()} | \`removeItemByKey\` | ${fmtMs(r.removeByKey.p50)} | ${fmtMs(r.removeByKey.p95)} | ${fmtMs(r.removeByKey.p99)} | 1 | - |`,
    ]),
    '',
    '## 4. Nested Collections with Aggregates and `$parent` Scope (20 Groups x 50 Items = 1,000 Rows)',
    '',
    '| Operation | p50 | p95 | p99 | Evaluated Nodes | Heap Delta |',
    '| --- | --- | --- | --- | --- | --- |',
    `| Leaf row edit | ${fmtMs(nestedResult.leaf.p50)} | ${fmtMs(nestedResult.leaf.p95)} | ${fmtMs(nestedResult.leaf.p99)} | ${nestedResult.leaf.evaluatedNodes} | ${fmtMb(nestedResult.heapDelta)} |`,
    `| Parent rate edit (50 child rows + aggregate) | ${fmtMs(nestedResult.parent.p50)} | ${fmtMs(nestedResult.parent.p95)} | ${fmtMs(nestedResult.parent.p99)} | ${nestedResult.parent.evaluatedNodes} | - |`,
    '',
    '## 5. Batch Updates vs Individual Dispatches',
    '',
    '| Commands | Individual p50 | Individual p95 | Individual p99 | Batch p50 | Batch p95 | Batch p99 |',
    '| --- | --- | --- | --- | --- | --- | --- |',
    ...batchResults.map(
      (r) =>
        `| ${r.commandCount.toLocaleString()} | ${fmtMs(r.individual.p50)} | ${fmtMs(r.individual.p95)} | ${fmtMs(r.individual.p99)} | ${fmtMs(r.batch.p50)} | ${fmtMs(r.batch.p95)} | ${fmtMs(r.batch.p99)} |`,
    ),
    '',
    '## 6. `EngineHistory` Checkpoints (100-Field Engine)',
    '',
    '| Checkpoints | Record p50 | Record p95 | Record p99 | Undo p50 | Undo p95 | Undo p99 | Heap Delta |',
    '| --- | --- | --- | --- | --- | --- | --- | --- |',
    ...historyResults.map(
      (r) =>
        `| ${r.checkpointCount.toLocaleString()} | ${fmtMs(r.checkpoint.p50)} | ${fmtMs(r.checkpoint.p95)} | ${fmtMs(r.checkpoint.p99)} | ${fmtMs(r.undo.p50)} | ${fmtMs(r.undo.p95)} | ${fmtMs(r.undo.p99)} | ${fmtMb(r.heapDelta)} |`,
    ),
    '',
  ];

  console.log(lines.join('\n'));
}

main();

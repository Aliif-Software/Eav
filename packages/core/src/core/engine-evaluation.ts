import { EvalPhase } from '../constants';
import { type DependencyGraph, extractDependencies } from '../graph/dependency-graph';
import type { ASTNode } from '../parser/ast';
import type { Evaluator } from '../parser/evaluator';
import type { PrecisionPolicy } from '../precision';
import { collectCollectionWildcardKeys } from './collection-runtime';
import {
  type EavField,
  type EavSchema,
  type EngineValue,
  type EvalError,
  type EvalResult,
  type IBlackboard,
  PrecisionMode,
  type ValueNode,
} from './model';
import { canonicalizeItemDependencies } from './schema-validator';
import {
  type TransactionCoordinator,
  type TransactionFrameManager,
  nodeEquals,
} from './transaction';
import {
  type CompiledField,
  type VisibilityEvaluatorResolver,
  type VisibilityStateStore,
  buildScopedEvaluationContextForPath,
  evaluateFieldVisibility,
} from './visibility-runtime';

export interface ActiveTransactionTrace {
  readonly startMs: number;
  readonly triggeredPaths: Set<string>;
  readonly executionPlan: string[];
  readonly evaluatedPaths: string[];
  skippedNoOpCount: number;
  readonly visibilityErrors: EvalError[];
}

export interface EnginePrecisionState {
  readonly policy: PrecisionPolicy;
  ownerPath: string | undefined;
  readonly getPrecision: (path: string) => PrecisionMode | undefined;
}

export interface EngineEvaluationRuntime {
  readonly getSchema: () => EavSchema;
  readonly getCompiledFields: () => Map<string, CompiledField>;
  readonly getDependencyGraph: () => DependencyGraph;
  readonly blackboard: IBlackboard;
  readonly visibilityStore: VisibilityStateStore;
  readonly frameManager: TransactionFrameManager;
  readonly transactionCoordinator: TransactionCoordinator;
  readonly getWildcardConcretePaths: () => Map<string, Set<string>>;
  readonly evaluator: Evaluator;
  readonly getDecimalEvaluator: () => Evaluator | null;
  readonly precisionContext: EnginePrecisionState;
  readonly defaultPrecision: PrecisionMode | undefined;
  readonly getActiveTrace: () => ActiveTransactionTrace | null;
  readonly maxHiddenResetPasses: number;
  readonly getRowKey: (collectionPath: string, index: number) => string | undefined;
  readonly stagePendingValue: (path: string, node: ValueNode) => void;
}

export function resolveFieldPrecision(
  field: EavField | undefined,
  defaultPrecision: PrecisionMode | undefined,
): PrecisionMode | undefined {
  return field?.precision ?? defaultPrecision;
}

export function invalidateTxVisibilityCacheFor(
  rt: EngineEvaluationRuntime,
  changedPath: string,
): void {
  rt.visibilityStore.invalidateTxFor(
    changedPath,
    rt.getDependencyGraph().getDependents(changedPath),
  );
}

export function readRawNode(rt: EngineEvaluationRuntime, path: string): ValueNode | undefined {
  if (rt.frameManager.isPendingDeleted(path)) return undefined;
  return rt.frameManager.readPendingNode(path) ?? rt.blackboard.get(path);
}

function resolveEvaluatorForDependencies(
  rt: EngineEvaluationRuntime,
  path: string,
  field: EavField | undefined,
  rawDeps: readonly string[],
): Evaluator {
  const decimalEvaluator = rt.getDecimalEvaluator();
  if (!decimalEvaluator) return rt.evaluator;
  if (resolveFieldPrecision(field, rt.defaultPrecision) === PrecisionMode.Decimal) {
    return decimalEvaluator;
  }
  const compiledFields = rt.getCompiledFields();
  const deps = canonicalizeItemDependencies(path, [...rawDeps], rt.getSchema());
  const usesDecimal = deps.some(
    (dep) =>
      resolveFieldPrecision(compiledFields.get(dep)?.field, rt.defaultPrecision) ===
      PrecisionMode.Decimal,
  );
  return usesDecimal ? decimalEvaluator : rt.evaluator;
}

export function createVisibilityEvaluatorResolver(
  rt: EngineEvaluationRuntime,
): VisibilityEvaluatorResolver {
  return (compiled) => {
    if (!rt.getDecimalEvaluator()) return rt.evaluator;
    if (resolveFieldPrecision(compiled.field, rt.defaultPrecision) === PrecisionMode.Decimal) {
      return rt.getDecimalEvaluator() ?? rt.evaluator;
    }
    if (!compiled.visibilityAST?.ok) return rt.evaluator;
    const rawDeps =
      compiled.rawVisibilityDependencies ?? extractDependencies(compiled.visibilityAST.node);
    return resolveEvaluatorForDependencies(rt, compiled.path, compiled.field, rawDeps);
  };
}

export function evaluateFieldVisibilityLive(
  rt: EngineEvaluationRuntime,
  path: string,
  resolveVisibilityEvaluator: VisibilityEvaluatorResolver,
): boolean {
  const cached = rt.visibilityStore.getTxCached(path);
  if (cached !== undefined) return cached;

  const field = rt.getSchema()[path];
  const compiled = rt.getCompiledFields().get(path);
  if (!field?.visibility?.rule || !compiled?.visibilityAST?.ok) {
    return !field?.visibility?.rule;
  }

  const context = buildScopedEvaluationContext(
    rt,
    path,
    compiled.rawVisibilityDependencies ?? [],
    resolveVisibilityEvaluator,
    false,
  );
  const activeTrace = rt.getActiveTrace();
  const onVisibilityError =
    activeTrace !== null
      ? (err: EvalError): void => {
          activeTrace.visibilityErrors.push(enrichEvalError(rt, path, err, EvalPhase.Visibility));
        }
      : undefined;
  const visible = evaluateFieldVisibility(
    field,
    compiled,
    rt.evaluator,
    context,
    resolveVisibilityEvaluator,
    onVisibilityError,
  );
  rt.visibilityStore.setTxCached(path, visible);
  return visible;
}

export function readNodeForEvaluation(
  rt: EngineEvaluationRuntime,
  path: string,
  useEffectiveValues: boolean,
  resolveVisibilityEvaluator: VisibilityEvaluatorResolver,
): ValueNode | undefined {
  const raw = readRawNode(rt, path);
  if (raw === undefined) return undefined;
  if (!useEffectiveValues || !rt.visibilityStore.isOmitPath(path)) {
    return raw;
  }
  const visible = rt.transactionCoordinator.isActive()
    ? evaluateFieldVisibilityLive(rt, path, resolveVisibilityEvaluator)
    : (rt.visibilityStore.getCommitted(path) ??
      evaluateFieldVisibilityLive(rt, path, resolveVisibilityEvaluator));
  return visible ? raw : { kind: 'value', value: null };
}

export function buildScopedEvaluationContext(
  rt: EngineEvaluationRuntime,
  path: string,
  rawDeps: readonly string[],
  resolveVisibilityEvaluator: VisibilityEvaluatorResolver,
  useEffectiveValues: boolean = true,
): Record<string, ValueNode> {
  return buildScopedEvaluationContextForPath({
    path,
    rawDeps,
    schema: rt.getSchema(),
    wildcardConcretePaths: rt.getWildcardConcretePaths(),
    readNode: (concretePath) =>
      readNodeForEvaluation(rt, concretePath, useEffectiveValues, resolveVisibilityEvaluator),
  });
}

function resolveRowKeyForPath(rt: EngineEvaluationRuntime, path: string): string | undefined {
  if (!path.includes('[')) return undefined;
  const match = path.match(/^(.+)\[(\d+)\]\./);
  if (!match?.[1] || !match[2]) return undefined;
  return rt.getRowKey(match[1], Number(match[2]));
}

export function enrichEvalError(
  rt: EngineEvaluationRuntime,
  path: string,
  rawError: EvalError,
  phase: EvalPhase,
): EvalError {
  const rowKey = resolveRowKeyForPath(rt, path);
  const chain: string[] = rawError.dependencyChain ? [...rawError.dependencyChain] : [];
  if (
    chain.length === 0 &&
    rawError.dependencyPath !== undefined &&
    rawError.dependencyPath !== path
  ) {
    chain.push(rawError.dependencyPath);
  }
  if (chain[chain.length - 1] !== path) {
    chain.push(path);
  }
  return {
    code: rawError.code,
    message: rawError.message,
    path,
    phase,
    dependencyChain: chain,
    ...(rawError.dependencyPath !== undefined ? { dependencyPath: rawError.dependencyPath } : {}),
    ...(rowKey !== undefined ? { rowKey } : {}),
  };
}

export function recomputeField(
  rt: EngineEvaluationRuntime,
  path: string,
  resolveVisibilityEvaluator: VisibilityEvaluatorResolver,
): void {
  const compiled = rt.getCompiledFields().get(path);
  if (!compiled?.ruleAST?.ok) return;

  const activeTrace = rt.getActiveTrace();
  if (activeTrace !== null) {
    activeTrace.evaluatedPaths.push(path);
  }

  const context = buildScopedEvaluationContext(
    rt,
    path,
    compiled.rawRuleDependencies ?? [],
    resolveVisibilityEvaluator,
    true,
  );
  const previousOwner = rt.precisionContext.ownerPath;
  rt.precisionContext.ownerPath = path;
  let result: EvalResult<EngineValue>;
  try {
    const decimalEvaluator =
      resolveFieldPrecision(compiled.field, rt.defaultPrecision) === PrecisionMode.Decimal
        ? rt.getDecimalEvaluator()
        : null;
    result = (decimalEvaluator ?? rt.evaluator).evaluate(compiled.ruleAST.node, context);
  } finally {
    rt.precisionContext.ownerPath = previousOwner;
  }

  const node: ValueNode = result.ok
    ? { kind: 'value', value: result.value }
    : { kind: 'error', error: enrichEvalError(rt, path, result.error, EvalPhase.Evaluate) };

  const current = readRawNode(rt, path);
  if (nodeEquals(current, node)) {
    if (activeTrace !== null) {
      activeTrace.skippedNoOpCount += 1;
    }
    return;
  }

  if (rt.transactionCoordinator.isActive()) {
    rt.stagePendingValue(path, node);
    rt.transactionCoordinator.stageNode(path, node);
  } else {
    rt.blackboard.set(path, node);
    invalidateTxVisibilityCacheFor(rt, path);
  }
}

function runRecomputePlan(
  rt: EngineEvaluationRuntime,
  plan: readonly string[],
  resolveVisibilityEvaluator: VisibilityEvaluatorResolver,
  excludePath?: string,
): void {
  const activeTrace = rt.getActiveTrace();
  const compiledFields = rt.getCompiledFields();
  if (activeTrace !== null) {
    for (const path of plan) {
      if (path !== excludePath && compiledFields.get(path)?.ruleAST?.ok) {
        activeTrace.executionPlan.push(path);
      }
    }
  }
  for (const path of plan) {
    if (compiledFields.get(path)?.visibilityAST?.ok) {
      rt.frameManager.markAffectedVisibility(path);
    }
    if (path !== excludePath) {
      recomputeField(rt, path, resolveVisibilityEvaluator);
    }
  }
}

export function recomputeDependents(
  rt: EngineEvaluationRuntime,
  changedPath: string,
  resolveVisibilityEvaluator: VisibilityEvaluatorResolver,
): void {
  const plan = rt.getDependencyGraph().getExecutionPlan([changedPath]);
  runRecomputePlan(rt, plan, resolveVisibilityEvaluator, changedPath);
}

export function recomputeCollectionDependents(
  rt: EngineEvaluationRuntime,
  collectionPath: string,
  resolveVisibilityEvaluator: VisibilityEvaluatorResolver,
  touchedPaths?: readonly string[],
): void {
  const dependencyGraph = rt.getDependencyGraph();
  const affected = new Set<string>();
  if (touchedPaths) {
    for (const path of touchedPaths) {
      for (const dependent of dependencyGraph.getDependents(path)) {
        affected.add(dependent);
      }
    }
  }

  const normalizedRoot = collectionPath.replace(/\[\d+\]/g, '[*]');
  const wildcardKeys = collectCollectionWildcardKeys(
    rt.getSchema(),
    collectionPath,
    normalizedRoot,
  );
  for (const wildcardKey of wildcardKeys) {
    for (const dependent of dependencyGraph.getDependents(wildcardKey)) {
      affected.add(dependent);
    }
  }

  if (affected.size === 0) return;
  const plan = dependencyGraph.getExecutionPlan(Array.from(affected));
  runRecomputePlan(rt, plan, resolveVisibilityEvaluator);
}

export function applyCompileHiddenResets(
  rt: EngineEvaluationRuntime,
  resolveVisibilityEvaluator: VisibilityEvaluatorResolver,
): void {
  if (!rt.visibilityStore.hasResetPaths()) return;
  rt.visibilityStore.withTemporaryTxCache(() => {
    for (let pass = 0; pass < rt.maxHiddenResetPasses; pass++) {
      let changed = false;
      for (const path of rt.visibilityStore.getResetPaths()) {
        if (evaluateFieldVisibilityLive(rt, path, resolveVisibilityEvaluator)) continue;
        const node = rt.blackboard.get(path);
        if (node?.kind === 'value' && node.value !== null) {
          rt.blackboard.set(path, { kind: 'value', value: null });
          invalidateTxVisibilityCacheFor(rt, path);
          recomputeDependents(rt, path, resolveVisibilityEvaluator);
          changed = true;
        }
      }
      if (!changed) break;
    }
  });
}

export function applyHiddenResets(
  rt: EngineEvaluationRuntime,
  resolveVisibilityEvaluator: VisibilityEvaluatorResolver,
): void {
  if (!rt.visibilityStore.hasResetPaths()) return;
  const frame = rt.frameManager.currentFrame();
  for (let pass = 0; pass < rt.maxHiddenResetPasses; pass++) {
    let changed = false;
    const candidates = rt.visibilityStore.collectResetCandidates(
      frame?.affectedVisibilityPaths,
      rt.frameManager.pendingValuePaths(),
    );
    for (const path of candidates) {
      if (rt.frameManager.isPendingDeleted(path)) continue;
      if (evaluateFieldVisibilityLive(rt, path, resolveVisibilityEvaluator)) continue;
      const current = rt.frameManager.readPendingNode(path) ?? rt.blackboard.get(path);
      if (!current || current.kind !== 'value' || current.value === null) continue;
      const nullNode: ValueNode = { kind: 'value', value: null };
      rt.stagePendingValue(path, nullNode);
      rt.transactionCoordinator.stageNode(path, nullNode);
      recomputeDependents(rt, path, resolveVisibilityEvaluator);
      changed = true;
    }
    if (!changed) break;
  }
}

export function evaluateFieldExpression(
  rt: EngineEvaluationRuntime,
  path: string,
  ast: ASTNode,
  rawDependencies: readonly string[],
  resolveVisibilityEvaluator: VisibilityEvaluatorResolver,
  valueOverride?: EngineValue,
): EvalResult<EngineValue> {
  const deps = rawDependencies.includes(path) ? [...rawDependencies] : [...rawDependencies, path];
  const context = buildScopedEvaluationContext(rt, path, deps, resolveVisibilityEvaluator, true);
  if (valueOverride !== undefined) {
    const valueNode: ValueNode = { kind: 'value', value: valueOverride };
    context[path] = valueNode;
    context['value'] = valueNode;
    const itemMatch = path.match(/^(.*\[\d+\])\.(.+)$/);
    if (itemMatch?.[2] && !(itemMatch[2] in rt.getSchema())) {
      context[itemMatch[2]] = valueNode;
    }
  } else {
    const existing = context[path];
    if (existing?.kind === 'value') {
      context['value'] = existing;
    }
  }
  const compiledField = rt.getCompiledFields().get(path)?.field;
  const selectedEvaluator = resolveEvaluatorForDependencies(
    rt,
    path,
    compiledField,
    rawDependencies,
  );
  return selectedEvaluator.evaluate(ast, context);
}

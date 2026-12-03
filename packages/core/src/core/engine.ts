import { CommandType, EngineLimit, ErrorCode, EvalPhase, TimeZone } from '../constants';
import {
  DependencyGraph,
  extractDependencies,
  wildcardPatternToRegex,
} from '../graph/dependency-graph';
import { Evaluator } from '../parser/evaluator';
import { Parser } from '../parser/parser';
import { PrecisionPolicy, ScaledBigIntDecimalAdapter } from '../precision';
import {
  type AuthoringSchema,
  type SchemaTransformOptions,
  SchemaTransform,
  isAuthoringSchema,
} from '../schema';
import { InMemoryBlackboard } from './blackboard';
import {
  executeAppendCollectionItem,
  executeRemoveCollectionItem,
  listCollectionIndices,
} from './collection-runtime';
import { exportEngineState, importEngineState } from './engine-state-io';
import { EavProtocolError } from './errors';
import {
  IEavEngine,
  IExecutionEngine,
  EavSchema,
  EavField,
  ActionCommand,
  ChangeSet,
  CollectionRowEntry,
  CompileOptions,
  EavPlugin,
  ReadonlyEngineView,
  ValueNode,
  EvalResult,
  EvalRuntimeContext,
  EvalError,
  EvaluationTraceEvent,
  PatchMetadataCommand,
  EngineValue,
  AppendItemCommand,
  RemoveItemCommand,
  FunctionArity,
  FunctionCallback,
  FunctionRegistrationOptions,
  FieldExplanation,
  ExportedEngineState,
  HiddenValueBehavior,
  IBlackboard,
  PrecisionMode,
} from './model';
import { FunctionRegistry, IFunctionRegistry } from './registry';
import { createEvalRuntimeContext } from './runtime-clock';
import {
  canonicalizeItemDependencies,
  canonicalizeSingleDependency,
  cloneCompiledField as cloneCompiledFieldHelper,
  cloneField as cloneFieldHelper,
  cloneSchema as cloneSchemaHelper,
  cloneValueNode as cloneValueNodeHelper,
  createReadOnlyBlackboardView,
  resolveDependencyInSchema as resolveDependencyHelper,
  validatePatchMetadataCommand,
  validateSchemaDefinition,
} from './schema-validator';
import { buildFieldExplanation } from './state-io';
import { TransactionCoordinator, cloneValue, nodeEquals, valuesEqual } from './transaction';
import {
  type CompiledField,
  bindRowIndexAliases,
  buildEvaluationContextForPath,
  evaluateFieldVisibility,
  type VisibilityEvaluatorResolver,
} from './visibility-runtime';

export type { CompiledField };

export interface EngineOptions {
  readonly maxReentrantQueueDepth?: number;
  readonly maxDerivationPasses?: number;
  readonly maxHiddenResetPasses?: number;
  readonly clock?: () => number;
  readonly timeZone?: string;
  readonly idGenerator?: () => string;
  readonly onTrace?: (event: EvaluationTraceEvent) => void;
}

interface ActiveTransactionTrace {
  readonly startMs: number;
  readonly triggeredPaths: Set<string>;
  readonly executionPlan: string[];
  readonly evaluatedPaths: string[];
  skippedNoOpCount: number;
  readonly visibilityErrors: EvalError[];
}

export interface EngineStateBackup {
  schema: EavSchema;
  compiledFields: Map<string, CompiledField>;
  dependencyGraph: DependencyGraph;
  collectionRows: Map<string, Map<string, number>>;
  collectionMaxIndex: Map<string, number>;
  rowKeySeq: number;
  omitVisibilityPaths: Set<string>;
  resetVisibilityPaths: Set<string>;
  wildcardConcretePaths: Map<string, Set<string>>;
}

interface RemovedFieldSnapshot {
  readonly path: string;
  readonly field: EavField;
  readonly compiled: CompiledField | undefined;
}

type StructuralUndoOp =
  | {
      readonly kind: 'append';
      readonly collectionPath: string;
      readonly concreteIndex: number;
      readonly addedPaths: readonly string[];
      readonly prevRowKeySeq: number;
      readonly prevMaxIndex: number | undefined;
    }
  | {
      readonly kind: 'remove';
      readonly collectionPath: string;
      readonly concreteIndex: number;
      readonly removedEntries: readonly RemovedFieldSnapshot[];
      readonly removedRowKey: string | undefined;
      readonly prevMaxIndex: number | undefined;
      readonly removedNestedRows: ReadonlyArray<{
        readonly path: string;
        readonly rows: Map<string, number>;
        readonly maxIndex: number | undefined;
      }>;
    }
  | {
      readonly kind: 'fullBackup';
      readonly backup: EngineStateBackup;
    };

interface TransactionFrameSavepoint {
  pendingContextUndo: Map<string, ValueNode | undefined>;
  pendingDeletedUndo: Map<string, boolean>;
  structuralUndoOps: StructuralUndoOp[];
  collectionRowBaseline: Map<string, Map<string, number | undefined>>;
  initialCollectionRowsBackup: Map<string, Map<string, number>> | null;
  affectedVisibilityPaths: Set<string>;
}

export class EavEngine implements IEavEngine, IExecutionEngine {
  protected blackboard: IBlackboard;
  protected transactionCoordinator: TransactionCoordinator;
  protected functionRegistry: IFunctionRegistry;
  protected schema: EavSchema = {};
  protected schemaVersion: string | undefined = undefined;
  protected compiled = false;
  protected listeners: Set<(cs: ChangeSet) => void> = new Set();
  private compileListeners: Set<() => void> = new Set();
  protected plugins: EavPlugin[] = [];
  private readonlyView: ReadonlyEngineView | null = null;

  protected parser: Parser;
  protected evaluator: Evaluator;
  protected dependencyGraph: DependencyGraph;
  protected compiledFields: Map<string, CompiledField> = new Map();
  protected decimalEvaluator: Evaluator | null = null;

  protected pendingContext: Record<string, ValueNode> = {};
  protected pendingDeletedPaths = new Set<string>();
  protected omitVisibilityPaths = new Set<string>();
  protected resetVisibilityPaths = new Set<string>();
  protected wildcardConcretePaths = new Map<string, Set<string>>();
  private visibilityCache = new Map<string, boolean>();
  private txVisibilityCache: Map<string, boolean> | null = null;
  private readonly frameSavepoints: TransactionFrameSavepoint[] = [];
  private emitting = false;
  private collectionRows = new Map<string, Map<string, number>>();
  private collectionMaxIndex = new Map<string, number>();
  private readonly collectionRowsCache = new Map<string, readonly CollectionRowEntry[]>();
  private rowKeySeq = 0;
  private readonly queuedCommands: ActionCommand[] = [];
  private drainingQueue = false;
  private queuedDispatchCount = 0;
  private readonly maxQueuedDispatchDepth: number;
  private readonly maxDerivationPasses: number;
  private readonly maxHiddenResetPasses: number;
  private readonly clockFn: () => number;
  private readonly idGeneratorFn: (() => string) | undefined;
  private readonly onTraceFn: ((event: EvaluationTraceEvent) => void) | undefined;
  private activeTrace: ActiveTransactionTrace | null = null;
  protected readonly evalRuntime: EvalRuntimeContext;
  protected readonly precisionContext = {
    policy: new PrecisionPolicy(true),
    ownerPath: undefined as string | undefined,
    getPrecision: (path: string) => {
      const owner = this.precisionContext.ownerPath;
      const itemMatch = owner?.match(/^(.*\[\d+\])\./);
      if (itemMatch) {
        const local = this.compiledFields.get(`${itemMatch[1]}.${path}`);
        if (local) return local.field.precision;
      }
      const direct = this.compiledFields.get(path);
      if (direct) return direct.field.precision;
      return undefined;
    },
  };

  constructor(blackboard?: IBlackboard, registry?: IFunctionRegistry, options: EngineOptions = {}) {
    const depth = options.maxReentrantQueueDepth ?? EngineLimit.MaxReentrantQueueDepth;
    if (!Number.isInteger(depth) || depth < 1) {
      throw new RangeError('maxReentrantQueueDepth must be a positive integer');
    }
    this.maxQueuedDispatchDepth = depth;
    const derivationPasses = options.maxDerivationPasses ?? EngineLimit.MaxDerivationPasses;
    const hiddenResetPasses = options.maxHiddenResetPasses ?? EngineLimit.MaxHiddenResetPasses;
    for (const [name, value] of [
      ['maxDerivationPasses', derivationPasses],
      ['maxHiddenResetPasses', hiddenResetPasses],
    ] as const) {
      if (!Number.isInteger(value) || value < 1) {
        throw new RangeError(`${name} must be a positive integer`);
      }
    }
    this.maxDerivationPasses = derivationPasses;
    this.maxHiddenResetPasses = hiddenResetPasses;
    this.clockFn = options.clock ?? (() => Date.now());
    this.idGeneratorFn = options.idGenerator;
    this.onTraceFn = options.onTrace;
    this.evalRuntime = createEvalRuntimeContext({
      clock: this.clockFn,
      timeZone: options.timeZone ?? TimeZone.Utc,
    });
    this.blackboard = blackboard || new InMemoryBlackboard();
    this.functionRegistry = registry || FunctionRegistry.createWithBuiltins();
    this.transactionCoordinator = new TransactionCoordinator(
      this.blackboard,
      () => this.generateTransactionId(),
      this.clockFn,
    );
    this.parser = new Parser();
    this.evaluator = new Evaluator(
      this.functionRegistry,
      undefined,
      this.precisionContext,
      this.evalRuntime,
    );
    this.dependencyGraph = new DependencyGraph();
    this.transactionCoordinator.setSchemaProvider(() => this.schema);
  }

  registerFunction(
    name: string,
    arity: FunctionArity,
    evaluate: FunctionCallback,
    options?: FunctionRegistrationOptions,
  ): void {
    this.functionRegistry.registerFunction(name, arity, evaluate, options);
  }

  compile(
    schemaInput: EavSchema | AuthoringSchema,
    options?: CompileOptions & SchemaTransformOptions,
  ): void {
    this.assertNotEmitting('compile');
    if (this.isInTransaction()) {
      throw new EavProtocolError(
        ErrorCode.RecompileInsideBatch,
        'Cannot call compile() while inside an active batch.',
      );
    }
    if (!this.functionRegistry.isFrozen()) {
      this.functionRegistry.freeze();
    }
    this.clearState();

    let schema: EavSchema;
    if (isAuthoringSchema(schemaInput)) {
      const tx = new SchemaTransform(options);
      const res = tx.transform(schemaInput);
      schema = res.coreSchema;
      this.schemaVersion = options?.schemaVersion ?? res.schemaVersion;
    } else {
      schema = schemaInput;
      this.schemaVersion = options?.schemaVersion;
    }

    this.validateSchema(schema);
    this.schema = this.cloneSchema(schema);

    for (const [path, field] of Object.entries(this.schema)) {
      this.compileField(path, field);
    }

    for (const [wildcardPath, concretePaths] of this.wildcardConcretePaths) {
      this.dependencyGraph.replaceWildcardEdges(wildcardPath, Array.from(concretePaths));
    }

    const cycles = this.dependencyGraph.detectCycles();
    if (cycles.length > 0) {
      throw new EavProtocolError(
        ErrorCode.CompileCycleDetected,
        `COMPILE_CYCLE_DETECTED: Cycles detected: ${cycles.map((c) => c.join(' -> ')).join(', ')}`,
      );
    }

    this.initializePrecision();
    this.initializeComputedValues();
    this.compiled = true;
    this.reconcileAllCollectionRowKeys();
    this.applyCompileHiddenResets();
    this.initializeVisibilityCache();

    for (const plugin of this.plugins) {
      if (this.readonlyView && plugin.onCompile) {
        plugin.onCompile(this.getSchema(), this.readonlyView);
      }
    }
    for (const listener of this.compileListeners) listener();
  }

  isEmitting(): boolean {
    return this.emitting;
  }

  private assertCompiled(): void {
    if (!this.compiled) {
      throw new EavProtocolError(
        ErrorCode.EngineNotCompiled,
        'Engine not compiled. Call compile() first.',
      );
    }
  }

  private assertNotEmitting(operation: string): void {
    if (this.emitting) {
      throw new EavProtocolError(
        ErrorCode.ReentrantTransaction,
        `Cannot call ${operation}() while commit listeners are emitting.`,
      );
    }
  }

  dispatch(command: ActionCommand): ChangeSet {
    this.assertCompiled();
    if (this.emitting) {
      this.queuedDispatchCount += 1;
      if (this.queuedDispatchCount > this.maxQueuedDispatchDepth) {
        throw new EavProtocolError(ErrorCode.ReentrantTransaction, ErrorCode.ReentrantTransaction);
      }
      this.queuedCommands.push(command);
      return this.emptyChangeSet();
    }
    return this.execute([command]);
  }

  batch(fn: (dispatch: (cmd: ActionCommand) => void) => void): ChangeSet {
    this.assertNotEmitting('batch');
    this.assertCompiled();
    return this.runTransaction(() => {
      fn((cmd: ActionCommand) => this.applyWithDerivations(cmd));
    });
  }

  execute(commands: ActionCommand[]): ChangeSet {
    this.assertNotEmitting('execute');
    this.assertCompiled();
    return this.runTransaction(() => {
      for (const command of commands) {
        this.applyWithDerivations(command);
      }
    });
  }

  preview(commands: ActionCommand[]): ChangeSet {
    this.assertNotEmitting('preview');
    this.assertCompiled();
    if (this.transactionCoordinator.isActive()) {
      throw new EavProtocolError(
        ErrorCode.TransactionAlreadyActive,
        'Cannot call preview() while inside an active transaction.',
      );
    }

    const frame: TransactionFrameSavepoint = {
      pendingContextUndo: new Map(),
      pendingDeletedUndo: new Map(),
      structuralUndoOps: [],
      collectionRowBaseline: new Map(),
      initialCollectionRowsBackup: null,
      affectedVisibilityPaths: new Set(),
    };
    const savedRowKeySeq = this.rowKeySeq;
    this.frameSavepoints.push(frame);
    this.transactionCoordinator.beginPreview();
    this.pendingContext = {};
    this.pendingDeletedPaths.clear();
    this.txVisibilityCache = new Map();

    try {
      for (const command of commands) {
        this.applyWithDerivations(command);
      }
      this.applyHiddenResets();
      const changeSet = this.transactionCoordinator.buildPreviewChangeSet();
      changeSet.visibilityChanges = this.computeVisibilityChanges(
        frame.affectedVisibilityPaths,
        this.transactionCoordinator.getDeletedPaths(),
        false,
      );
      return changeSet;
    } finally {
      if (this.transactionCoordinator.isActive()) {
        this.transactionCoordinator.rollback();
      }
      this.frameSavepoints.pop();
      this.rollbackFrameSavepoint(frame, true);
      this.rowKeySeq = savedRowKeySeq;
    }
  }

  private runTransaction(work: () => void): ChangeSet {
    const isOutermost = !this.transactionCoordinator.isActive();
    const frame: TransactionFrameSavepoint = {
      pendingContextUndo: new Map(),
      pendingDeletedUndo: new Map(),
      structuralUndoOps: [],
      collectionRowBaseline: new Map(),
      initialCollectionRowsBackup: null,
      affectedVisibilityPaths: new Set(),
    };
    this.frameSavepoints.push(frame);

    if (isOutermost) {
      this.transactionCoordinator.begin();
      this.pendingContext = {};
      this.pendingDeletedPaths.clear();
      this.txVisibilityCache = new Map();
      if (this.onTraceFn !== undefined) {
        this.activeTrace = {
          startMs: performance.now(),
          triggeredPaths: new Set(),
          executionPlan: [],
          evaluatedPaths: [],
          skippedNoOpCount: 0,
          visibilityErrors: [],
        };
      }
    } else {
      this.transactionCoordinator.beginNested();
    }

    try {
      work();
      if (isOutermost) this.applyHiddenResets();
      const changeSet = this.transactionCoordinator.commit();
      this.frameSavepoints.pop();

      if (!isOutermost) {
        const parent = this.frameSavepoints[this.frameSavepoints.length - 1];
        if (parent) {
          for (const [key, prev] of frame.pendingContextUndo) {
            if (!parent.pendingContextUndo.has(key)) {
              parent.pendingContextUndo.set(key, prev);
            }
          }
          for (const [key, wasDeleted] of frame.pendingDeletedUndo) {
            if (!parent.pendingDeletedUndo.has(key)) {
              parent.pendingDeletedUndo.set(key, wasDeleted);
            }
          }
          for (const op of frame.structuralUndoOps) {
            parent.structuralUndoOps.push(op);
          }
          for (const [collectionPath, keys] of frame.collectionRowBaseline) {
            let parentCol = parent.collectionRowBaseline.get(collectionPath);
            if (!parentCol) {
              parentCol = new Map<string, number | undefined>();
              parent.collectionRowBaseline.set(collectionPath, parentCol);
            }
            for (const [rowKey, prevIndex] of keys) {
              if (!parentCol.has(rowKey)) {
                parentCol.set(rowKey, prevIndex);
              }
            }
          }
          if (
            parent.initialCollectionRowsBackup === null &&
            frame.initialCollectionRowsBackup !== null
          ) {
            parent.initialCollectionRowsBackup = frame.initialCollectionRowsBackup;
          }
          for (const path of frame.affectedVisibilityPaths) {
            parent.affectedVisibilityPaths.add(path);
          }
        }
        return changeSet;
      }

      this.pendingContext = {};
      this.pendingDeletedPaths.clear();
      changeSet.visibilityChanges = this.computeVisibilityChanges(
        frame.affectedVisibilityPaths,
        new Set(changeSet.deletedPaths),
        true,
      );
      this.txVisibilityCache = null;
      const completedTrace = this.activeTrace;
      this.activeTrace = null;
      const collectionRowsChanged =
        this.hasCollectionRowDeltasChanged(frame.collectionRowBaseline) ||
        (frame.initialCollectionRowsBackup !== null &&
          this.hasCollectionRowsChanged(frame.initialCollectionRowsBackup));
      const hasChanges =
        Object.keys(changeSet.changes).length > 0 ||
        changeSet.deletedPaths.length > 0 ||
        Object.keys(changeSet.errors).length > 0 ||
        Object.keys(changeSet.visibilityChanges).length > 0 ||
        collectionRowsChanged;
      if (completedTrace !== null && this.onTraceFn !== undefined) {
        const traceEvent: EvaluationTraceEvent = {
          transactionId: changeSet.transactionId,
          triggeredPaths: Array.from(completedTrace.triggeredPaths),
          executionPlan: completedTrace.executionPlan,
          evaluatedPaths: completedTrace.evaluatedPaths,
          skippedNoOpCount: completedTrace.skippedNoOpCount,
          durationMs: performance.now() - completedTrace.startMs,
          ...(completedTrace.visibilityErrors.length > 0
            ? { visibilityErrors: completedTrace.visibilityErrors }
            : {}),
        };
        try {
          this.onTraceFn(traceEvent);
        } catch (traceError) {
          console.error('Evaluation trace listener error:', traceError);
        }
      }
      if (hasChanges) this.emit(changeSet);
      return changeSet;
    } catch (error) {
      if (this.transactionCoordinator.isActive()) {
        this.transactionCoordinator.rollback();
      }
      this.frameSavepoints.pop();
      this.rollbackFrameSavepoint(frame, isOutermost);
      if (isOutermost) {
        this.activeTrace = null;
      }
      throw error;
    }
  }

  private rollbackFrameSavepoint(frame: TransactionFrameSavepoint, isOutermost: boolean): void {
    for (const [key, prev] of frame.pendingContextUndo) {
      if (prev === undefined) {
        delete this.pendingContext[key];
      } else {
        this.pendingContext[key] = prev;
      }
    }
    for (const [key, wasDeleted] of frame.pendingDeletedUndo) {
      if (wasDeleted) {
        this.pendingDeletedPaths.add(key);
      } else {
        this.pendingDeletedPaths.delete(key);
      }
    }
    for (let i = frame.structuralUndoOps.length - 1; i >= 0; i--) {
      const op = frame.structuralUndoOps[i];
      if (!op) continue;
      this.applyStructuralUndoOp(op);
    }
    if (isOutermost) {
      this.pendingContext = {};
      this.pendingDeletedPaths.clear();
      this.txVisibilityCache = null;
    } else {
      this.txVisibilityCache?.clear();
    }
  }

  private applyStructuralUndoOp(op: StructuralUndoOp): void {
    if (op.kind === 'fullBackup') {
      this.restoreStateBackup(op.backup);
      return;
    }

    if (op.kind === 'append') {
      for (const path of op.addedPaths) {
        this.dependencyGraph.unregister(path);
        const wildcardPath = path.replace(/\[\d+\]/g, '[*]');
        this.dependencyGraph.removeWildcardEdge(wildcardPath, path);
        this.compiledFields.delete(path);
        delete this.schema[path];
        this.omitVisibilityPaths.delete(path);
        this.resetVisibilityPaths.delete(path);
        this.unregisterWildcardConcretePath(path);
        this.onUndoRemoveField(path);
      }
      const rows = this.collectionRows.get(op.collectionPath);
      if (rows) {
        for (const [key, existingIndex] of rows.entries()) {
          if (existingIndex === op.concreteIndex) {
            rows.delete(key);
            break;
          }
        }
        if (rows.size === 0) {
          this.collectionRows.delete(op.collectionPath);
        }
      }
      if (op.prevMaxIndex === undefined) {
        this.collectionMaxIndex.delete(op.collectionPath);
      } else {
        this.collectionMaxIndex.set(op.collectionPath, op.prevMaxIndex);
      }
      this.collectionRowsCache.delete(op.collectionPath);
      this.rowKeySeq = op.prevRowKeySeq;
      return;
    }

    // op.kind === 'remove'
    for (const entry of op.removedEntries) {
      this.schema[entry.path] = this.cloneField(entry.field);
      if (entry.compiled) {
        const cloned = this.cloneCompiledField(entry.compiled);
        this.compiledFields.set(entry.path, cloned);
        if (cloned.dependencies.length > 0) {
          this.dependencyGraph.register(entry.path, cloned.dependencies);
        }
        this.updateVisibilityIndexes(entry.path, cloned);
      }
      const wildcardPath = entry.path.replace(/\[\d+\]/g, '[*]');
      this.dependencyGraph.addWildcardEdge(wildcardPath, entry.path);
      this.registerWildcardConcretePath(entry.path);
      this.onUndoRestoreField(entry.path, entry.field);
    }

    if (op.removedRowKey !== undefined) {
      let rows = this.collectionRows.get(op.collectionPath);
      if (!rows) {
        rows = new Map<string, number>();
        this.collectionRows.set(op.collectionPath, rows);
      }
      rows.set(op.removedRowKey, op.concreteIndex);
    }
    if (op.prevMaxIndex === undefined) {
      this.collectionMaxIndex.delete(op.collectionPath);
    } else {
      this.collectionMaxIndex.set(op.collectionPath, op.prevMaxIndex);
    }
    this.collectionRowsCache.delete(op.collectionPath);

    for (const nested of op.removedNestedRows) {
      this.collectionRows.set(nested.path, new Map(nested.rows));
      if (nested.maxIndex !== undefined) {
        this.collectionMaxIndex.set(nested.path, nested.maxIndex);
      }
      this.collectionRowsCache.delete(nested.path);
    }
  }

  protected onUndoRemoveField(_path: string): void {}

  protected onUndoRestoreField(_path: string, _field: EavField): void {}

  protected ensureStructuralBackup(): void {
    const top = this.frameSavepoints[this.frameSavepoints.length - 1];
    if (!top) return;
    const hasFullBackup = top.structuralUndoOps.some((op) => op.kind === 'fullBackup');
    if (hasFullBackup) return;
    const snapshot = this.createStateBackup();
    top.structuralUndoOps.push({ kind: 'fullBackup', backup: snapshot });
    if (top.initialCollectionRowsBackup === null) {
      top.initialCollectionRowsBackup = snapshot.collectionRows;
    }
  }

  private pushStructuralUndoOp(op: StructuralUndoOp): void {
    const top = this.frameSavepoints[this.frameSavepoints.length - 1];
    if (!top) return;
    top.structuralUndoOps.push(op);
  }

  private recordCollectionRowBaseline(
    collectionPath: string,
    rowKey: string,
    previousIndex: number | undefined,
  ): void {
    const top = this.frameSavepoints[this.frameSavepoints.length - 1];
    if (!top) return;
    let baseline = top.collectionRowBaseline.get(collectionPath);
    if (!baseline) {
      baseline = new Map<string, number | undefined>();
      top.collectionRowBaseline.set(collectionPath, baseline);
    }
    if (!baseline.has(rowKey)) {
      baseline.set(rowKey, previousIndex);
    }
  }

  protected stagePendingValue(path: string, node: ValueNode): void {
    const frame = this.frameSavepoints[this.frameSavepoints.length - 1];
    if (frame) {
      if (!frame.pendingContextUndo.has(path)) {
        const prev = this.pendingContext[path];
        frame.pendingContextUndo.set(path, prev ? this.cloneValueNode(prev) : undefined);
      }
      if (!frame.pendingDeletedUndo.has(path)) {
        frame.pendingDeletedUndo.set(path, this.pendingDeletedPaths.has(path));
      }
    }
    this.pendingContext[path] = node;
    this.pendingDeletedPaths.delete(path);
    this.invalidateTxVisibilityCacheFor(path);
  }

  protected stagePendingDeletion(path: string): void {
    const frame = this.frameSavepoints[this.frameSavepoints.length - 1];
    if (frame) {
      if (!frame.pendingContextUndo.has(path)) {
        const prev = this.pendingContext[path];
        frame.pendingContextUndo.set(path, prev ? this.cloneValueNode(prev) : undefined);
      }
      if (!frame.pendingDeletedUndo.has(path)) {
        frame.pendingDeletedUndo.set(path, this.pendingDeletedPaths.has(path));
      }
    }
    delete this.pendingContext[path];
    this.pendingDeletedPaths.add(path);
    this.invalidateTxVisibilityCacheFor(path);
  }

  private markAffectedVisibility(path: string): void {
    const frame = this.frameSavepoints[this.frameSavepoints.length - 1];
    if (frame) {
      frame.affectedVisibilityPaths.add(path);
    }
  }

  private invalidateTxVisibilityCacheFor(changedPath: string): void {
    if (!this.txVisibilityCache || this.txVisibilityCache.size === 0) return;
    this.txVisibilityCache.delete(changedPath);
    for (const dependent of this.dependencyGraph.getDependents(changedPath)) {
      this.txVisibilityCache.delete(dependent);
    }
  }

  private applyWithDerivations(command: ActionCommand, depth: number = 0): void {
    this.assertValidCommand(command);
    this.applyCommandWithRecomputation(command);
    if (!this.readonlyView) return;
    const derivedCommands: ActionCommand[] = [];
    for (const plugin of this.plugins) {
      const derived = plugin.deriveCommands?.(command, this.readonlyView);
      for (const next of derived ?? []) derivedCommands.push(next);
    }
    if (derivedCommands.length === 0) return;
    if (depth >= this.maxDerivationPasses) {
      throw new EavProtocolError(
        ErrorCode.MaxDerivationPassesExceeded,
        ErrorCode.MaxDerivationPassesExceeded,
      );
    }
    for (const next of derivedCommands) {
      this.applyWithDerivations(next, depth + 1);
    }
  }

  subscribe(listener: (cs: ChangeSet) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  subscribeToCompiles(listener: () => void): () => void {
    this.compileListeners.add(listener);
    return () => this.compileListeners.delete(listener);
  }

  registerPlugin(plugin: EavPlugin): void {
    if (this.compiled) {
      console.warn('Registering plugin after compile() may miss initial state');
    }
    if (!this.readonlyView) {
      const checkCompiled = (): boolean => this.isCompiled();
      this.readonlyView = {
        get isCompiled() {
          return checkCompiled();
        },
        getValue: (path: string) => {
          if (this.pendingDeletedPaths.has(path)) return undefined;
          const node = this.pendingContext[path] ?? this.blackboard.get(path);
          return node ? this.cloneValueNode(node) : undefined;
        },
        isFieldVisible: (path: string) => this.isFieldVisible(path),
        explain: (path: string) => this.explain(path),
      };
    }
    this.plugins.push(plugin);
    plugin.init(this.readonlyView);
  }

  destroy(): void {
    for (const plugin of this.plugins) {
      plugin.onDestroy();
    }
    this.plugins = [];
    this.readonlyView = null;
    this.listeners.clear();
    this.compileListeners.clear();
    this.queuedCommands.length = 0;
    this.queuedDispatchCount = 0;
    this.drainingQueue = false;
    this.decimalEvaluator = null;
    this.compiled = false;
    this.schema = {};
    this.schemaVersion = undefined;
    this.clearState();
  }

  protected clearState(): void {
    for (const path of Object.keys(this.blackboard.snapshot())) {
      this.blackboard.delete(path);
    }
    this.compiledFields.clear();
    this.dependencyGraph = new DependencyGraph();
    this.pendingContext = {};
    this.pendingDeletedPaths.clear();
    this.omitVisibilityPaths.clear();
    this.resetVisibilityPaths.clear();
    this.wildcardConcretePaths.clear();
    this.visibilityCache.clear();
    this.txVisibilityCache = null;
    this.frameSavepoints.length = 0;
    this.collectionRows.clear();
    this.collectionMaxIndex.clear();
    this.collectionRowsCache.clear();
    this.rowKeySeq = 0;
  }

  private registerWildcardConcretePath(path: string): void {
    if (!path.includes('[')) return;
    const normalized = path.replace(/\[\d+\]/g, '[*]');
    if (normalized === path) return;
    let bucket = this.wildcardConcretePaths.get(normalized);
    if (!bucket) {
      bucket = new Set<string>();
      this.wildcardConcretePaths.set(normalized, bucket);
    }
    bucket.add(path);
  }

  private unregisterWildcardConcretePath(path: string): void {
    if (!path.includes('[')) return;
    const normalized = path.replace(/\[\d+\]/g, '[*]');
    if (normalized === path) return;
    const bucket = this.wildcardConcretePaths.get(normalized);
    if (!bucket) return;
    bucket.delete(path);
    if (bucket.size === 0) {
      this.wildcardConcretePaths.delete(normalized);
    }
  }

  private updateVisibilityIndexes(path: string, compiled: CompiledField | undefined): void {
    this.omitVisibilityPaths.delete(path);
    this.resetVisibilityPaths.delete(path);
    if (!compiled?.visibilityAST?.ok) return;
    const onHide = compiled.field.visibility?.onHide;
    if (onHide === HiddenValueBehavior.Omit) {
      this.omitVisibilityPaths.add(path);
    } else if (onHide === HiddenValueBehavior.Reset) {
      this.resetVisibilityPaths.add(path);
    }
  }

  protected compileField(path: string, field: EavField, initializeValue: boolean = true): void {
    const compiled: CompiledField = {
      path,
      field,
      dependencies: [],
      rawRuleDependencies: [],
      rawVisibilityDependencies: [],
    };
    const dependencies = new Set<string>();

    if (field.rule) {
      const parseResult = this.parser.parse(field.rule);
      if (!parseResult.ok) {
        throw new EavProtocolError(
          ErrorCode.CompileInvalidSyntax,
          `COMPILE_INVALID_SYNTAX: Failed to parse rule at "${path}": ${parseResult.error.message}`,
        );
      }
      compiled.ruleAST = parseResult;
      const rawRuleDeps = extractDependencies(parseResult.node);
      compiled.rawRuleDependencies = rawRuleDeps;
      for (const dep of this.canonicalizeDependencies(path, rawRuleDeps)) {
        dependencies.add(dep);
      }
    }

    if (field.visibility?.rule) {
      const visibilityParse = this.parser.parse(field.visibility.rule);
      if (!visibilityParse.ok) {
        throw new EavProtocolError(
          ErrorCode.CompileInvalidSyntax,
          `COMPILE_INVALID_SYNTAX: Failed to parse visibility at "${path}": ${visibilityParse.error.message}`,
        );
      }
      compiled.visibilityAST = visibilityParse;
      const rawVisDeps = extractDependencies(visibilityParse.node);
      compiled.rawVisibilityDependencies = rawVisDeps;
      for (const dep of this.canonicalizeDependencies(path, rawVisDeps)) {
        dependencies.add(dep);
      }
    }

    compiled.dependencies = [...dependencies];
    if (compiled.dependencies.length > 0) {
      this.dependencyGraph.register(path, compiled.dependencies);
    }

    this.compiledFields.set(path, compiled);
    this.updateVisibilityIndexes(path, compiled);
    this.registerWildcardConcretePath(path);

    if (initializeValue && field.value !== undefined) {
      const node: ValueNode = { kind: 'value', value: cloneValue(field.value) };
      if (this.transactionCoordinator.isActive()) {
        this.stagePendingValue(path, node);
        this.transactionCoordinator.stageNode(path, node);
      } else {
        this.blackboard.set(path, node);
      }
    }
  }

  protected recompileField(path: string, field: EavField): void {
    this.dependencyGraph.unregister(path);
    this.compiledFields.delete(path);
    this.updateVisibilityIndexes(path, undefined);
    this.compileField(path, field, false);
    this.txVisibilityCache?.clear();
    if (field.rule && this.compiledFields.get(path)?.ruleAST?.ok) {
      this.recomputeField(path);
    }
  }

  protected initializeComputedValues(): void {
    const previousCache = this.txVisibilityCache;
    this.txVisibilityCache = new Map();
    try {
      const paths = Array.from(this.compiledFields.values())
        .filter((f) => f.ruleAST?.ok)
        .map((f) => f.path);
      for (const path of this.dependencyGraph.getExecutionPlan(paths)) {
        if (this.compiledFields.get(path)?.ruleAST?.ok) {
          this.recomputeField(path);
        }
      }
    } finally {
      this.txVisibilityCache = previousCache;
    }
  }

  protected canonicalizeDependencies(path: string, dependencies: string[]): string[] {
    return canonicalizeItemDependencies(path, dependencies, this.schema);
  }

  protected initializePrecision(): void {
    const hasDecimal = Array.from(this.compiledFields.values()).some(
      (f) => f.field.precision === PrecisionMode.Decimal,
    );
    if (hasDecimal) {
      this.decimalEvaluator = new Evaluator(
        this.functionRegistry,
        new ScaledBigIntDecimalAdapter(),
        this.precisionContext,
        this.evalRuntime,
      );
    } else {
      this.decimalEvaluator = null;
    }
  }

  protected applyCommandWithRecomputation(command: ActionCommand): void {
    if (command.type === CommandType.SetValue) {
      if (this.isNoOpSetValue(command)) {
        if (this.activeTrace !== null) {
          this.activeTrace.triggeredPaths.add(command.path);
          this.activeTrace.skippedNoOpCount += 1;
        }
        return;
      }
      if (this.activeTrace !== null) {
        this.activeTrace.triggeredPaths.add(command.path);
      }
      this.stagePendingValue(command.path, { kind: 'value', value: cloneValue(command.payload) });
      this.transactionCoordinator.applyCommand(command);
      if (this.resetVisibilityPaths.has(command.path)) {
        this.markAffectedVisibility(command.path);
      }
      this.recomputeDependents(command.path);
      return;
    } else if (command.type === CommandType.PatchMetadata) {
      if (this.activeTrace !== null) {
        this.activeTrace.triggeredPaths.add(command.path);
      }
      this.ensureStructuralBackup();
      this.markAffectedVisibility(command.path);
      const existingField = this.schema[command.path] || {};
      const newField: EavField = { ...existingField, ...command.payload };
      this.schema[command.path] = newField;
      this.recompileField(command.path, newField);

      const cycles = this.dependencyGraph.detectCycles();
      if (cycles.length > 0) {
        throw new EavProtocolError(
          ErrorCode.CompileCycleDetected,
          `COMPILE_CYCLE_DETECTED: Cycles detected: ${cycles.map((c) => c.join(' -> ')).join(', ')}`,
        );
      }

      if (command.payload.value !== undefined) {
        this.stagePendingValue(command.path, {
          kind: 'value',
          value: cloneValue(command.payload.value),
        });
      }
    } else if (command.type === CommandType.AppendItem) {
      const addedPaths = this.handleAppendItem(command);
      if (this.activeTrace !== null) {
        this.activeTrace.triggeredPaths.add(command.path);
        for (const added of addedPaths) this.activeTrace.triggeredPaths.add(added);
      }
      this.recomputeCollectionDependents(command.path, addedPaths);
      return;
    } else if (command.type === CommandType.RemoveItem) {
      const hadRowKey = this.getCollectionRowKey(command.path, command.index) !== undefined;
      const removedPaths = this.handleRemoveItem(command);
      if (removedPaths.length > 0 || hadRowKey) {
        if (this.activeTrace !== null) {
          this.activeTrace.triggeredPaths.add(command.path);
          for (const removed of removedPaths) this.activeTrace.triggeredPaths.add(removed);
        }
        this.recomputeCollectionDependents(command.path, removedPaths);
      } else if (this.activeTrace !== null) {
        this.activeTrace.triggeredPaths.add(command.path);
        this.activeTrace.skippedNoOpCount += 1;
      }
      return;
    } else if (command.type === CommandType.Delete) {
      if (this.activeTrace !== null) {
        this.activeTrace.triggeredPaths.add(command.path);
      }
      this.transactionCoordinator.applyCommand(command);
      this.stagePendingDeletion(command.path);
      if (this.compiledFields.get(command.path)?.visibilityAST?.ok) {
        this.markAffectedVisibility(command.path);
      }
      this.recomputeDependents(command.path);
      return;
    } else if (command.type === CommandType.Reset) {
      this.transactionCoordinator.applyCommand(command);
      for (const path of this.syncPendingTransactionState()) {
        if (this.activeTrace !== null) {
          this.activeTrace.triggeredPaths.add(path);
        }
        if (this.resetVisibilityPaths.has(path)) {
          this.markAffectedVisibility(path);
        }
        this.recomputeDependents(path);
      }
      return;
    }

    this.transactionCoordinator.applyCommand(command);
    if (command.type === CommandType.PatchMetadata) {
      this.recomputeDependents(command.path);
    }
  }

  protected recomputeCollectionDependents(
    collectionPath: string,
    touchedPaths?: readonly string[],
  ): void {
    const affected = new Set<string>();
    if (touchedPaths) {
      for (const path of touchedPaths) {
        for (const dependent of this.dependencyGraph.getDependents(path)) {
          affected.add(dependent);
        }
      }
    }

    const normalizedRoot = collectionPath.replace(/\[\d+\]/g, '[*]');
    const wildcardKeys = this.collectCollectionWildcardKeys(collectionPath, normalizedRoot);
    for (const wildcardKey of wildcardKeys) {
      for (const dependent of this.dependencyGraph.getDependents(wildcardKey)) {
        affected.add(dependent);
      }
    }

    if (affected.size === 0) return;
    const plan = this.dependencyGraph.getExecutionPlan(Array.from(affected));
    if (this.activeTrace !== null) {
      for (const path of plan) {
        if (this.compiledFields.get(path)?.ruleAST?.ok) {
          this.activeTrace.executionPlan.push(path);
        }
      }
    }
    for (const path of plan) {
      const compiled = this.compiledFields.get(path);
      if (compiled?.visibilityAST?.ok) {
        this.markAffectedVisibility(path);
      }
      if (compiled?.ruleAST?.ok) {
        this.recomputeField(path);
      }
    }
  }

  private collectCollectionWildcardKeys(collectionPath: string, normalizedRoot: string): string[] {
    const keys: string[] = [`${normalizedRoot}[*]`];
    if (collectionPath !== normalizedRoot) {
      keys.push(`${collectionPath}[*]`);
    }
    const collectionField = this.schema[collectionPath];
    const itemSchema = collectionField?.collection?.itemSchema;
    if (!itemSchema) return keys;

    const visit = (prefix: string, fields: Record<string, EavField>): void => {
      for (const [name, field] of Object.entries(fields)) {
        const wildcardPath = `${prefix}.${name}`;
        keys.push(wildcardPath);
        if (field.collection?.itemSchema) {
          keys.push(`${wildcardPath}[*]`);
          visit(`${wildcardPath}[*]`, field.collection.itemSchema);
        }
      }
    };

    visit(`${normalizedRoot}[*]`, itemSchema);
    if (collectionPath !== normalizedRoot) {
      visit(`${collectionPath}[*]`, itemSchema);
    }
    return keys;
  }

  private readRawNode(path: string): ValueNode | undefined {
    if (this.pendingDeletedPaths.has(path)) return undefined;
    return this.pendingContext[path] ?? this.blackboard.get(path);
  }

  private evaluateFieldVisibilityLive(path: string): boolean {
    const cached = this.txVisibilityCache?.get(path);
    if (cached !== undefined) return cached;

    const field = this.schema[path];
    const compiled = this.compiledFields.get(path);
    if (!field?.visibility?.rule || !compiled?.visibilityAST?.ok) {
      return !field?.visibility?.rule;
    }

    const context = this.buildScopedEvaluationContext(
      path,
      compiled.rawVisibilityDependencies ?? [],
      false,
    );
    const onVisibilityError =
      this.activeTrace !== null
        ? (err: EvalError): void => {
            this.activeTrace?.visibilityErrors.push(
              this.enrichEvalError(path, err, EvalPhase.Visibility),
            );
          }
        : undefined;
    const visible = evaluateFieldVisibility(
      field,
      compiled,
      this.evaluator,
      context,
      this.resolveVisibilityEvaluator,
      onVisibilityError,
    );
    this.txVisibilityCache?.set(path, visible);
    return visible;
  }

  private readNodeForEvaluation(path: string, useEffectiveValues: boolean): ValueNode | undefined {
    const raw = this.readRawNode(path);
    if (raw === undefined) return undefined;
    if (!useEffectiveValues || !this.omitVisibilityPaths.has(path)) {
      return raw;
    }
    const visible = this.transactionCoordinator.isActive()
      ? this.evaluateFieldVisibilityLive(path)
      : (this.visibilityCache.get(path) ?? this.evaluateFieldVisibilityLive(path));
    return visible ? raw : { kind: 'value', value: null };
  }

  protected buildScopedEvaluationContext(
    path: string,
    rawDeps: readonly string[],
    useEffectiveValues: boolean = true,
  ): Record<string, ValueNode> {
    const context: Record<string, ValueNode> = {};
    const hasBrackets = path.includes('[');
    const indices = hasBrackets ? bindRowIndexAliases(path, context) : [];
    const itemPrefix = hasBrackets ? path.match(/^(.*\[\d+\])\.(.+)$/)?.[1] : undefined;

    for (const rawDep of rawDeps) {
      if (rawDep === '$index' || rawDep === '$item' || rawDep.startsWith('$item.')) {
        continue;
      }
      if (rawDep.startsWith('$parent') && rawDep.endsWith('.index')) {
        continue;
      }
      if (rawDep.includes('[*]')) {
        const normalizedWildcard = rawDep.replace(/\[\d+\]/g, '[*]');
        const concretePaths = this.wildcardConcretePaths.get(normalizedWildcard);
        if (concretePaths) {
          const matcher = normalizedWildcard === rawDep ? null : wildcardPatternToRegex(rawDep);
          for (const concretePath of concretePaths) {
            if (matcher !== null && !matcher.test(concretePath)) continue;
            const node = this.readNodeForEvaluation(concretePath, useEffectiveValues);
            if (node !== undefined) {
              context[concretePath] = node;
            }
          }
        }
        continue;
      }

      const concretePath = hasBrackets
        ? canonicalizeSingleDependency(path, rawDep, indices, itemPrefix, this.schema)
        : rawDep;
      const node = this.readNodeForEvaluation(concretePath, useEffectiveValues);
      if (node !== undefined) {
        context[rawDep] = node;
        if (concretePath !== rawDep) {
          context[concretePath] = node;
        }
        continue;
      }

      const sepIdx = rawDep.search(/[.[]/);
      if (sepIdx > 0) {
        const rootKey = rawDep.slice(0, sepIdx);
        const resolvedRoot = hasBrackets
          ? canonicalizeSingleDependency(path, rootKey, indices, itemPrefix, this.schema)
          : rootKey;
        const rootNode = this.readNodeForEvaluation(resolvedRoot, useEffectiveValues);
        if (rootNode !== undefined) {
          context[rootKey] = rootNode;
          if (resolvedRoot !== rootKey) {
            context[resolvedRoot] = rootNode;
          }
        }
      }
    }

    return context;
  }

  protected buildEvaluationContext(
    path: string,
    useEffectiveValues: boolean = true,
  ): Record<string, ValueNode> {
    const rawSnapshot = this.blackboard.snapshot();
    if (!useEffectiveValues || this.omitVisibilityPaths.size === 0) {
      return buildEvaluationContextForPath(
        path,
        rawSnapshot,
        this.pendingContext,
        this.pendingDeletedPaths,
      );
    }

    const omitted = new Set<string>();
    for (const omitPath of this.omitVisibilityPaths) {
      if (this.readRawNode(omitPath) === undefined) continue;
      if (!this.evaluateFieldVisibilityLive(omitPath)) {
        omitted.add(omitPath);
      }
    }

    if (omitted.size === 0) {
      return buildEvaluationContextForPath(
        path,
        rawSnapshot,
        this.pendingContext,
        this.pendingDeletedPaths,
      );
    }

    const snapshot = this.applyOmittedMask(rawSnapshot, omitted);
    const pending = this.applyOmittedMask(this.pendingContext, omitted);
    return buildEvaluationContextForPath(path, snapshot, pending, this.pendingDeletedPaths);
  }

  private applyOmittedMask(
    source: Readonly<Record<string, ValueNode>>,
    omitted: ReadonlySet<string>,
  ): Record<string, ValueNode> {
    const masked: Record<string, ValueNode> = { ...source };
    for (const path of omitted) {
      if (path in masked) masked[path] = { kind: 'value', value: null };
    }
    return masked;
  }

  private initializeVisibilityCache(): void {
    this.visibilityCache.clear();
    const previousCache = this.txVisibilityCache;
    this.txVisibilityCache = new Map();
    try {
      for (const [path, compiled] of this.compiledFields.entries()) {
        if (!compiled.visibilityAST?.ok) continue;
        this.visibilityCache.set(path, this.evaluateFieldVisibilityLive(path));
      }
    } finally {
      this.txVisibilityCache = previousCache;
    }
  }

  private computeVisibilityChanges(
    affectedPaths: ReadonlySet<string>,
    deletedPaths: ReadonlySet<string>,
    commitToCache: boolean,
  ): Record<string, boolean> {
    const visibilityChanges: Record<string, boolean> = {};

    if (commitToCache) {
      for (const path of deletedPaths) {
        if (!(path in this.schema)) {
          this.visibilityCache.delete(path);
        }
      }
    }

    for (const path of affectedPaths) {
      if (!(path in this.schema)) continue;
      const field = this.schema[path];
      const compiled = this.compiledFields.get(path);
      const hasVisibilityRule = Boolean(field?.visibility?.rule && compiled?.visibilityAST?.ok);
      const hadCachedEntry = this.visibilityCache.has(path);
      const prevVisible = hadCachedEntry ? this.visibilityCache.get(path) : true;

      if (!hasVisibilityRule) {
        if (hadCachedEntry) {
          if (prevVisible === false) {
            visibilityChanges[path] = true;
          }
          if (commitToCache) {
            this.visibilityCache.delete(path);
          }
        }
        continue;
      }

      const nextVisible = this.evaluateFieldVisibilityLive(path);
      if (prevVisible !== nextVisible) {
        visibilityChanges[path] = nextVisible;
      }
      if (commitToCache) {
        this.visibilityCache.set(path, nextVisible);
      }
    }

    return visibilityChanges;
  }

  private collectResetVisibilityCandidates(
    frame: TransactionFrameSavepoint | undefined,
  ): Set<string> {
    const candidates = new Set<string>();
    if (!frame) {
      for (const path of this.resetVisibilityPaths) candidates.add(path);
      return candidates;
    }
    for (const path of frame.affectedVisibilityPaths) {
      if (this.resetVisibilityPaths.has(path)) {
        candidates.add(path);
      }
    }
    for (const path of Object.keys(this.pendingContext)) {
      if (this.resetVisibilityPaths.has(path)) {
        candidates.add(path);
      }
    }
    return candidates;
  }

  private applyCompileHiddenResets(): void {
    if (this.resetVisibilityPaths.size === 0) return;
    const previousCache = this.txVisibilityCache;
    this.txVisibilityCache = new Map();
    try {
      for (let pass = 0; pass < this.maxHiddenResetPasses; pass++) {
        let changed = false;
        for (const path of this.resetVisibilityPaths) {
          if (this.evaluateFieldVisibilityLive(path)) continue;
          const node = this.blackboard.get(path);
          if (node?.kind === 'value' && node.value !== null) {
            this.blackboard.set(path, { kind: 'value', value: null });
            this.invalidateTxVisibilityCacheFor(path);
            this.recomputeDependents(path);
            changed = true;
          }
        }
        if (!changed) break;
      }
    } finally {
      this.txVisibilityCache = previousCache;
    }
  }

  private applyHiddenResets(): void {
    if (this.resetVisibilityPaths.size === 0) return;
    const frame = this.frameSavepoints[this.frameSavepoints.length - 1];
    for (let pass = 0; pass < this.maxHiddenResetPasses; pass++) {
      let changed = false;
      const candidates = this.collectResetVisibilityCandidates(frame);
      for (const path of candidates) {
        if (this.pendingDeletedPaths.has(path)) continue;
        if (this.evaluateFieldVisibilityLive(path)) continue;
        const current = this.pendingContext[path] ?? this.blackboard.get(path);
        if (!current || current.kind !== 'value' || current.value === null) continue;
        const nullNode: ValueNode = { kind: 'value', value: null };
        this.stagePendingValue(path, nullNode);
        this.transactionCoordinator.stageNode(path, nullNode);
        this.recomputeDependents(path);
        changed = true;
      }
      if (!changed) break;
    }
  }

  protected recomputeDependents(changedPath: string): void {
    const plan = this.dependencyGraph.getExecutionPlan([changedPath]);
    if (this.activeTrace !== null) {
      for (const path of plan) {
        if (path !== changedPath && this.compiledFields.get(path)?.ruleAST?.ok) {
          this.activeTrace.executionPlan.push(path);
        }
      }
    }
    for (const path of plan) {
      if (this.compiledFields.get(path)?.visibilityAST?.ok) {
        this.markAffectedVisibility(path);
      }
      if (path !== changedPath) {
        this.recomputeField(path);
      }
    }
  }

  private resolveRowKeyForPath(path: string): string | undefined {
    if (!path.includes('[')) return undefined;
    const match = path.match(/^(.+)\[(\d+)\]\./);
    if (!match?.[1] || !match[2]) return undefined;
    return this.getCollectionRowKey(match[1], Number(match[2]));
  }

  private enrichEvalError(path: string, rawError: EvalError, phase: EvalPhase): EvalError {
    const rowKey = this.resolveRowKeyForPath(path);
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

  protected recomputeField(path: string): void {
    const compiled = this.compiledFields.get(path);
    if (!compiled?.ruleAST?.ok) return;

    if (this.activeTrace !== null) {
      this.activeTrace.evaluatedPaths.push(path);
    }

    const context = this.buildScopedEvaluationContext(
      path,
      compiled.rawRuleDependencies ?? [],
      true,
    );
    const previousOwner = this.precisionContext.ownerPath;
    this.precisionContext.ownerPath = path;
    let result: EvalResult<EngineValue>;
    try {
      const decimalEvaluator =
        compiled.field.precision === PrecisionMode.Decimal ? this.decimalEvaluator : null;
      result = (decimalEvaluator ?? this.evaluator).evaluate(compiled.ruleAST.node, context);
    } finally {
      this.precisionContext.ownerPath = previousOwner;
    }

    const node: ValueNode = result.ok
      ? { kind: 'value', value: result.value }
      : { kind: 'error', error: this.enrichEvalError(path, result.error, EvalPhase.Evaluate) };

    const current = this.readRawNode(path);
    if (nodeEquals(current, node)) {
      if (this.activeTrace !== null) {
        this.activeTrace.skippedNoOpCount += 1;
      }
      return;
    }

    if (this.transactionCoordinator.isActive()) {
      this.stagePendingValue(path, node);
      this.transactionCoordinator.stageNode(path, node);
    } else {
      this.blackboard.set(path, node);
      this.invalidateTxVisibilityCacheFor(path);
    }
  }

  protected createStateBackup(): EngineStateBackup {
    const compiledFieldsCopy = new Map<string, CompiledField>();
    for (const [path, compiled] of this.compiledFields.entries()) {
      compiledFieldsCopy.set(path, this.cloneCompiledField(compiled));
    }
    const collectionRowsCopy = new Map<string, Map<string, number>>();
    for (const [collectionPath, rows] of this.collectionRows.entries()) {
      collectionRowsCopy.set(collectionPath, new Map(rows));
    }
    const wildcardConcreteCopy = new Map<string, Set<string>>();
    for (const [wildcardPath, concretePaths] of this.wildcardConcretePaths.entries()) {
      wildcardConcreteCopy.set(wildcardPath, new Set(concretePaths));
    }
    return {
      schema: this.cloneSchema(this.schema),
      compiledFields: compiledFieldsCopy,
      dependencyGraph: this.dependencyGraph.clone(),
      collectionRows: collectionRowsCopy,
      collectionMaxIndex: new Map(this.collectionMaxIndex),
      rowKeySeq: this.rowKeySeq,
      omitVisibilityPaths: new Set(this.omitVisibilityPaths),
      resetVisibilityPaths: new Set(this.resetVisibilityPaths),
      wildcardConcretePaths: wildcardConcreteCopy,
    };
  }

  protected restoreStateBackup(backup: EngineStateBackup): void {
    const restoredCompiledFields = new Map<string, CompiledField>();
    for (const [path, compiled] of backup.compiledFields.entries()) {
      restoredCompiledFields.set(path, this.cloneCompiledField(compiled));
    }
    const restoredWildcards = new Map<string, Set<string>>();
    for (const [wildcardPath, concretePaths] of backup.wildcardConcretePaths.entries()) {
      restoredWildcards.set(wildcardPath, new Set(concretePaths));
    }
    this.schema = this.cloneSchema(backup.schema);
    this.compiledFields = restoredCompiledFields;
    this.dependencyGraph = backup.dependencyGraph.clone();
    this.collectionRows = new Map(
      Array.from(backup.collectionRows.entries(), ([collectionPath, rows]) => [
        collectionPath,
        new Map(rows),
      ]),
    );
    this.collectionMaxIndex = new Map(backup.collectionMaxIndex);
    this.collectionRowsCache.clear();
    this.rowKeySeq = backup.rowKeySeq;
    this.omitVisibilityPaths = new Set(backup.omitVisibilityPaths);
    this.resetVisibilityPaths = new Set(backup.resetVisibilityPaths);
    this.wildcardConcretePaths = restoredWildcards;
  }

  protected cloneCompiledField(compiled: CompiledField): CompiledField {
    return cloneCompiledFieldHelper(compiled);
  }

  protected cloneSchema(schema: EavSchema): EavSchema {
    return cloneSchemaHelper(schema);
  }

  protected cloneField(field: EavField): EavField {
    return cloneFieldHelper(field);
  }

  protected cloneValueNode(node: ValueNode): ValueNode {
    return cloneValueNodeHelper(node);
  }

  protected syncPendingTransactionState(): string[] {
    const affectedPaths = new Set<string>();
    for (const [path, node] of this.transactionCoordinator.getPendingChanges()) {
      if (!nodeEquals(this.pendingContext[path], node) || this.pendingDeletedPaths.has(path)) {
        this.stagePendingValue(path, node);
      }
      affectedPaths.add(path);
    }
    for (const path of this.transactionCoordinator.getDeletedPaths()) {
      if (!this.pendingDeletedPaths.has(path) || path in this.pendingContext) {
        this.stagePendingDeletion(path);
      }
      affectedPaths.add(path);
    }
    return Array.from(affectedPaths);
  }

  protected validateSchema(schema: EavSchema): void {
    validateSchemaDefinition(schema, this.parser, (dep, s) =>
      this.resolveDependencyInSchema(dep, s),
    );
  }

  protected resolveDependencyInSchema(dep: string, schema: EavSchema): boolean {
    return resolveDependencyHelper(dep, schema);
  }

  protected validateCommand(command: ActionCommand): EvalError | null {
    return command.type === CommandType.PatchMetadata ? this.validatePatchMetadata(command) : null;
  }

  protected validatePatchMetadata(command: PatchMetadataCommand): EvalError | null {
    return validatePatchMetadataCommand(command, this.parser);
  }

  protected assertValidCommand(command: ActionCommand): void {
    const validationError = this.validateCommand(command);
    if (validationError && command.type === CommandType.PatchMetadata) {
      throw new EavProtocolError(
        validationError.code,
        `Invalid PATCH_METADATA: ${validationError.message}`,
      );
    }
  }

  private readonly resolveVisibilityEvaluator: VisibilityEvaluatorResolver = (compiled) => {
    if (!this.decimalEvaluator) return this.evaluator;
    if (compiled.field.precision === PrecisionMode.Decimal) return this.decimalEvaluator;
    if (!compiled.visibilityAST?.ok) return this.evaluator;
    const rawDeps =
      compiled.rawVisibilityDependencies ?? extractDependencies(compiled.visibilityAST.node);
    const dependencies = this.canonicalizeDependencies(compiled.path, rawDeps);
    const usesDecimal = dependencies.some(
      (dep) => this.compiledFields.get(dep)?.field.precision === PrecisionMode.Decimal,
    );
    return usesDecimal ? this.decimalEvaluator : this.evaluator;
  };

  isFieldVisible(path: string): boolean {
    this.assertCompiled();
    const field = this.schema[path];
    const compiled = this.compiledFields.get(path);
    if (!field?.visibility?.rule || !compiled?.visibilityAST?.ok) {
      return !field?.visibility?.rule;
    }
    if (!this.transactionCoordinator.isActive()) {
      const cached = this.visibilityCache.get(path);
      if (cached !== undefined) return cached;
    }
    return this.evaluateFieldVisibilityLive(path);
  }

  evaluateVisibility(): Record<string, boolean> {
    this.assertCompiled();
    const inTransaction = this.transactionCoordinator.isActive();
    const result: Record<string, boolean> = {};
    for (const [path, field] of Object.entries(this.schema)) {
      const compiled = this.compiledFields.get(path);
      if (!field.visibility?.rule || !compiled?.visibilityAST?.ok) {
        result[path] = !field.visibility?.rule;
        continue;
      }
      if (!inTransaction) {
        const cached = this.visibilityCache.get(path);
        if (cached !== undefined) {
          result[path] = cached;
          continue;
        }
      }
      result[path] = this.evaluateFieldVisibilityLive(path);
    }
    return result;
  }

  explain(path: string): FieldExplanation {
    this.assertCompiled();
    const compiled = this.compiledFields.get(path);
    return buildFieldExplanation({
      path,
      field: this.schema[path],
      dependencies: compiled?.dependencies ?? [],
      dependents: this.dependencyGraph.getDependents(path),
      node: this.blackboard.get(path),
      visible: this.isFieldVisible(path),
    });
  }

  exportState(): ExportedEngineState {
    return exportEngineState(this);
  }

  importState(state: ExportedEngineState): ChangeSet {
    this.assertNotEmitting('importState');
    return importEngineState(
      this,
      {
        materializeItem: (collectionPath, index) =>
          this.handleAppendItem(
            { type: CommandType.AppendItem, path: collectionPath, payload: {} },
            index,
          ),
        recomputeCollectionDependents: (collectionPath) =>
          this.recomputeCollectionDependents(collectionPath),
      },
      state,
    );
  }

  appendItem(collectionPath: string, overrides: Record<string, EngineValue> = {}): ChangeSet {
    this.assertCompiled();
    return this.execute([
      { type: CommandType.AppendItem, path: collectionPath, payload: overrides },
    ]);
  }

  removeItem(collectionPath: string, index: number): ChangeSet {
    this.assertCompiled();
    return this.execute([{ type: CommandType.RemoveItem, path: collectionPath, index }]);
  }

  /** Removes a collection row by its stable transactional row key (no-op if already deleted). */
  removeItemByKey(collectionPath: string, rowKey: string): ChangeSet {
    this.assertNotEmitting('removeItemByKey');
    this.assertCompiled();
    const concreteIndex = this.collectionRows.get(collectionPath)?.get(rowKey);
    if (concreteIndex === undefined) {
      return this.emptyChangeSet();
    }
    return this.removeItem(collectionPath, concreteIndex);
  }

  protected handleAppendItem(command: AppendItemCommand, explicitIndex?: number): string[] {
    const prevRowKeySeq = this.rowKeySeq;
    const prevMaxIndex = this.collectionMaxIndex.get(command.path);
    const nextIndex = explicitIndex !== undefined ? explicitIndex : (prevMaxIndex ?? -1) + 1;
    const result = executeAppendCollectionItem(
      command,
      this.schema,
      this.compiledFields,
      this.dependencyGraph,
      this.blackboard,
      this.transactionCoordinator,
      (p, f) => this.compileField(p, f),
      (p) => this.recomputeField(p),
      nextIndex,
      true,
      (materializedIndex) => {
        const addedKey = this.registerCollectionRow(command.path, materializedIndex);
        if (addedKey !== undefined) {
          this.recordCollectionRowBaseline(command.path, addedKey, undefined);
        }
      },
    );
    this.pushStructuralUndoOp({
      kind: 'append',
      collectionPath: command.path,
      concreteIndex: result.index,
      addedPaths: result.paths,
      prevRowKeySeq,
      prevMaxIndex,
    });
    for (const addedPath of result.paths) {
      if (this.compiledFields.get(addedPath)?.visibilityAST?.ok) {
        this.markAffectedVisibility(addedPath);
      }
    }
    this.txVisibilityCache?.clear();
    return result.paths;
  }

  protected handleRemoveItem(command: RemoveItemCommand): string[] {
    const collectionField = this.schema[command.path];
    const itemSchema = collectionField?.collection?.itemSchema;
    const removedEntries: RemovedFieldSnapshot[] = [];
    if (itemSchema) {
      for (const fieldName of Object.keys(itemSchema)) {
        const itemPath = `${command.path}[${command.index}].${fieldName}`;
        const existingField = this.schema[itemPath];
        if (!existingField) continue;
        const existingCompiled = this.compiledFields.get(itemPath);
        removedEntries.push({
          path: itemPath,
          field: this.cloneField(existingField),
          compiled: existingCompiled ? this.cloneCompiledField(existingCompiled) : undefined,
        });
      }
    }

    const removedRowKey = this.getCollectionRowKey(command.path, command.index);
    const prevMaxIndex = this.collectionMaxIndex.get(command.path);
    const nestedPrefix = `${command.path}[${command.index}].`;
    const removedNestedRows: Array<{
      readonly path: string;
      readonly rows: Map<string, number>;
      readonly maxIndex: number | undefined;
    }> = [];
    for (const [trackedPath, trackedRows] of this.collectionRows.entries()) {
      if (trackedPath.startsWith(nestedPrefix)) {
        removedNestedRows.push({
          path: trackedPath,
          rows: new Map(trackedRows),
          maxIndex: this.collectionMaxIndex.get(trackedPath),
        });
      }
    }

    const removedPaths = executeRemoveCollectionItem(
      command,
      this.schema,
      this.compiledFields,
      this.dependencyGraph,
      this.blackboard,
      this.transactionCoordinator,
      true,
    );
    if (removedPaths.length === 0 && removedRowKey === undefined) return removedPaths;
    for (const path of removedPaths) {
      this.stagePendingDeletion(path);
      this.omitVisibilityPaths.delete(path);
      this.resetVisibilityPaths.delete(path);
      this.unregisterWildcardConcretePath(path);
    }
    if (removedRowKey !== undefined) {
      this.recordCollectionRowBaseline(command.path, removedRowKey, command.index);
    }
    for (const nested of removedNestedRows) {
      for (const [nestedKey, nestedIndex] of nested.rows) {
        this.recordCollectionRowBaseline(nested.path, nestedKey, nestedIndex);
      }
    }
    this.unregisterCollectionRow(command.path, command.index);
    this.pushStructuralUndoOp({
      kind: 'remove',
      collectionPath: command.path,
      concreteIndex: command.index,
      removedEntries,
      removedRowKey,
      prevMaxIndex,
      removedNestedRows,
    });
    this.txVisibilityCache?.clear();
    return removedPaths;
  }

  protected emit(changeSet: ChangeSet): void {
    this.emitting = true;
    try {
      const hasChanges =
        Object.keys(changeSet.changes).length > 0 ||
        changeSet.deletedPaths.length > 0 ||
        Object.keys(changeSet.errors).length > 0 ||
        Object.keys(changeSet.visibilityChanges).length > 0;
      for (const plugin of Array.from(this.plugins)) {
        if (!plugin.afterTransaction || !hasChanges || !this.readonlyView) continue;
        const queueLenBefore = this.queuedCommands.length;
        const countBefore = this.queuedDispatchCount;
        try {
          plugin.afterTransaction(changeSet, this.readonlyView);
        } catch (error) {
          this.queuedCommands.length = queueLenBefore;
          this.queuedDispatchCount = countBefore;
          console.error('Plugin afterTransaction error:', error);
        }
      }
      for (const listener of Array.from(this.listeners)) {
        const queueLenBefore = this.queuedCommands.length;
        const countBefore = this.queuedDispatchCount;
        try {
          listener(changeSet);
        } catch (error) {
          this.queuedCommands.length = queueLenBefore;
          this.queuedDispatchCount = countBefore;
          console.error('ChangeSet listener error:', error);
        }
      }
    } finally {
      this.emitting = false;
      if (!this.drainingQueue) {
        this.drainingQueue = true;
        try {
          while (this.queuedCommands.length > 0) {
            const command = this.queuedCommands.shift();
            if (!command) break;
            try {
              this.dispatch(command);
            } catch (error) {
              this.queuedCommands.length = 0;
              console.error('Queued reentrant dispatch error:', error);
            }
          }
        } finally {
          this.drainingQueue = false;
          this.queuedDispatchCount = 0;
        }
      }
    }
  }

  private isNoOpSetValue(
    command: Extract<ActionCommand, { type: typeof CommandType.SetValue }>,
  ): boolean {
    if (this.pendingDeletedPaths.has(command.path)) return false;
    const staged = this.pendingContext[command.path];
    const current = staged ?? this.blackboard.get(command.path);
    return current?.kind === 'value' && valuesEqual(current.value, command.payload);
  }

  private emptyChangeSet(): ChangeSet {
    return {
      transactionId: this.generateTransactionId(),
      timestamp: this.clockFn(),
      changes: {},
      errors: {},
      deletedPaths: [],
      visibilityChanges: {},
    };
  }

  protected generateTransactionId(): string {
    if (this.idGeneratorFn) {
      return this.idGeneratorFn();
    }
    return `txn-${this.clockFn()}-${Math.random().toString(36).substring(2, 9)}`;
  }

  getBlackboard(): IBlackboard {
    return createReadOnlyBlackboardView(this.blackboard, (node) => this.cloneValueNode(node));
  }

  getSchema(): EavSchema {
    return this.cloneSchema(this.schema);
  }

  getSchemaVersion(): string | undefined {
    return this.schemaVersion;
  }

  getFunctionRegistry(): IFunctionRegistry {
    return this.functionRegistry;
  }

  isCompiled(): boolean {
    return this.compiled;
  }

  /** True while a batch() frame is open. History mutations are rejected during that window. */
  isInTransaction(): boolean {
    return this.transactionCoordinator.isActive();
  }

  /**
   * Stable row identity for a collection path. Keys survive removals of other rows and map directly
   * to their sparse concrete engine indices across rollback, undo, redo, and importState.
   */
  getCollectionRows(collectionPath: string): readonly CollectionRowEntry[] {
    const cached = this.collectionRowsCache.get(collectionPath);
    if (cached) return cached;
    const rows = this.collectionRows.get(collectionPath);
    if (!rows || rows.size === 0) {
      const empty: readonly CollectionRowEntry[] = Object.freeze([]);
      this.collectionRowsCache.set(collectionPath, empty);
      return empty;
    }
    const entries = Array.from(rows.entries(), ([key, index]) =>
      Object.freeze({ key, index }),
    ).sort((a, b) => a.index - b.index);
    const frozen = Object.freeze(entries);
    this.collectionRowsCache.set(collectionPath, frozen);
    return frozen;
  }

  /** Returns the stable row key assigned to a concrete engine index, or undefined if absent. */
  getCollectionRowKey(collectionPath: string, index: number): string | undefined {
    const rows = this.collectionRows.get(collectionPath);
    if (!rows) return undefined;
    for (const [key, concreteIndex] of rows.entries()) {
      if (concreteIndex === index) return key;
    }
    return undefined;
  }

  /** Builds a sparse-index-safe field path for a row key, or '' when the key was deleted. */
  resolveCollectionPath(collectionPath: string, rowKey: string, fieldName: string): string {
    const concreteIndex = this.collectionRows.get(collectionPath)?.get(rowKey);
    return concreteIndex === undefined ? '' : `${collectionPath}[${concreteIndex}].${fieldName}`;
  }

  /** Exported row identity for persistence and history snapshots. */
  exportCollectionRows(): Record<string, readonly CollectionRowEntry[]> {
    const result: Record<string, readonly CollectionRowEntry[]> = {};
    for (const collectionPath of this.collectionRows.keys()) {
      const rows = this.getCollectionRows(collectionPath);
      if (rows.length > 0) {
        result[collectionPath] = rows.map((row) => ({ key: row.key, index: row.index }));
      }
    }
    return result;
  }

  /** Restores exported row identity inside an importState() transaction, preventing phantom rows. */
  restoreCollectionRows(rows?: Readonly<Record<string, readonly CollectionRowEntry[]>>): void {
    this.ensureStructuralBackup();
    this.collectionRowsCache.clear();
    if (!rows) {
      this.reconcileAllCollectionRowKeys();
      return;
    }

    this.collectionRows.clear();
    this.collectionMaxIndex.clear();
    let maxSeq = 0;
    for (const [collectionPath, entries] of Object.entries(rows)) {
      const validIndices = new Set(listCollectionIndices(this.schema, collectionPath));
      const rowMap = new Map<string, number>();
      const seenIndices = new Set<number>();
      for (const entry of entries) {
        if (!validIndices.has(entry.index) || seenIndices.has(entry.index)) continue;
        rowMap.set(entry.key, entry.index);
        seenIndices.add(entry.index);
        const match = entry.key.match(/#(\d+)$/);
        if (match?.[1]) maxSeq = Math.max(maxSeq, Number(match[1]));
      }
      if (rowMap.size > 0) {
        this.collectionRows.set(collectionPath, rowMap);
      }
    }
    this.rowKeySeq = Math.max(this.rowKeySeq, maxSeq);
    this.reconcileAllCollectionRowKeys();
  }

  private hasCollectionRowDeltasChanged(
    baseline: ReadonlyMap<string, ReadonlyMap<string, number | undefined>>,
  ): boolean {
    if (baseline.size === 0) return false;
    for (const [collectionPath, keys] of baseline) {
      const current = this.collectionRows.get(collectionPath);
      for (const [rowKey, initialIndex] of keys) {
        if (current?.get(rowKey) !== initialIndex) {
          return true;
        }
      }
    }
    return false;
  }

  private hasCollectionRowsChanged(
    prior: ReadonlyMap<string, ReadonlyMap<string, number>>,
  ): boolean {
    if (this.collectionRows.size !== prior.size) return true;
    for (const [collectionPath, currentRows] of this.collectionRows.entries()) {
      const priorRows = prior.get(collectionPath);
      if (!priorRows || priorRows.size !== currentRows.size) return true;
      for (const [rowKey, index] of currentRows.entries()) {
        if (priorRows.get(rowKey) !== index) return true;
      }
    }
    return false;
  }

  private registerCollectionRow(collectionPath: string, concreteIndex: number): string | undefined {
    let rows = this.collectionRows.get(collectionPath);
    if (!rows) {
      rows = new Map();
      this.collectionRows.set(collectionPath, rows);
    }
    const prevMax = this.collectionMaxIndex.get(collectionPath);
    if (prevMax === undefined || concreteIndex > prevMax) {
      this.collectionMaxIndex.set(collectionPath, concreteIndex);
    }
    for (const existingIndex of rows.values()) {
      if (existingIndex === concreteIndex) {
        this.collectionRowsCache.delete(collectionPath);
        return undefined;
      }
    }
    const key = this.nextRowKey(collectionPath);
    rows.set(key, concreteIndex);
    this.collectionRowsCache.delete(collectionPath);
    return key;
  }

  private unregisterCollectionRow(collectionPath: string, concreteIndex: number): void {
    const rows = this.collectionRows.get(collectionPath);
    if (rows) {
      for (const [key, existingIndex] of rows.entries()) {
        if (existingIndex === concreteIndex) {
          rows.delete(key);
          break;
        }
      }
      if (rows.size === 0) {
        this.collectionRows.delete(collectionPath);
        this.collectionMaxIndex.delete(collectionPath);
      } else if (this.collectionMaxIndex.get(collectionPath) === concreteIndex) {
        let nextMax = -1;
        for (const remainingIndex of rows.values()) {
          if (remainingIndex > nextMax) nextMax = remainingIndex;
        }
        this.collectionMaxIndex.set(collectionPath, nextMax);
      }
    }
    this.collectionRowsCache.delete(collectionPath);

    const nestedPrefix = `${collectionPath}[${concreteIndex}].`;
    for (const trackedPath of Array.from(this.collectionRows.keys())) {
      if (trackedPath.startsWith(nestedPrefix)) {
        this.collectionRows.delete(trackedPath);
        this.collectionMaxIndex.delete(trackedPath);
        this.collectionRowsCache.delete(trackedPath);
      }
    }
  }

  private nextRowKey(collectionPath: string): string {
    this.rowKeySeq += 1;
    return `${collectionPath}#${this.rowKeySeq}`;
  }

  private collectSchemaCollectionRoots(): Set<string> {
    const roots = new Set<string>();
    for (const [path, field] of Object.entries(this.schema)) {
      if (field.collection) roots.add(path);
      const match = path.match(/^(.+)\[(\d+)\]\./);
      if (match?.[1]) roots.add(match[1]);
    }
    return roots;
  }

  private reconcileAllCollectionRowKeys(): void {
    const roots = this.collectSchemaCollectionRoots();
    for (const trackedPath of Array.from(this.collectionRows.keys())) {
      if (!roots.has(trackedPath)) {
        this.collectionRows.delete(trackedPath);
        this.collectionRowsCache.delete(trackedPath);
      }
    }
    for (const root of roots) {
      this.reconcileCollectionRowKeys(root);
    }
  }

  private reconcileCollectionRowKeys(collectionPath: string): void {
    const indices = listCollectionIndices(this.schema, collectionPath);
    const indexSet = new Set(indices);
    const existing = this.collectionRows.get(collectionPath) ?? new Map<string, number>();
    const next = new Map<string, number>();
    const indexToKey = new Map<number, string>();

    for (const [key, concreteIndex] of existing.entries()) {
      if (indexSet.has(concreteIndex) && !indexToKey.has(concreteIndex)) {
        indexToKey.set(concreteIndex, key);
      }
    }
    for (const concreteIndex of indices) {
      const key = indexToKey.get(concreteIndex) ?? this.nextRowKey(collectionPath);
      next.set(key, concreteIndex);
    }

    if (next.size === 0) {
      this.collectionRows.delete(collectionPath);
      this.collectionMaxIndex.delete(collectionPath);
    } else {
      this.collectionRows.set(collectionPath, next);
      const lastIndex = indices[indices.length - 1];
      if (lastIndex !== undefined) {
        this.collectionMaxIndex.set(collectionPath, lastIndex);
      }
    }
    this.collectionRowsCache.delete(collectionPath);
  }
}

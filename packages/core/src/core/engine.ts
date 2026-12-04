import { CommandType, EngineLimit, ErrorCode, EvalPhase, TimeZone } from '../constants';
import { DependencyGraph, extractDependencies } from '../graph/dependency-graph';
import type { ASTNode } from '../parser/ast';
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
  CollectionRowRegistry,
  collectCollectionRowPaths,
  collectCollectionWildcardKeys,
  executeAppendCollectionItem,
  executeRemoveCollectionItem,
} from './collection-runtime';
import {
  ENGINE_INTERNAL_HOST,
  type EngineInternalHost,
  type EngineLifecycleObserver,
  type EngineWithInternalHost,
} from './engine-internal';
import {
  type EngineStateBackup,
  createEngineStateBackup,
  exportEngineState,
  importEngineState,
  restoreEngineStateBackup,
} from './engine-state-io';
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
  EngineValue,
  AppendItemCommand,
  RemoveItemCommand,
  FunctionArity,
  FunctionCallback,
  FunctionRegistrationOptions,
  FieldExplanation,
  ExportedEngineState,
  IBlackboard,
  PrecisionMode,
} from './model';
import { FunctionRegistry, IFunctionRegistry } from './registry';
import { createEvalRuntimeContext } from './runtime-clock';
import {
  canonicalizeItemDependencies,
  cloneCompiledField,
  cloneField,
  cloneSchema,
  cloneValueNode,
  createReadOnlyBlackboardView,
  resolveDependencyInSchema,
  validateCommand,
  validateSchemaDefinition,
} from './schema-validator';
import { buildFieldExplanation } from './state-io';
import {
  type RemovedFieldSnapshot,
  type StructuralUndoOp,
  TransactionCoordinator,
  TransactionFrameManager,
  type TransactionFrameSavepoint,
  cloneValue,
  nodeEquals,
  valuesEqual,
} from './transaction';
import {
  type CompiledField,
  VisibilityStateStore,
  buildScopedEvaluationContextForPath,
  evaluateFieldVisibility,
  type VisibilityEvaluatorResolver,
} from './visibility-runtime';

export type { CompiledField, EngineStateBackup };

export interface EngineOptions {
  readonly maxReentrantQueueDepth?: number;
  readonly maxDerivationPasses?: number;
  readonly maxHiddenResetPasses?: number;
  readonly defaultPrecision?: PrecisionMode;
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

export class EavEngine implements IEavEngine, IExecutionEngine, EngineWithInternalHost {
  private blackboard: IBlackboard;
  private transactionCoordinator: TransactionCoordinator;
  private functionRegistry: IFunctionRegistry;
  private schema: EavSchema = {};
  private schemaVersion: string | undefined = undefined;
  private compiled = false;
  private listeners: Set<(cs: ChangeSet) => void> = new Set();
  private compileListeners: Set<() => void> = new Set();
  private readonly lifecycleObservers: Set<EngineLifecycleObserver> = new Set();
  readonly [ENGINE_INTERNAL_HOST]: EngineInternalHost;
  private plugins: EavPlugin[] = [];
  private readonlyView: ReadonlyEngineView | null = null;

  private parser: Parser;
  private evaluator: Evaluator;
  private dependencyGraph: DependencyGraph;
  private compiledFields: Map<string, CompiledField> = new Map();
  private decimalEvaluator: Evaluator | null = null;

  private wildcardConcretePaths = new Map<string, Set<string>>();
  private readonly visibilityStore = new VisibilityStateStore();
  private readonly rowRegistry = new CollectionRowRegistry();
  private readonly frameManager = new TransactionFrameManager();
  private emitting = false;
  private schemaRevision = 0;
  private readonly queuedCommands: ActionCommand[] = [];
  private drainingQueue = false;
  private queuedDispatchCount = 0;
  private readonly maxQueuedDispatchDepth: number;
  private readonly maxDerivationPasses: number;
  private readonly maxHiddenResetPasses: number;
  private readonly defaultPrecision: PrecisionMode | undefined;
  private readonly clockFn: () => number;
  private readonly idGeneratorFn: (() => string) | undefined;
  private readonly onTraceFn: ((event: EvaluationTraceEvent) => void) | undefined;
  private activeTrace: ActiveTransactionTrace | null = null;
  private readonly evalRuntime: EvalRuntimeContext;
  private readonly precisionContext = {
    policy: new PrecisionPolicy(true),
    ownerPath: undefined as string | undefined,
    getPrecision: (path: string) => {
      const owner = this.precisionContext.ownerPath;
      const itemMatch = owner?.match(/^(.*\[\d+\])\./);
      if (itemMatch) {
        const local = this.compiledFields.get(`${itemMatch[1]}.${path}`);
        if (local) return this.resolveFieldPrecision(local.field);
      }
      const direct = this.compiledFields.get(path);
      if (direct) return this.resolveFieldPrecision(direct.field);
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
    this.defaultPrecision = options.defaultPrecision;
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
    this[ENGINE_INTERNAL_HOST] = {
      attachLifecycleObserver: (observer) => {
        this.lifecycleObservers.add(observer);
        return () => {
          this.lifecycleObservers.delete(observer);
        };
      },
      parseExpression: (expression) => this.parser.parse(expression),
      evaluateFieldExpression: (path, ast, rawDependencies, valueOverride) =>
        this.evaluateFieldExpression(path, ast, rawDependencies, valueOverride),
      getRawBlackboardNode: (path) => this.blackboard.get(path),
      getReadonlySchema: () => this.schema,
    };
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

    validateSchemaDefinition(schema, this.parser, resolveDependencyInSchema);
    this.schema = cloneSchema(schema);
    this.schemaRevision += 1;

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
    this.rowRegistry.reconcileAll(this.schema);
    this.applyCompileHiddenResets();
    this.visibilityStore.initializeCommitted(this.compiledFields, (path) =>
      this.evaluateFieldVisibilityLive(path),
    );

    for (const observer of Array.from(this.lifecycleObservers)) {
      observer.onCompile?.(this.schema);
    }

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
    if (!Array.isArray(commands)) {
      throw new EavProtocolError(ErrorCode.InvalidCommand, 'Commands must be an array');
    }
    return this.runTransaction(() => {
      for (const command of commands) {
        this.applyWithDerivations(command);
      }
    });
  }

  preview(commands: ActionCommand[]): ChangeSet {
    this.assertNotEmitting('preview');
    this.assertCompiled();
    if (!Array.isArray(commands)) {
      throw new EavProtocolError(ErrorCode.InvalidCommand, 'Commands must be an array');
    }
    if (this.transactionCoordinator.isActive()) {
      throw new EavProtocolError(
        ErrorCode.TransactionAlreadyActive,
        'Cannot call preview() while inside an active transaction.',
      );
    }

    const frame = this.frameManager.pushFrame();
    const savedRowKeySeq = this.rowRegistry.getRowKeySeq();
    this.transactionCoordinator.beginPreview();
    this.frameManager.clearPending();
    this.visibilityStore.beginTransaction();

    try {
      for (const command of commands) {
        this.applyWithDerivations(command);
      }
      this.applyHiddenResets();
      const changeSet = this.transactionCoordinator.buildPreviewChangeSet();
      changeSet.visibilityChanges = this.visibilityStore.computeVisibilityChanges(
        frame.affectedVisibilityPaths,
        this.transactionCoordinator.getDeletedPaths(),
        this.schema,
        this.compiledFields,
        (path) => this.evaluateFieldVisibilityLive(path),
        false,
      );
      return changeSet;
    } finally {
      if (this.transactionCoordinator.isActive()) {
        this.transactionCoordinator.rollback();
      }
      this.frameManager.popFrame();
      this.rollbackFrameSavepoint(frame, true);
      this.rowRegistry.setRowKeySeq(savedRowKeySeq);
    }
  }

  private runTransaction(work: () => void): ChangeSet {
    const isOutermost = !this.transactionCoordinator.isActive();
    const frame = this.frameManager.pushFrame();

    if (isOutermost) {
      this.transactionCoordinator.begin();
      this.frameManager.clearPending();
      this.visibilityStore.beginTransaction();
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
      this.frameManager.popFrame();

      if (!isOutermost) {
        this.frameManager.mergeIntoCurrentParent(frame);
        return changeSet;
      }

      this.frameManager.clearPending();
      changeSet.visibilityChanges = this.visibilityStore.computeVisibilityChanges(
        frame.affectedVisibilityPaths,
        new Set(changeSet.deletedPaths),
        this.schema,
        this.compiledFields,
        (path) => this.evaluateFieldVisibilityLive(path),
        true,
      );
      this.visibilityStore.endTransaction();
      const completedTrace = this.activeTrace;
      this.activeTrace = null;
      const collectionRowsChanged =
        this.rowRegistry.hasDeltasChanged(frame.collectionRowBaseline) ||
        (frame.initialCollectionRowsBackup !== null &&
          this.rowRegistry.hasSnapshotChanged(frame.initialCollectionRowsBackup));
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
      this.frameManager.popFrame();
      this.rollbackFrameSavepoint(frame, isOutermost);
      if (isOutermost) {
        this.activeTrace = null;
      }
      throw error;
    }
  }

  private rollbackFrameSavepoint(frame: TransactionFrameSavepoint, isOutermost: boolean): void {
    this.frameManager.rollbackFrame(frame, isOutermost, (op) => this.applyStructuralUndoOp(op));
    if (isOutermost) {
      this.visibilityStore.endTransaction();
    } else {
      this.visibilityStore.clearTxCache();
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
        this.visibilityStore.deletePathIndexes(path);
        this.unregisterWildcardConcretePath(path);
        for (const observer of Array.from(this.lifecycleObservers)) {
          observer.onFieldRemoved?.(path);
        }
      }
      this.rowRegistry.undoAppendRow(
        op.collectionPath,
        op.concreteIndex,
        op.prevMaxIndex,
        op.prevRowKeySeq,
      );
      if (op.addedPaths.length > 0) {
        this.schemaRevision += 1;
      }
      return;
    }

    // op.kind === 'remove'
    // Pass 1 restores schema entries and static dependency edges before Pass 2 rewires dynamic
    // wildcard edges so parent-row dependents ordered after nested children subscribe cleanly.
    for (const entry of op.removedEntries) {
      this.schema[entry.path] = cloneField(entry.field);
      if (entry.compiled) {
        const cloned = cloneCompiledField(entry.compiled);
        this.compiledFields.set(entry.path, cloned);
        if (cloned.dependencies.length > 0) {
          this.dependencyGraph.register(entry.path, cloned.dependencies);
        }
        this.visibilityStore.updateIndexes(entry.path, cloned);
      }
      this.registerWildcardConcretePath(entry.path);
      for (const observer of Array.from(this.lifecycleObservers)) {
        observer.onFieldCompiled?.(entry.path, entry.field);
      }
    }
    for (const entry of op.removedEntries) {
      const wildcardPath = entry.path.replace(/\[\d+\]/g, '[*]');
      this.dependencyGraph.addWildcardEdge(wildcardPath, entry.path);
    }

    if (op.removedEntries.length > 0) {
      this.schemaRevision += 1;
    }
    this.rowRegistry.undoRemoveRow(
      op.collectionPath,
      op.concreteIndex,
      op.removedRowKey,
      op.prevMaxIndex,
      op.removedNestedRows,
    );
  }

  private ensureStructuralBackup(): void {
    this.frameManager.ensureFullBackup(() => this.createStateBackup());
  }

  private stagePendingValue(path: string, node: ValueNode): void {
    this.frameManager.stageValue(path, node);
    this.invalidateTxVisibilityCacheFor(path);
  }

  private stagePendingDeletion(path: string): void {
    this.frameManager.stageDeletion(path);
    this.invalidateTxVisibilityCacheFor(path);
  }

  private markAffectedVisibility(path: string): void {
    this.frameManager.markAffectedVisibility(path);
  }

  private invalidateTxVisibilityCacheFor(changedPath: string): void {
    this.visibilityStore.invalidateTxFor(
      changedPath,
      this.dependencyGraph.getDependents(changedPath),
    );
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
          const node = this.readRawNode(path);
          return node ? cloneValueNode(node) : undefined;
        },
        isFieldVisible: (path: string) => this.isFieldVisible(path),
        explain: (path: string) => this.explain(path),
      };
    }
    this.plugins.push(plugin);
    plugin.init(this.readonlyView);
  }

  destroy(): void {
    for (const observer of Array.from(this.lifecycleObservers)) {
      observer.onDestroy?.();
    }
    this.lifecycleObservers.clear();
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
    this.schemaRevision += 1;
    this.schemaVersion = undefined;
    this.clearState();
  }

  private clearState(): void {
    for (const path of Object.keys(this.blackboard.snapshot())) {
      this.blackboard.delete(path);
    }
    this.compiledFields.clear();
    this.decimalEvaluator = null;
    this.dependencyGraph = new DependencyGraph();
    this.frameManager.clearAll();
    this.wildcardConcretePaths.clear();
    this.visibilityStore.clear();
    this.rowRegistry.clear();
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

  private compileField(
    path: string,
    field: EavField,
    initializeValue: boolean = true,
    initialValueOverride?: EngineValue,
  ): void {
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
    if (this.resolveFieldPrecision(field) === PrecisionMode.Decimal) {
      this.ensureDecimalEvaluator();
    }
    this.visibilityStore.updateIndexes(path, compiled);
    this.registerWildcardConcretePath(path);

    const initialValue = initialValueOverride !== undefined ? initialValueOverride : field.value;
    if (initializeValue && initialValue !== undefined) {
      const node: ValueNode = { kind: 'value', value: cloneValue(initialValue) };
      if (this.transactionCoordinator.isActive()) {
        this.stagePendingValue(path, node);
        this.transactionCoordinator.stageNode(path, node);
      } else {
        this.blackboard.set(path, node);
      }
    }

    if (this.compiled) {
      for (const observer of Array.from(this.lifecycleObservers)) {
        observer.onFieldCompiled?.(path, field);
      }
    }
  }

  private recompileField(path: string, field: EavField): void {
    this.dependencyGraph.unregister(path);
    this.compiledFields.delete(path);
    this.visibilityStore.updateIndexes(path, undefined);
    this.compileField(path, field, false);
    this.visibilityStore.clearTxCache();
    if (field.rule && this.compiledFields.get(path)?.ruleAST?.ok) {
      this.recomputeField(path);
    }
  }

  private initializeComputedValues(): void {
    this.visibilityStore.withTemporaryTxCache(() => {
      const paths = Array.from(this.compiledFields.values())
        .filter((f) => f.ruleAST?.ok)
        .map((f) => f.path);
      for (const path of this.dependencyGraph.getExecutionPlan(paths)) {
        if (this.compiledFields.get(path)?.ruleAST?.ok) {
          this.recomputeField(path);
        }
      }
    });
  }

  private canonicalizeDependencies(path: string, dependencies: string[]): string[] {
    return canonicalizeItemDependencies(path, dependencies, this.schema);
  }

  private resolveFieldPrecision(field: EavField | undefined): PrecisionMode | undefined {
    return field?.precision ?? this.defaultPrecision;
  }

  private ensureDecimalEvaluator(): Evaluator {
    if (!this.decimalEvaluator) {
      this.decimalEvaluator = new Evaluator(
        this.functionRegistry,
        new ScaledBigIntDecimalAdapter(),
        this.precisionContext,
        this.evalRuntime,
      );
    }
    return this.decimalEvaluator;
  }

  private initializePrecision(): void {
    const hasDecimal =
      this.defaultPrecision === PrecisionMode.Decimal ||
      Array.from(this.compiledFields.values()).some(
        (f) => this.resolveFieldPrecision(f.field) === PrecisionMode.Decimal,
      );
    if (hasDecimal) {
      this.ensureDecimalEvaluator();
    } else {
      this.decimalEvaluator = null;
    }
  }

  private applyCommandWithRecomputation(command: ActionCommand): void {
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
      if (this.visibilityStore.isResetPath(command.path)) {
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
      const newField: EavField = { ...existingField };
      for (const [key, entry] of Object.entries(command.payload)) {
        if (entry === undefined) {
          delete (newField as Record<string, unknown>)[key];
        } else {
          (newField as Record<string, unknown>)[key] = entry;
        }
      }
      this.schema[command.path] = newField;
      this.schemaRevision += 1;
      this.recompileField(command.path, newField);

      const cycles = this.dependencyGraph.detectCycles();
      if (cycles.length > 0) {
        throw new EavProtocolError(
          ErrorCode.CompileCycleDetected,
          `COMPILE_CYCLE_DETECTED: Cycles detected: ${cycles.map((c) => c.join(' -> ')).join(', ')}`,
        );
      }

      if (command.payload.value !== undefined && newField.rule === undefined) {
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
        if (this.visibilityStore.isResetPath(path)) {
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

  private recomputeCollectionDependents(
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
    const wildcardKeys = collectCollectionWildcardKeys(this.schema, collectionPath, normalizedRoot);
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

  private readRawNode(path: string): ValueNode | undefined {
    if (this.frameManager.isPendingDeleted(path)) return undefined;
    return this.frameManager.readPendingNode(path) ?? this.blackboard.get(path);
  }

  private evaluateFieldVisibilityLive(path: string): boolean {
    const cached = this.visibilityStore.getTxCached(path);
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
    this.visibilityStore.setTxCached(path, visible);
    return visible;
  }

  private readNodeForEvaluation(path: string, useEffectiveValues: boolean): ValueNode | undefined {
    const raw = this.readRawNode(path);
    if (raw === undefined) return undefined;
    if (!useEffectiveValues || !this.visibilityStore.isOmitPath(path)) {
      return raw;
    }
    const visible = this.transactionCoordinator.isActive()
      ? this.evaluateFieldVisibilityLive(path)
      : (this.visibilityStore.getCommitted(path) ?? this.evaluateFieldVisibilityLive(path));
    return visible ? raw : { kind: 'value', value: null };
  }

  private buildScopedEvaluationContext(
    path: string,
    rawDeps: readonly string[],
    useEffectiveValues: boolean = true,
  ): Record<string, ValueNode> {
    return buildScopedEvaluationContextForPath({
      path,
      rawDeps,
      schema: this.schema,
      wildcardConcretePaths: this.wildcardConcretePaths,
      readNode: (concretePath) => this.readNodeForEvaluation(concretePath, useEffectiveValues),
    });
  }

  private applyCompileHiddenResets(): void {
    if (!this.visibilityStore.hasResetPaths()) return;
    this.visibilityStore.withTemporaryTxCache(() => {
      for (let pass = 0; pass < this.maxHiddenResetPasses; pass++) {
        let changed = false;
        for (const path of this.visibilityStore.getResetPaths()) {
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
    });
  }

  private applyHiddenResets(): void {
    if (!this.visibilityStore.hasResetPaths()) return;
    const frame = this.frameManager.currentFrame();
    for (let pass = 0; pass < this.maxHiddenResetPasses; pass++) {
      let changed = false;
      const candidates = this.visibilityStore.collectResetCandidates(
        frame?.affectedVisibilityPaths,
        this.frameManager.pendingValuePaths(),
      );
      for (const path of candidates) {
        if (this.frameManager.isPendingDeleted(path)) continue;
        if (this.evaluateFieldVisibilityLive(path)) continue;
        const current = this.frameManager.readPendingNode(path) ?? this.blackboard.get(path);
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

  private recomputeDependents(changedPath: string): void {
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

  private recomputeField(path: string): void {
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
        this.resolveFieldPrecision(compiled.field) === PrecisionMode.Decimal
          ? this.decimalEvaluator
          : null;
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

  private createStateBackup(): EngineStateBackup {
    return createEngineStateBackup({
      schema: this.schema,
      compiledFields: this.compiledFields,
      dependencyGraph: this.dependencyGraph,
      rowRegistry: this.rowRegistry,
      visibilityStore: this.visibilityStore,
      wildcardConcretePaths: this.wildcardConcretePaths,
    });
  }

  private restoreStateBackup(backup: EngineStateBackup): void {
    const restored = restoreEngineStateBackup(backup, this.rowRegistry, this.visibilityStore);
    this.schema = restored.schema;
    this.schemaRevision += 1;
    this.compiledFields = restored.compiledFields;
    this.dependencyGraph = restored.dependencyGraph;
    this.wildcardConcretePaths = restored.wildcardConcretePaths;
    for (const observer of Array.from(this.lifecycleObservers)) {
      observer.onSchemaRestored?.(this.schema);
    }
  }

  private syncPendingTransactionState(): string[] {
    const affectedPaths = new Set<string>();
    for (const [path, node] of this.transactionCoordinator.getPendingChanges()) {
      if (
        !nodeEquals(this.frameManager.readPendingNode(path), node) ||
        this.frameManager.isPendingDeleted(path)
      ) {
        this.stagePendingValue(path, node);
      }
      affectedPaths.add(path);
    }
    for (const path of this.transactionCoordinator.getDeletedPaths()) {
      if (!this.frameManager.isPendingDeleted(path) || this.frameManager.hasPendingValue(path)) {
        this.stagePendingDeletion(path);
      }
      affectedPaths.add(path);
    }
    return Array.from(affectedPaths);
  }

  private assertValidCommand(command: ActionCommand): void {
    validateCommand(command, this.schema, this.parser);
  }

  private readonly resolveVisibilityEvaluator: VisibilityEvaluatorResolver = (compiled) => {
    if (!this.decimalEvaluator) return this.evaluator;
    if (this.resolveFieldPrecision(compiled.field) === PrecisionMode.Decimal) {
      return this.decimalEvaluator;
    }
    if (!compiled.visibilityAST?.ok) return this.evaluator;
    const rawDeps =
      compiled.rawVisibilityDependencies ?? extractDependencies(compiled.visibilityAST.node);
    const dependencies = this.canonicalizeDependencies(compiled.path, rawDeps);
    const usesDecimal = dependencies.some(
      (dep) =>
        this.resolveFieldPrecision(this.compiledFields.get(dep)?.field) === PrecisionMode.Decimal,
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
      const cached = this.visibilityStore.getCommitted(path);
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
        const cached = this.visibilityStore.getCommitted(path);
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
    for (const observer of Array.from(this.lifecycleObservers)) {
      observer.onBeforeImportState?.();
    }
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
    const concreteIndex = this.rowRegistry.getConcreteIndex(collectionPath, rowKey);
    if (concreteIndex === undefined) {
      return this.emptyChangeSet();
    }
    return this.removeItem(collectionPath, concreteIndex);
  }

  private handleAppendItem(command: AppendItemCommand, explicitIndex?: number): string[] {
    const prevRowKeySeq = this.rowRegistry.getRowKeySeq();
    const prevMaxIndex = this.rowRegistry.getMaxIndex(command.path);
    const nextIndex = explicitIndex !== undefined ? explicitIndex : (prevMaxIndex ?? -1) + 1;
    const result = executeAppendCollectionItem(
      command,
      this.schema,
      this.compiledFields,
      this.dependencyGraph,
      this.blackboard,
      this.transactionCoordinator,
      (p, f, initialOverride) => this.compileField(p, f, true, initialOverride),
      (p) => this.recomputeField(p),
      nextIndex,
      true,
      (materializedIndex) => {
        const addedKey = this.rowRegistry.registerRow(command.path, materializedIndex);
        if (addedKey !== undefined) {
          this.frameManager.recordRowBaseline(command.path, addedKey, undefined);
        }
      },
    );
    this.frameManager.pushStructuralUndoOp({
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
    this.visibilityStore.clearTxCache();
    if (result.paths.length > 0) {
      this.schemaRevision += 1;
    }
    return result.paths;
  }

  private handleRemoveItem(command: RemoveItemCommand): string[] {
    const collectionField = this.schema[command.path];
    const rowPaths = collectionField?.collection?.itemSchema
      ? collectCollectionRowPaths(this.schema, command.path, command.index, this.rowRegistry)
      : [];
    const removedEntries: RemovedFieldSnapshot[] = [];
    for (const itemPath of rowPaths) {
      const existingField = this.schema[itemPath];
      if (!existingField) continue;
      const existingCompiled = this.compiledFields.get(itemPath);
      removedEntries.push({
        path: itemPath,
        field: cloneField(existingField),
        compiled: existingCompiled ? cloneCompiledField(existingCompiled) : undefined,
      });
    }

    const removedRowKey = this.rowRegistry.getRowKey(command.path, command.index);
    const prevMaxIndex = this.rowRegistry.getMaxIndex(command.path);
    const removedNestedRows = this.rowRegistry.captureNestedRows(command.path, command.index);

    const removedPaths = executeRemoveCollectionItem(
      command,
      this.schema,
      this.compiledFields,
      this.dependencyGraph,
      this.blackboard,
      this.transactionCoordinator,
      true,
      rowPaths,
    );
    if (removedPaths.length === 0 && removedRowKey === undefined) return removedPaths;
    for (const path of removedPaths) {
      this.stagePendingDeletion(path);
      this.visibilityStore.deletePathIndexes(path);
      this.unregisterWildcardConcretePath(path);
      for (const observer of Array.from(this.lifecycleObservers)) {
        observer.onFieldRemoved?.(path);
      }
    }
    if (removedRowKey !== undefined) {
      this.frameManager.recordRowBaseline(command.path, removedRowKey, command.index);
    }
    for (const nested of removedNestedRows) {
      for (const [nestedKey, nestedIndex] of nested.rows) {
        this.frameManager.recordRowBaseline(nested.path, nestedKey, nestedIndex);
      }
    }
    this.rowRegistry.unregisterRow(command.path, command.index);
    this.frameManager.pushStructuralUndoOp({
      kind: 'remove',
      collectionPath: command.path,
      concreteIndex: command.index,
      removedEntries,
      removedRowKey,
      prevMaxIndex,
      removedNestedRows,
    });
    this.visibilityStore.clearTxCache();
    if (removedPaths.length > 0) {
      this.schemaRevision += 1;
    }
    return removedPaths;
  }

  private emit(changeSet: ChangeSet): void {
    for (const observer of Array.from(this.lifecycleObservers)) {
      observer.onBeforeEmit?.(changeSet);
    }
    this.emitting = true;
    try {
      for (const plugin of Array.from(this.plugins)) {
        if (!plugin.afterTransaction || !this.readonlyView) continue;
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

  private evaluateFieldExpression(
    path: string,
    ast: ASTNode,
    rawDependencies: readonly string[],
    valueOverride?: EngineValue,
  ): EvalResult<EngineValue> {
    const deps = rawDependencies.includes(path) ? [...rawDependencies] : [...rawDependencies, path];
    const context: Record<string, ValueNode> = this.buildScopedEvaluationContext(path, deps, true);
    if (valueOverride !== undefined) {
      const valueNode: ValueNode = { kind: 'value', value: valueOverride };
      context[path] = valueNode;
      context['value'] = valueNode;
      const itemMatch = path.match(/^(.*\[\d+\])\.(.+)$/);
      if (itemMatch?.[2] && !(itemMatch[2] in this.schema)) {
        context[itemMatch[2]] = valueNode;
      }
    } else {
      const existing = context[path];
      if (existing?.kind === 'value') {
        context['value'] = existing;
      }
    }
    const selectedEvaluator = this.resolveFieldExpressionEvaluator(path, rawDependencies);
    return selectedEvaluator.evaluate(ast, context);
  }

  private resolveFieldExpressionEvaluator(path: string, rawDeps: readonly string[]): Evaluator {
    if (!this.decimalEvaluator) return this.evaluator;
    if (
      this.resolveFieldPrecision(this.compiledFields.get(path)?.field) === PrecisionMode.Decimal
    ) {
      return this.decimalEvaluator;
    }
    const deps = this.canonicalizeDependencies(path, [...rawDeps]);
    const usesDecimal = deps.some(
      (dep) =>
        this.resolveFieldPrecision(this.compiledFields.get(dep)?.field) === PrecisionMode.Decimal,
    );
    return usesDecimal ? this.decimalEvaluator : this.evaluator;
  }

  private isNoOpSetValue(
    command: Extract<ActionCommand, { type: typeof CommandType.SetValue }>,
  ): boolean {
    if (this.frameManager.isPendingDeleted(command.path)) return false;
    const staged = this.frameManager.readPendingNode(command.path);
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

  private generateTransactionId(): string {
    if (this.idGeneratorFn) {
      return this.idGeneratorFn();
    }
    return `txn-${this.clockFn()}-${Math.random().toString(36).substring(2, 9)}`;
  }

  getBlackboard(): IBlackboard {
    return createReadOnlyBlackboardView(this.blackboard, cloneValueNode);
  }

  getSchema(): EavSchema {
    return cloneSchema(this.schema);
  }

  /** Monotonically increasing counter bumped whenever compiled schema entries change. */
  getSchemaRevision(): number {
    return this.schemaRevision;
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
    return this.rowRegistry.getRows(collectionPath);
  }

  /** Returns the stable row key assigned to a concrete engine index, or undefined if absent. */
  getCollectionRowKey(collectionPath: string, index: number): string | undefined {
    return this.rowRegistry.getRowKey(collectionPath, index);
  }

  /** Builds a sparse-index-safe field path for a row key, or '' when the key was deleted. */
  resolveCollectionPath(collectionPath: string, rowKey: string, fieldName: string): string {
    return this.rowRegistry.resolvePath(collectionPath, rowKey, fieldName);
  }

  /** Exported row identity for persistence and history snapshots. */
  exportCollectionRows(): Record<string, readonly CollectionRowEntry[]> {
    return this.rowRegistry.exportRows();
  }

  /** Restores exported row identity inside an importState() transaction, preventing phantom rows. */
  restoreCollectionRows(rows?: Readonly<Record<string, readonly CollectionRowEntry[]>>): void {
    this.ensureStructuralBackup();
    this.rowRegistry.restoreRows(this.schema, rows);
  }
}

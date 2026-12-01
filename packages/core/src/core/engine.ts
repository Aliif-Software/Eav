import { CommandType, EngineLimit, ErrorCode } from '../constants';
import { DependencyGraph, extractDependencies } from '../graph/dependency-graph';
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
  EvalError,
  PatchMetadataCommand,
  EngineValue,
  AppendItemCommand,
  RemoveItemCommand,
  FunctionArity,
  FunctionCallback,
  FieldExplanation,
  ExportedEngineState,
  HiddenValueBehavior,
  IBlackboard,
  PrecisionMode,
} from './model';
import { FunctionRegistry, IFunctionRegistry } from './registry';
import {
  canonicalizeItemDependencies,
  cloneCompiledField as cloneCompiledFieldHelper,
  cloneField as cloneFieldHelper,
  cloneSchema as cloneSchemaHelper,
  cloneValueNode as cloneValueNodeHelper,
  createReadOnlyBlackboardView,
  resolveDependencyInSchema as resolveDependencyHelper,
  validatePatchMetadataCommand,
  validateSchemaDefinition,
} from './schema-validator';
import { buildFieldExplanation, findDependents } from './state-io';
import { TransactionCoordinator, cloneValue, nodeEquals, valuesEqual } from './transaction';
import {
  type CompiledField,
  buildEvaluationContextForPath,
  evaluateAllVisibility,
  evaluateFieldVisibility,
  type VisibilityEvaluatorResolver,
} from './visibility-runtime';

export type { CompiledField };

export interface EngineOptions {
  readonly maxReentrantQueueDepth?: number;
  readonly maxDerivationPasses?: number;
  readonly maxHiddenResetPasses?: number;
}

export interface EngineStateBackup {
  schema: EavSchema;
  compiledFields: Map<string, CompiledField>;
  dependencyGraph: DependencyGraph;
  blackboard: Record<string, ValueNode>;
  pendingContext: Record<string, ValueNode>;
  pendingDeletedPaths: Set<string>;
  collectionRows: Map<string, Map<string, number>>;
  rowKeySeq: number;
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
  private emitting = false;
  private collectionRows = new Map<string, Map<string, number>>();
  private readonly collectionRowsCache = new Map<string, readonly CollectionRowEntry[]>();
  private rowKeySeq = 0;
  private readonly queuedCommands: ActionCommand[] = [];
  private drainingQueue = false;
  private queuedDispatchCount = 0;
  private readonly maxQueuedDispatchDepth: number;
  private readonly maxDerivationPasses: number;
  private readonly maxHiddenResetPasses: number;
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
    this.blackboard = blackboard || new InMemoryBlackboard();
    this.functionRegistry = registry || FunctionRegistry.createWithBuiltins();
    this.transactionCoordinator = new TransactionCoordinator(this.blackboard, () =>
      this.generateTransactionId(),
    );
    this.parser = new Parser();
    this.evaluator = new Evaluator(this.functionRegistry, undefined, this.precisionContext);
    this.dependencyGraph = new DependencyGraph();
    this.transactionCoordinator.setSchemaProvider(() => this.schema);
  }

  registerFunction(name: string, arity: FunctionArity, evaluate: FunctionCallback): void {
    this.functionRegistry.registerFunction(name, arity, evaluate);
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

  private runTransaction(work: () => void): ChangeSet {
    const isOutermost = !this.transactionCoordinator.isActive();
    const backup = this.createStateBackup();
    if (isOutermost) {
      this.transactionCoordinator.begin();
      this.pendingContext = {};
      this.pendingDeletedPaths.clear();
    } else {
      this.transactionCoordinator.beginNested();
    }

    try {
      work();
      if (isOutermost) this.applyHiddenResets();
      const changeSet = this.transactionCoordinator.commit();
      if (!isOutermost) return changeSet;
      this.pendingContext = {};
      this.pendingDeletedPaths.clear();
      const hasChanges =
        Object.keys(changeSet.changes).length > 0 ||
        changeSet.deletedPaths.length > 0 ||
        Object.keys(changeSet.errors).length > 0 ||
        this.hasCollectionRowsChanged(backup.collectionRows);
      if (hasChanges) this.emit(changeSet);
      return changeSet;
    } catch (error) {
      if (this.transactionCoordinator.isActive()) {
        this.transactionCoordinator.rollback();
      }
      this.restoreStateBackup(backup);
      throw error;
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
      const self = this;
      this.readonlyView = {
        get isCompiled() {
          return self.isCompiled();
        },
        getValue: (path: string) => {
          if (self.pendingDeletedPaths.has(path)) return undefined;
          const node = self.pendingContext[path] ?? self.blackboard.get(path);
          return node ? self.cloneValueNode(node) : undefined;
        },
        isFieldVisible: (path: string) => self.isFieldVisible(path),
        explain: (path: string) => self.explain(path),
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
    this.collectionRows.clear();
    this.collectionRowsCache.clear();
    this.rowKeySeq = 0;
  }

  protected compileField(path: string, field: EavField, initializeValue: boolean = true): void {
    const compiled: CompiledField = { path, field, dependencies: [] };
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
      for (const dep of this.canonicalizeDependencies(
        path,
        extractDependencies(parseResult.node),
      )) {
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
      for (const dep of this.canonicalizeDependencies(
        path,
        extractDependencies(visibilityParse.node),
      )) {
        dependencies.add(dep);
      }
    }

    compiled.dependencies = [...dependencies];
    if (compiled.dependencies.length > 0) {
      this.dependencyGraph.register(path, compiled.dependencies);
    }

    this.compiledFields.set(path, compiled);
    if (initializeValue && field.value !== undefined) {
      const node: ValueNode = { kind: 'value', value: cloneValue(field.value) };
      if (this.transactionCoordinator.isActive()) {
        this.pendingContext[path] = node;
        this.pendingDeletedPaths.delete(path);
        this.transactionCoordinator.stageNode(path, node);
      } else {
        this.blackboard.set(path, node);
      }
    }
  }

  protected recompileField(path: string, field: EavField): void {
    this.dependencyGraph.unregister(path);
    this.compiledFields.delete(path);
    this.compileField(path, field, false);
    if (field.rule && this.compiledFields.get(path)?.ruleAST?.ok) {
      this.recomputeField(path);
    }
  }

  protected initializeComputedValues(): void {
    const paths = Array.from(this.compiledFields.values())
      .filter((f) => f.ruleAST?.ok)
      .map((f) => f.path);
    for (const path of this.dependencyGraph.getExecutionPlan(paths)) {
      if (this.compiledFields.get(path)?.ruleAST?.ok) {
        this.recomputeField(path);
      }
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
      );
    } else {
      this.decimalEvaluator = null;
    }
  }

  protected applyCommandWithRecomputation(command: ActionCommand): void {
    if (command.type === CommandType.SetValue) {
      if (this.isNoOpSetValue(command)) return;
      this.pendingContext[command.path] = { kind: 'value', value: cloneValue(command.payload) };
      this.pendingDeletedPaths.delete(command.path);
      this.transactionCoordinator.applyCommand(command);
      this.recomputeDependents(command.path);
      return;
    } else if (command.type === CommandType.PatchMetadata) {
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
        this.pendingContext[command.path] = {
          kind: 'value',
          value: cloneValue(command.payload.value),
        };
        this.pendingDeletedPaths.delete(command.path);
      }
    } else if (command.type === CommandType.AppendItem) {
      this.handleAppendItem(command);
      this.recomputeCollectionDependents(command.path);
      return;
    } else if (command.type === CommandType.RemoveItem) {
      if (this.handleRemoveItem(command)) {
        this.recomputeCollectionDependents(command.path);
      }
      return;
    } else if (command.type === CommandType.Delete) {
      this.transactionCoordinator.applyCommand(command);
      this.syncPendingTransactionState();
      this.recomputeDependents(command.path);
      return;
    } else if (command.type === CommandType.Reset) {
      this.transactionCoordinator.applyCommand(command);
      for (const path of this.syncPendingTransactionState()) {
        this.recomputeDependents(path);
      }
      return;
    }

    this.transactionCoordinator.applyCommand(command);
    if (command.type === CommandType.PatchMetadata) {
      this.recomputeDependents(command.path);
    }
  }

  protected recomputeCollectionDependents(collectionPath: string): void {
    const prefix = `${collectionPath}[`;
    const wildcardPrefix = `${collectionPath.replace(/\[\d+\]/g, '[*]')}[*].`;
    const affectedPaths: string[] = [];
    for (const [targetPath, compiled] of this.compiledFields) {
      if (
        compiled.ruleAST?.ok &&
        compiled.dependencies.some(
          (dep) => dep.startsWith(prefix) || dep.startsWith(wildcardPrefix),
        )
      ) {
        affectedPaths.push(targetPath);
      }
    }
    if (affectedPaths.length > 0) {
      for (const path of this.dependencyGraph.getExecutionPlan(affectedPaths)) {
        this.recomputeField(path);
      }
    }
  }

  protected buildEvaluationContext(
    path: string,
    useEffectiveValues: boolean = true,
  ): Record<string, ValueNode> {
    const rawSnapshot = this.blackboard.snapshot();
    if (!useEffectiveValues) {
      return buildEvaluationContextForPath(
        path,
        rawSnapshot,
        this.pendingContext,
        this.pendingDeletedPaths,
      );
    }

    const reference = { ...rawSnapshot, ...this.pendingContext };
    for (const deleted of this.pendingDeletedPaths) delete reference[deleted];
    const omitted = this.omittedPaths(reference);
    const snapshot = this.applyOmittedMask(rawSnapshot, omitted);
    const pending = this.applyOmittedMask(this.pendingContext, omitted);
    return buildEvaluationContextForPath(path, snapshot, pending, this.pendingDeletedPaths);
  }

  private omittedPaths(reference: Readonly<Record<string, ValueNode>>): Set<string> {
    const omitted = new Set<string>();
    for (const [path, field] of Object.entries(this.schema)) {
      if (!(path in reference)) continue;
      if (field.visibility?.onHide !== HiddenValueBehavior.Omit) continue;
      const compiled = this.compiledFields.get(path);
      if (!compiled?.visibilityAST?.ok) continue;
      const context = buildEvaluationContextForPath(path, reference, {}, this.pendingDeletedPaths);
      if (
        !evaluateFieldVisibility(
          field,
          compiled,
          this.evaluator,
          context,
          this.resolveVisibilityEvaluator,
        )
      ) {
        omitted.add(path);
      }
    }
    return omitted;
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

  private applyCompileHiddenResets(): void {
    for (let pass = 0; pass < this.maxHiddenResetPasses; pass++) {
      let changed = false;
      for (const [path, field] of Object.entries(this.schema)) {
        if (field.visibility?.onHide !== HiddenValueBehavior.Reset) continue;
        if (this.isFieldVisible(path)) continue;
        const node = this.blackboard.get(path);
        if (node?.kind === 'value' && node.value !== null) {
          this.blackboard.set(path, { kind: 'value', value: null });
          this.recomputeDependents(path);
          changed = true;
        }
      }
      if (!changed) break;
    }
  }

  private applyHiddenResets(): void {
    for (let pass = 0; pass < this.maxHiddenResetPasses; pass++) {
      let changed = false;
      for (const [path, field] of Object.entries(this.schema)) {
        if (this.pendingDeletedPaths.has(path)) continue;
        if (field.visibility?.onHide !== HiddenValueBehavior.Reset) continue;
        if (this.isFieldVisible(path)) continue;
        const current = this.pendingContext[path] ?? this.blackboard.get(path);
        if (!current || current.kind !== 'value' || current.value === null) continue;
        const nullNode: ValueNode = { kind: 'value', value: null };
        this.pendingContext[path] = nullNode;
        this.transactionCoordinator.stageNode(path, nullNode);
        this.recomputeDependents(path);
        changed = true;
      }
      if (!changed) break;
    }
  }

  protected recomputeDependents(changedPath: string): void {
    for (const path of this.dependencyGraph.getExecutionPlan([changedPath])) {
      if (path !== changedPath) {
        this.recomputeField(path);
      }
    }
  }

  protected recomputeField(path: string): void {
    const compiled = this.compiledFields.get(path);
    if (!compiled?.ruleAST?.ok) return;

    const context = this.buildEvaluationContext(path);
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
      : { kind: 'error', error: result.error };

    const current = this.pendingDeletedPaths.has(path)
      ? undefined
      : (this.pendingContext[path] ?? this.blackboard.get(path));
    if (nodeEquals(current, node)) return;

    this.pendingContext[path] = node;
    this.pendingDeletedPaths.delete(path);
    if (this.transactionCoordinator.isActive()) {
      this.transactionCoordinator.stageNode(path, node);
    } else {
      this.blackboard.set(path, node);
    }
  }

  protected createStateBackup(): EngineStateBackup {
    const compiledFieldsCopy = new Map<string, CompiledField>();
    for (const [path, compiled] of this.compiledFields.entries()) {
      compiledFieldsCopy.set(path, this.cloneCompiledField(compiled));
    }
    const blackboardCopy: Record<string, ValueNode> = {};
    for (const [path, node] of Object.entries(this.blackboard.snapshot())) {
      blackboardCopy[path] = this.cloneValueNode(node);
    }
    const pendingContextCopy: Record<string, ValueNode> = {};
    for (const [path, node] of Object.entries(this.pendingContext)) {
      pendingContextCopy[path] = this.cloneValueNode(node);
    }
    const collectionRowsCopy = new Map<string, Map<string, number>>();
    for (const [collectionPath, rows] of this.collectionRows.entries()) {
      collectionRowsCopy.set(collectionPath, new Map(rows));
    }
    return {
      schema: this.cloneSchema(this.schema),
      compiledFields: compiledFieldsCopy,
      dependencyGraph: this.dependencyGraph.clone(),
      blackboard: blackboardCopy,
      pendingContext: pendingContextCopy,
      pendingDeletedPaths: new Set(this.pendingDeletedPaths),
      collectionRows: collectionRowsCopy,
      rowKeySeq: this.rowKeySeq,
    };
  }

  protected restoreStateBackup(backup: EngineStateBackup): void {
    const restoredCompiledFields = new Map<string, CompiledField>();
    for (const [path, compiled] of backup.compiledFields.entries()) {
      restoredCompiledFields.set(path, this.cloneCompiledField(compiled));
    }
    for (const path of Object.keys(this.blackboard.snapshot())) {
      if (!(path in backup.blackboard)) {
        this.blackboard.delete(path);
      }
    }
    for (const [path, node] of Object.entries(backup.blackboard)) {
      this.blackboard.set(path, this.cloneValueNode(node));
    }
    const restoredPending: Record<string, ValueNode> = {};
    for (const [path, node] of Object.entries(backup.pendingContext)) {
      restoredPending[path] = this.cloneValueNode(node);
    }
    this.schema = this.cloneSchema(backup.schema);
    this.compiledFields = restoredCompiledFields;
    this.dependencyGraph = backup.dependencyGraph.clone();
    this.pendingContext = restoredPending;
    this.pendingDeletedPaths = new Set(backup.pendingDeletedPaths);
    this.collectionRows = new Map(
      Array.from(backup.collectionRows.entries(), ([collectionPath, rows]) => [
        collectionPath,
        new Map(rows),
      ]),
    );
    this.collectionRowsCache.clear();
    this.rowKeySeq = backup.rowKeySeq;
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
      this.pendingContext[path] = node;
      this.pendingDeletedPaths.delete(path);
      affectedPaths.add(path);
    }
    for (const path of this.transactionCoordinator.getDeletedPaths()) {
      delete this.pendingContext[path];
      this.pendingDeletedPaths.add(path);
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
    const dependencies = this.canonicalizeDependencies(
      compiled.path,
      extractDependencies(compiled.visibilityAST.node),
    );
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
    return evaluateFieldVisibility(
      field,
      compiled,
      this.evaluator,
      this.buildEvaluationContext(path, false),
      this.resolveVisibilityEvaluator,
    );
  }

  evaluateVisibility(): Record<string, boolean> {
    this.assertCompiled();
    const baseContext = this.buildEvaluationContext('', false);
    return evaluateAllVisibility(
      this.schema,
      this.compiledFields,
      this.evaluator,
      baseContext,
      (path) => this.buildEvaluationContext(path, false),
      this.resolveVisibilityEvaluator,
    );
  }

  explain(path: string): FieldExplanation {
    this.assertCompiled();
    const compiled = this.compiledFields.get(path);
    const compiledList = Array.from(this.compiledFields.values()).map((c) => ({
      path: c.path,
      dependencies: c.dependencies,
    }));
    return buildFieldExplanation({
      path,
      field: this.schema[path],
      dependencies: compiled?.dependencies ?? [],
      dependents: findDependents(path, compiledList),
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

  protected handleAppendItem(command: AppendItemCommand, explicitIndex?: number): void {
    const concreteIndex = executeAppendCollectionItem(
      command,
      this.schema,
      this.compiledFields,
      this.dependencyGraph,
      this.blackboard,
      this.transactionCoordinator,
      (p, f) => this.compileField(p, f),
      (p) => this.recomputeField(p),
      explicitIndex,
    );
    this.registerCollectionRow(command.path, concreteIndex);
  }

  protected handleRemoveItem(command: RemoveItemCommand): boolean {
    const removed = executeRemoveCollectionItem(
      command,
      this.schema,
      this.compiledFields,
      this.dependencyGraph,
      this.blackboard,
      this.transactionCoordinator,
    );
    if (!removed) return false;
    this.syncPendingTransactionState();
    this.unregisterCollectionRow(command.path, command.index);
    return true;
  }

  protected emit(changeSet: ChangeSet): void {
    this.emitting = true;
    try {
      const hasChanges =
        Object.keys(changeSet.changes).length > 0 ||
        changeSet.deletedPaths.length > 0 ||
        Object.keys(changeSet.errors).length > 0;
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
      timestamp: Date.now(),
      changes: {},
      errors: {},
      deletedPaths: [],
    };
  }

  protected generateTransactionId(): string {
    return `txn-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;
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
    this.collectionRowsCache.clear();
    if (!rows) {
      this.reconcileAllCollectionRowKeys();
      return;
    }

    this.collectionRows.clear();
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

  private registerCollectionRow(collectionPath: string, concreteIndex: number): void {
    let rows = this.collectionRows.get(collectionPath);
    if (!rows) {
      rows = new Map();
      this.collectionRows.set(collectionPath, rows);
    }
    for (const existingIndex of rows.values()) {
      if (existingIndex === concreteIndex) {
        this.collectionRowsCache.delete(collectionPath);
        return;
      }
    }
    rows.set(this.nextRowKey(collectionPath), concreteIndex);
    this.collectionRowsCache.delete(collectionPath);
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
      }
    }
    this.collectionRowsCache.delete(collectionPath);

    const nestedPrefix = `${collectionPath}[${concreteIndex}].`;
    for (const trackedPath of Array.from(this.collectionRows.keys())) {
      if (trackedPath.startsWith(nestedPrefix)) {
        this.collectionRows.delete(trackedPath);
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
    } else {
      this.collectionRows.set(collectionPath, next);
    }
    this.collectionRowsCache.delete(collectionPath);
  }
}

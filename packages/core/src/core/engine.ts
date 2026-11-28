import { CommandType } from '../constants';
import { DependencyGraph, extractDependencies } from '../graph/dependency-graph';
import { Evaluator } from '../parser/evaluator';
import { Parser } from '../parser/parser';
import { PrecisionPolicy, PrecisionEvaluator } from '../precision';
import {
  type AuthoringSchema,
  type SchemaTransformOptions,
  SchemaTransform,
  isAuthoringSchema,
} from '../schema';
import { InMemoryBlackboard } from './blackboard';
import { executeAppendCollectionItem, executeRemoveCollectionItem } from './collection-runtime';
import {
  IEavEngine,
  IExecutionEngine,
  EavSchema,
  EavField,
  ActionCommand,
  ChangeSet,
  CompileOptions,
  EngineContext,
  EavPlugin,
  ValueNode,
  EvalError,
  PatchMetadataCommand,
  EngineValue,
  AppendItemCommand,
  RemoveItemCommand,
  FunctionArity,
  FunctionCallback,
  FieldExplanation,
  ExportedEngineState,
  IBlackboard,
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
import {
  buildExportedState,
  buildFieldExplanation,
  existingCollectionIndices,
  findDependents,
  presentCollectionIndices,
} from './state-io';
import { TransactionCoordinator } from './transaction';
import {
  type CompiledField,
  buildEvaluationContextForPath,
  evaluateAllVisibility,
  evaluateFieldVisibility,
} from './visibility-runtime';

export type { CompiledField };

export interface EngineStateBackup {
  schema: EavSchema;
  compiledFields: Map<string, CompiledField>;
  dependencyGraph: DependencyGraph;
  blackboard: Record<string, ValueNode>;
}

export class EavEngine implements IEavEngine, IExecutionEngine {
  protected blackboard: IBlackboard;
  protected transactionCoordinator: TransactionCoordinator;
  protected functionRegistry: IFunctionRegistry;
  protected schema: EavSchema = {};
  protected schemaVersion: string | undefined = undefined;
  protected compiled = false;
  protected listeners: Set<(cs: ChangeSet) => void> = new Set();
  protected plugins: EavPlugin[] = [];
  protected pluginContexts: Map<EavPlugin, EngineContext> = new Map();

  protected parser: Parser;
  protected evaluator: Evaluator;
  protected dependencyGraph: DependencyGraph;
  protected compiledFields: Map<string, CompiledField> = new Map();
  protected precisionPolicy: PrecisionPolicy | null = null;
  protected precisionEvaluator: PrecisionEvaluator | null = null;

  protected pendingContext: Record<string, ValueNode> = {};
  protected pendingDeletedPaths = new Set<string>();

  constructor(blackboard?: IBlackboard, registry?: IFunctionRegistry) {
    this.blackboard = blackboard || new InMemoryBlackboard();
    this.functionRegistry = registry || FunctionRegistry.createWithBuiltins();
    this.transactionCoordinator = new TransactionCoordinator(this.blackboard, () =>
      this.generateTransactionId(),
    );
    this.parser = new Parser();
    this.evaluator = new Evaluator(this.functionRegistry);
    this.dependencyGraph = new DependencyGraph();
    this.transactionCoordinator.setSchemaProvider(() => this.schema);
  }

  registerFunction(name: string, evaluate: FunctionCallback): void;
  registerFunction(name: string, arity: FunctionArity, evaluate: FunctionCallback): void;
  registerFunction(
    name: string,
    arityOrEvaluate: FunctionArity | FunctionCallback,
    evaluate?: FunctionCallback,
  ): void {
    if (typeof arityOrEvaluate === 'function') {
      this.functionRegistry.registerFunction(name, arityOrEvaluate);
      return;
    }
    if (evaluate === undefined) {
      throw new Error(`Cannot register function "${name}": missing implementation`);
    }
    this.functionRegistry.registerFunction(name, arityOrEvaluate, evaluate);
  }

  compile(
    schemaInput: EavSchema | AuthoringSchema,
    options?: CompileOptions & SchemaTransformOptions,
  ): void {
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
      throw new Error(
        `COMPILE_CYCLE_DETECTED: Cycles detected: ${cycles.map((c) => c.join(' -> ')).join(', ')}`,
      );
    }

    this.initializeComputedValues();
    this.initializePrecision();
    this.compiled = true;

    for (const plugin of this.plugins) {
      const ctx = this.pluginContexts.get(plugin);
      if (ctx && plugin.onCompile) {
        plugin.onCompile(this.getSchema(), ctx);
      }
    }
  }

  dispatch(command: ActionCommand): ChangeSet {
    if (!this.compiled) {
      throw new Error('Engine not compiled. Call compile() first.');
    }
    return this.execute([command]);
  }

  batch(fn: (dispatch: (cmd: ActionCommand) => void) => void): ChangeSet {
    if (!this.compiled) {
      throw new Error('Engine not compiled. Call compile() first.');
    }
    return this.runTransaction(() => {
      fn((cmd: ActionCommand) => {
        const effectiveCmd = this.runBeforeCommandHooks(cmd);
        this.assertValidCommand(effectiveCmd);
        this.applyCommandWithRecomputation(effectiveCmd);
      });
    });
  }

  execute(commands: ActionCommand[]): ChangeSet {
    if (!this.compiled) {
      throw new Error('Engine not compiled. Call compile() first.');
    }
    return this.runTransaction(() => {
      for (const command of commands) {
        const effectiveCmd = this.runBeforeCommandHooks(command);
        this.assertValidCommand(effectiveCmd);
        this.applyCommandWithRecomputation(effectiveCmd);
      }
    });
  }

  protected runBeforeCommandHooks(command: ActionCommand): ActionCommand {
    let current = command;
    for (const plugin of this.plugins) {
      if (!plugin.beforeCommand) continue;
      const ctx = this.pluginContexts.get(plugin);
      if (!ctx) continue;
      const modified = plugin.beforeCommand(current, ctx);
      if (modified) {
        current = modified;
      }
    }
    return current;
  }

  private runTransaction(work: () => void): ChangeSet {
    this.transactionCoordinator.begin();
    this.pendingContext = {};
    this.pendingDeletedPaths.clear();
    const backup = this.createStateBackup();

    try {
      work();
      const changeSet = this.transactionCoordinator.commit();
      this.pendingContext = {};
      this.pendingDeletedPaths.clear();
      this.emit(changeSet);
      return changeSet;
    } catch (error) {
      if (this.transactionCoordinator.isActive()) {
        this.transactionCoordinator.rollback();
      }
      this.restoreStateBackup(backup);
      this.pendingContext = {};
      this.pendingDeletedPaths.clear();
      throw error;
    }
  }

  subscribe(listener: (cs: ChangeSet) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  registerPlugin(plugin: EavPlugin): void {
    if (this.compiled) {
      console.warn('Registering plugin after compile() may miss initial state');
    }
    const context: EngineContext = {
      id: `plugin-${this.plugins.length}`,
      getState: (path: string) => this.blackboard.get(path),
      getSnapshot: () => this.blackboard.snapshot(),
      metadata: {},
      dispatch: (command: ActionCommand) => {
        try {
          this.dispatch(command);
        } catch (error) {
          console.error('Plugin dispatch error:', error);
        }
      },
    };
    this.plugins.push(plugin);
    this.pluginContexts.set(plugin, context);
    plugin.init(context);
  }

  destroy(): void {
    for (const plugin of this.plugins) {
      plugin.onDestroy();
    }
    this.plugins = [];
    this.pluginContexts.clear();
    this.listeners.clear();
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
  }

  protected compileField(path: string, field: EavField, initializeValue: boolean = true): void {
    const compiled: CompiledField = { path, field, dependencies: [] };

    if (field.rule) {
      const parseResult = this.parser.parse(field.rule);
      if (!parseResult.ok) {
        throw new Error(
          `COMPILE_INVALID_SYNTAX: Failed to parse rule at "${path}": ${parseResult.error.message}`,
        );
      }
      compiled.ruleAST = parseResult;
      compiled.dependencies = this.canonicalizeDependencies(
        path,
        extractDependencies(parseResult.node),
      );
      this.dependencyGraph.register(path, compiled.dependencies);
    }

    if (field.visibility?.rule) {
      const visibilityParse = this.parser.parse(field.visibility.rule);
      if (!visibilityParse.ok) {
        throw new Error(
          `COMPILE_INVALID_SYNTAX: Failed to parse visibility at "${path}": ${visibilityParse.error.message}`,
        );
      }
      compiled.visibilityAST = visibilityParse;
    }

    this.compiledFields.set(path, compiled);
    if (initializeValue && field.value !== undefined) {
      this.blackboard.set(path, { kind: 'value', value: field.value });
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
    return canonicalizeItemDependencies(path, dependencies);
  }

  protected initializePrecision(): void {
    const hasPrecision = Array.from(this.compiledFields.values()).some(
      (f) => f.field.precision !== undefined,
    );
    if (hasPrecision) {
      this.precisionPolicy = new PrecisionPolicy(true);
      this.precisionEvaluator = new PrecisionEvaluator(
        this.evaluator,
        this.precisionPolicy,
        (path) => this.compiledFields.get(path)?.field.precision,
      );
    }
  }

  protected applyCommandWithRecomputation(command: ActionCommand): void {
    if (command.type === CommandType.SetValue) {
      this.pendingContext[command.path] = { kind: 'value', value: command.payload };
    } else if (command.type === CommandType.PatchMetadata) {
      const existingField = this.schema[command.path] || {};
      const newField: EavField = { ...existingField, ...command.payload };
      this.schema[command.path] = newField;
      this.recompileField(command.path, newField);

      const cycles = this.dependencyGraph.detectCycles();
      if (cycles.length > 0) {
        throw new Error(
          `COMPILE_CYCLE_DETECTED: Cycles detected: ${cycles.map((c) => c.join(' -> ')).join(', ')}`,
        );
      }

      if (command.payload.value !== undefined) {
        this.pendingContext[command.path] = { kind: 'value', value: command.payload.value };
      }
    } else if (command.type === CommandType.AppendItem) {
      this.handleAppendItem(command);
      this.recomputeCollectionDependents(command.path);
      return;
    } else if (command.type === CommandType.RemoveItem) {
      this.handleRemoveItem(command);
      this.recomputeCollectionDependents(command.path);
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
    if (command.type === CommandType.SetValue || command.type === CommandType.PatchMetadata) {
      this.recomputeDependents(command.path);
    }
  }

  protected recomputeCollectionDependents(collectionPath: string): void {
    const prefix = `${collectionPath}[`;
    const affectedPaths: string[] = [];
    for (const [targetPath, compiled] of this.compiledFields) {
      if (compiled.ruleAST?.ok && compiled.dependencies.some((dep) => dep.startsWith(prefix))) {
        affectedPaths.push(targetPath);
      }
    }
    if (affectedPaths.length > 0) {
      for (const path of this.dependencyGraph.getExecutionPlan(affectedPaths)) {
        this.recomputeField(path);
      }
    }
  }

  protected buildEvaluationContext(path: string): Record<string, ValueNode> {
    return buildEvaluationContextForPath(
      path,
      this.blackboard.snapshot(),
      this.pendingContext,
      this.pendingDeletedPaths,
    );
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
    const result = this.precisionEvaluator
      ? this.precisionEvaluator.evaluateWithPrecision(compiled.ruleAST.node, context)
      : this.evaluator.evaluate(compiled.ruleAST.node, context);

    const node: ValueNode = result.ok
      ? { kind: 'value', value: result.value }
      : { kind: 'error', error: result.error };

    this.pendingContext[path] = node;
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
      blackboardCopy[path] = { ...node };
    }
    return {
      schema: this.cloneSchema(this.schema),
      compiledFields: compiledFieldsCopy,
      dependencyGraph: this.dependencyGraph.clone(),
      blackboard: blackboardCopy,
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
      this.blackboard.set(path, { ...node });
    }
    this.schema = this.cloneSchema(backup.schema);
    this.compiledFields = restoredCompiledFields;
    this.dependencyGraph = backup.dependencyGraph.clone();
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
    return command.type === 'PATCH_METADATA' ? this.validatePatchMetadata(command) : null;
  }

  protected validatePatchMetadata(command: PatchMetadataCommand): EvalError | null {
    return validatePatchMetadataCommand(command, this.parser);
  }

  protected assertValidCommand(command: ActionCommand): void {
    const validationError = this.validateCommand(command);
    if (validationError && command.type === CommandType.PatchMetadata) {
      throw new Error(`Invalid PATCH_METADATA: ${validationError.message}`);
    }
  }

  isFieldVisible(path: string): boolean {
    if (!this.compiled) {
      throw new Error('Engine not compiled. Call compile() first.');
    }
    const field = this.schema[path];
    const compiled = this.compiledFields.get(path);
    if (!field?.visibility?.rule || !compiled?.visibilityAST?.ok) {
      return !field?.visibility?.rule;
    }
    return evaluateFieldVisibility(
      field,
      compiled,
      this.evaluator,
      this.buildEvaluationContext(path),
    );
  }

  evaluateVisibility(): Record<string, boolean> {
    if (!this.compiled) {
      throw new Error('Engine not compiled. Call compile() first.');
    }
    const baseContext = this.buildEvaluationContext('');
    return evaluateAllVisibility(
      this.schema,
      this.compiledFields,
      this.evaluator,
      baseContext,
      (path) => this.buildEvaluationContext(path),
    );
  }

  explain(path: string): FieldExplanation {
    if (!this.compiled) {
      throw new Error('Engine not compiled. Call compile() first.');
    }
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
    if (!this.compiled) {
      throw new Error('Engine not compiled. Call compile() first.');
    }
    return buildExportedState(this.blackboard.snapshot(), this.schemaVersion);
  }

  importState(state: ExportedEngineState): ChangeSet {
    if (!this.compiled) {
      throw new Error('Engine not compiled. Call compile() first.');
    }
    if (state.version !== 1) {
      throw new Error(
        `Unsupported state version: ${String((state as { version: unknown }).version)}`,
      );
    }

    return this.batch((dispatch) => {
      this.ensureCollectionStructureForState(state);

      for (const [path, value] of Object.entries(state.values)) {
        const field = this.schema[path];
        if (field && !field.rule) {
          dispatch({ type: CommandType.SetValue, path, payload: value, origin: 'SYSTEM' });
        }
      }

      for (const [path, field] of Object.entries(this.schema)) {
        if (field.rule || field.collection || /\[\d+\]\./.test(path)) continue;
        if (!(path in state.values) && this.blackboard.get(path) !== undefined) {
          if (field.value !== undefined) {
            dispatch({ type: CommandType.SetValue, path, payload: field.value, origin: 'SYSTEM' });
          } else {
            dispatch({ type: CommandType.Delete, path, origin: 'SYSTEM' });
          }
        }
      }

      this.pruneCollectionsToState(state, dispatch);
    });
  }

  protected ensureCollectionStructureForState(state: ExportedEngineState): void {
    for (const [collectionPath, indices] of presentCollectionIndices(state)) {
      if (!this.schema[collectionPath]?.collection) continue;
      const existing = new Set(existingCollectionIndices(this.schema, collectionPath));
      let appended = false;
      for (const index of [...indices].sort((a, b) => a - b)) {
        if (existing.has(index)) continue;
        this.handleAppendItem({ type: 'APPEND_ITEM', path: collectionPath, payload: {} }, index);
        existing.add(index);
        appended = true;
      }
      if (appended) {
        this.recomputeCollectionDependents(collectionPath);
      }
    }
  }

  protected pruneCollectionsToState(
    state: ExportedEngineState,
    dispatch: (cmd: ActionCommand) => void,
  ): void {
    const present = presentCollectionIndices(state);
    for (const [path, field] of Object.entries(this.schema)) {
      if (!field.collection) continue;
      const keep = present.get(path) ?? new Set<number>();
      const unique = existingCollectionIndices(this.schema, path).sort((a, b) => b - a);
      for (const index of unique) {
        if (!keep.has(index)) {
          dispatch({ type: CommandType.RemoveItem, path, index, origin: 'SYSTEM' });
        }
      }
    }
  }

  appendItem(collectionPath: string, overrides: Record<string, EngineValue> = {}): ChangeSet {
    if (!this.compiled) {
      throw new Error('Engine not compiled. Call compile() first.');
    }
    return this.execute([{ type: 'APPEND_ITEM', path: collectionPath, payload: overrides }]);
  }

  removeItem(collectionPath: string, index: number): ChangeSet {
    if (!this.compiled) {
      throw new Error('Engine not compiled. Call compile() first.');
    }
    return this.execute([{ type: 'REMOVE_ITEM', path: collectionPath, index }]);
  }

  protected handleAppendItem(command: AppendItemCommand, explicitIndex?: number): void {
    executeAppendCollectionItem(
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
  }

  protected handleRemoveItem(command: RemoveItemCommand): void {
    executeRemoveCollectionItem(
      command,
      this.schema,
      this.compiledFields,
      this.dependencyGraph,
      this.blackboard,
      this.transactionCoordinator,
    );
  }

  protected emit(changeSet: ChangeSet): void {
    for (const plugin of this.plugins) {
      if (!plugin.afterTransaction) continue;
      const ctx = this.pluginContexts.get(plugin);
      if (!ctx) continue;
      try {
        plugin.afterTransaction(changeSet, ctx);
      } catch (error) {
        console.error('Plugin afterTransaction error:', error);
      }
    }
    for (const listener of this.listeners) {
      try {
        listener(changeSet);
      } catch (error) {
        console.error('ChangeSet listener error:', error);
      }
    }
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
}

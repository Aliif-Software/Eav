import { DependencyGraph, extractDependencies } from '../graph/dependency-graph';
import { PrecisionPolicy, PrecisionEvaluator } from '../precision';
import { Evaluator } from '../parser/evaluator';
import { Parser } from '../parser/parser';
import { InMemoryBlackboard } from './blackboard';
import {
  IEavEngine,
  IExecutionEngine,
  EavSchema,
  EavField,
  ActionCommand,
  ChangeSet,
  EngineContext,
  EavPlugin,
  ValueNode,
  EvalError,
  PatchMetadataCommand,
} from './model';
import { IBlackboard } from './model';
import { FunctionRegistry, IFunctionRegistry } from './registry';
import { TransactionCoordinator } from './transaction';

interface CompiledField {
  path: string;
  field: EavField;
  ruleAST?: ReturnType<Parser['parse']>;
  dependencies: string[];
}

interface EngineStateBackup {
  schema: EavSchema;
  compiledFields: Map<string, CompiledField>;
  dependencyGraph: DependencyGraph;
}

export class EavEngine implements IEavEngine, IExecutionEngine {
  protected blackboard: IBlackboard;
  protected transactionCoordinator: TransactionCoordinator;
  protected functionRegistry: IFunctionRegistry;
  protected schema: EavSchema = {};
  protected compiled = false;
  protected listeners: Set<(cs: ChangeSet) => void> = new Set();
  protected plugins: EavPlugin[] = [];
  protected pluginContexts: Map<EavPlugin, EngineContext> = new Map();

  // Rule engine components
  protected parser: Parser;
  protected evaluator: Evaluator;
  protected dependencyGraph: DependencyGraph;
  protected compiledFields: Map<string, CompiledField> = new Map();
  protected precisionPolicy: PrecisionPolicy | null = null;
  protected precisionEvaluator: PrecisionEvaluator | null = null;

  // Track pending changes during transaction for recomputation
  protected pendingContext: Record<string, ValueNode> = {};

  constructor(blackboard?: IBlackboard, registry?: IFunctionRegistry) {
    this.blackboard = blackboard || new InMemoryBlackboard();
    this.functionRegistry = registry || FunctionRegistry.createWithBuiltins();
    this.transactionCoordinator = new TransactionCoordinator(this.blackboard, () =>
      this.generateTransactionId(),
    );
    this.parser = new Parser();
    this.evaluator = new Evaluator(this.functionRegistry);
    this.dependencyGraph = new DependencyGraph();

    // Provide schema access to transaction coordinator for RESET operations
    this.transactionCoordinator.setSchemaProvider(() => this.schema);
  }

  compile(schema: EavSchema): void {
    // Freeze function registry
    if (!this.functionRegistry.isFrozen()) {
      this.functionRegistry.freeze();
    }

    // Clear previous state for recompile
    this.clearState();

    // Validate and compile schema
    this.validateSchema(schema);
    this.schema = { ...schema };

    // Compile each field
    for (const [path, field] of Object.entries(schema)) {
      this.compileField(path, field);
    }

    // Check for cycles
    const cycles = this.dependencyGraph.detectCycles();
    if (cycles.length > 0) {
      throw new Error(
        `COMPILE_CYCLE_DETECTED: Cycles detected: ${cycles.map((c) => c.join(' -> ')).join(', ')}`,
      );
    }

    // Initialize computed values
    this.initializeComputedValues();

    // Initialize precision policy if any field has precision
    this.initializePrecision();

    this.compiled = true;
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

    this.transactionCoordinator.begin();
    this.pendingContext = {};
    const backup = this.createStateBackup();

    try {
      fn((cmd: ActionCommand) => {
        this.assertValidCommand(cmd);
        this.applyCommandWithRecomputation(cmd);
      });

      const changeSet = this.transactionCoordinator.commit();
      this.pendingContext = {};
      this.emit(changeSet);
      return changeSet;
    } catch (error) {
      if (this.transactionCoordinator.isActive()) {
        this.transactionCoordinator.rollback();
      }
      this.restoreStateBackup(backup);
      this.pendingContext = {};
      throw error;
    }
  }

  execute(commands: ActionCommand[]): ChangeSet {
    if (!this.compiled) {
      throw new Error('Engine not compiled. Call compile() first.');
    }

    this.transactionCoordinator.begin();
    this.pendingContext = {};
    const backup = this.createStateBackup();

    try {
      for (const command of commands) {
        this.assertValidCommand(command);
        this.applyCommandWithRecomputation(command);
      }

      const changeSet = this.transactionCoordinator.commit();
      this.pendingContext = {};
      this.emit(changeSet);
      return changeSet;
    } catch (error) {
      if (this.transactionCoordinator.isActive()) {
        this.transactionCoordinator.rollback();
      }
      this.restoreStateBackup(backup);
      this.pendingContext = {};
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
    this.clearState();
  }

  protected clearState(): void {
    // Clear blackboard
    const snapshot = this.blackboard.snapshot();
    for (const path of Object.keys(snapshot)) {
      this.blackboard.delete(path);
    }

    // Clear compiled fields and dependency graph (including static edges)
    this.compiledFields.clear();
    this.dependencyGraph = new DependencyGraph(); // Create fresh graph
    this.pendingContext = {};
  }

  protected compileField(path: string, field: EavField, initializeValue: boolean = true): void {
    const compiled: CompiledField = {
      path,
      field,
      dependencies: [],
    };

    // Parse rule if present
    if (field.rule) {
      const parseResult = this.parser.parse(field.rule);
      if (!parseResult.ok) {
        throw new Error(
          `COMPILE_INVALID_SYNTAX: Failed to parse rule at "${path}": ${parseResult.error.message}`,
        );
      }
      compiled.ruleAST = parseResult;
      compiled.dependencies = extractDependencies(parseResult.node);

      // Register in dependency graph
      this.dependencyGraph.register(path, compiled.dependencies);
    }

    this.compiledFields.set(path, compiled);

    // Set initial value if provided and initialization is requested
    if (initializeValue && field.value !== undefined) {
      this.blackboard.set(path, { kind: 'value', value: field.value });
    }
  }

  protected recompileField(path: string, field: EavField): void {
    // Remove existing dependencies for this field
    this.dependencyGraph.unregister(path);

    // Remove old compiled field
    this.compiledFields.delete(path);

    // Recompile with new field definition without mutating blackboard directly
    this.compileField(path, field, false);

    // Recompute the field
    if (field.rule && this.compiledFields.get(path)?.ruleAST?.ok) {
      this.recomputeField(path);
    }
  }

  protected initializeComputedValues(): void {
    // Compute values for all fields with rules
    const fieldsWithRules = Array.from(this.compiledFields.values()).filter((f) => f.ruleAST?.ok);

    // Topological sort by dependencies
    const paths = fieldsWithRules.map((f) => f.path);
    const executionOrder = this.dependencyGraph.getExecutionPlan(paths);

    for (const path of executionOrder) {
      const compiled = this.compiledFields.get(path);
      if (compiled?.ruleAST?.ok) {
        this.recomputeField(path);
      }
    }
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
    // Track pending change for context building
    if (command.type === 'SET_VALUE') {
      this.pendingContext[command.path] = {
        kind: 'value',
        value: command.payload,
      };
    } else if (command.type === 'PATCH_METADATA') {
      // Recompile field with new metadata
      const existingField = this.schema[command.path] || {};
      const newField: EavField = {
        ...existingField,
        ...command.payload,
      };

      // Update schema
      this.schema[command.path] = newField;

      // Recompile the field
      this.recompileField(command.path, newField);

      // Update pending context if value changed
      if (command.payload.value !== undefined) {
        this.pendingContext[command.path] = {
          kind: 'value',
          value: command.payload.value,
        };
      }
    }

    // Apply the command to transaction
    this.transactionCoordinator.applyCommand(command);

    // Recompute dependent fields
    if (command.type === 'SET_VALUE' || command.type === 'PATCH_METADATA') {
      const changedPath = command.path;
      this.recomputeDependents(changedPath);
    }
  }

  protected recomputeDependents(changedPath: string): void {
    // Get execution plan for changed path
    const executionPlan = this.dependencyGraph.getExecutionPlan([changedPath]);

    // Recompute each field in order
    for (const path of executionPlan) {
      if (path !== changedPath) {
        this.recomputeField(path);
      }
    }
  }

  protected recomputeField(path: string): void {
    const compiled = this.compiledFields.get(path);
    if (!compiled?.ruleAST?.ok) return;

    // Build context from blackboard + pending changes
    const context: Record<string, ValueNode> = {
      ...this.blackboard.snapshot(),
      ...this.pendingContext,
    };

    // Use precision-aware evaluator if configured
    const result = this.precisionEvaluator
      ? this.precisionEvaluator.evaluateWithPrecision(compiled.ruleAST.node, context)
      : this.evaluator.evaluate(compiled.ruleAST.node, context);

    // Update pending context so subsequent recomputations see this value
    if (result.ok) {
      const node: ValueNode = { kind: 'value', value: result.value };
      this.pendingContext[path] = node;
      if (this.transactionCoordinator.isActive()) {
        this.transactionCoordinator.stageNode(path, node);
      } else {
        this.blackboard.set(path, node);
      }
    } else {
      const node: ValueNode = { kind: 'error', error: result.error };
      this.pendingContext[path] = node;
      if (this.transactionCoordinator.isActive()) {
        this.transactionCoordinator.stageNode(path, node);
      } else {
        this.blackboard.set(path, node);
      }
    }
  }

  protected createStateBackup(): EngineStateBackup {
    const schemaCopy: EavSchema = {};
    for (const [path, field] of Object.entries(this.schema)) {
      schemaCopy[path] = { ...field };
    }

    const compiledFieldsCopy = new Map<string, CompiledField>();
    for (const [path, compiled] of this.compiledFields.entries()) {
      compiledFieldsCopy.set(path, this.cloneCompiledField(compiled));
    }

    return {
      schema: schemaCopy,
      compiledFields: compiledFieldsCopy,
      dependencyGraph: this.dependencyGraph.clone(),
    };
  }

  protected restoreStateBackup(backup: EngineStateBackup): void {
    const restoredSchema: EavSchema = {};
    for (const [path, field] of Object.entries(backup.schema)) {
      restoredSchema[path] = { ...field };
    }

    const restoredCompiledFields = new Map<string, CompiledField>();
    for (const [path, compiled] of backup.compiledFields.entries()) {
      restoredCompiledFields.set(path, this.cloneCompiledField(compiled));
    }

    this.schema = restoredSchema;
    this.compiledFields = restoredCompiledFields;
    this.dependencyGraph = backup.dependencyGraph.clone();
  }

  protected cloneCompiledField(compiled: CompiledField): CompiledField {
    const copy: CompiledField = {
      path: compiled.path,
      field: { ...compiled.field },
      dependencies: [...compiled.dependencies],
    };

    if (compiled.ruleAST !== undefined) {
      copy.ruleAST = compiled.ruleAST;
    }

    return copy;
  }

  protected validateSchema(schema: EavSchema): void {
    for (const [path, field] of Object.entries(schema)) {
      if (field.rule !== undefined) {
        if (field.rule === '' || field.rule.trim() === '') {
          throw new Error(`COMPILE_INVALID_SYNTAX: Empty rule at path "${path}"`);
        }
        const parseResult = this.parser.parse(field.rule);
        if (!parseResult.ok) {
          throw new Error(
            `COMPILE_INVALID_SYNTAX: Invalid rule at "${path}": ${parseResult.error.message}`,
          );
        }
      }
    }
  }

  protected validateCommand(command: ActionCommand): EvalError | null {
    switch (command.type) {
      case 'PATCH_METADATA':
        return this.validatePatchMetadata(command);
      default:
        return null;
    }
  }

  protected validatePatchMetadata(command: PatchMetadataCommand): EvalError | null {
    const { payload } = command;
    if (payload.rule !== undefined) {
      if (payload.rule === '' || payload.rule.trim() === '') {
        return {
          code: 'COMPILE_INVALID_METADATA',
          message: `Empty rule in PATCH_METADATA at path "${command.path}"`,
          path: command.path,
        };
      }
      const parseResult = this.parser.parse(payload.rule);
      if (!parseResult.ok) {
        return {
          code: 'COMPILE_INVALID_METADATA',
          message: `Invalid rule syntax: ${parseResult.error.message}`,
          path: command.path,
        };
      }
    }
    return null;
  }

  protected assertValidCommand(command: ActionCommand): void {
    const validationError = this.validateCommand(command);
    if (validationError && command.type === 'PATCH_METADATA') {
      throw new Error(`Invalid PATCH_METADATA: ${validationError.message}`);
    }
  }

  protected emit(changeSet: ChangeSet): void {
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
    return this.blackboard;
  }

  getFunctionRegistry(): IFunctionRegistry {
    return this.functionRegistry;
  }

  isCompiled(): boolean {
    return this.compiled;
  }
}

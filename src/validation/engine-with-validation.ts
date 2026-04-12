import { InMemoryBlackboard } from '../core/blackboard';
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
  EngineValue,
} from '../core/model';
import { IBlackboard } from '../core/model';
import { FunctionRegistry, IFunctionRegistry } from '../core/registry';
import { TransactionCoordinator } from '../core/transaction';
import { DependencyGraph, extractDependencies } from '../graph/dependency-graph';
import { Evaluator } from '../parser/evaluator';
import { Parser } from '../parser/parser';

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
  validationRules: Map<string, ValidationRule[]>;
}

interface ValidationRule {
  path: string;
  rule: string;
  message: string;
  severity: 'error' | 'warning';
}

export interface ValidationResult {
  path: string;
  valid: boolean;
  errors: Array<{ message: string; rule: string }>;
  warnings: Array<{ message: string; rule: string }>;
}

export class EavEngineWithValidation implements IEavEngine, IExecutionEngine {
  private blackboard: IBlackboard;
  private transactionCoordinator: TransactionCoordinator;
  private functionRegistry: IFunctionRegistry;
  private schema: EavSchema = {};
  private compiled = false;
  private listeners: Set<(cs: ChangeSet) => void> = new Set();
  private plugins: EavPlugin[] = [];
  private pluginContexts: Map<EavPlugin, EngineContext> = new Map();

  // Rule engine components
  private parser: Parser;
  private evaluator: Evaluator;
  private dependencyGraph: DependencyGraph;
  private compiledFields: Map<string, CompiledField> = new Map();

  // Track pending changes during transaction for recomputation
  private pendingContext: Record<string, ValueNode> = {};

  // Validation tracking
  private validationRules: Map<string, ValidationRule[]> = new Map();
  private validationListeners: Set<(results: ValidationResult[]) => void> = new Set();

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

  compile(schema: EavSchema): void {
    if (!this.functionRegistry.isFrozen()) {
      this.functionRegistry.freeze();
    }

    this.clearState();
    this.validateSchema(schema);
    this.schema = { ...schema };

    // Compile each field
    for (const [path, field] of Object.entries(schema)) {
      this.compileField(path, field);
    }

    const cycles = this.dependencyGraph.detectCycles();
    if (cycles.length > 0) {
      throw new Error(
        `COMPILE_CYCLE_DETECTED: Cycles detected: ${cycles.map((c) => c.join(' -> ')).join(', ')}`,
      );
    }

    this.initializeComputedValues();
    this.initializeValidationRules();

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
      this.runValidations();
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
      this.runValidations();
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

  subscribeToValidations(listener: (results: ValidationResult[]) => void): () => void {
    this.validationListeners.add(listener);
    return () => this.validationListeners.delete(listener);
  }

  validateField(path: string): ValidationResult {
    const rules = this.validationRules.get(path) || [];
    const valueNode = this.blackboard.get(path);

    const errors: Array<{ message: string; rule: string }> = [];
    const warnings: Array<{ message: string; rule: string }> = [];

    if (!valueNode || valueNode.kind !== 'value') {
      return { path, valid: true, errors, warnings };
    }

    const context = this.blackboard.snapshot();
    return this.evaluateValidationRules(path, rules, context);
  }

  validateFieldValue(path: string, value: EngineValue): ValidationResult {
    const rules = this.validationRules.get(path) || [];
    const context: Record<string, ValueNode> = {
      ...this.blackboard.snapshot(),
      [path]: { kind: 'value', value },
    };
    return this.evaluateValidationRules(path, rules, context);
  }

  private evaluateValidationRules(
    path: string,
    rules: ValidationRule[],
    context: Record<string, ValueNode>,
  ): ValidationResult {
    const errors: Array<{ message: string; rule: string }> = [];
    const warnings: Array<{ message: string; rule: string }> = [];

    for (const rule of rules) {
      const parseResult = this.parser.parse(rule.rule);
      if (!parseResult.ok) continue;

      const evalResult = this.evaluator.evaluate(parseResult.node, context);

      if (!evalResult.ok) {
        if (rule.severity === 'error') {
          errors.push({ message: rule.message, rule: rule.rule });
        } else {
          warnings.push({ message: rule.message, rule: rule.rule });
        }
      } else if (evalResult.value === false) {
        if (rule.severity === 'error') {
          errors.push({ message: rule.message, rule: rule.rule });
        } else {
          warnings.push({ message: rule.message, rule: rule.rule });
        }
      }
    }

    return {
      path,
      valid: errors.length === 0,
      errors,
      warnings,
    };
  }

  private runValidations(): void {
    const results: ValidationResult[] = [];

    for (const path of this.validationRules.keys()) {
      results.push(this.validateField(path));
    }

    for (const listener of this.validationListeners) {
      try {
        listener(results);
      } catch (error) {
        console.error('Validation listener error:', error);
      }
    }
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
    this.validationListeners.clear();
    this.compiled = false;
    this.schema = {};
    this.clearState();
  }

  private clearState(): void {
    const snapshot = this.blackboard.snapshot();
    for (const path of Object.keys(snapshot)) {
      this.blackboard.delete(path);
    }

    this.compiledFields.clear();
    this.dependencyGraph = new DependencyGraph();
    this.pendingContext = {};
    this.validationRules.clear();
  }

  private initializeValidationRules(): void {
    this.validationRules.clear();

    for (const [path, field] of Object.entries(this.schema)) {
      this.updateValidationRulesForPath(path, field);
    }
  }

  private compileField(path: string, field: EavField, initializeValue: boolean = true): void {
    const compiled: CompiledField = {
      path,
      field,
      dependencies: [],
    };

    if (field.rule) {
      const parseResult = this.parser.parse(field.rule);
      if (!parseResult.ok) {
        throw new Error(
          `COMPILE_INVALID_SYNTAX: Failed to parse rule at "${path}": ${parseResult.error.message}`,
        );
      }
      compiled.ruleAST = parseResult;
      compiled.dependencies = extractDependencies(parseResult.node);

      this.dependencyGraph.register(path, compiled.dependencies);
    }

    this.compiledFields.set(path, compiled);

    if (initializeValue && field.value !== undefined) {
      this.blackboard.set(path, { kind: 'value', value: field.value });
    }
  }

  private recompileField(path: string, field: EavField): void {
    this.dependencyGraph.unregister(path);
    this.compiledFields.delete(path);
    this.compileField(path, field, false);

    if (field.rule && this.compiledFields.get(path)?.ruleAST?.ok) {
      this.recomputeField(path);
    }
  }

  private initializeComputedValues(): void {
    const fieldsWithRules = Array.from(this.compiledFields.values()).filter((f) => f.ruleAST?.ok);

    const paths = fieldsWithRules.map((f) => f.path);
    const executionOrder = this.dependencyGraph.getExecutionPlan(paths);

    for (const path of executionOrder) {
      const compiled = this.compiledFields.get(path);
      if (compiled?.ruleAST?.ok) {
        this.recomputeField(path);
      }
    }
  }

  private applyCommandWithRecomputation(command: ActionCommand): void {
    if (command.type === 'SET_VALUE') {
      this.pendingContext[command.path] = {
        kind: 'value',
        value: command.payload,
      };
    } else if (command.type === 'PATCH_METADATA') {
      const existingField = this.schema[command.path] || {};
      const newField: EavField = {
        ...existingField,
        ...command.payload,
      };

      this.schema[command.path] = newField;
      this.updateValidationRulesForPath(command.path, newField);
      this.recompileField(command.path, newField);

      if (command.payload.value !== undefined) {
        this.pendingContext[command.path] = {
          kind: 'value',
          value: command.payload.value,
        };
      }
    }

    this.transactionCoordinator.applyCommand(command);

    if (command.type === 'SET_VALUE' || command.type === 'PATCH_METADATA') {
      const changedPath = command.path;
      this.recomputeDependents(changedPath);
    }
  }

  private recomputeDependents(changedPath: string): void {
    const executionPlan = this.dependencyGraph.getExecutionPlan([changedPath]);

    for (const path of executionPlan) {
      if (path !== changedPath) {
        this.recomputeField(path);
      }
    }
  }

  private recomputeField(path: string): void {
    const compiled = this.compiledFields.get(path);
    if (!compiled?.ruleAST?.ok) return;

    const context: Record<string, ValueNode> = {
      ...this.blackboard.snapshot(),
      ...this.pendingContext,
    };

    const result = this.evaluator.evaluate(compiled.ruleAST.node, context);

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

  private createStateBackup(): EngineStateBackup {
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
      validationRules: this.cloneValidationRules(this.validationRules),
    };
  }

  private restoreStateBackup(backup: EngineStateBackup): void {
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
    this.validationRules = this.cloneValidationRules(backup.validationRules);
  }

  private cloneCompiledField(compiled: CompiledField): CompiledField {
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

  private validateSchema(schema: EavSchema): void {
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

  private validateCommand(command: ActionCommand): EvalError | null {
    switch (command.type) {
      case 'PATCH_METADATA':
        return this.validatePatchMetadata(command);
      default:
        return null;
    }
  }

  private validatePatchMetadata(command: PatchMetadataCommand): EvalError | null {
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

  private assertValidCommand(command: ActionCommand): void {
    const validationError = this.validateCommand(command);
    if (validationError && command.type === 'PATCH_METADATA') {
      throw new Error(`Invalid PATCH_METADATA: ${validationError.message}`);
    }
  }

  private updateValidationRulesForPath(path: string, field: EavField): void {
    if (!field.validations || field.validations.length === 0) {
      this.validationRules.delete(path);
      return;
    }

    const rules: ValidationRule[] = field.validations.map((v) => ({
      path,
      rule: v.rule,
      message: v.message,
      severity: v.severity ?? 'error',
    }));
    this.validationRules.set(path, rules);
  }

  private cloneValidationRules(
    source: Map<string, ValidationRule[]>,
  ): Map<string, ValidationRule[]> {
    const copy = new Map<string, ValidationRule[]>();
    for (const [path, rules] of source.entries()) {
      copy.set(
        path,
        rules.map((rule) => ({
          path: rule.path,
          rule: rule.rule,
          message: rule.message,
          severity: rule.severity,
        })),
      );
    }
    return copy;
  }

  private emit(changeSet: ChangeSet): void {
    for (const listener of this.listeners) {
      try {
        listener(changeSet);
      } catch (error) {
        console.error('ChangeSet listener error:', error);
      }
    }
  }

  private generateTransactionId(): string {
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

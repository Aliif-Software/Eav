import { CommandType, ErrorCode, ValidationRuleName } from '../constants';
import { EavEngine, type EngineOptions, type EngineStateBackup } from '../core/engine';
import { EavProtocolError } from '../core/errors';
import {
  EavSchema,
  EavField,
  ActionCommand,
  ChangeSet,
  CompileOptions,
  EngineValue,
  ExportedEngineState,
  IBlackboard,
  PrecisionMode,
  RemoveItemCommand,
  ValueNode,
} from '../core/model';
import type { IFunctionRegistry } from '../core/registry';
import { cloneValue, valuesEqual } from '../core/transaction';
import { extractDependencies } from '../graph/dependency-graph';
import type { ParseResult } from '../parser/ast';
import type { AuthoringSchema, SchemaTransformOptions } from '../schema';

export type CustomValidatorFn = (
  value: EngineValue | undefined,
  context: { path: string; engine: EavEngineWithValidation },
) => boolean;

interface ValidationRule {
  path: string;
  rule: string;
  message: string;
  severity: 'error' | 'warning';
  ast?: ParseResult;
  rawDependencies?: string[];
}

export interface FieldSlice {
  readonly path: string;
  readonly value: EngineValue | undefined;
  readonly visible: boolean;
  readonly validation: ValidationResult | undefined;
  readonly isValid: boolean;
  readonly error: string | undefined;
}

export interface ValidationResult {
  path: string;
  valid: boolean;
  errors: Array<{ message: string; rule: string }>;
  warnings: Array<{ message: string; rule: string }>;
}

export interface ValidationSummary {
  valid: boolean;
  results: ValidationResult[];
  errorsByPath: Record<string, string[]>;
}

export interface AsyncValidationSource {
  waitForPending(): Promise<ValidationResult[]>;
  getResolvedResults(): ValidationResult[];
  cancelAllPending?(): void;
  invalidateForChangeSet?(changeSet: ChangeSet): void;
}

interface ValidationStateBackup extends EngineStateBackup {
  validationRules: Map<string, ValidationRule[]>;
}

function validationMessagesEqual(
  left: ReadonlyArray<{ message: string; rule: string }>,
  right: ReadonlyArray<{ message: string; rule: string }>,
): boolean {
  if (left.length !== right.length) return false;
  for (let i = 0; i < left.length; i++) {
    const a = left[i];
    const b = right[i];
    if (!a || !b || a.message !== b.message || a.rule !== b.rule) return false;
  }
  return true;
}

function validationResultEqual(
  left: ValidationResult | undefined,
  right: ValidationResult | undefined,
): boolean {
  if (left === right) return true;
  if (!left || !right) return false;
  return (
    left.path === right.path &&
    left.valid === right.valid &&
    validationMessagesEqual(left.errors, right.errors) &&
    validationMessagesEqual(left.warnings, right.warnings)
  );
}

export class EavEngineWithValidation extends EavEngine {
  private validationRules: Map<string, ValidationRule[]> = new Map();
  private validationListeners: Set<(results: ValidationResult[]) => void> = new Set();
  private customValidators: Map<string, CustomValidatorFn> = new Map();
  private asyncValidationSource: AsyncValidationSource | null = null;
  private readonly fieldSliceCache = new Map<string, FieldSlice>();

  constructor(blackboard?: IBlackboard, registry?: IFunctionRegistry, options?: EngineOptions) {
    super(blackboard, registry, options);
    this.registerValidator(
      ValidationRuleName.Required,
      (value) => value !== undefined && value !== null && value !== '',
    );
    this.registerValidator(ValidationRuleName.RequiredTrue, (value) => value === true);
    this.registerValidator(ValidationRuleName.Email, (value) => {
      if (value === undefined || value === null || value === '') return true;
      if (typeof value !== 'string') return false;
      return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
    });
  }

  /** Register a named pluggable validator (e.g. 'phone', 'iban', 'uuid'). */
  registerValidator(name: string, validate: CustomValidatorFn): void {
    const key = name.trim();
    if (!key) {
      throw new EavProtocolError(ErrorCode.InvalidValidatorName, 'Validator name cannot be empty');
    }
    this.customValidators.set(key, validate);
  }

  hasValidator(name: string): boolean {
    return this.customValidators.has(name.trim());
  }

  compile(
    schema: EavSchema | AuthoringSchema,
    options?: CompileOptions & SchemaTransformOptions,
  ): void {
    this.fieldSliceCache.clear();
    super.compile(schema, options);
    this.initializeValidationRules();
  }

  override importState(state: ExportedEngineState): ChangeSet {
    this.asyncValidationSource?.cancelAllPending?.();
    return super.importState(state);
  }

  override destroy(): void {
    this.asyncValidationSource?.cancelAllPending?.();
    this.asyncValidationSource = null;
    this.validationRules.clear();
    this.validationListeners.clear();
    this.fieldSliceCache.clear();
    super.destroy();
  }

  protected override emit(changeSet: ChangeSet): void {
    this.asyncValidationSource?.invalidateForChangeSet?.(changeSet);
    this.runValidations();
    super.emit(changeSet);
  }

  validateField(path: string): ValidationResult {
    if (this.isCompiled() && !this.isFieldVisible(path)) {
      return { path, valid: true, errors: [], warnings: [] };
    }
    const rules = this.validationRules.get(path);
    if (!rules || rules.length === 0) {
      return { path, valid: true, errors: [], warnings: [] };
    }

    const node = this.getBlackboard().get(path);
    const value = node?.kind === 'value' ? node.value : undefined;

    return this.evaluateRules(path, value, rules);
  }

  validateFieldValue(path: string, value: EngineValue): ValidationResult {
    const rules = this.validationRules.get(path);
    if (!rules || rules.length === 0) {
      return { path, valid: true, errors: [], warnings: [] };
    }

    return this.evaluateRules(path, value, rules);
  }

  validateAll(): ValidationResult[] {
    const results: ValidationResult[] = [];
    for (const path of this.validationRules.keys()) {
      results.push(this.validateField(path));
    }
    return results;
  }

  validatePaths(paths: readonly string[]): ValidationResult[] {
    const seen = new Set<string>();
    const results: ValidationResult[] = [];
    for (const path of paths) {
      if (seen.has(path)) continue;
      seen.add(path);
      results.push(this.validateField(path));
    }
    return results;
  }

  validateSubtree(prefix: string): ValidationResult[] {
    const dotPrefix = `${prefix}.`;
    const bracketPrefix = `${prefix}[`;
    const results: ValidationResult[] = [];
    for (const path of this.validationRules.keys()) {
      if (path === prefix || path.startsWith(dotPrefix) || path.startsWith(bracketPrefix)) {
        results.push(this.validateField(path));
      }
    }
    return results;
  }

  setAsyncValidationSource(source: AsyncValidationSource | null): void {
    this.asyncValidationSource = source;
  }

  clearAsyncValidationSource(source: AsyncValidationSource): void {
    if (this.asyncValidationSource === source) {
      this.asyncValidationSource = null;
    }
  }

  private getMergedFieldValidation(path: string): ValidationResult {
    const syncResult = this.validateField(path);
    if (this.isCompiled() && !this.isFieldVisible(path)) {
      return syncResult;
    }
    const asyncResults = this.asyncValidationSource?.getResolvedResults() ?? [];
    const asyncForPath = asyncResults.find((result) => result.path === path);
    if (!asyncForPath) return syncResult;
    return {
      path,
      valid: syncResult.valid && asyncForPath.valid,
      errors: [...syncResult.errors, ...asyncForPath.errors],
      warnings: [...syncResult.warnings, ...asyncForPath.warnings],
    };
  }

  getValidationResults(): ValidationResult[] {
    const asyncResults = this.asyncValidationSource?.getResolvedResults() ?? [];
    const byPath = new Map<string, ValidationResult>();
    for (const result of this.validateAll()) byPath.set(result.path, result);
    for (const result of asyncResults) {
      if (this.isCompiled() && !this.isFieldVisible(result.path)) continue;
      const existing = byPath.get(result.path);
      if (!existing) {
        byPath.set(result.path, result);
        continue;
      }
      byPath.set(result.path, {
        ...existing,
        valid: existing.valid && result.valid,
        errors: [...existing.errors, ...result.errors],
        warnings: [...existing.warnings, ...result.warnings],
      });
    }
    return [...byPath.values()];
  }

  async getValidationSummary(): Promise<ValidationSummary> {
    if (this.asyncValidationSource) await this.asyncValidationSource.waitForPending();
    const results = this.getValidationResults();
    const errorsByPath: Record<string, string[]> = {};
    for (const result of results) {
      if (!result.valid) {
        errorsByPath[result.path] = result.errors.map((error) => error.message);
      }
    }
    return {
      valid: results.every((result) => result.valid),
      results,
      errorsByPath,
    };
  }

  getValidationState(path: string): ValidationResult | undefined {
    return this.getMergedFieldValidation(path);
  }

  subscribeToValidations(listener: (results: ValidationResult[]) => void): () => void {
    this.validationListeners.add(listener);
    return () => this.validationListeners.delete(listener);
  }

  /**
   * Field-scoped, referentially stable slice for fine-grained React subscriptions. Compares only
   * this field's value, visibility, and merged sync+async validation state.
   */
  getFieldSlice(path: string): FieldSlice {
    const compiled = this.isCompiled();
    const node = this.blackboard.get(path);
    const value = node?.kind === 'value' ? node.value : undefined;
    const visible = compiled ? this.isFieldVisible(path) : true;
    const validation = compiled ? this.getMergedFieldValidation(path) : undefined;
    const error = validation?.errors[0]?.message;
    const isValid = validation ? validation.valid : true;

    const cached = this.fieldSliceCache.get(path);
    if (
      cached &&
      cached.visible === visible &&
      cached.isValid === isValid &&
      cached.error === error &&
      valuesEqual(cached.value, value) &&
      validationResultEqual(cached.validation, validation)
    ) {
      return cached;
    }

    const slice: FieldSlice = Object.freeze({
      path,
      value: value !== undefined ? cloneValue(value) : undefined,
      visible,
      validation,
      isValid,
      error,
    });
    this.fieldSliceCache.set(path, slice);
    return slice;
  }

  /** Pushes merged validation results to subscribers without emitting a state ChangeSet (I5). */
  notifyValidationListeners(): void {
    const results = this.getValidationResults();
    for (const listener of Array.from(this.validationListeners)) {
      try {
        listener(results);
      } catch (error) {
        console.error('Validation listener error:', error);
      }
    }
  }

  protected compileField(path: string, field: EavField, initializeValue: boolean = true): void {
    super.compileField(path, field, initializeValue);
    this.updateValidationRulesForPath(path, field);
  }

  protected recompileField(path: string, field: EavField): void {
    super.recompileField(path, field);
    this.updateValidationRulesForPath(path, field);
  }

  protected override handleRemoveItem(command: RemoveItemCommand): string[] {
    const removed = super.handleRemoveItem(command);
    for (const path of removed) {
      this.validationRules.delete(path);
    }
    return removed;
  }

  protected override onUndoRemoveField(path: string): void {
    this.validationRules.delete(path);
  }

  protected override onUndoRestoreField(path: string, field: EavField): void {
    this.updateValidationRulesForPath(path, field);
  }

  protected applyCommandWithRecomputation(command: ActionCommand): void {
    super.applyCommandWithRecomputation(command);

    if (command.type === CommandType.PatchMetadata && command.payload.validations !== undefined) {
      const existing = this.schema[command.path] || {};
      this.updateValidationRulesForPath(command.path, {
        ...existing,
        validations: command.payload.validations,
      });
    }
  }

  protected createStateBackup(): ValidationStateBackup {
    const base = super.createStateBackup();
    return {
      ...base,
      validationRules: this.cloneValidationRules(this.validationRules),
    };
  }

  protected restoreStateBackup(backup: EngineStateBackup | ValidationStateBackup): void {
    super.restoreStateBackup(backup);
    if ('validationRules' in backup && backup.validationRules) {
      this.validationRules = this.cloneValidationRules(backup.validationRules);
    }
  }

  private cloneValidationRules(
    source: Map<string, ValidationRule[]>,
  ): Map<string, ValidationRule[]> {
    const copy = new Map<string, ValidationRule[]>();
    for (const [path, rules] of source.entries()) {
      copy.set(
        path,
        rules.map((rule) => ({ ...rule })),
      );
    }
    return copy;
  }

  private initializeValidationRules(): void {
    this.validationRules.clear();
    for (const [path, field] of Object.entries(this.schema)) {
      this.updateValidationRulesForPath(path, field);
    }
  }

  private updateValidationRulesForPath(path: string, field: EavField): void {
    if (!field.validations || field.validations.length === 0) {
      this.validationRules.delete(path);
      return;
    }

    const rules: ValidationRule[] = field.validations.map((v) => {
      const isNamedValidator = this.customValidators.has(v.rule.trim());
      if (isNamedValidator) {
        return {
          path,
          rule: v.rule,
          message: v.message,
          severity: v.severity ?? 'error',
        };
      }
      const ast = this.parser.parse(v.rule);
      return {
        path,
        rule: v.rule,
        message: v.message,
        severity: v.severity ?? 'error',
        ast,
        ...(ast.ok ? { rawDependencies: extractDependencies(ast.node) } : {}),
      };
    });
    this.validationRules.set(path, rules);
  }

  private evaluateRules(
    path: string,
    value: EngineValue | undefined,
    rules: ValidationRule[],
  ): ValidationResult {
    const errors: Array<{ message: string; rule: string }> = [];
    const warnings: Array<{ message: string; rule: string }> = [];

    for (const rule of rules) {
      const isValid = this.evaluateValidationRule(rule, value);
      if (!isValid) {
        const error = { message: rule.message, rule: rule.rule };
        if (rule.severity === 'warning') {
          warnings.push(error);
        } else {
          errors.push(error);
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

  private evaluateValidationRule(rule: ValidationRule, value: EngineValue | undefined): boolean {
    const customValidator = this.customValidators.get(rule.rule.trim());
    if (customValidator) {
      return customValidator(value, { path: rule.path, engine: this });
    }

    const parseResult = rule.ast ?? this.parser.parse(rule.rule);
    if (!parseResult.ok) {
      return false;
    }

    const rawDeps = rule.rawDependencies ?? extractDependencies(parseResult.node);
    const context: Record<string, ValueNode> = this.buildScopedEvaluationContext(
      rule.path,
      rawDeps.includes(rule.path) ? rawDeps : [...rawDeps, rule.path],
      true,
    );

    if (value !== undefined) {
      const valueNode: ValueNode = { kind: 'value', value };
      context[rule.path] = valueNode;
      context['value'] = valueNode;
      const itemMatch = rule.path.match(/^(.*\[\d+\])\.(.+)$/);
      if (itemMatch?.[2] && !(itemMatch[2] in this.schema)) {
        context[itemMatch[2]] = valueNode;
      }
    } else {
      const existing = context[rule.path];
      if (existing?.kind === 'value') {
        context['value'] = existing;
      }
    }

    const selectedEvaluator = this.resolveValidationEvaluator(rule.path, rawDeps);
    const result = selectedEvaluator.evaluate(parseResult.node, context);
    if (!result.ok) {
      return false;
    }

    return Boolean(result.value);
  }

  private resolveValidationEvaluator(path: string, rawDeps: readonly string[]) {
    if (!this.decimalEvaluator) return this.evaluator;
    if (this.compiledFields.get(path)?.field.precision === PrecisionMode.Decimal) {
      return this.decimalEvaluator;
    }
    const deps = this.canonicalizeDependencies(path, [...rawDeps]);
    const usesDecimal = deps.some(
      (dep) => this.compiledFields.get(dep)?.field.precision === PrecisionMode.Decimal,
    );
    return usesDecimal ? this.decimalEvaluator : this.evaluator;
  }

  private runValidations(): void {
    if (this.validationListeners.size === 0) return;

    const results = this.getValidationResults();
    for (const listener of Array.from(this.validationListeners)) {
      try {
        listener(results);
      } catch (error) {
        console.error('Validation listener error:', error);
      }
    }
  }
}

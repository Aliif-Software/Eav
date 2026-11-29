import { CommandType, ValidationRuleName } from '../constants';
import { EavEngine, type EngineStateBackup } from '../core/engine';
import {
  EavSchema,
  EavField,
  ActionCommand,
  ChangeSet,
  CompileOptions,
  EngineValue,
  IBlackboard,
  RemoveItemCommand,
  ValueNode,
} from '../core/model';
import type { IFunctionRegistry } from '../core/registry';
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
}

interface ValidationStateBackup extends EngineStateBackup {
  validationRules: Map<string, ValidationRule[]>;
}

export class EavEngineWithValidation extends EavEngine {
  private validationRules: Map<string, ValidationRule[]> = new Map();
  private validationListeners: Set<(results: ValidationResult[]) => void> = new Set();
  private customValidators: Map<string, CustomValidatorFn> = new Map();
  private asyncValidationSource: AsyncValidationSource | null = null;

  constructor(blackboard?: IBlackboard, registry?: IFunctionRegistry) {
    super(blackboard, registry);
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
      throw new Error('Validator name cannot be empty');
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
    super.compile(schema, options);
    this.initializeValidationRules();
  }

  protected override emit(changeSet: ChangeSet): void {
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

  setAsyncValidationSource(source: AsyncValidationSource | null): void {
    this.asyncValidationSource = source;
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
    return this.validateField(path);
  }

  subscribeToValidations(listener: (results: ValidationResult[]) => void): () => void {
    this.validationListeners.add(listener);
    return () => this.validationListeners.delete(listener);
  }

  protected compileField(path: string, field: EavField, initializeValue: boolean = true): void {
    super.compileField(path, field, initializeValue);
    this.updateValidationRulesForPath(path, field);
  }

  protected recompileField(path: string, field: EavField): void {
    super.recompileField(path, field);
    this.updateValidationRulesForPath(path, field);
  }

  protected handleRemoveItem(command: RemoveItemCommand): void {
    const itemSchema = this.schema[command.path]?.collection?.itemSchema;
    super.handleRemoveItem(command);
    if (itemSchema) {
      for (const fieldName of Object.keys(itemSchema)) {
        this.validationRules.delete(`${command.path}[${command.index}].${fieldName}`);
      }
    }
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
      this.validationRules = backup.validationRules;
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
      return {
        path,
        rule: v.rule,
        message: v.message,
        severity: v.severity ?? 'error',
        ...(isNamedValidator ? {} : { ast: this.parser.parse(v.rule) }),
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

    const context: Record<string, ValueNode> = {
      ...this.buildEvaluationContext(rule.path),
    };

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

    const result = this.evaluator.evaluate(parseResult.node, context);
    if (!result.ok) {
      return false;
    }

    return Boolean(result.value);
  }

  private runValidations(): void {
    if (this.validationListeners.size === 0) return;

    const results = this.validateAll();
    for (const listener of this.validationListeners) {
      try {
        listener(results);
      } catch (error) {
        console.error('Validation listener error:', error);
      }
    }
  }
}

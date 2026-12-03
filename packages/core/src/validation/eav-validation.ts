import { ErrorCode, ValidationRuleName } from '../constants';
import type { EavEngine } from '../core/engine';
import { type EngineInternalHost, getEngineInternalHost } from '../core/engine-internal';
import { EavProtocolError } from '../core/errors';
import type { ChangeSet, EavField, EavSchema, EngineValue } from '../core/model';
import { cloneValue, valuesEqual } from '../core/transaction';
import { extractDependencies } from '../graph/dependency-graph';
import type { ParseResult } from '../parser/ast';

export type CustomValidatorFn = (
  value: EngineValue | undefined,
  context: { path: string; engine: EavEngine },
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

/**
 * Composed validation runtime that attaches to any `EavEngine` via its internal lifecycle seam.
 * Evaluates synchronous validation rules, merges async validation results, and exposes cached
 * per-field slices without subclassing `EavEngine`.
 */
export class EavValidation {
  readonly engine: EavEngine;
  private readonly host: EngineInternalHost;
  private readonly validationRules: Map<string, ValidationRule[]> = new Map();
  private readonly validationListeners: Set<(results: ValidationResult[]) => void> = new Set();
  private readonly customValidators: Map<string, CustomValidatorFn> = new Map();
  private readonly fieldSliceCache = new Map<string, FieldSlice>();
  private asyncValidationSource: AsyncValidationSource | null = null;
  private detachObserver: (() => void) | null = null;

  constructor(engine: EavEngine) {
    this.engine = engine;
    this.host = getEngineInternalHost(engine);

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

    this.detachObserver = this.host.attachLifecycleObserver({
      onCompile: (schema) => {
        this.fieldSliceCache.clear();
        this.initializeValidationRules(schema);
      },
      onFieldCompiled: (path, field) => {
        this.updateValidationRulesForPath(path, field);
      },
      onFieldRemoved: (path) => {
        this.validationRules.delete(path);
        this.fieldSliceCache.delete(path);
      },
      onSchemaRestored: (schema) => {
        this.initializeValidationRules(schema);
        for (const cachedPath of this.fieldSliceCache.keys()) {
          if (!(cachedPath in schema)) {
            this.fieldSliceCache.delete(cachedPath);
          }
        }
      },
      onBeforeImportState: () => {
        this.asyncValidationSource?.cancelAllPending?.();
      },
      onBeforeEmit: (changeSet) => {
        this.asyncValidationSource?.invalidateForChangeSet?.(changeSet);
        this.runValidations();
      },
      onDestroy: () => {
        this.disposeInternal();
      },
    });

    if (engine.isCompiled()) {
      this.initializeValidationRules(engine.getSchema());
    }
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

  validateField(path: string): ValidationResult {
    if (this.engine.isCompiled() && !this.engine.isFieldVisible(path)) {
      return { path, valid: true, errors: [], warnings: [] };
    }
    const rules = this.validationRules.get(path);
    if (!rules || rules.length === 0) {
      return { path, valid: true, errors: [], warnings: [] };
    }

    const node = this.host.getRawBlackboardNode(path);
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

  getValidationResults(): ValidationResult[] {
    const asyncResults = this.asyncValidationSource?.getResolvedResults() ?? [];
    const byPath = new Map<string, ValidationResult>();
    for (const result of this.validateAll()) byPath.set(result.path, result);
    for (const result of asyncResults) {
      if (this.engine.isCompiled() && !this.engine.isFieldVisible(result.path)) continue;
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
   * Field-scoped, referentially stable slice for fine-grained UI subscriptions. Compares only this
   * field's value, visibility, and merged sync+async validation state.
   */
  getFieldSlice(path: string): FieldSlice {
    const compiled = this.engine.isCompiled();
    const node = this.host.getRawBlackboardNode(path);
    const value = node?.kind === 'value' ? node.value : undefined;
    const visible = compiled ? this.engine.isFieldVisible(path) : true;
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

  destroy(): void {
    this.disposeInternal();
  }

  private disposeInternal(): void {
    this.detachObserver?.();
    this.detachObserver = null;
    this.asyncValidationSource?.cancelAllPending?.();
    this.asyncValidationSource = null;
    this.validationRules.clear();
    this.validationListeners.clear();
    this.fieldSliceCache.clear();
  }

  private getMergedFieldValidation(path: string): ValidationResult {
    const syncResult = this.validateField(path);
    if (this.engine.isCompiled() && !this.engine.isFieldVisible(path)) {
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

  private initializeValidationRules(schema: Readonly<EavSchema>): void {
    this.validationRules.clear();
    for (const [path, field] of Object.entries(schema)) {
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
      const ast = this.host.parseExpression(v.rule);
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
      const validatorValue = Array.isArray(value) ? cloneValue(value) : value;
      return customValidator(validatorValue, { path: rule.path, engine: this.engine });
    }

    const parseResult = rule.ast ?? this.host.parseExpression(rule.rule);
    if (!parseResult.ok) {
      return false;
    }

    const rawDeps = rule.rawDependencies ?? extractDependencies(parseResult.node);
    const result = this.host.evaluateFieldExpression(rule.path, parseResult.node, rawDeps, value);
    if (!result.ok) {
      return false;
    }

    return Boolean(result.value);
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

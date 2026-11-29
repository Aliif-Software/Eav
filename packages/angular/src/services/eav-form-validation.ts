import {
  ValidationRuleName,
  type EavField,
  type EngineValue,
  type ValidationResult,
} from '@aliifsoftware/eav-core';
import { ValidationError, emailError, requiredError } from '@angular/forms/signals';

import { EavFieldType } from '../constants';
import type { NgEavField } from '../schema-transform';
import type { EavFormValue } from './eav-form.types';

interface ValidationRuleSpec {
  rule: string;
  message: string;
  severity?: 'error' | 'warning';
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const STRICT_RANGE_PATTERN = /value\s*[><]\s*/;

/** Minimal engine/schema access needed to translate EAV rules into Signal Form errors. */
export interface EavValidationDeps {
  isCompiled(): boolean;
  resolveField(path: string): NgEavField | undefined;
  getCoreField(path: string): EavField | undefined;
  validateFieldValue(path: string, value: EngineValue): ValidationResult;
  toNumberOrNull(value: unknown): number | null;
}

/** Translates authoring-schema validation rules into `@angular/forms/signals` errors. */
export class EavFormValidation {
  constructor(private readonly deps: EavValidationDeps) {}

  isFieldRequired(path: string): boolean {
    return this.getValidationsForPath(path).some(
      (v) =>
        v.rule.trim() === ValidationRuleName.Required ||
        v.rule.trim() === ValidationRuleName.RequiredTrue,
    );
  }

  getValidationsForPath(path: string): ValidationRuleSpec[] {
    return (
      this.deps.resolveField(path)?.validations ?? this.deps.getCoreField(path)?.validations ?? []
    );
  }

  evaluateFieldErrors(
    path: string,
    rawValue: EavFormValue,
  ): ValidationError.WithoutFieldTree[] | undefined {
    if (!this.deps.isCompiled()) return undefined;
    const validations = this.getValidationsForPath(path);
    if (validations.length === 0) return undefined;

    const errors: ValidationError.WithoutFieldTree[] = [];
    for (const validation of validations) {
      errors.push(...this.evaluateSingleRule(path, rawValue, validation));
    }
    return errors.length > 0 ? errors : undefined;
  }

  coerceEngineValue(path: string, value: unknown): EngineValue {
    if (value === undefined) return null;
    if (Array.isArray(value)) return value as EngineValue;

    const field = this.deps.resolveField(path);
    if (field?.type === EavFieldType.Number) {
      return this.deps.toNumberOrNull(value);
    }
    if (field?.type === EavFieldType.Checkbox) {
      return Boolean(value);
    }
    if (
      value === null ||
      typeof value === 'string' ||
      typeof value === 'number' ||
      typeof value === 'boolean'
    ) {
      return value;
    }
    return String(value);
  }

  private evaluateSingleRule(
    path: string,
    rawValue: EavFormValue,
    validation: ValidationRuleSpec,
  ): ValidationError.WithoutFieldTree[] {
    if ((validation.severity ?? 'error') === 'warning') return [];

    const rule = validation.rule.trim();
    if (rule === ValidationRuleName.Required) {
      return this.isEmptyValue(rawValue) ? [requiredError({ message: validation.message })] : [];
    }
    if (rule === ValidationRuleName.RequiredTrue) {
      return rawValue === true ? [] : [requiredError({ message: validation.message })];
    }
    if (rule === ValidationRuleName.Email) {
      if (this.isEmptyValue(rawValue)) return [];
      const isValid = typeof rawValue === 'string' && EMAIL_PATTERN.test(rawValue);
      return isValid ? [] : [emailError({ message: validation.message })];
    }

    const result = this.deps.validateFieldValue(path, this.coerceEngineValue(path, rawValue));
    const isViolated = result.errors.some((e) => e.rule.trim() === rule);
    if (!isViolated) return [];

    const errors: ValidationError.WithoutFieldTree[] = [
      { kind: 'eav', message: validation.message },
    ];
    if (STRICT_RANGE_PATTERN.test(rule)) {
      errors.push({ kind: 'eavRange', message: validation.message });
    }
    return errors;
  }

  private isEmptyValue(value: EavFormValue): boolean {
    if (value === null || value === undefined || value === '') return true;
    return typeof value === 'number' && Number.isNaN(value);
  }
}

import '@angular/compiler';
import { ValidationRuleName } from '@aliifsoftware/eav-core';
import { describe, expect, it, vi } from 'vitest';

import { EavFieldType } from '../../src/constants';
import type { NgEavField } from '../../src/schema-transform';
import { toNumberOrNull } from '../../src/services/eav-form-model';
import { EavFormValidation } from '../../src/services/eav-form-validation';

function createValidation(rule: string): EavFormValidation {
  return new EavFormValidation({
    isCompiled: () => true,
    resolveField: () =>
      ({
        type: EavFieldType.Checkbox,
        validations: [{ rule, message: 'msg' }],
      }) as NgEavField,
    getCoreField: () => undefined,
    validateFieldValue: () => ({ path: '', valid: true, errors: [], warnings: [] }),
    toNumberOrNull,
  });
}

describe('EavFormValidation required semantics', () => {
  it('required accepts false and rejects empty values', () => {
    expect(
      createValidation(ValidationRuleName.Required).evaluateFieldErrors('consent', false),
    ).toBeUndefined();
    expect(
      createValidation(ValidationRuleName.Required).evaluateFieldErrors('consent', ''),
    ).toHaveLength(1);
  });

  it('requiredTrue accepts only true', () => {
    expect(
      createValidation(ValidationRuleName.RequiredTrue).evaluateFieldErrors('consent', false),
    ).toHaveLength(1);
    expect(
      createValidation(ValidationRuleName.RequiredTrue).evaluateFieldErrors('consent', true),
    ).toBeUndefined();
  });

  it('invokes validateFieldValue once per field across multiple custom/expression rules', () => {
    const validateFieldValue = vi.fn(() => ({
      path: 'score',
      valid: false,
      errors: [
        { rule: 'value >= 10', message: 'Min 10', severity: 'error' as const },
        { rule: 'value > 5', message: 'Above 5', severity: 'error' as const },
      ],
      warnings: [],
    }));

    const validation = new EavFormValidation({
      isCompiled: () => true,
      resolveField: () =>
        ({
          type: EavFieldType.Number,
          validations: [
            { rule: 'value >= 10', message: 'Min 10' },
            { rule: 'value > 5', message: 'Above 5' },
            { rule: 'value <= 100', message: 'Max 100' },
          ],
        }) as NgEavField,
      getCoreField: () => undefined,
      validateFieldValue,
      toNumberOrNull,
    });

    const errors = validation.evaluateFieldErrors('score', 2);
    expect(validateFieldValue).toHaveBeenCalledTimes(1);
    expect(errors).toEqual([
      { kind: 'eav', message: 'Min 10' },
      { kind: 'eavRange', message: 'Min 10' },
      { kind: 'eav', message: 'Above 5' },
      { kind: 'eavRange', message: 'Above 5' },
    ]);
  });
});

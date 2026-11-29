import '@angular/compiler';
import { ValidationRuleName } from '@aliifsoftware/eav-core';
import { describe, expect, it } from 'vitest';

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
});

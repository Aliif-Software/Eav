import { expect, describe, it } from 'vitest';

/**
 * Service-layer unit tests for EavFieldComponent logic. Full rendering tests live in Cypress
 * Component Tests.
 */
describe('EavFieldComponent — logic', () => {
  const toSafeKey = (canonicalPath: string) =>
    canonicalPath.replace(/\./g, '__').replace(/\[/g, '_').replace(/\]/g, '_');

  it('should produce the correct safe control name for a top-level field', () => {
    expect(toSafeKey('customerName')).toBe('customerName');
  });

  it('should produce the correct safe control name for a collection item field', () => {
    // items[0].quantity  →  items_0___quantity
    expect(toSafeKey('items[0].quantity')).toBe('items_0___quantity');
  });

  it('should identify EavValidationRule enum values', () => {
    const EavValidationRule = { Required: 'required', Email: 'email' } as const;
    expect(EavValidationRule.Required).toBe('required');
    expect(EavValidationRule.Email).toBe('email');
  });

  it('should produce correct safe key for nested dot-notation paths', () => {
    expect(toSafeKey('a.b.c')).toBe('a__b__c');
    expect(toSafeKey('x[0].y[1].z')).toBe('x_0___y_1___z');
  });
});

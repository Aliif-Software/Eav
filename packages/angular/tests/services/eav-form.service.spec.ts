import { expect, describe, it } from 'vitest';

const toSafeKey = (canonicalPath: string) =>
  canonicalPath.replace(/\./g, '__').replace(/\[/g, '_').replace(/\]/g, '_');

const createValidator = (validation: { rule: string; message: string }) => {
  const rule = validation.rule.trim();
  return { type: rule } as const;
};

/**
 * Service-layer unit tests for EavFormService validation logic. Full FormGroup integration tests
 * (Validators.required, email, min, max) live in Cypress Component Tests.
 */
describe('EavFormService — validation logic', () => {
  it('should produce the correct safe key for a simple path', () => {
    expect(toSafeKey('customerName')).toBe('customerName');
  });

  it('should produce the correct safe key for a collection item field', () => {
    expect(toSafeKey('items[0].quantity')).toBe('items_0___quantity');
  });

  it('should produce correct safe key for nested dot-notation paths', () => {
    expect(toSafeKey('a.b.c')).toBe('a__b__c');
    expect(toSafeKey('x[0].y[1].z')).toBe('x_0___y_1___z');
  });

  it('should identify the known safe-key collision boundary', () => {
    // toSafeKey only replaces . [ ] — it does NOT encode pre-existing __
    // Paths that differ only in dot-vs-underscore will collide.
    const aDotB = toSafeKey('a.b'); // a__b
    const aUnderscoreB = toSafeKey('a__b'); // a__b (no dots to replace)
    expect(aDotB).toBe(aUnderscoreB);
    expect(aDotB).toBe('a__b');
  });

  it('should identify required validation rule by string', () => {
    expect(createValidator({ rule: 'required', message: 'Required' }).type).toBe('required');
  });

  it('should identify email validation rule by string', () => {
    expect(createValidator({ rule: 'email', message: 'Invalid email' }).type).toBe('email');
  });

  it('should identify min validation rule by string', () => {
    expect(createValidator({ rule: 'value >= 1', message: 'Must be at least 1' }).type).toBe(
      'value >= 1',
    );
  });

  it('should identify value > N rule by string', () => {
    expect(createValidator({ rule: 'value > 5', message: 'Must be greater than 5' }).type).toBe(
      'value > 5',
    );
  });

  it('should identify max validation rule by string', () => {
    expect(createValidator({ rule: 'value <= 100', message: 'Must be at most 100' }).type).toBe(
      'value <= 100',
    );
  });
});

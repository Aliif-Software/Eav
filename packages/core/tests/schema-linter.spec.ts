import { describe, it, expect } from 'vitest';

import { HiddenValueBehavior } from '../src/core/model';
import { lintSchema } from '../src/validation/schema-linter';

describe('lintSchema', () => {
  it('accepts a valid schema', () => {
    const result = lintSchema({
      a: { value: 1 },
      b: { value: 2 },
      sum: { rule: 'a + b' },
    });
    expect(result.ok).toBe(true);
    expect(result.issues.filter((i) => i.severity === 'error')).toHaveLength(0);
  });

  it('flags empty rules', () => {
    const result = lintSchema({
      a: { value: 1 },
      bad: { rule: '   ' },
    });
    expect(result.ok).toBe(false);
    expect(result.issues.some((i) => i.code === 'EMPTY_RULE')).toBe(true);
  });

  it('flags undefined dependencies', () => {
    const result = lintSchema({
      total: { rule: 'missing * 2' },
    });
    expect(result.ok).toBe(false);
    expect(result.issues.some((i) => i.code === 'UNDEFINED_DEPENDENCY')).toBe(true);
  });

  it('flags invalid visibility syntax', () => {
    const result = lintSchema({
      a: { value: 1, visibility: { onHide: HiddenValueBehavior.Preserve, rule: 'a >>>' } },
    });
    expect(result.ok).toBe(false);
    expect(result.issues.some((i) => i.code === 'INVALID_VISIBILITY_SYNTAX')).toBe(true);
  });

  it('flags empty string visibility rules', () => {
    const result = lintSchema({
      a: { value: 1, visibility: { onHide: HiddenValueBehavior.Preserve, rule: '' } },
    });
    expect(result.ok).toBe(false);
    expect(result.issues.some((i) => i.code === 'EMPTY_VISIBILITY')).toBe(true);
  });

  it('flags dependency cycles', () => {
    const result = lintSchema({
      a: { rule: 'b + 1' },
      b: { rule: 'a + 1' },
    });
    expect(result.ok).toBe(false);
    expect(result.issues.some((i) => i.code === 'CYCLE_DETECTED')).toBe(true);
  });

  it('flags collection itemSchema rule, visibility, and validation errors', () => {
    const result = lintSchema({
      items: {
        collection: {
          itemSchema: {
            emptyRule: { rule: '' },
            badRule: { rule: '1 +' },
            emptyVis: { value: 1, visibility: { onHide: HiddenValueBehavior.Preserve, rule: '' } },
            badVis: {
              value: 1,
              visibility: { onHide: HiddenValueBehavior.Preserve, rule: 'x >>>' },
            },
            badVal: {
              value: 1,
              validations: [
                { rule: '', message: 'empty' },
                { rule: 'value >>>', message: 'bad' },
              ],
            },
          },
        },
      },
    });
    expect(result.ok).toBe(false);
    const codes = result.issues.map((i) => i.code);
    expect(codes).toContain('EMPTY_RULE');
    expect(codes).toContain('INVALID_RULE_SYNTAX');
    expect(codes).toContain('EMPTY_VISIBILITY');
    expect(codes).toContain('INVALID_VISIBILITY_SYNTAX');
    expect(codes).toContain('EMPTY_VALIDATION');
    expect(codes).toContain('INVALID_VALIDATION_SYNTAX');
  });

  it('rejects visibility and value feedback cycles', () => {
    const result = lintSchema({
      a: {
        value: true,
        visibility: { onHide: HiddenValueBehavior.Preserve, rule: 'b > 0' },
      },
      b: { rule: 'a ? 1 : 0' },
    });
    expect(result.ok).toBe(false);
    expect(result.issues.some((issue) => issue.code === 'CYCLE_DETECTED')).toBe(true);
  });

  it('allows scoped identifiers in lazy and parent rules', () => {
    const result = lintSchema({
      values: { value: [1, 2, 3] },
      a: { value: 1, rule: 'SUM_IF(values, $item > 0)' },
      b: { rule: '$parent.name' },
    });
    expect(result.issues.some((issue) => issue.code === 'UNDEFINED_DEPENDENCY')).toBe(false);
  });
});

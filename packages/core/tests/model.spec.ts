import { describe, expect, test } from 'vitest';

import { ChangeSet, ErrorCode, ValueNode } from '../src/core/model';

describe('core model contracts', () => {
  test('supports value and error node variants', () => {
    const valueNode: ValueNode = { kind: 'value', value: 10 };
    const errorNode: ValueNode = {
      kind: 'error',
      error: { code: 'EVAL_TYPE_MISMATCH', message: 'type mismatch' },
    };

    expect(valueNode.kind).toBe('value');
    expect(errorNode.kind).toBe('error');
  });

  test('errors and changes are structurally independent', () => {
    const code: ErrorCode = 'EVAL_INVALID_ARGUMENTS';
    const cs: ChangeSet = {
      transactionId: 'tx-1',
      timestamp: Date.now(),
      changes: { Price: 10 },
      errors: { Tax: { code, message: 'invalid tax' } },
      deletedPaths: [],
      visibilityChanges: {},
    };

    expect(Object.keys(cs.changes)).toContain('Price');
    expect(Object.keys(cs.errors)).toContain('Tax');
    expect(Object.keys(cs.changes)).not.toContain('Tax');
  });
});

import { describe, expect, it } from 'vitest';

import type { ValueNode } from '../src/core/model';
import { buildEvaluationContextForPath } from '../src/core/visibility-runtime';

describe('buildEvaluationContextForPath', () => {
  it('binds ancestor row aliases and indices for nested collections', () => {
    const snapshot: Record<string, ValueNode> = {
      'groups[0].name': { kind: 'value', value: 'A' },
      'groups[0].items[2].amount': { kind: 'value', value: 100 },
    };

    const context = buildEvaluationContextForPath(
      'groups[0].items[2].amount',
      snapshot,
      {},
      new Set(),
    );

    expect(context['$parent.name']).toMatchObject({ kind: 'value', value: 'A' });
    expect(context['$parent.index']).toMatchObject({ kind: 'value', value: 0 });
    expect(context['$index']).toMatchObject({ kind: 'value', value: 2 });
    expect(context['amount']).toMatchObject({ kind: 'value', value: 100 });
  });
});

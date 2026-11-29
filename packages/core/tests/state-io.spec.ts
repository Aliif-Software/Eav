import { describe, it, expect } from 'vitest';

import { HiddenValueBehavior } from '../src/core/model';
import {
  buildExportedState,
  buildFieldExplanation,
  findDependents,
  neededCollectionMaxIndex,
  presentCollectionIndices,
} from '../src/core/state-io';

describe('state-io helpers', () => {
  it('buildExportedState separates values and errors', () => {
    const state = buildExportedState({
      a: { kind: 'value', value: 1 },
      b: {
        kind: 'error',
        error: { code: 'EVAL_TYPE_MISMATCH' as never, message: 'bad' },
      },
    });
    expect(state.version).toBe(1);
    expect(state.values).toEqual({ a: 1 });
    expect(state.errors['b']?.message).toBe('bad');
  });

  it('neededCollectionMaxIndex finds highest index per collection', () => {
    const map = neededCollectionMaxIndex({
      version: 1,
      values: {
        'items[0].q': 1,
        'items[2].q': 1,
        'other[1].x': 1,
        scalar: 3,
      },
      errors: {},
    });
    expect(map.get('items')).toBe(2);
    expect(map.get('other')).toBe(1);
  });

  it('presentCollectionIndices groups indices', () => {
    const map = presentCollectionIndices({
      version: 1,
      values: { 'items[0].a': 1, 'items[0].b': 2, 'items[1].a': 3 },
      errors: {},
    });
    expect(Array.from(map.get('items')!).sort()).toEqual([0, 1]);
  });

  it('findDependents matches wildcard-normalized paths without false sibling matches', () => {
    const deps = findDependents('items[0].total', [
      { path: 'subtotal', dependencies: ['items[*].total'] },
      { path: 'items[0].tax', dependencies: ['items[0].total'] },
      { path: 'items[1].tax', dependencies: ['items[1].total'] },
      { path: 'other', dependencies: ['price'] },
    ]);
    expect(deps).toEqual(['subtotal', 'items[0].tax']);
  });

  it('buildExportedState deep-clones array values', () => {
    const rawArray = [1, 2, 3];
    const state = buildExportedState({
      tags: { kind: 'value', value: rawArray },
    });
    (state.values['tags'] as number[]).push(4);
    expect(rawArray).toEqual([1, 2, 3]);
  });

  it('neededCollectionMaxIndex and presentCollectionIndices inspect both values and errors', () => {
    const state = {
      version: 1 as const,
      values: { 'items[0].a': 1 },
      errors: {
        'items[3].b': { code: 'EVAL_DIVISION_BY_ZERO' as never, message: 'div0' },
      },
    };
    expect(neededCollectionMaxIndex(state).get('items')).toBe(3);
    expect(Array.from(presentCollectionIndices(state).get('items')!).sort()).toEqual([0, 3]);
  });

  it('buildFieldExplanation fills optional fields', () => {
    const exp = buildFieldExplanation({
      path: 'total',
      field: {
        rule: 'a + b',
        visibility: { onHide: HiddenValueBehavior.Preserve, rule: 'a > 0' },
        validations: [{ rule: 'required', message: 'req' }],
      },
      dependencies: ['a', 'b'],
      dependents: ['grand'],
      node: { kind: 'value', value: 3 },
      visible: true,
    });
    expect(exp.rule).toBe('a + b');
    expect(exp.visibilityRule).toBe('a > 0');
    expect(exp.value).toBe(3);
    expect(exp.validations).toHaveLength(1);
  });
});

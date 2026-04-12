import { describe, expect, test } from 'vitest';
import { InMemoryBlackboard } from '../src/core/blackboard';
import { ValueNode } from '../src/core/model';

describe('InMemoryBlackboard', () => {
  test('supports get/set/delete', () => {
    const bb = new InMemoryBlackboard();
    const node: ValueNode = { kind: 'value', value: 123 };

    bb.set('Price', node);
    expect(bb.get('Price')).toEqual(node);

    bb.delete('Price');
    expect(bb.get('Price')).toBeUndefined();
  });

  test('returns immutable snapshot object', () => {
    const bb = new InMemoryBlackboard();
    bb.set('Tax', { kind: 'value', value: 0.2 });

    const snapshot = bb.snapshot();
    expect(snapshot['Tax']).toEqual({ kind: 'value', value: 0.2 });
    expect(Object.isFrozen(snapshot)).toBe(true);
  });
});


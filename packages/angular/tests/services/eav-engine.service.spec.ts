import { EavEngine, EavSchema } from '@eav/core';
import { expect, describe, it } from 'vitest';

describe('EavEngine', () => {
  let engine: EavEngine;

  it('should be created in an uncompiled state', () => {
    engine = new EavEngine();
    expect(engine).toBeTruthy();
  });

  it('should compile a flat EavSchema', () => {
    engine = new EavEngine();
    const schema: EavSchema = {
      firstName: { value: 'John' },
      lastName: { value: 'Doe' },
    };
    engine.compile(schema);

    const state = engine.getBlackboard().snapshot();
    const getVal = (path: string) => {
      const node = state[path];
      if (node && typeof node === 'object' && 'kind' in node) {
        const n = node as { kind: string; value?: unknown };
        if (n.kind === 'value') return n.value;
      }
      return undefined;
    };
    expect(getVal('firstName')).toBe('John');
    expect(getVal('lastName')).toBe('Doe');
  });

  it('should dispatch a SET_VALUE and notify subscribers', () => {
    engine = new EavEngine();
    const schema: EavSchema = { age: { value: 30 } };
    engine.compile(schema);

    let notified = false;
    const sub = engine.subscribe(() => {
      notified = true;
    });

    engine.dispatch({ path: 'age', type: 'SET_VALUE', payload: 31, origin: 'USER' });

    const state = engine.getBlackboard().snapshot();
    const node = state['age'];
    const val =
      node && typeof node === 'object' && 'kind' in node
        ? (node as { value?: unknown }).value
        : undefined;
    expect(val).toBe(31);
    expect(notified).toBe(true);

    sub();
  });

  it('should evaluate computed fields', () => {
    engine = new EavEngine();
    const schema: EavSchema = {
      a: { value: 10 },
      b: { value: 5 },
      sum: { rule: 'a + b' },
    };
    engine.compile(schema);

    const getVal = (path: string) => {
      const state = engine.getBlackboard().snapshot();
      const node = state[path];
      if (node && typeof node === 'object' && 'kind' in node) {
        const n = node as { kind: string; value?: unknown };
        if (n.kind === 'value') return n.value;
      }
      return undefined;
    };

    expect(getVal('sum')).toBe(15);

    engine.dispatch({ path: 'a', type: 'SET_VALUE', payload: 20, origin: 'USER' });
    expect(getVal('sum')).toBe(25);
  });
});

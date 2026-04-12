import { describe, expect, test } from 'vitest';
import { InMemoryBlackboard } from '../src/core/blackboard';

describe('baseline benchmark smoke', () => {
  test('handles 1000 set/get operations within a practical budget', () => {
    const bb = new InMemoryBlackboard();
    const start = performance.now();

    for (let i = 0; i < 1000; i += 1) {
      const path = `Items[${i}].Price`;
      bb.set(path, { kind: 'value', value: i });
      bb.get(path);
    }

    const elapsedMs = performance.now() - start;
    expect(elapsedMs).toBeLessThan(250);
  });
});


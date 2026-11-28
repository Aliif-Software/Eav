import { describe, expect, it } from 'vitest';

import { EavEngine } from '../src/core/engine';

describe('nested collections', () => {
  it('recomputes aggregates after nested item mutations', () => {
    const engine = new EavEngine();
    engine.compile({
      groups: {
        collection: {
          itemSchema: {
            label: { value: '' },
            items: {
              collection: {
                itemSchema: {
                  amount: { value: 0 },
                },
              },
            },
          },
        },
      },
      groupTotal: { rule: 'SUM(groups[*].items[*].amount)' },
      grandTotal: { rule: 'groupTotal * 2' },
    });

    engine.appendItem('groups', { label: 'A' });
    engine.appendItem('groups[0].items', { amount: 10 });
    expect(engine.getBlackboard().get('groupTotal')).toMatchObject({ kind: 'value', value: 10 });
    expect(engine.getBlackboard().get('grandTotal')).toMatchObject({ kind: 'value', value: 20 });

    engine.appendItem('groups[0].items', { amount: 20 });
    expect(engine.getBlackboard().get('groupTotal')).toMatchObject({ kind: 'value', value: 30 });

    const graph = (engine as any).dependencyGraph;
    expect(graph.getDependencies('groupTotal')).toContain('groups[*].items[*].amount');

    engine.removeItem('groups[0].items', 0);
    expect(engine.getBlackboard().get('groupTotal')).toMatchObject({ kind: 'value', value: 20 });

    engine.destroy();
  });
});

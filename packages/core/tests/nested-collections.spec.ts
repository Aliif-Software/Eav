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

  it('recomputes child rules that read $parent fields', () => {
    const engine = new EavEngine();
    engine.compile({
      groups: {
        collection: {
          itemSchema: {
            label: { value: 'A' },
            items: {
              collection: {
                itemSchema: {
                  amount: { value: 0 },
                  parentLabel: { rule: '$parent.label' },
                },
              },
            },
          },
        },
      },
    });

    engine.appendItem('groups');
    engine.appendItem('groups[0].items', { amount: 1 });
    expect(engine.getBlackboard().get('groups[0].items[0].parentLabel')).toMatchObject({
      kind: 'value',
      value: 'A',
    });

    engine.dispatch({
      type: 'SET_VALUE',
      path: 'groups[0].label',
      payload: 'B',
      origin: 'USER',
    });
    expect(engine.getBlackboard().get('groups[0].items[0].parentLabel')).toMatchObject({
      kind: 'value',
      value: 'B',
    });

    engine.destroy();
  });

  it('wires $parent2 dependencies across three collection levels', () => {
    const engine = new EavEngine();
    engine.compile({
      regions: {
        collection: {
          itemSchema: {
            label: { value: 'R' },
            groups: {
              collection: {
                itemSchema: {
                  items: {
                    collection: {
                      itemSchema: {
                        amount: { value: 0 },
                        regionLabel: { rule: '$parent2.label' },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
    });

    engine.appendItem('regions');
    engine.appendItem('regions[0].groups');
    engine.appendItem('regions[0].groups[0].items', { amount: 1 });
    expect(engine.getBlackboard().get('regions[0].groups[0].items[0].regionLabel')).toMatchObject({
      kind: 'value',
      value: 'R',
    });

    engine.dispatch({
      type: 'SET_VALUE',
      path: 'regions[0].label',
      payload: 'S',
      origin: 'USER',
    });
    expect(engine.getBlackboard().get('regions[0].groups[0].items[0].regionLabel')).toMatchObject({
      kind: 'value',
      value: 'S',
    });

    engine.destroy();
  });

  it('wires nested object dependencies inside collection items', () => {
    const engine = new EavEngine();
    engine.compile({
      items: {
        collection: {
          itemSchema: {
            'meta.sku': { value: 'A' },
            display: { rule: 'meta.sku' },
          },
        },
      },
    });
    engine.appendItem('items', { 'meta.sku': 'B' });
    expect(engine.getBlackboard().get('items[0].display')).toMatchObject({
      kind: 'value',
      value: 'B',
    });

    engine.dispatch({
      type: 'SET_VALUE',
      path: 'items[0].meta.sku',
      payload: 'C',
      origin: 'USER',
    });
    expect(engine.getBlackboard().get('items[0].display')).toMatchObject({
      kind: 'value',
      value: 'C',
    });

    engine.destroy();
  });

  it('preserves wildcard edges for sibling groups', () => {
    const engine = new EavEngine();
    engine.compile({
      groups: {
        collection: {
          itemSchema: {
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
    });

    engine.appendItem('groups');
    engine.appendItem('groups');
    engine.appendItem('groups[0].items', { amount: 10 });
    engine.appendItem('groups[1].items', { amount: 20 });

    const graph = (engine as any).dependencyGraph;
    const edges: string[] = graph.getDependencies('groupTotal');
    expect(edges).toContain('groups[0].items[0].amount');
    expect(edges).toContain('groups[1].items[0].amount');

    engine.removeItem('groups[0].items', 0);
    const after: string[] = graph.getDependencies('groupTotal');
    expect(after).not.toContain('groups[0].items[0].amount');
    expect(after).toContain('groups[1].items[0].amount');

    engine.destroy();
  });
});

import { describe, expect, it } from 'vitest';

import { CommandOrigin, CommandType } from '../src/constants';
import { EavEngine } from '../src/core/engine';
import { HiddenValueBehavior } from '../src/core/model';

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
      type: CommandType.SetValue,
      path: 'groups[0].label',
      payload: 'B',
      origin: CommandOrigin.User,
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
      type: CommandType.SetValue,
      path: 'regions[0].label',
      payload: 'S',
      origin: CommandOrigin.User,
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
      type: CommandType.SetValue,
      path: 'items[0].meta.sku',
      payload: 'C',
      origin: CommandOrigin.User,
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

  it('recomputes every row when a root scalar changes', () => {
    const engine = new EavEngine();
    engine.compile({
      goldSpotPrice: { value: 10 },
      items: {
        collection: {
          itemSchema: {
            grams: { value: 0 },
            value: { rule: 'grams * goldSpotPrice' },
          },
        },
      },
      total: { rule: 'SUM(items[*].value)' },
    });

    engine.appendItem('items', { grams: 2 });
    engine.appendItem('items', { grams: 3 });
    expect(engine.getBlackboard().get('items[0].value')).toMatchObject({ value: 20 });
    expect(engine.getBlackboard().get('items[1].value')).toMatchObject({ value: 30 });
    expect(engine.getBlackboard().get('total')).toMatchObject({ value: 50 });

    engine.dispatch({
      type: CommandType.SetValue,
      path: 'goldSpotPrice',
      payload: 20,
      origin: CommandOrigin.User,
    });
    expect(engine.getBlackboard().get('items[0].value')).toMatchObject({ value: 40 });
    expect(engine.getBlackboard().get('items[1].value')).toMatchObject({ value: 60 });
    expect(engine.getBlackboard().get('total')).toMatchObject({ value: 100 });

    engine.destroy();
  });

  it('updates row visibility and omitted totals when a root scalar changes', () => {
    const engine = new EavEngine();
    engine.compile({
      madhhab: { value: 'shafi' },
      items: {
        collection: {
          itemSchema: {
            amount: {
              value: 10,
              visibility: {
                rule: "madhhab == 'hanafi'",
                onHide: HiddenValueBehavior.Omit,
              },
            },
          },
        },
      },
      total: { rule: 'SUM(items[*].amount)' },
    });

    engine.appendItem('items');
    expect(engine.isFieldVisible('items[0].amount')).toBe(false);
    expect(engine.getBlackboard().get('total')).toMatchObject({ value: 0 });

    engine.dispatch({
      type: CommandType.SetValue,
      path: 'madhhab',
      payload: 'hanafi',
      origin: CommandOrigin.User,
    });
    expect(engine.isFieldVisible('items[0].amount')).toBe(true);
    expect(engine.getBlackboard().get('total')).toMatchObject({ value: 10 });

    engine.destroy();
  });

  it('keeps a local sibling field shadowing a root field of the same name', () => {
    const engine = new EavEngine();
    engine.compile({
      rate: { value: 10 },
      items: {
        collection: {
          itemSchema: {
            rate: { value: 2 },
            value: { rule: 'rate * 3' },
          },
        },
      },
    });

    engine.appendItem('items');
    expect(engine.getBlackboard().get('items[0].value')).toMatchObject({ value: 6 });

    engine.destroy();
  });
});

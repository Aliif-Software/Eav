import { describe, it, expect, beforeEach, afterEach } from 'vitest';

import { EavEngine } from '../src/core/engine';
import { HiddenValueBehavior } from '../src/core/model';

describe('EavEngine explain / export / import', () => {
  let engine: EavEngine;

  beforeEach(() => {
    engine = new EavEngine();
    engine.compile({
      price: { value: 100 },
      qty: { value: 2 },
      total: { rule: 'price * qty' },
      discount: {
        value: 0,
        visibility: { onHide: HiddenValueBehavior.Preserve, rule: 'total > 150' },
      },
    });
  });

  afterEach(() => {
    engine.destroy();
  });

  it('explains a computed field', () => {
    const exp = engine.explain('total');
    expect(exp.exists).toBe(true);
    expect(exp.rule).toBe('price * qty');
    expect(exp.dependencies).toEqual(expect.arrayContaining(['price', 'qty']));
    expect(exp.value).toBe(200);
    expect(exp.visible).toBe(true);
  });

  it('explains visibility', () => {
    let exp = engine.explain('discount');
    expect(exp.visibilityRule).toBe('total > 150');
    expect(exp.visible).toBe(true); // 200 > 150

    engine.dispatch({ type: 'SET_VALUE', path: 'qty', payload: 1, origin: 'USER' });
    exp = engine.explain('discount');
    expect(exp.visible).toBe(false); // 100 > 150 is false
  });

  it('exports and imports editable state', () => {
    engine.dispatch({ type: 'SET_VALUE', path: 'price', payload: 50, origin: 'USER' });
    const state = engine.exportState();
    expect(state.version).toBe(1);
    expect(state.values['price']).toBe(50);

    engine.dispatch({ type: 'SET_VALUE', path: 'price', payload: 1, origin: 'USER' });
    engine.importState(state);

    const node = engine.getBlackboard().get('price');
    expect(node?.kind === 'value' ? node.value : null).toBe(50);
    const total = engine.getBlackboard().get('total');
    expect(total?.kind === 'value' ? total.value : null).toBe(100); // 50 * 2
  });

  it('explains collection item visibility and exact item dependents', () => {
    const colEngine = new EavEngine();
    colEngine.compile({
      items: {
        collection: {
          itemSchema: {
            qty: { value: 1 },
            unitPrice: { value: 100 },
            lineTotal: {
              rule: 'qty * unitPrice',
              visibility: { onHide: HiddenValueBehavior.Preserve, rule: 'unitPrice > 50' },
            },
          },
        },
      },
      subtotal: { rule: 'SUM(items[*].lineTotal)' },
    });

    colEngine.appendItem('items', { qty: 2, unitPrice: 100 });
    colEngine.appendItem('items', { qty: 1, unitPrice: 20 });

    const qty0Exp = colEngine.explain('items[0].qty');
    expect(qty0Exp.dependents).toEqual(['items[0].lineTotal']);
    expect(qty0Exp.dependents).not.toContain('items[1].lineTotal');

    const line0Exp = colEngine.explain('items[0].lineTotal');
    expect(line0Exp.visible).toBe(true);
    expect(line0Exp.dependents).toContain('subtotal');

    const line1Exp = colEngine.explain('items[1].lineTotal');
    expect(line1Exp.visible).toBe(false);

    colEngine.destroy();
  });
});

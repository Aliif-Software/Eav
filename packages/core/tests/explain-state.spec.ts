import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

import { CommandOrigin, CommandType, ErrorCode } from '../src/constants';
import { EavEngine } from '../src/core/engine';
import { EavProtocolError } from '../src/core/errors';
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

  it('prunes or resets surviving collection row fields absent from imported state', () => {
    const colEngine = new EavEngine();
    colEngine.compile({
      items: {
        collection: {
          itemSchema: {
            qty: { value: 1 },
            tag: { value: 'default-tag' },
            note: {},
            lineTotal: { rule: 'qty * 10' },
          },
        },
      },
      subtotal: { rule: 'SUM(items[*].lineTotal)' },
    });

    colEngine.appendItem('items', { qty: 2, tag: 'stale-tag' });
    colEngine.dispatch({
      type: CommandType.SetValue,
      path: 'items[0].note',
      payload: 'stale-note',
      origin: CommandOrigin.User,
    });
    expect(colEngine.getBlackboard().get('items[0].tag')).toEqual({
      kind: 'value',
      value: 'stale-tag',
    });
    expect(colEngine.getBlackboard().get('items[0].note')).toEqual({
      kind: 'value',
      value: 'stale-note',
    });

    const cs = colEngine.importState({
      version: 1,
      values: { 'items[0].qty': 4 },
      errors: {},
    });

    expect(cs.deletedPaths).toContain('items[0].note');
    expect(colEngine.getBlackboard().get('items[0].note')).toBeUndefined();
    expect(colEngine.getBlackboard().get('items[0].tag')).toEqual({
      kind: 'value',
      value: 'default-tag',
    });
    expect(colEngine.getBlackboard().get('items[0].lineTotal')).toEqual({
      kind: 'value',
      value: 40,
    });
    expect(colEngine.getBlackboard().get('subtotal')).toEqual({
      kind: 'value',
      value: 40,
    });

    colEngine.destroy();
  });

  it('clears and restores empty-itemSchema collection rowKeys across importState()', () => {
    const emptyColEngine = new EavEngine();
    emptyColEngine.compile({
      emptyItems: {
        collection: {
          itemSchema: {},
        },
      },
      other: {
        collection: {
          itemSchema: { name: { value: '' } },
        },
      },
    });

    emptyColEngine.appendItem('emptyItems');
    emptyColEngine.appendItem('emptyItems');
    expect(emptyColEngine.getCollectionRows('emptyItems')).toHaveLength(2);

    const listener = vi.fn();
    const unsub = emptyColEngine.subscribe(listener);

    // 1. Importing without rowKeys clears empty-itemSchema rows and notifies subscribers
    emptyColEngine.importState({ version: 1, values: {}, errors: {} });
    expect(emptyColEngine.getCollectionRows('emptyItems')).toEqual([]);
    expect(listener).toHaveBeenCalledTimes(1);

    // 2. Importing rowKeys with another collection that omits emptyItems also clears emptyItems
    emptyColEngine.appendItem('emptyItems');
    expect(emptyColEngine.getCollectionRows('emptyItems')).toHaveLength(1);
    emptyColEngine.importState({
      version: 1,
      values: { 'other[0].name': 'kept' },
      errors: {},
      rowKeys: { other: [{ key: 'other#1', index: 0 }] },
    });
    expect(emptyColEngine.getCollectionRows('emptyItems')).toEqual([]);
    expect(emptyColEngine.getCollectionRows('other')).toEqual([{ key: 'other#1', index: 0 }]);

    // 3. Importing sparse rowKeys for emptyItems restores the exact sparse key and index
    emptyColEngine.importState({
      version: 1,
      values: {},
      errors: {},
      rowKeys: { emptyItems: [{ key: 'emptyItems#2', index: 1 }] },
    });
    expect(emptyColEngine.getCollectionRows('emptyItems')).toEqual([
      { key: 'emptyItems#2', index: 1 },
    ]);

    unsub();
    emptyColEngine.destroy();
  });

  it('ignores collection root keys and prototype keys in legacy imported values', () => {
    const legacyEngine = new EavEngine();
    legacyEngine.compile({
      note: { value: '' },
      items: {
        collection: {
          itemSchema: {
            qty: { value: 1 },
            total: { rule: 'qty * 10' },
          },
        },
      },
    });

    legacyEngine.importState({
      version: 1,
      values: {
        note: 'restored',
        items: [],
        toString: 'x',
        'items[0].qty': 4,
        'items[0].total': 999,
      },
      errors: {},
    });

    expect(legacyEngine.getBlackboard().get('note')).toEqual({ kind: 'value', value: 'restored' });
    expect(legacyEngine.getBlackboard().get('items')).toBeUndefined();
    expect(legacyEngine.getBlackboard().get('toString')).toBeUndefined();
    expect(legacyEngine.getBlackboard().get('items[0].qty')).toEqual({ kind: 'value', value: 4 });
    expect(legacyEngine.getBlackboard().get('items[0].total')).toEqual({
      kind: 'value',
      value: 40,
    });

    legacyEngine.destroy();
  });

  it('rejects mismatched defined schemaVersion by default unless allowSchemaVersionMismatch is enabled', () => {
    const versionedEngine = new EavEngine();
    versionedEngine.compile(
      {
        price: { value: 10 },
        qty: { value: 2 },
        total: { rule: 'price * qty' },
      },
      { schemaVersion: '2.0' },
    );

    const mismatchedState = {
      version: 1 as const,
      schemaVersion: '1.0',
      values: { price: 99, qty: 5, total: 495 },
      errors: {},
    };

    try {
      versionedEngine.importState(mismatchedState);
      expect.unreachable('Expected importState to reject mismatched schemaVersion');
    } catch (error) {
      expect(error).toBeInstanceOf(EavProtocolError);
      expect((error as EavProtocolError).code).toBe(ErrorCode.SchemaVersionMismatch);
    }

    // Existing compiled values stay intact after rejected import.
    expect(versionedEngine.getBlackboard().get('price')).toEqual({ kind: 'value', value: 10 });
    expect(versionedEngine.getBlackboard().get('total')).toEqual({ kind: 'value', value: 20 });

    // Explicit opt-in override allows restoring compatible values across versions.
    versionedEngine.importState(mismatchedState, { allowSchemaVersionMismatch: true });
    expect(versionedEngine.getBlackboard().get('price')).toEqual({ kind: 'value', value: 99 });
    expect(versionedEngine.getBlackboard().get('total')).toEqual({ kind: 'value', value: 495 });

    // Matching defined schemaVersion and unversioned snapshots import cleanly by default.
    versionedEngine.importState({
      version: 1,
      schemaVersion: '2.0',
      values: { price: 12, qty: 3 },
      errors: {},
    });
    expect(versionedEngine.getBlackboard().get('total')).toEqual({ kind: 'value', value: 36 });

    versionedEngine.importState({
      version: 1,
      values: { price: 5, qty: 4 },
      errors: {},
    });
    expect(versionedEngine.getBlackboard().get('total')).toEqual({ kind: 'value', value: 20 });

    versionedEngine.destroy();
  });
});

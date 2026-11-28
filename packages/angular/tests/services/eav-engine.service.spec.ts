import '@angular/compiler';
import { HiddenValueBehavior } from '@aliifsoftware/eav-core';
import {
  ChangeSet,
  EavSchema,
  ExportedEngineState,
  ValidationResult,
} from '@aliifsoftware/eav-core';
import { signal } from '@angular/core';
import { describe, expect, it, beforeEach, afterEach } from 'vitest';

import { EavEngineService, provideEavEngine } from '../../src/services/eav-engine.service';

describe('EavEngineService', () => {
  let service: EavEngineService;

  beforeEach(() => {
    service = new EavEngineService();
  });

  afterEach(() => {
    service.ngOnDestroy();
  });

  it('should start in an uncompiled state and guard methods before compile()', () => {
    expect(service.isCompiled()).toBe(false);
    expect(service.getBlackboard()).toBeNull();
    expect(service.getState()).toEqual({});
    expect(service.getSchema()).toEqual({});
    expect(service.getValue('any')).toBeUndefined();
    expect(service.validateAll()).toEqual([]);
    expect(service.validateField('any')).toBeUndefined();
    expect(service.validateFieldValue('any', 123)).toEqual({
      path: 'any',
      valid: true,
      errors: [],
      warnings: [],
    });
    expect(service.explain('any')).toBeNull();
    expect(service.exportState()).toBeNull();
    expect(service.getEngine()).toBeNull();

    expect(() => service.setValue('a', 1)).toThrow('Engine not compiled. Call compile() first.');
    expect(() => service.batch(() => {})).toThrow('Engine not compiled. Call compile() first.');
    expect(() => service.appendItem('items')).toThrow('Engine not compiled. Call compile() first.');
    expect(() => service.removeItem('items', 0)).toThrow(
      'Engine not compiled. Call compile() first.',
    );
    expect(() => service.evaluateVisibility()).toThrow(
      'Engine not compiled. Call compile() first.',
    );
    expect(() => service.isFieldVisible('a')).toThrow('Engine not compiled. Call compile() first.');
    expect(() => service.importState({ values: {} } as unknown as ExportedEngineState)).toThrow(
      'Engine not compiled. Call compile() first.',
    );
  });

  it('should compile schema, expose values, and update computed fields via setValue and batch', () => {
    const schema: EavSchema = {
      price: { value: 100 },
      qty: { value: 2 },
      total: { rule: 'price * qty' },
    };

    service.compile(schema);

    expect(service.isCompiled()).toBe(true);
    expect(service.getBlackboard()).not.toBeNull();
    expect(service.getEngine()).not.toBeNull();
    expect(Object.keys(service.getSchema())).toEqual(['price', 'qty', 'total']);
    expect(service.getValue('price')).toBe(100);
    expect(service.getValue('qty')).toBe(2);
    expect(service.getValue('total')).toBe(200);

    service.setValue('price', 150);
    expect(service.getValue('price')).toBe(150);
    expect(service.getValue('total')).toBe(300);

    service.batch((dispatch) => {
      dispatch({ type: 'SET_VALUE', path: 'price', payload: 50 });
      dispatch({ type: 'SET_VALUE', path: 'qty', payload: 4 });
    });
    expect(service.getValue('total')).toBe(200);
  });

  it('should stream state$, changes$, and validations$ reactively', () => {
    const states: Array<Record<string, unknown>> = [];
    const changes: ChangeSet[] = [];
    const validations: ValidationResult[][] = [];

    const sub1 = service.state$.subscribe((s) => states.push(s));
    const sub2 = service.changes$.subscribe((c) => changes.push(c));
    const sub3 = service.validations$.subscribe((v) => validations.push(v));

    service.compile({
      qty: {
        value: 0,
        validations: [{ rule: 'value > 0', message: 'Qty must be positive' }],
      },
    });

    // Initial validation pass marks qty=0 invalid
    expect(validations.at(-1)?.[0]?.valid).toBe(false);

    service.setValue('qty', 5);

    expect(changes.length).toBeGreaterThanOrEqual(1);
    expect(JSON.stringify(changes.at(-1))).toContain('qty');
    expect(states.length).toBeGreaterThanOrEqual(2);
    expect(validations.at(-1)?.[0]?.valid).toBe(true);

    sub1.unsubscribe();
    sub2.unsubscribe();
    sub3.unsubscribe();
  });

  it('should evaluate visibility and single-field visibility via evaluateVisibility and isFieldVisible', () => {
    service.compile({
      subtotal: { value: 500 },
      discountRate: {
        value: 0,
        visibility: { onHide: HiddenValueBehavior.Preserve, rule: 'subtotal > 1000' },
      },
      alwaysShown: { value: 'yes' },
    });

    expect(service.evaluateVisibility()['discountRate']).toBe(false);
    expect(service.isFieldVisible('discountRate')).toBe(false);
    expect(service.isFieldVisible('alwaysShown')).toBe(true);

    service.setValue('subtotal', 1500);
    expect(service.evaluateVisibility()['discountRate']).toBe(true);
    expect(service.isFieldVisible('discountRate')).toBe(true);
  });

  it('should handle appendItem, removeItem, and validateAll() cleanly after removal', () => {
    service.compile({
      items: {
        collection: {
          itemSchema: {
            description: {
              value: '',
              validations: [{ rule: 'required', message: 'Description required' }],
            },
            qty: {
              value: 1,
              validations: [{ rule: 'value > 0', message: 'Qty > 0' }],
            },
            price: { value: 10 },
            lineTotal: { rule: 'qty * price' },
          },
        },
      },
      subtotal: { rule: 'SUM(items[*].lineTotal)' },
    });

    service.appendItem('items', { description: 'Item A', qty: 2, price: 50 });
    service.appendItem('items', { description: '', qty: 0, price: 25 });

    expect(service.getValue('subtotal')).toBe(100);
    const beforeRemoval = service.validateAll();
    expect(beforeRemoval.some((r) => r.path === 'items[1].qty' && !r.valid)).toBe(true);

    service.removeItem('items', 1);
    expect(service.getValue('items[1].qty')).toBeUndefined();

    const afterRemoval = service.validateAll();
    expect(afterRemoval.some((r) => r.path.startsWith('items[1]'))).toBe(false);
    expect(afterRemoval.every((r) => r.valid)).toBe(true);
  });

  it('should support explain, exportState, and importState round-trip', () => {
    const schema: EavSchema = {
      a: { value: 10 },
      b: { value: 20 },
      sum: { rule: 'a + b' },
      items: {
        collection: {
          itemSchema: {
            val: { value: 1 },
          },
        },
      },
    };

    service.compile(schema);
    service.setValue('a', 30);
    service.appendItem('items', { val: 99 });

    const explanation = service.explain('sum');
    expect(explanation).not.toBeNull();
    expect(explanation?.value).toBe(50);
    expect(explanation?.rule).toBe('a + b');

    const exported = service.exportState();
    expect(exported).not.toBeNull();

    const restored = new EavEngineService();
    restored.compile(schema);
    restored.importState(exported!);

    expect(restored.getValue('a')).toBe(30);
    expect(restored.getValue('sum')).toBe(50);
    expect(restored.getValue('items[0].val')).toBe(99);
    restored.ngOnDestroy();
  });

  it('should isolate two independent EavEngineService instances (multi-form isolation)', () => {
    const formA = new EavEngineService();
    const formB = new EavEngineService();

    const schema: EavSchema = {
      amount: { value: 10 },
      doubled: { rule: 'amount * 2' },
    };

    formA.compile(schema);
    formB.compile(schema);

    formA.setValue('amount', 250);

    expect(formA.getValue('amount')).toBe(250);
    expect(formA.getValue('doubled')).toBe(500);
    expect(formB.getValue('amount')).toBe(10);
    expect(formB.getValue('doubled')).toBe(20);

    formA.ngOnDestroy();
    formB.ngOnDestroy();
  });

  it('should expose reactive selectValue/selectNumber/selectString selectors', () => {
    service.compile({ count: { value: 2 }, label: { value: 'Acme' } });

    const count = service.selectNumber('count', -1);
    const label = service.selectString('label', 'fallback');
    const raw = service.selectValue('count');

    expect(count()).toBe(2);
    expect(label()).toBe('Acme');
    expect(raw()).toBe(2);

    service.setValue('count', 7);
    service.setValue('label', 'New');

    expect(count()).toBe(7);
    expect(label()).toBe('New');
    expect(raw()).toBe(7);
    expect(service.selectNumber('absent', 3)()).toBe(3);
    expect(service.selectString('absent', 'fallback')()).toBe('fallback');

    const path = signal('count');
    expect(service.selectNumber(path)()).toBe(7);
    path.set('absent');
    expect(service.selectNumber(path)()).toBe(0);
  });

  it('should list collection indices and clear a collection', () => {
    service.compile({ items: { collection: { itemSchema: { name: { value: '' } } } } });
    for (let i = 0; i < 3; i++) {
      service.appendItem('items', { name: `Item ${i}` });
    }

    expect(service.collectionIndices('items')).toEqual([2, 1, 0]);
    service.clearCollection('items');
    expect(service.collectionIndices('items')).toEqual([]);
    expect(service.getValue('items[0].name')).toBeUndefined();
  });

  it('should notify state-change callbacks and support unsubscribe', () => {
    let calls = 0;
    const unsubscribe = service.onStateChange(() => calls++);

    service.compile({ a: { value: 1 } });
    service.setValue('a', 2);
    expect(calls).toBe(2);

    unsubscribe();
    service.setValue('a', 3);
    expect(calls).toBe(2);
  });

  it('should return provider definitions from provideEavEngine', () => {
    const schema: EavSchema = { x: { value: 1 } };
    const providers = provideEavEngine(schema);
    expect(providers).toContain(EavEngineService);
    expect(providers).toContainEqual({ provide: 'EAV_SCHEMA', useValue: schema });
  });
});

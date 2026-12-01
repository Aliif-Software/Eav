import '@angular/compiler';
import { DestroyRef, WritableSignal, runInInjectionContext, signal } from '@angular/core';
import { describe, expect, it } from 'vitest';

import { EavCollectionComponent } from '../../src/components/eav-collection.component';
import { NgEavField, NgEavSchema, SchemaTransformOptions } from '../../src/schema-transform';
import { EavEngineService } from '../../src/services/eav-engine.service';
import { EavFormService } from '../../src/services/eav-form.service';
import { createChildInjector, createFormScope } from '../helpers/form-scope';

function createCollectionTestHarness(
  schema: NgEavSchema,
  collectionPath: string,
  transformOptions?: SchemaTransformOptions,
) {
  const scope = createFormScope();
  const { injector, engineService, formService, destroyRef } = scope;

  if (transformOptions) {
    formService.setTransformOptions(transformOptions);
  }
  formService.createForm(schema);

  const childInjector = createChildInjector(injector, [
    { provide: EavEngineService, useValue: engineService },
    { provide: EavFormService, useValue: formService },
    { provide: DestroyRef, useValue: destroyRef },
  ]);

  const component = runInInjectionContext(childInjector, () => new EavCollectionComponent());
  const fieldSignal: WritableSignal<NgEavField | undefined> = signal(schema.fields[collectionPath]);
  const pathSignal: WritableSignal<string> = signal(collectionPath);

  Object.assign(component, {
    field: fieldSignal,
    collectionPath: pathSignal,
  });

  return {
    component,
    engineService,
    formService,
    fieldSignal,
    destroy: scope.destroy,
  };
}

describe('EavCollectionComponent', () => {
  const inlineSchema: NgEavSchema = {
    version: '2.0',
    fields: {
      items: {
        type: 'collection',
        collection: {
          itemSchema: {
            version: '2.0',
            fields: {
              name: { type: 'text', value: 'Item', ui: { label: 'Item Name' } },
              qty: { type: 'number', value: 1, ui: { label: 'Quantity' } },
            },
          },
        },
      },
    },
  };

  it('should extract itemFieldKeys, getItemField, and build canonical item field paths', () => {
    const harness = createCollectionTestHarness(inlineSchema, 'items');

    expect(harness.component.itemFieldKeys()).toEqual(['name', 'qty']);
    expect(harness.component.getItemField('name')?.ui?.label).toBe('Item Name');
    expect(harness.component.getItemFieldPath(0, 'name')).toBe('items[0].name');
    expect(harness.component.getItemFieldPath(3, 'qty')).toBe('items[3].qty');

    harness.destroy();
  });

  it('should resolve an omitted [field] input from the form schema', () => {
    const harness = createCollectionTestHarness(inlineSchema, 'items');

    harness.fieldSignal.set(undefined);
    expect(harness.component.itemFieldKeys()).toEqual(['name', 'qty']);

    harness.destroy();
  });

  it('should support named collection $ref via formService.getUiSchema() fallback', () => {
    const lineItem: NgEavSchema = {
      version: '2.0',
      fields: {
        sku: { type: 'text', value: 'SKU-1', ui: { label: 'SKU' } },
        price: { type: 'number', value: 10, ui: { label: 'Price' } },
      },
    };
    const refSchema: NgEavSchema = {
      version: '2.0',
      fields: {
        items: {
          type: 'collection',
          collection: { itemSchema: 'LineItem' },
        },
      },
    };

    const harness = createCollectionTestHarness(refSchema, 'items', {
      schemaRegistry: { LineItem: lineItem },
    });

    // Even when the raw authoring field input has itemSchema: 'LineItem', component resolves via formService
    expect(harness.component.itemFieldKeys()).toEqual(['sku', 'price']);
    expect(harness.component.getItemField('sku')?.ui?.label).toBe('SKU');

    harness.component.addItem();
    expect(harness.component.items().map((item) => item.engineIndex)).toEqual([0]);
    expect(harness.engineService.getValue('items[0].sku')).toBe('SKU-1');
    expect(harness.engineService.getValue('items[0].price')).toBe(10);

    harness.destroy();
  });

  it('should track rows by stable keys and return an empty path for a deleted row key', () => {
    const harness = createCollectionTestHarness(inlineSchema, 'items');
    harness.component.addItem();
    harness.component.addItem();
    harness.component.addItem();

    const rows = harness.component.items();
    expect(rows.map((row) => row.key)).toEqual([
      harness.engineService.rowKeyAt('items', 0),
      harness.engineService.rowKeyAt('items', 1),
      harness.engineService.rowKeyAt('items', 2),
    ]);

    const firstKey = rows[0]?.key ?? '';
    const secondKey = rows[1]?.key ?? '';
    const thirdKey = rows[2]?.key ?? '';
    expect(harness.component.getRowFieldPath(firstKey, 'name')).toBe('items[0].name');

    harness.component.removeItem(0);
    expect(harness.component.getRowFieldPath(firstKey, 'name')).toBe('');
    expect(harness.component.getRowFieldPath(secondKey, 'name')).toBe('items[1].name');
    expect(harness.component.getRowFieldPath(thirdKey, 'name')).toBe('items[2].name');
    expect(harness.component.items()).toEqual([
      { engineIndex: 1, key: secondKey },
      { engineIndex: 2, key: thirdKey },
    ]);

    harness.destroy();
  });

  it('should clamp currentPage when removing the last item on page 2 and reset on clearAll', () => {
    const harness = createCollectionTestHarness(inlineSchema, 'items');

    // Add 6 items (pageSize is 5 -> 2 pages)
    for (let i = 0; i < 6; i++) {
      harness.component.addItem();
    }

    expect(harness.component.items().length).toBe(6);
    expect(harness.component.totalPages()).toBe(2);
    expect(harness.component.currentPage()).toBe(0);
    expect(harness.component.paginatedItems().length).toBe(5);

    // Navigate to page 2 (index 1)
    harness.component.nextPage();
    expect(harness.component.currentPage()).toBe(1);
    expect(harness.component.paginatedItems().length).toBe(1);

    // Remove the single item on page 2 -> currentPage must clamp back to page 1 (index 0)
    const itemOnPage2 = harness.component.paginatedItems()[0]!;
    harness.component.removeItem(itemOnPage2.engineIndex);

    expect(harness.component.items().length).toBe(5);
    expect(harness.component.totalPages()).toBe(1);
    expect(harness.component.currentPage()).toBe(0);
    expect(harness.component.paginatedItems().length).toBe(5);

    // Clear all items -> currentPage is 0 and items is empty
    harness.component.clearAll();
    expect(harness.component.items().length).toBe(0);
    expect(harness.component.currentPage()).toBe(0);

    harness.destroy();
  });
});

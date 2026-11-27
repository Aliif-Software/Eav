import '@angular/compiler';
import { Injector, StaticProvider, runInInjectionContext } from '@angular/core';
import { describe, expect, it, vi } from 'vitest';

import { NgEavSchema } from '../../src/schema-transform';
import { EavEngineService } from '../../src/services/eav-engine.service';
import { EavFormService, provideEavForm } from '../../src/services/eav-form.service';

function createFormScope(): {
  injector: Injector;
  engineService: EavEngineService;
  formService: EavFormService;
  destroy: () => void;
} {
  const providers = provideEavForm().map((p) =>
    typeof p === 'function'
      ? ({ provide: p, useClass: p, deps: [] } as StaticProvider)
      : (p as StaticProvider),
  );
  const injector = Injector.create({ providers });
  const engineService = injector.get(EavEngineService);
  const formService = runInInjectionContext(injector, () => new EavFormService());
  return {
    injector,
    engineService,
    formService,
    destroy: () => {
      formService.ngOnDestroy();
      engineService.ngOnDestroy();
    },
  };
}

describe('EavFormService', () => {
  it('should build FormGroup with safe keys including editable fields with value: undefined', () => {
    const scope = createFormScope();
    const schema: NgEavSchema = {
      version: '1.0',
      fields: {
        customerName: { type: 'text', value: 'Acme' },
        optionalNotes: { type: 'text' },
        address: {
          type: 'object',
          fields: {
            city: { type: 'text', value: 'NYC' },
            postalCode: { type: 'text' },
          },
        },
        computedLabel: {
          type: 'computed',
          rule: 'customerName',
        },
      },
    };

    const form = scope.formService.createForm(schema);

    expect(scope.formService.getForm()).toBe(form);
    expect(form.contains('customerName')).toBe(true);
    expect(form.contains('optionalNotes')).toBe(true);
    expect(form.contains('address__city')).toBe(true);
    expect(form.contains('address__postalCode')).toBe(true);
    expect(form.contains('computedLabel')).toBe(false);

    expect(scope.formService.getControl('customerName')?.value).toBe('Acme');
    expect(scope.formService.getControl('optionalNotes')?.value).toBeNull();
    expect(scope.formService.getControl('address.city')?.value).toBe('NYC');
    expect(scope.formService.getControl('address.postalCode')?.value).toBeNull();
    expect(scope.formService.getControlName('items[0].quantity')).toBe('items_0___quantity');

    scope.destroy();
  });

  it('should perform two-way sync between FormControls and EavEngineService and only dispatch changed values', () => {
    const scope = createFormScope();
    const schema: NgEavSchema = {
      version: '1.0',
      fields: {
        price: { type: 'number', value: 10 },
        qty: { type: 'number', value: 3 },
        unchangedField: { type: 'text', value: 'keep' },
        total: { type: 'computed', rule: 'price * qty' },
        items: {
          type: 'collection',
          collection: {
            itemSchema: {
              version: '1.0',
              fields: {
                name: { type: 'text', value: 'Default' },
                cost: { type: 'number', value: 5 },
              },
            },
          },
        },
      },
    };

    const form = scope.formService.createForm(schema);
    expect(scope.formService.getFieldValue('total')).toBe(30);

    // Spy on engine batch dispatches to verify unchanged controls are not re-dispatched
    const dispatchedPaths: string[] = [];
    const origBatch = scope.engineService.batch.bind(scope.engineService);
    vi.spyOn(scope.engineService, 'batch').mockImplementation((fn) => {
      origBatch((dispatch) => {
        fn((cmd) => {
          dispatchedPaths.push(cmd.path);
          dispatch(cmd);
        });
      });
    });

    scope.formService.getControl('price')?.setValue(25);
    expect(scope.formService.getFieldValue('price')).toBe(25);
    expect(scope.formService.getFieldValue('total')).toBe(75);
    expect(dispatchedPaths).toEqual(['price']);

    // Engine structural changes dynamically add/remove controls on the FormGroup
    scope.engineService.appendItem('items', { name: 'Item 1', cost: 40 });
    expect(form.contains('items_0___name')).toBe(true);
    expect(form.contains('items_0___cost')).toBe(true);
    expect(scope.formService.getControl('items[0].name')?.value).toBe('Item 1');
    expect(scope.formService.getControl('items[0].cost')?.value).toBe(40);

    scope.engineService.removeItem('items', 0);
    expect(form.contains('items_0___name')).toBe(false);
    expect(form.contains('items_0___cost')).toBe(false);

    scope.destroy();
  });

  it('should enforce strict value > 0 validator, reject 0 and empty/null, accept 1, and surface schema message', () => {
    const scope = createFormScope();
    const schema: NgEavSchema = {
      version: '1.0',
      fields: {
        quantity: {
          type: 'number',
          value: 1,
          validations: [{ rule: '  value > 0  ', message: 'Quantity must be greater than 0' }],
        },
      },
    };

    scope.formService.createForm(schema);
    const control = scope.formService.getControl('quantity')!;

    expect(control.valid).toBe(true);

    // 0 must be rejected (strict > 0, not >= 0)
    control.setValue(0);
    control.markAsTouched();
    expect(control.invalid).toBe(true);
    expect(control.errors?.['eav']?.message).toBe('Quantity must be greater than 0');
    expect(control.errors?.['eavRange']?.message).toBe('Quantity must be greater than 0');
    expect(scope.formService.hasError('quantity')).toBe(true);
    expect(scope.formService.getErrors('quantity')?.['eav']?.message).toBe(
      'Quantity must be greater than 0',
    );

    // "" and null must also be rejected
    control.setValue('');
    expect(control.invalid).toBe(true);
    expect(control.errors?.['eav']?.message).toBe('Quantity must be greater than 0');

    control.setValue(null);
    expect(control.invalid).toBe(true);
    expect(control.errors?.['eav']?.message).toBe('Quantity must be greater than 0');

    // 1 must be accepted
    control.setValue(1);
    expect(control.valid).toBe(true);
    expect(control.errors).toBeNull();

    scope.destroy();
  });

  it('should not mark control invalid for warning severity validations', () => {
    const scope = createFormScope();
    const schema: NgEavSchema = {
      version: '1.0',
      fields: {
        discount: {
          type: 'number',
          value: 0.4,
          validations: [
            {
              rule: 'value <= 0.2',
              message: 'High discount requires manager review',
              severity: 'warning',
            },
          ],
        },
      },
    };

    scope.formService.createForm(schema);
    const control = scope.formService.getControl('discount')!;
    expect(control.valid).toBe(true);
    expect(control.errors).toBeNull();

    scope.destroy();
  });

  it('should resolve named collection $ref with setTransformOptions and build item controls with validators', () => {
    const scope = createFormScope();
    const lineItemSchema: NgEavSchema = {
      version: '1.0',
      fields: {
        description: {
          type: 'text',
          value: '',
          validations: [{ rule: 'required', message: 'Item description is required' }],
        },
        qty: {
          type: 'number',
          value: 1,
          validations: [{ rule: 'value > 0', message: 'Qty must be > 0' }],
        },
      },
    };

    scope.formService.setTransformOptions({
      schemaRegistry: { LineItem: lineItemSchema },
    });

    const schema: NgEavSchema = {
      version: '1.0',
      fields: {
        items: {
          type: 'collection',
          collection: { itemSchema: 'LineItem' },
        },
      },
    };

    scope.formService.createForm(schema);

    // Resolved uiSchema must have the LineItem object
    const resolvedUiSchema = scope.formService.getUiSchema();
    expect(typeof resolvedUiSchema?.fields.items?.collection?.itemSchema).toBe('object');

    scope.engineService.appendItem('items', { description: '', qty: 0 });

    const descControl = scope.formService.getControl('items[0].description')!;
    const qtyControl = scope.formService.getControl('items[0].qty')!;
    expect(descControl).not.toBeNull();
    expect(qtyControl).not.toBeNull();
    expect(descControl.invalid).toBe(true);
    expect(descControl.errors?.['eav']?.message).toBe('Item description is required');
    expect(qtyControl.invalid).toBe(true);
    expect(qtyControl.errors?.['eav']?.message).toBe('Qty must be > 0');

    scope.destroy();
  });

  it('should recompile engine and update controls (including same-named fields) on dynamic schema swap', () => {
    const scope = createFormScope();
    const schemaA: NgEavSchema = {
      version: '1.0',
      fields: {
        firstField: { type: 'text', value: 'Hello' },
        sharedPrice: { type: 'number', value: 10 },
      },
    };
    const schemaB: NgEavSchema = {
      version: '2.0',
      fields: {
        secondField: { type: 'number', value: 42 },
        sharedPrice: {
          type: 'number',
          value: 99,
          validations: [{ rule: 'value >= 100', message: 'Min 100 in v2' }],
        },
      },
    };

    const form = scope.formService.createForm(schemaA);
    expect(form.contains('firstField')).toBe(true);
    expect(form.contains('secondField')).toBe(false);
    expect(scope.formService.getControl('sharedPrice')?.value).toBe(10);
    expect(scope.formService.getControl('sharedPrice')?.valid).toBe(true);

    scope.formService.createForm(schemaB);
    expect(form.contains('firstField')).toBe(false);
    expect(form.contains('secondField')).toBe(true);
    expect(scope.formService.getFieldValue('secondField')).toBe(42);
    expect(scope.formService.getControl('sharedPrice')?.value).toBe(99);
    expect(scope.formService.getControl('sharedPrice')?.invalid).toBe(true);
    expect(scope.formService.getControl('sharedPrice')?.errors?.['eav']?.message).toBe(
      'Min 100 in v2',
    );

    scope.destroy();
  });

  it('should re-evaluate cross-field validations when a sibling dependency changes', () => {
    const scope = createFormScope();
    const schema: NgEavSchema = {
      version: '1.0',
      fields: {
        price: { type: 'number', value: 100 },
        discount: {
          type: 'number',
          value: 80,
          validations: [{ rule: 'discount < price', message: 'Discount must be less than price' }],
        },
      },
    };

    scope.formService.createForm(schema);
    const priceCtrl = scope.formService.getControl('price')!;
    const discountCtrl = scope.formService.getControl('discount')!;

    expect(discountCtrl.valid).toBe(true);

    // Lowering price below discount invalidates discount control automatically
    priceCtrl.setValue(50);
    expect(discountCtrl.invalid).toBe(true);
    expect(discountCtrl.errors?.['eav']?.message).toBe('Discount must be less than price');

    // Raising price above discount makes discount valid again
    priceCtrl.setValue(120);
    expect(discountCtrl.valid).toBe(true);

    scope.destroy();
  });

  it('should track readonly state via setReadonly and isReadonly', () => {
    const scope = createFormScope();
    expect(scope.formService.isReadonly()).toBe(false);
    scope.formService.setReadonly(true);
    expect(scope.formService.isReadonly()).toBe(true);
    scope.formService.setReadonly(false);
    expect(scope.formService.isReadonly()).toBe(false);
    scope.destroy();
  });

  it('should completely isolate two separate provideEavForm() injector scopes', () => {
    const scopeA = createFormScope();
    const scopeB = createFormScope();

    const schema: NgEavSchema = {
      version: '1.0',
      fields: {
        customerName: { type: 'text', value: 'Initial' },
      },
    };

    scopeA.formService.createForm(schema);
    scopeB.formService.createForm(schema);

    scopeA.formService.getControl('customerName')?.setValue('Customer A');

    expect(scopeA.formService.getFieldValue('customerName')).toBe('Customer A');
    expect(scopeB.formService.getFieldValue('customerName')).toBe('Initial');
    expect(scopeB.formService.getControl('customerName')?.value).toBe('Initial');

    scopeA.destroy();
    scopeB.destroy();
  });
});

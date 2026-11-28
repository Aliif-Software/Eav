import '@angular/compiler';
import {
  DestroyRef,
  Injector,
  StaticProvider,
  WritableSignal,
  runInInjectionContext,
  signal,
} from '@angular/core';
import { describe, expect, it } from 'vitest';

import { EavFieldComponent } from '../../src/components/eav-field.component';
import { EavFieldType } from '../../src/constants';
import { NgEavField, NgEavSchema } from '../../src/schema-transform';
import { EavEngineService } from '../../src/services/eav-engine.service';
import { EavFormService, provideEavForm } from '../../src/services/eav-form.service';

function createFieldTestHarness(schema: NgEavSchema, initialFieldName: string) {
  let isDestroyed = false;
  const destroyCallbacks: Array<() => void> = [];
  const destroyRef: DestroyRef = {
    get destroyed() {
      return isDestroyed;
    },
    onDestroy: (cb: () => void) => {
      destroyCallbacks.push(cb);
      return () => {};
    },
  };

  const providers: StaticProvider[] = [
    ...provideEavForm().map((p) =>
      typeof p === 'function'
        ? ({ provide: p, useClass: p, deps: [] } as StaticProvider)
        : (p as StaticProvider),
    ),
    { provide: DestroyRef, useValue: destroyRef },
  ];

  const injector = Injector.create({ providers });
  const engineService = injector.get(EavEngineService);
  const formService = runInInjectionContext(injector, () => new EavFormService());

  const childInjector = Injector.create({
    parent: injector,
    providers: [
      { provide: EavEngineService, useValue: engineService },
      { provide: EavFormService, useValue: formService },
      { provide: DestroyRef, useValue: destroyRef },
    ],
  });

  formService.createForm(schema);

  const component = runInInjectionContext(childInjector, () => new EavFieldComponent());
  const fieldNameSignal: WritableSignal<string> = signal(initialFieldName);
  const fieldSignal: WritableSignal<NgEavField> = signal(schema.fields[initialFieldName]!);
  const hideLabelSignal: WritableSignal<boolean> = signal(false);

  Object.assign(component, {
    fieldName: fieldNameSignal,
    field: fieldSignal,
    hideLabel: hideLabelSignal,
  });

  return {
    component,
    engineService,
    formService,
    fieldNameSignal,
    fieldSignal,
    hideLabelSignal,
    destroy: () => {
      isDestroyed = true;
      destroyCallbacks.forEach((cb) => cb());
      formService.ngOnDestroy();
      engineService.ngOnDestroy();
    },
  };
}

describe('EavFieldComponent', () => {
  const sampleSchema: NgEavSchema = {
    version: '1.0',
    fields: {
      customerName: {
        type: EavFieldType.Text,
        value: 'Acme',
        validations: [{ rule: 'required', message: 'Customer name is required' }],
        ui: { label: 'Customer Name', hint: 'Legal entity name' },
      },
      customerEmail: {
        type: EavFieldType.Email,
        value: 'billing@acme.com',
        validations: [{ rule: 'email', message: 'Invalid email' }],
      },
      quantity: {
        type: EavFieldType.Number,
        value: 2,
        validations: [{ rule: 'value > 0', message: 'Must be positive' }],
      },
      invoiceDate: {
        type: EavFieldType.Date,
        value: '2026-01-01',
      },
      lineTotal: {
        type: EavFieldType.Computed,
        rule: 'quantity * 50',
      },
      tierLabel: {
        type: EavFieldType.Computed,
        rule: 'IF(quantity > 10, "Enterprise", "Standard")',
      },
    },
  };

  it('should derive controlName, inputId, errorId, hintId, and isRequired from field inputs', () => {
    const harness = createFieldTestHarness(sampleSchema, 'customerName');

    expect(harness.component.controlName()).toBe('customerName');
    expect(harness.component.inputId()).toBe('eav-field-customerName');
    expect(harness.component.errorId()).toBe('eav-field-customerName-error');
    expect(harness.component.hintId()).toBe('eav-field-customerName-hint');
    expect(harness.component.isRequired()).toBe(true);
    expect(harness.component.activeForm()).toBe(harness.formService.getForm());

    harness.destroy();
  });

  it('should resolve inputType for text, email, number, and date fields', () => {
    const harness = createFieldTestHarness(sampleSchema, 'customerName');
    expect(harness.component.inputType()).toBe('text');

    harness.fieldNameSignal.set('customerEmail');
    harness.fieldSignal.set(sampleSchema.fields['customerEmail']!);
    expect(harness.component.inputType()).toBe('email');

    harness.fieldNameSignal.set('quantity');
    harness.fieldSignal.set(sampleSchema.fields['quantity']!);
    expect(harness.component.inputType()).toBe('number');

    harness.fieldNameSignal.set('invoiceDate');
    harness.fieldSignal.set(sampleSchema.fields['invoiceDate']!);
    expect(harness.component.inputType()).toBe('date');

    harness.destroy();
  });

  it('should distinguish numeric vs non-numeric computed fields via isNumericComputed()', () => {
    const harness = createFieldTestHarness(sampleSchema, 'lineTotal');
    harness.fieldSignal.set(sampleSchema.fields['lineTotal']!);

    expect(harness.component.computedValue()).toBe(100);
    expect(harness.component.isNumericComputed()).toBe(true);

    // Non-numeric string computed field must not be treated as numeric
    harness.fieldNameSignal.set('tierLabel');
    harness.fieldSignal.set(sampleSchema.fields['tierLabel']!);

    expect(harness.component.computedValue()).toBe('Standard');
    expect(harness.component.isNumericComputed()).toBe(false);

    harness.engineService.setValue('quantity', 20);
    expect(harness.component.computedValue()).toBe('Enterprise');
    expect(harness.component.isNumericComputed()).toBe(false);

    harness.destroy();
  });

  it('should report validation errors, error messages, and aria-describedby accurately', () => {
    const harness = createFieldTestHarness(sampleSchema, 'customerName');

    // Valid with hint -> describedBy points to hintId
    expect(harness.component.hasError()).toBe(false);
    expect(harness.component.describedBy()).toBe('eav-field-customerName-hint');

    // When hideLabel is true, hint is suppressed
    harness.hideLabelSignal.set(true);
    expect(harness.component.describedBy()).toBeNull();
    harness.hideLabelSignal.set(false);

    // Trigger required error
    const control = harness.formService.getControl('customerName')!;
    control.setValue('');
    control.markAsTouched();

    expect(harness.component.hasError()).toBe(true);
    expect(harness.component.getErrorMessage()).toBe('Customer name is required');
    expect(harness.component.describedBy()).toBe('eav-field-customerName-error');

    harness.destroy();
  });

  it('should reflect formService readonly state via isReadonly()', () => {
    const harness = createFieldTestHarness(sampleSchema, 'customerName');

    expect(harness.component.isReadonly()).toBe(false);
    harness.formService.setReadonly(true);
    expect(harness.component.isReadonly()).toBe(true);

    harness.destroy();
  });
});

import '@angular/compiler';
import {
  AsyncValidationService,
  HiddenValueBehavior,
  ValidationRuleName,
  type ValidationSummary,
} from '@aliifsoftware/eav-core';
import {
  DestroyRef,
  Injectable,
  StaticProvider,
  WritableSignal,
  runInInjectionContext,
  signal,
} from '@angular/core';
import { describe, expect, it } from 'vitest';

import {
  EavCheckboxControlComponent,
  EavComputedControlComponent,
  EavNumberControlComponent,
  EavRadioControlComponent,
  EavSelectControlComponent,
  EavTextControlComponent,
} from '../../src/components';
import { EavFieldShellComponent } from '../../src/components/eav-field-shell.component';
import { EavFieldComponent } from '../../src/components/eav-field.component';
import { EavFormComponent } from '../../src/components/eav-form.component';
import { EavNodeComponent } from '../../src/components/eav-node.component';
import { EavFieldType } from '../../src/constants';
import { NgEavField, NgEavSchema } from '../../src/schema-transform';
import { EavEngineService } from '../../src/services/eav-engine.service';
import { EavFieldRegistryService } from '../../src/services/eav-field-registry.service';
import { EavFormService } from '../../src/services/eav-form.service';
import {
  EAV_TEXT_RESOLVER,
  EavTextResolver,
  provideEavTextResolver,
} from '../../src/services/eav-text-resolver';
import { createChildInjector, createFormScope } from '../helpers/form-scope';

function createFieldTestHarness(schema: NgEavSchema, initialFieldName: string) {
  const scope = createFormScope([
    {
      provide: EavFieldRegistryService,
      useClass: EavFieldRegistryService,
      deps: [],
    } as StaticProvider,
  ]);
  const { injector, engineService, formService, destroyRef } = scope;

  const childInjector = createChildInjector(injector, [
    { provide: EavEngineService, useValue: engineService },
    { provide: EavFormService, useValue: formService },
    { provide: EavFieldRegistryService, useValue: injector.get(EavFieldRegistryService) },
    { provide: DestroyRef, useValue: destroyRef },
  ]);

  formService.createForm(schema);

  const component = runInInjectionContext(childInjector, () => new EavFieldComponent());
  const fieldNameSignal: WritableSignal<string> = signal(initialFieldName);
  const fieldSignal: WritableSignal<NgEavField | undefined> = signal(
    schema.fields[initialFieldName],
  );
  const hideLabelSignal: WritableSignal<boolean> = signal(false);

  Object.assign(component, {
    fieldName: fieldNameSignal,
    field: fieldSignal,
    hideLabel: hideLabelSignal,
  });

  return {
    component,
    childInjector,
    engineService,
    formService,
    fieldNameSignal,
    fieldSignal,
    hideLabelSignal,
    destroy: scope.destroy,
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

  it('should derive controlName, form-scoped inputId, errorId, hintId, and isRequired from field inputs', () => {
    const harness = createFieldTestHarness(sampleSchema, 'customerName');
    const expectedPrefix = `${harness.formService.getFieldIdPrefix()}-eav-field-customerName`;

    expect(harness.component.controlName()).toBe('customerName');
    expect(harness.component.inputId()).toBe(expectedPrefix);
    expect(harness.component.errorId()).toBe(`${expectedPrefix}-error`);
    expect(harness.component.hintId()).toBe(`${expectedPrefix}-hint`);
    expect(harness.component.isRequired()).toBe(true);
    expect(harness.component.activeForm()).toBe(harness.formService.getForm());

    harness.destroy();
  });

  it('should resolve an omitted [field] input from the authoring schema', () => {
    const harness = createFieldTestHarness(sampleSchema, 'customerName');

    harness.fieldSignal.set(undefined);
    expect(harness.component.resolvedField()).toStrictEqual(sampleSchema.fields['customerName']);
    expect(harness.component.isRequired()).toBe(true);
    expect(harness.component.inputType()).toBe('text');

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
    const expectedPrefix = `${harness.formService.getFieldIdPrefix()}-eav-field-customerName`;

    // Valid with hint -> describedBy points to hintId
    expect(harness.component.hasError()).toBe(false);
    expect(harness.component.describedBy()).toBe(`${expectedPrefix}-hint`);

    // When hideLabel is true, hint is suppressed
    harness.hideLabelSignal.set(true);
    expect(harness.component.describedBy()).toBeNull();
    harness.hideLabelSignal.set(false);

    // Trigger required error
    const field = harness.formService.getField('customerName');
    if (!field) throw new Error('Expected customerName field');
    field().value.set('');
    field().markAsTouched();

    expect(harness.component.hasError()).toBe(true);
    expect(harness.component.getErrorMessage()).toBe('Customer name is required');
    expect(harness.component.describedBy()).toBe(`${expectedPrefix}-error`);

    harness.destroy();
  });

  it('produces distinct DOM IDs for identical paths across independent form scopes', () => {
    const first = createFieldTestHarness(sampleSchema, 'customerName');
    const second = createFieldTestHarness(sampleSchema, 'customerName');

    expect(first.component.inputId()).not.toBe(second.component.inputId());
    expect(first.component.errorId()).not.toBe(second.component.errorId());
    expect(first.component.hintId()).not.toBe(second.component.hintId());
    expect(first.component.inputId()).toMatch(/^eav-form-\d+-eav-field-customerName$/);
    expect(second.component.inputId()).toMatch(/^eav-form-\d+-eav-field-customerName$/);

    first.destroy();
    second.destroy();
  });

  it('should reflect formService readonly state via isReadonly()', () => {
    const harness = createFieldTestHarness(sampleSchema, 'customerName');

    expect(harness.component.isReadonly()).toBe(false);
    harness.formService.setReadonly(true);
    expect(harness.component.isReadonly()).toBe(true);

    harness.destroy();
  });

  it('should resolve strongly-typed built-in control renderers from EavFieldRegistryService and dispatch EavNodeComponent by level and type', () => {
    const nestedSchema: NgEavSchema = {
      version: '1.0',
      fields: {
        customer: {
          type: EavFieldType.Object,
          ui: { label: 'Customer Section' },
          fields: {
            name: { type: EavFieldType.Text, value: 'Acme', ui: { label: 'Name' } },
            active: { type: EavFieldType.Checkbox, value: true, ui: { label: 'Active' } },
          },
        },
        qty: { type: EavFieldType.Number, value: 3 },
        total: { type: EavFieldType.Computed, rule: 'qty * 10' },
        secretCode: {
          type: EavFieldType.Text,
          value: 'hidden',
          visibility: { onHide: HiddenValueBehavior.Preserve, rule: 'qty > 10' },
        },
      },
    };

    const harness = createFieldTestHarness(nestedSchema, 'qty');
    expect(harness.component.activeRenderer()).toBe(EavNumberControlComponent);

    harness.fieldNameSignal.set('total');
    harness.fieldSignal.set(nestedSchema.fields['total']!);
    expect(harness.component.activeRenderer()).toBe(EavComputedControlComponent);

    // Visibility rule automatically hides secretCode when qty <= 10
    harness.fieldNameSignal.set('secretCode');
    harness.fieldSignal.set(nestedSchema.fields['secretCode']!);
    expect(harness.component.isVisible()).toBe(false);
    harness.engineService.setValue('qty', 15);
    expect(harness.component.isVisible()).toBe(true);

    // Verify EavNodeComponent resolves object groups and child entries by level
    const node = runInInjectionContext(harness.childInjector, () => new EavNodeComponent());
    Object.assign(node, {
      path: signal('customer'),
      field: signal(undefined),
      level: signal(0),
      hideLabel: signal(false),
    });
    expect(node.isObjectGroup()).toBe(true);
    expect(node.isCollection()).toBe(false);
    expect(node.childEntries().map((c) => c.path)).toEqual(['customer.name', 'customer.active']);

    // Verify EavFieldShellComponent level-based typography and checkbox label suppression
    const shell = runInInjectionContext(harness.childInjector, () => new EavFieldShellComponent());
    Object.assign(shell, {
      fieldName: signal('customer.active'),
      field: signal(nestedSchema.fields['customer']!.fields!['active']!),
      inputId: signal('id-1'),
      errorId: signal('id-1-err'),
      hintId: signal('id-1-hint'),
      hideLabel: signal(false),
      isRequired: signal(false),
      hasError: signal(false),
      errorMessage: signal(''),
      level: signal(1),
    });
    expect(shell.showHeaderLabel()).toBe(false);
    expect(shell.labelClass()).toBe('eav-field-label-nested');

    expect(EavTextControlComponent).toBeDefined();
    expect(EavCheckboxControlComponent).toBeDefined();

    // EavFormComponent compiles only in ngOnInit/ngOnChanges, keeping form() a pure read-only signal
    const formComp = runInInjectionContext(harness.childInjector, () => new EavFormComponent());
    Object.assign(formComp, {
      schema: signal(nestedSchema),
      disabled: signal(false),
      readonly: signal(false),
    });
    expect(formComp.form()).toBeNull();
    formComp.ngOnChanges();
    expect(formComp.form()).not.toBeNull();
    expect(formComp.rootEntries().length).toBe(4);
    formComp.ngOnDestroy();

    harness.destroy();
  });

  it('should gate EavFormComponent.onSubmit() on ValidationSummary.ready and emit valueChange and statusChange', async () => {
    const scope = createFormScope();
    const formComp = runInInjectionContext(scope.injector, () => new EavFormComponent());
    const schema: NgEavSchema = {
      version: '1.0',
      fields: {
        name: {
          type: EavFieldType.Text,
          value: '',
          validations: [{ rule: ValidationRuleName.Required, message: 'Name is required' }],
        },
        divisor: {
          type: EavFieldType.Number,
          value: 2,
        },
        ratio: {
          type: EavFieldType.Computed,
          rule: '10 / divisor',
        },
      },
    };
    Object.assign(formComp, {
      schema: signal(schema),
      disabled: signal(false),
      readonly: signal(false),
    });

    const submittedValues: unknown[] = [];
    const invalidSummaries: ValidationSummary[] = [];
    const valueEvents: unknown[] = [];
    const statusEvents: string[] = [];
    formComp.submitted.subscribe((value) => submittedValues.push(value));
    formComp.invalidSubmit.subscribe((summary) => invalidSummaries.push(summary));
    formComp.valueChange.subscribe((value) => valueEvents.push(value));
    formComp.statusChange.subscribe((status) => statusEvents.push(status));

    try {
      formComp.ngOnChanges();

      // Invalid required field blocks submitted and emits invalidSubmit
      await formComp.onSubmit();
      expect(submittedValues).toHaveLength(0);
      expect(invalidSummaries).toHaveLength(1);
      expect(invalidSummaries[0]?.valid).toBe(false);
      expect(invalidSummaries[0]?.ready).toBe(false);

      // Satisfying required field emits valueChange and statusChange
      scope.engineService.setValue('name', 'Ada');
      expect(valueEvents.length).toBeGreaterThan(0);
      expect(statusEvents).toContain('VALID');

      // Active blackboard evaluation error (10 / 0) still blocks submitted even when rules are valid
      scope.engineService.setValue('divisor', 0);
      await formComp.onSubmit();
      expect(submittedValues).toHaveLength(0);
      expect(invalidSummaries).toHaveLength(2);
      expect(invalidSummaries[1]?.valid).toBe(true);
      expect(invalidSummaries[1]?.ready).toBe(false);
      expect(invalidSummaries[1]?.evaluationErrors['ratio']).toBeDefined();

      // Restoring valid computation allows submitted emission
      scope.engineService.setValue('divisor', 5);
      await formComp.onSubmit();
      expect(submittedValues).toHaveLength(1);
      expect(submittedValues[0]).toMatchObject({ name: 'Ada', divisor: 5 });
      expect(scope.engineService.getValue('ratio')).toBe(2);

      // Prototype keys return undefined via shared resolveAuthoringUiField
      expect(scope.formService.resolveField('toString')).toBeUndefined();
      expect(scope.formService.resolveField('__proto__')).toBeUndefined();
    } finally {
      formComp.ngOnDestroy();
      scope.destroy();
    }
  });

  it('should emit post-sync valueChange after onHide reset during Signal Form edits', () => {
    const scope = createFormScope();
    const childInjector = createChildInjector(scope.injector, [
      { provide: EavEngineService, useValue: scope.engineService },
      { provide: EavFormService, useValue: scope.formService },
      { provide: DestroyRef, useValue: scope.destroyRef },
    ]);
    const formComp = runInInjectionContext(childInjector, () => new EavFormComponent());
    const schema: NgEavSchema = {
      version: '1.0',
      fields: {
        showSecret: { type: EavFieldType.Checkbox, value: true },
        secret: {
          type: EavFieldType.Text,
          value: 'top-secret',
          visibility: {
            rule: 'showSecret == true',
            onHide: HiddenValueBehavior.Reset,
          },
        },
      },
    };
    Object.assign(formComp, {
      schema: signal(schema),
      disabled: signal(false),
      readonly: signal(false),
    });

    const emittedValues: Array<Record<string, unknown>> = [];
    formComp.valueChange.subscribe((value) => emittedValues.push({ ...value }));

    try {
      formComp.ngOnChanges();
      const showSecretField = scope.formService.getField('showSecret');
      expect(showSecretField).toBeDefined();
      showSecretField?.().value.set(false);

      expect(emittedValues).toHaveLength(1);
      expect(emittedValues[0]?.['showSecret']).toBe(false);
      expect(emittedValues[0]?.['secret']).toBe('');
      expect(scope.engineService.getValue('secret')).toBeNull();
    } finally {
      formComp.ngOnDestroy();
      scope.destroy();
    }
  });

  it('should not emit submitted or invalidSubmit when EavFormComponent is destroyed during async onSubmit()', async () => {
    const scope = createFormScope();
    const formComp = runInInjectionContext(scope.injector, () => new EavFormComponent());
    const schema: NgEavSchema = {
      version: '1.0',
      fields: {
        username: { type: EavFieldType.Text, value: 'ada' },
      },
    };
    Object.assign(formComp, {
      schema: signal(schema),
      disabled: signal(false),
      readonly: signal(false),
    });

    const submittedValues: unknown[] = [];
    const invalidSummaries: ValidationSummary[] = [];
    formComp.submitted.subscribe((value) => submittedValues.push(value));
    formComp.invalidSubmit.subscribe((summary) => invalidSummaries.push(summary));

    const deferred: {
      resolve: ((value: { path: string; valid: boolean }) => void) | undefined;
    } = { resolve: undefined };
    const asyncPromise = new Promise<{ path: string; valid: boolean }>((resolve) => {
      deferred.resolve = resolve;
    });
    let asyncService: AsyncValidationService | null = null;
    try {
      formComp.ngOnChanges();
      const validation = scope.engineService.getValidation();
      expect(validation).not.toBeNull();
      if (!validation) return;

      asyncService = new AsyncValidationService(validation, { debounceMs: 0 });
      asyncService.registerAsyncValidator('username', () => asyncPromise);
      void asyncService.validateAsync('username', 'ada');

      const pendingSubmit = formComp.onSubmit();
      formComp.ngOnDestroy();
      deferred.resolve?.({ path: 'username', valid: true });
      await pendingSubmit;

      expect(submittedValues).toHaveLength(0);
      expect(invalidSummaries).toHaveLength(0);
    } finally {
      asyncService?.destroy();
      formComp.ngOnDestroy();
      scope.destroy();
    }
  });

  it('should treat trimmed required and requiredTrue rules as required on EavFieldComponent', () => {
    const scope = createFormScope();
    const schema: NgEavSchema = {
      version: '1.0',
      fields: {
        paddedReq: {
          type: EavFieldType.Text,
          value: '',
          validations: [{ rule: `  ${ValidationRuleName.Required}  `, message: 'Required' }],
        },
        consent: {
          type: EavFieldType.Checkbox,
          value: false,
          validations: [{ rule: ` ${ValidationRuleName.RequiredTrue} `, message: 'Must agree' }],
        },
      },
    };
    scope.formService.createForm(schema);
    const childInjector = createChildInjector(scope.injector, [
      { provide: EavEngineService, useValue: scope.engineService },
      { provide: EavFormService, useValue: scope.formService },
      { provide: DestroyRef, useValue: scope.destroyRef },
    ]);

    const paddedComp = runInInjectionContext(childInjector, () => new EavFieldComponent());
    Object.assign(paddedComp, { fieldName: signal('paddedReq') });
    expect(paddedComp.isRequired()).toBe(true);

    const consentComp = runInInjectionContext(childInjector, () => new EavFieldComponent());
    Object.assign(consentComp, { fieldName: signal('consent') });
    expect(consentComp.isRequired()).toBe(true);

    scope.destroy();
  });

  it('should reactively resolve labels, hints, errors, and option labels via signal-backed EAV_TEXT_RESOLVER', () => {
    @Injectable()
    class TestI18nResolver implements EavTextResolver {
      readonly locale = signal<'en' | 'ar'>('en');

      label(path: string, field: NgEavField): string | undefined {
        if (this.locale() === 'ar' && path === 'madhhab') return 'المذهب';
        if (this.locale() === 'ar' && path === 'agreed') return 'موافق';
        return field.ui?.label;
      }

      hint(path: string, field: NgEavField): string | undefined {
        if (this.locale() === 'ar' && path === 'madhhab') return 'اختر المذهب';
        return field.ui?.hint;
      }

      error(messageOrCode: string): string | undefined {
        if (this.locale() === 'ar' && messageOrCode === 'err.required') return 'مطلوب';
        return messageOrCode;
      }

      option(value: string | number | boolean, fallbackLabel: string): string | undefined {
        if (this.locale() === 'ar' && value === 'hanafi') return 'حنفي';
        return fallbackLabel;
      }
    }

    const i18nSchema: NgEavSchema = {
      version: '1.0',
      fields: {
        madhhab: {
          type: EavFieldType.Select,
          value: '',
          validations: [{ rule: 'required', message: 'err.required' }],
          ui: {
            label: 'School',
            hint: 'Choose a school',
            options: [{ label: 'Hanafi', value: 'hanafi' }],
          },
        },
        agreed: {
          type: EavFieldType.Checkbox,
          value: false,
          ui: { label: 'Agreed' },
        },
      },
    };

    const i18n = new TestI18nResolver();
    expect(provideEavTextResolver(TestI18nResolver)).toEqual({
      provide: EAV_TEXT_RESOLVER,
      useExisting: TestI18nResolver,
    });
    expect(provideEavTextResolver(i18n)).toEqual({
      provide: EAV_TEXT_RESOLVER,
      useValue: i18n,
    });

    const scope = createFormScope([]);
    const childInjector = createChildInjector(scope.injector, [
      { provide: EavEngineService, useValue: scope.engineService },
      { provide: EavFormService, useValue: scope.formService },
      { provide: DestroyRef, useValue: scope.destroyRef },
      { provide: EAV_TEXT_RESOLVER, useValue: i18n },
    ]);

    scope.formService.createForm(i18nSchema);

    const fieldComp = runInInjectionContext(childInjector, () => new EavFieldComponent());
    Object.assign(fieldComp, {
      fieldName: signal('madhhab'),
      field: signal(i18nSchema.fields['madhhab']),
      hideLabel: signal(false),
    });

    const shellComp = runInInjectionContext(childInjector, () => new EavFieldShellComponent());
    Object.assign(shellComp, {
      fieldName: signal('madhhab'),
      field: signal(i18nSchema.fields['madhhab']!),
      inputId: signal('id-madhhab'),
      errorId: signal('id-madhhab-err'),
      hintId: signal('id-madhhab-hint'),
      hideLabel: signal(false),
      isRequired: signal(true),
      hasError: signal(false),
      errorMessage: signal(''),
      level: signal(0),
    });

    const selectComp = runInInjectionContext(childInjector, () => new EavSelectControlComponent());
    Object.assign(selectComp, {
      fieldName: signal('madhhab'),
      field: signal(i18nSchema.fields['madhhab']!),
    });

    const radioComp = runInInjectionContext(childInjector, () => new EavRadioControlComponent());
    Object.assign(radioComp, {
      fieldName: signal('madhhab'),
      field: signal(i18nSchema.fields['madhhab']!),
    });

    const checkboxComp = runInInjectionContext(
      childInjector,
      () => new EavCheckboxControlComponent(),
    );
    Object.assign(checkboxComp, {
      fieldName: signal('agreed'),
      field: signal(i18nSchema.fields['agreed']!),
    });

    const signalField = scope.formService.getField('madhhab')!;
    signalField().markAsTouched();

    expect(shellComp.resolvedLabel()).toBe('School');
    expect(shellComp.resolvedHint()).toBe('Choose a school');
    expect(fieldComp.getErrorMessage()).toBe('err.required');
    expect(selectComp.resolvedOptions()).toEqual([{ value: 'hanafi', label: 'Hanafi' }]);
    expect(radioComp.resolvedOptions()).toEqual([{ value: 'hanafi', label: 'Hanafi' }]);
    expect(checkboxComp.resolvedLabel()).toBe('Agreed');

    // Switching the locale signal updates every resolved text reactively
    i18n.locale.set('ar');
    expect(shellComp.resolvedLabel()).toBe('المذهب');
    expect(shellComp.resolvedHint()).toBe('اختر المذهب');
    expect(fieldComp.getErrorMessage()).toBe('مطلوب');
    expect(selectComp.resolvedOptions()).toEqual([{ value: 'hanafi', label: 'حنفي' }]);
    expect(radioComp.resolvedOptions()).toEqual([{ value: 'hanafi', label: 'حنفي' }]);
    expect(checkboxComp.resolvedLabel()).toBe('موافق');

    scope.destroy();
  });
});

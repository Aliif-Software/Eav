import { NgComponentOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, Type, computed, inject, input } from '@angular/core';
import type { EngineValue } from '@eav/core';

import { EavFieldType, EavValidationRule } from '../constants';
import { NgEavField } from '../schema-transform';
import { EavEngineService } from '../services/eav-engine.service';
import { EavFieldRegistryService } from '../services/eav-field-registry.service';
import { EavFormService, EavSignalField, EavSignalForm } from '../services/eav-form.service';
import { EavComputedControlComponent, EavTextControlComponent } from './eav-controls.component';
import { EavFieldShellComponent } from './eav-field-shell.component';

/**
 * Renders a single EAV field by wrapping the resolved control renderer from
 * `EavFieldRegistryService` inside `<eav-field-shell>`.
 *
 * Automatically respects engine visibility rules (`isVisible()`) and surfaces validation errors.
 */
@Component({
  selector: 'eav-field',
  standalone: true,
  imports: [NgComponentOutlet, EavFieldShellComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (field() && isVisible() && (field().type === FieldType.Computed || fieldTree())) {
      <eav-field-shell
        [fieldName]="fieldName()"
        [field]="field()"
        [inputId]="inputId()"
        [errorId]="errorId()"
        [hintId]="hintId()"
        [hideLabel]="hideLabel()"
        [isRequired]="isRequired()"
        [hasError]="hasError()"
        [errorMessage]="getErrorMessage()"
        [level]="level()"
      >
        <ng-container *ngComponentOutlet="activeRenderer(); inputs: customRendererInputs()" />
      </eav-field-shell>
    }
  `,
})
export class EavFieldComponent {
  readonly fieldName = input.required<string>();
  readonly field = input.required<NgEavField>();
  readonly form = input<EavSignalForm | undefined>(undefined);
  readonly hideLabel = input(false);
  readonly level = input(0);

  readonly FieldType = EavFieldType;

  private readonly formService = inject(EavFormService);
  private readonly engineService = inject(EavEngineService);
  private readonly fieldRegistry = inject(EavFieldRegistryService, { optional: true });

  readonly controlName = computed(() => this.formService.getControlName(this.fieldName()));
  readonly activeForm = computed(() => this.form() ?? this.formService.getForm());
  readonly fieldTree = computed<EavSignalField | null>(() => {
    this.engineService.version();
    return this.formService.getField(this.fieldName());
  });

  readonly isVisible = computed<boolean>(() => {
    this.engineService.version();
    const ft = this.fieldTree();
    if (ft && ft().hidden()) {
      return false;
    }
    return this.formService.isFieldVisibleSafe(this.fieldName());
  });

  readonly isReadonly = computed(() => this.formService.isReadonly());

  readonly customRenderer = computed<Type<unknown> | undefined>(() =>
    this.fieldRegistry?.get(this.field().ui?.component ?? this.field().type),
  );

  readonly activeRenderer = computed<Type<unknown>>(() => {
    const resolved =
      this.fieldRegistry?.get(this.field().ui?.component) ??
      this.fieldRegistry?.get(this.field().type);
    if (resolved) return resolved;
    return this.field().type === EavFieldType.Computed
      ? EavComputedControlComponent
      : EavTextControlComponent;
  });

  readonly inputId = computed(() => `eav-field-${this.controlName()}`);
  readonly errorId = computed(() => `${this.inputId()}-error`);
  readonly hintId = computed(() => `${this.inputId()}-hint`);

  readonly describedBy = computed(() => {
    if (this.hasError()) return this.errorId();
    if (this.field().ui?.hint && !this.hideLabel()) return this.hintId();
    return null;
  });

  readonly customRendererInputs = computed(() => ({
    fieldName: this.fieldName(),
    field: this.field(),
    form: this.activeForm(),
    fieldTree: this.fieldTree(),
    controlName: this.controlName(),
    inputId: this.inputId(),
    describedBy: this.describedBy(),
    hasError: this.hasError(),
    isRequired: this.isRequired(),
    readonly: this.isReadonly(),
  }));

  readonly inputType = computed(() => {
    const t = this.field().type;
    if (t === EavFieldType.Number) return 'number';
    if (t === EavFieldType.Email) return 'email';
    if (t === EavFieldType.Date) return 'date';
    return 'text';
  });

  readonly computedValue = computed<EngineValue | undefined>(() => {
    const snapshot = this.engineService.state();
    const node = snapshot[this.fieldName()] as { kind: string; value: EngineValue } | undefined;
    return node?.kind === 'value' ? node.value : undefined;
  });

  readonly isNumericComputed = computed(() => typeof this.computedValue() === 'number');
  readonly numericComputedValue = computed<number | null>(() => {
    const val = this.computedValue();
    return typeof val === 'number' ? val : null;
  });

  hasError(): boolean {
    return this.formService.hasError(this.fieldName());
  }

  getErrorMessage(): string {
    const errors = this.formService.getErrors(this.fieldName());
    if (errors.length === 0) return 'Invalid value';
    const first = errors[0];
    if (first?.message) return first.message;
    if (first?.kind === 'required') return 'Required';
    if (first?.kind === 'email') return 'Invalid email';
    return 'Invalid value';
  }

  isRequired(): boolean {
    return this.field().validations?.some((v) => v.rule === EavValidationRule.Required) ?? false;
  }
}

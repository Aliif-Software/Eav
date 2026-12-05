import { NgComponentOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, Type, computed, inject, input } from '@angular/core';

import { EavFieldType, EavValidationRule } from '../constants';
import { NgEavField } from '../schema-transform';
import { EavEngineService } from '../services/eav-engine.service';
import { EavFieldRegistryService } from '../services/eav-field-registry.service';
import { EavFormService, EavSignalField, EavSignalForm } from '../services/eav-form.service';
import { EAV_TEXT_RESOLVER } from '../services/eav-text-resolver';
import { tryInjectOptional } from '../try-inject';
import { EavComputedControlComponent } from './eav-computed-control.component';
import { EavFieldShellComponent } from './eav-field-shell.component';
import { EavTextControlComponent } from './eav-text-control.component';

/**
 * Renders a single EAV field by wrapping the resolved control renderer from
 * `EavFieldRegistryService` inside `<eav-field-shell>`.
 *
 * The authoring field is optional: when omitted it is resolved from the schema by `fieldName`.
 * Visibility and validation rules are read from the engine and Signal Form.
 */
@Component({
  selector: 'eav-field',
  standalone: true,
  imports: [NgComponentOutlet, EavFieldShellComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (resolvedField(); as field) {
      @if (isVisible() && (field.type === FieldType.Computed || fieldTree())) {
        <eav-field-shell
          [fieldName]="fieldName()"
          [field]="field"
          [inputId]="inputId()"
          [errorId]="errorId()"
          [hintId]="hintId()"
          [hideLabel]="hideLabel()"
          [isRequired]="isRequired()"
          [hasError]="hasError()"
          [errorMessage]="resolvedErrorMessage()"
          [level]="level()"
        >
          <ng-container *ngComponentOutlet="activeRenderer(); inputs: customRendererInputs()" />
        </eav-field-shell>
      }
    }
  `,
})
export class EavFieldComponent {
  readonly fieldName = input.required<string>();
  readonly field = input<NgEavField | undefined>(undefined);
  readonly form = input<EavSignalForm | undefined>(undefined);
  readonly hideLabel = input(false);
  readonly level = input(0);

  readonly FieldType = EavFieldType;

  private readonly formService = inject(EavFormService);
  private readonly engineService = inject(EavEngineService);
  private readonly fieldRegistry = inject(EavFieldRegistryService, { optional: true });
  private readonly textResolver = tryInjectOptional(EAV_TEXT_RESOLVER);

  /** Explicit input wins; otherwise resolve the field from the compiled authoring schema. */
  readonly resolvedField = computed(
    () => this.field() ?? this.formService.resolveField(this.fieldName()),
  );

  readonly controlName = computed(() => this.formService.getControlName(this.fieldName()));
  readonly activeForm = computed(() => this.form() ?? this.formService.getForm());
  readonly fieldTree = computed<EavSignalField | null>(() => {
    this.engineService.version();
    return this.formService.getField(this.fieldName());
  });

  readonly isVisible = computed<boolean>(() => {
    this.engineService.version();
    const formField = this.fieldTree();
    if (formField && formField().hidden()) {
      return false;
    }
    return this.formService.isFieldVisibleSafe(this.fieldName());
  });

  readonly isReadonly = computed(() => this.formService.isReadonly());

  readonly activeRenderer = computed<Type<unknown>>(() => {
    const field = this.resolvedField();
    const type = field?.ui?.component ?? field?.type;
    const resolved = this.fieldRegistry?.get(type);
    if (resolved) return resolved;
    return type === EavFieldType.Computed ? EavComputedControlComponent : EavTextControlComponent;
  });

  readonly inputId = computed(
    () => `${this.formService.getFieldIdPrefix()}-eav-field-${this.controlName()}`,
  );
  readonly errorId = computed(() => `${this.inputId()}-error`);
  readonly hintId = computed(() => `${this.inputId()}-hint`);

  readonly resolvedHint = computed(() => {
    const field = this.resolvedField();
    if (!field) return undefined;
    return this.textResolver?.hint?.(this.fieldName(), field) ?? field.ui?.hint;
  });

  readonly resolvedErrorMessage = computed(() => {
    const errors = this.formService.getErrors(this.fieldName());
    let raw = 'Invalid value';
    if (errors.length > 0) {
      const first = errors[0];
      if (first?.message) raw = first.message;
      else if (first?.kind === EavValidationRule.Required) raw = 'Required';
      else if (first?.kind === EavValidationRule.Email) raw = 'Invalid email';
    }
    const field = this.resolvedField();
    if (field && this.textResolver?.error) {
      return this.textResolver.error(raw, this.fieldName(), field) ?? raw;
    }
    return raw;
  });

  readonly describedBy = computed(() => {
    if (this.hasError()) return this.errorId();
    if (this.resolvedHint() && !this.hideLabel()) return this.hintId();
    return null;
  });

  readonly customRendererInputs = computed(() => ({
    fieldName: this.fieldName(),
    field: this.resolvedField(),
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
    const type = this.resolvedField()?.type;
    if (type === EavFieldType.Number) return 'number';
    if (type === EavFieldType.Email) return 'email';
    if (type === EavFieldType.Date) return 'date';
    return 'text';
  });

  readonly computedValue = this.engineService.selectValue(() => this.fieldName());
  readonly isNumericComputed = computed(() => typeof this.computedValue() === 'number');
  readonly numericComputedValue = computed<number | null>(() => {
    const value = this.computedValue();
    return typeof value === 'number' ? value : null;
  });

  hasError(): boolean {
    return this.formService.hasError(this.fieldName());
  }

  getErrorMessage(): string {
    return this.resolvedErrorMessage();
  }

  isRequired(): boolean {
    return (
      this.resolvedField()?.validations?.some((v) => {
        const rule = v.rule.trim();
        return rule === EavValidationRule.Required || rule === EavValidationRule.RequiredTrue;
      }) ?? false
    );
  }
}

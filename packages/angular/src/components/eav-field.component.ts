import { DecimalPipe } from '@angular/common';
import { Component, ChangeDetectionStrategy, computed, inject, input } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ReactiveFormsModule, FormGroup } from '@angular/forms';

import { EavFieldType, EavValidationRule } from '../constants';
import { NgEavField } from '../schema-transform';
import { EavEngineService } from '../services/eav-engine.service';
import { EavFormService } from '../services/eav-form.service';

interface MinError {
  min: number;
}
interface MaxError {
  max: number;
}
interface EavError {
  message: string;
}

@Component({
  selector: 'eav-field',
  standalone: true,
  imports: [ReactiveFormsModule, DecimalPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (field() && activeForm()) {
      <div [formGroup]="activeForm()!">
        @if (field().ui?.label && !hideLabel()) {
          <label class="block text-sm font-medium text-dim mb-1.5">
            {{ field().ui!.label }}
            @if (isRequired()) {
              <span class="text-danger">*</span>
            }
          </label>
        }

        @switch (field().type) {
          @case (FieldType.Computed) {
            <div
              class="flex items-center justify-between h-10 px-3 bg-page border border-line rounded-md"
            >
              <span class="text-xs text-muted font-medium">Auto</span>
              <span [attr.data-cy]="fieldName() + '-computed'" class="font-mono text-sm text-dim">
                {{ computedValue() | number: '1.2-2' }}
              </span>
            </div>
          }
          @default {
            <input
              [formControlName]="controlName()"
              [attr.data-cy]="fieldName() + '-input'"
              [type]="field().type"
              class="w-full h-10 px-3 text-sm text-foreground bg-surface border border-line rounded-md placeholder:text-muted hover:border-line-hover focus:border-brand focus:ring-2 focus:ring-brand/10 transition-all"
              [class.border-danger]="hasError()"
              [class.bg-danger-soft]="hasError()"
              [class.focus:border-danger]="hasError()"
              [class.focus:ring-danger/10]="hasError()"
              [placeholder]="field().ui?.placeholder || ''"
            />
          }
        }

        @if (field().ui?.hint && !hasError() && !hideLabel()) {
          <p class="mt-1.5 text-xs text-muted">{{ field().ui!.hint }}</p>
        }

        @if (hasError()) {
          <p class="mt-1.5 text-xs text-danger font-medium">{{ getErrorMessage() }}</p>
        }
      </div>
    }
  `,
})
export class EavFieldComponent {
  readonly fieldName = input.required<string>();
  readonly field = input.required<NgEavField>();
  readonly form = input<FormGroup | undefined>(undefined);
  readonly hideLabel = input(false);

  readonly FieldType = EavFieldType;

  private readonly formService = inject(EavFormService);
  private readonly engineService = inject(EavEngineService);

  private readonly engineState = toSignal(this.engineService.state$, { initialValue: {} });

  readonly controlName = computed(() => this.formService.getControlName(this.fieldName()));
  readonly activeForm = computed(() => this.form() ?? this.formService.getForm());

  readonly computedValue = computed(() => {
    const snapshot = this.engineState() as Record<string, unknown>;
    const node = snapshot[this.fieldName()] as { kind: string; value: unknown } | undefined;
    return node?.kind === 'value' ? (node.value as number) : undefined;
  });

  hasError(): boolean {
    return this.formService.hasError(this.fieldName());
  }

  getErrorMessage(): string {
    const errors = this.formService.getErrors(this.fieldName());
    if (errors?.['required']) return 'This field is required';
    if (errors?.['email']) return 'Please enter a valid email';
    if (errors?.['min']) return `Minimum value is ${(errors['min'] as MinError).min}`;
    if (errors?.['max']) return `Maximum value is ${(errors['max'] as MaxError).max}`;
    if (errors?.['eav']) return (errors['eav'] as EavError).message;
    return 'Invalid value';
  }

  isRequired(): boolean {
    return this.field().validations?.some((v) => v.rule === EavValidationRule.Required) ?? false;
  }
}

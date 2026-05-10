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

/**
 * Dynamic form field component with daisyUI styling. Renders the appropriate input based on field
 * type.
 */
@Component({
  selector: 'eav-field',
  standalone: true,
  imports: [ReactiveFormsModule, DecimalPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (field() && activeForm()) {
      <div [formGroup]="activeForm()!" class="form-control w-full">
        <!-- Label -->
        @if (field().ui?.label && !hideLabel()) {
          <label class="label py-1">
            <span class="label-text font-medium text-xs">{{ field().ui!.label }}</span>
            @if (isRequired()) {
              <span class="label-text-alt text-error text-[10px]">*</span>
            }
          </label>
        }

        <!-- Input based on type -->
        @switch (field().type) {
          @case (FieldType.Text) {
            <input
              [formControlName]="controlName()"
              [attr.data-cy]="fieldName() + '-input'"
              type="text"
              class="input input-sm input-bordered w-full focus:input-primary transition-all"
              [class.input-error]="hasError()"
              [placeholder]="field().ui?.placeholder || ''"
            />
          }
          @case (FieldType.Number) {
            <input
              [formControlName]="controlName()"
              [attr.data-cy]="fieldName() + '-input'"
              type="number"
              class="input input-sm input-bordered w-full focus:input-primary transition-all"
              [class.input-error]="hasError()"
              [placeholder]="field().ui?.placeholder || ''"
            />
          }
          @case (FieldType.Email) {
            <input
              [formControlName]="controlName()"
              [attr.data-cy]="fieldName() + '-input'"
              type="email"
              class="input input-sm input-bordered w-full focus:input-primary transition-all"
              [class.input-error]="hasError()"
              [placeholder]="field().ui?.placeholder || ''"
            />
          }
          @case (FieldType.Computed) {
            <div
              class="bg-base-200/50 p-2 rounded border border-base-content/5 flex justify-between items-center group"
            >
              <span
                class="text-[10px] uppercase font-black opacity-30 group-hover:opacity-100 transition-opacity"
                >Calculated</span
              >
              <span
                [attr.data-cy]="fieldName() + '-computed'"
                class="font-mono font-bold text-sm"
                >{{ computedValue() | number: '1.0-2' }}</span
              >
            </div>
          }
          @default {
            <input
              [formControlName]="controlName()"
              type="text"
              class="input input-sm input-bordered w-full"
              [class.input-error]="hasError()"
            />
          }
        }

        <!-- Hint text -->
        @if (field().ui?.hint && !hasError() && !hideLabel()) {
          <label class="label py-0.5">
            <span class="label-text-alt opacity-50 text-[10px]">{{ field().ui!.hint }}</span>
          </label>
        }

        <!-- Error messages -->
        @if (hasError()) {
          <label class="label py-0.5">
            <span class="label-text-alt text-error font-bold text-[10px] animate-bounce">{{
              getErrorMessage()
            }}</span>
          </label>
        }
      </div>
    }
  `,
})
export class EavFieldComponent {
  // Signal-based inputs (issue 5)
  readonly fieldName = input.required<string>();
  readonly field = input.required<NgEavField>();
  readonly form = input<FormGroup | undefined>(undefined);
  readonly hideLabel = input(false);

  readonly FieldType = EavFieldType;

  private readonly formService = inject(EavFormService);
  private readonly engineService = inject(EavEngineService);

  private readonly engineState = toSignal(this.engineService.state$, { initialValue: {} });

  /** Safe form-control key derived reactively from fieldName signal (issue 6). */
  readonly controlName = computed(() => this.formService.getControlName(this.fieldName()));

  /** Active FormGroup, either injected via input or from the form service (issue 6). */
  readonly activeForm = computed(() => this.form() ?? this.formService.getForm());

  /**
   * For computed fields: read directly from the engine-state snapshot using the canonical path
   * (fieldName already IS the canonical path when used inside a collection, e.g.
   * "items[0].lineTotal"). (issue 1)
   */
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
    if (errors?.['required']) return 'Required';
    if (errors?.['email']) return 'Invalid email';
    if (errors?.['min']) return `Min: ${(errors['min'] as MinError).min}`;
    if (errors?.['max']) return `Max: ${(errors['max'] as MaxError).max}`;
    if (errors?.['eav']) return (errors['eav'] as EavError).message;
    return 'Invalid';
  }

  isRequired(): boolean {
    return this.field().validations?.some((v) => v.rule === EavValidationRule.Required) ?? false;
  }
}

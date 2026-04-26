import { Component, Input, OnInit, ChangeDetectionStrategy, computed, inject } from '@angular/core';
import { ReactiveFormsModule, FormGroup } from '@angular/forms';
import { toSignal } from '@angular/core/rxjs-interop';

import { NgEavField } from '../schema-transform';
import { EavEngineService } from '../services/eav-engine.service';
import { EavFormService } from '../services/eav-form.service';
import { EavFieldType, EavValidationRule } from '../constants';

/** Dynamic form field component with daisyUI styling. Renders appropriate input based on field type. */
@Component({
  selector: 'eav-field',
  standalone: true,
  imports: [ReactiveFormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (field && activeForm) {
      <div [formGroup]="activeForm" class="form-control w-full">
        <!-- Label -->
        @if (field.ui?.label && !hideLabel) {
          <label class="label py-1">
            <span class="label-text font-medium text-xs">{{ field.ui!.label }}</span>
            @if (isRequired()) {
              <span class="label-text-alt text-error text-[10px]">*</span>
            }
          </label>
        }

        <!-- Input based on type -->
        @switch (field.type) {
          @case (FieldType.Text) {
            <input
              [formControlName]="controlName"
              type="text"
              class="input input-sm input-bordered w-full focus:input-primary transition-all"
              [class.input-error]="hasError()"
              [placeholder]="field.ui?.placeholder || ''"
            />
          }
          @case (FieldType.Number) {
            <input
              [formControlName]="controlName"
              type="number"
              class="input input-sm input-bordered w-full focus:input-primary transition-all"
              [class.input-error]="hasError()"
              [placeholder]="field.ui?.placeholder || ''"
            />
          }
          @case (FieldType.Email) {
            <input
              [formControlName]="controlName"
              type="email"
              class="input input-sm input-bordered w-full focus:input-primary transition-all"
              [class.input-error]="hasError()"
              [placeholder]="field.ui?.placeholder || ''"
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
              <span class="font-mono font-bold text-sm">{{ computedValue() | number: '1.0-2' }}</span>
            </div>
          }
          @default {
            <input
              [formControlName]="controlName"
              type="text"
              class="input input-sm input-bordered w-full"
              [class.input-error]="hasError()"
            />
          }
        }

        <!-- Hint text -->
        @if (field.ui?.hint && !hasError() && !hideLabel) {
          <label class="label py-0.5">
            <span class="label-text-alt opacity-50 text-[10px]">{{ field.ui!.hint }}</span>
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
export class EavFieldComponent implements OnInit {
  @Input() fieldName!: string;
  @Input() field!: NgEavField;
  @Input() form?: FormGroup;
  @Input() hideLabel = false;

  FieldType = EavFieldType;
  controlName!: string;
  activeForm: FormGroup | null = null;

  private formService = inject(EavFormService);
  private engineService = inject(EavEngineService);

  engineState = toSignal(this.engineService.state$, { initialValue: {} });

  computedValue = computed(() => {
    this.engineState(); // Subscribe to state changes
    return this.formService.getFieldValue(this.fieldName);
  });



  ngOnInit(): void {
    this.controlName = this.formService.getControlName(this.fieldName);
    this.activeForm = this.form ?? this.formService.getForm();
  }

  hasError(): boolean {
    return this.formService.hasError(this.fieldName);
  }

  getErrorMessage(): string {
    const errors = this.formService.getErrors(this.fieldName);
    if (errors?.['required']) return 'Required';
    if (errors?.['email']) return 'Invalid Email';
    if (errors?.['min']) return `Min: ${(errors['min'] as any).min}`;
    if (errors?.['max']) return `Max: ${(errors['max'] as any).max}`;
    if (errors?.['eav']) return (errors['eav'] as any).message;
    return 'Invalid';
  }

  isRequired(): boolean {
    return this.field.validations?.some((v) => v.rule === EavValidationRule.Required) || false;
  }
}

import { Component, Input, OnInit, OnDestroy, ChangeDetectionStrategy } from '@angular/core';
import { ReactiveFormsModule, FormGroup } from '@angular/forms';
import { Subject } from 'rxjs';
import { takeUntil } from 'rxjs/operators';

import { NgEavField } from '../schema-transform';
import { EavEngineService } from '../services/eav-engine.service';
import { EavFormService } from '../services/eav-form.service';

/** Dynamic form field component with daisyUI styling. Renders appropriate input based on field type. */
@Component({
  selector: 'eav-field',
  standalone: true,
  imports: [ReactiveFormsModule],
  template: `
    @if (field && form) {
      <div class="form-control w-full">
        <!-- Label -->
        @if (field.ui?.label) {
          <label class="label">
            <span class="label-text">{{ field.ui!.label }}</span>
            @if (isRequired()) {
              <span class="label-text-alt text-error">*</span>
            }
          </label>
        }

        <!-- Input based on type -->
        @switch (field.type) {
          @case ('text') {
            <input
              [formControlName]="fieldName"
              type="text"
              class="input input-bordered w-full"
              [class.input-error]="hasError()"
              [placeholder]="field.ui?.placeholder || ''"
            />
          }
          @case ('number') {
            <input
              [formControlName]="fieldName"
              type="number"
              class="input input-bordered w-full"
              [class.input-error]="hasError()"
              [placeholder]="field.ui?.placeholder || ''"
            />
          }
          @case ('email') {
            <input
              [formControlName]="fieldName"
              type="email"
              class="input input-bordered w-full"
              [class.input-error]="hasError()"
              [placeholder]="field.ui?.placeholder || ''"
            />
          }
          @case ('select') {
            <select
              [formControlName]="fieldName"
              class="select select-bordered w-full"
              [class.select-error]="hasError()"
            >
              @if (field.ui?.placeholder) {
                <option value="" disabled selected>{{ field.ui!.placeholder }}</option>
              }
              @for (option of field.ui?.props?.options; track option.value) {
                <option [value]="option.value">{{ option.label }}</option>
              }
            </select>
          }
          @case ('textarea') {
            <textarea
              [formControlName]="fieldName"
              class="textarea textarea-bordered w-full"
              [class.textarea-error]="hasError()"
              [placeholder]="field.ui?.placeholder || ''"
              [attr.rows]="field.ui?.props?.rows || 3"
            ></textarea>
          }
          @case ('checkbox') {
            <label class="label cursor-pointer justify-start gap-2">
              <input
                [formControlName]="fieldName"
                type="checkbox"
                class="checkbox checkbox-primary"
                [class.checkbox-error]="hasError()"
              />
              <span class="label-text">{{ field.ui?.label || fieldName }}</span>
            </label>
          }
          @case ('radio') {
            <div class="flex flex-col gap-2">
              @for (option of field.ui?.props?.options; track option.value) {
                <label class="label cursor-pointer justify-start gap-2">
                  <input
                    [formControlName]="fieldName"
                    type="radio"
                    class="radio radio-primary"
                    [class.radio-error]="hasError()"
                    [value]="option.value"
                  />
                  <span class="label-text">{{ option.label }}</span>
                </label>
              }
            </div>
          }
          @case ('computed') {
            <div class="bg-base-200 p-3 rounded-lg">
              <span class="font-mono">{{ computedValue | number: '1.0-2' }}</span>
            </div>
          }
          @default {
            <input
              [formControlName]="fieldName"
              type="text"
              class="input input-bordered w-full"
              [class.input-error]="hasError()"
              [placeholder]="field.ui?.placeholder || ''"
            />
          }
        }

        <!-- Hint text -->
        @if (field.ui?.hint && !hasError()) {
          <label class="label">
            <span class="label-text-alt">{{ field.ui!.hint }}</span>
          </label>
        }

        <!-- Error messages -->
        @if (hasError()) {
          <label class="label">
            <span class="label-text-alt text-error">{{ getErrorMessage() }}</span>
          </label>
        }
      </div>
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class EavFieldComponent implements OnInit, OnDestroy {
  @Input() fieldName!: string;
  @Input() field!: NgEavField;
  @Input() form?: FormGroup;

  computedValue: unknown;
  private destroy$ = new Subject<void>();

  constructor(
    private formService: EavFormService,
    private engineService: EavEngineService,
  ) {}

  private getForm(): FormGroup | null {
    return this.form ?? this.formService.getForm();
  }

  ngOnInit(): void {
    if (this.field.rule) {
      this.computedValue = this.formService.getFieldValue(this.fieldName);
      this.engineService.state$.pipe(takeUntil(this.destroy$)).subscribe(() => {
        this.computedValue = this.formService.getFieldValue(this.fieldName);
      });
    }
  }

  hasError(): boolean {
    return this.formService.hasError(this.fieldName);
  }

  getErrorMessage(): string {
    const errors = this.formService.getErrors(this.fieldName);
    if (errors?.['required']) {
      return 'This field is required';
    }
    return 'Invalid value';
  }

  isRequired(): boolean {
    return this.field.validations?.some((v) => v.rule === 'required') || false;
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }
}

import { CommonModule } from '@angular/common';
import { Component, Input, OnInit, OnDestroy, ChangeDetectionStrategy } from '@angular/core';
import { ReactiveFormsModule, FormGroup } from '@angular/forms';
import { Subject } from 'rxjs';
import { takeUntil } from 'rxjs/operators';

import { NgEavField } from '../schema-transform';
import { EavFormService } from '../services/eav-form.service';
import { EavEngineService } from '../services/eav-engine.service';

/** Dynamic form field component with daisyUI styling. Renders appropriate input based on field type. */
@Component({
  selector: 'eav-field',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule],
  template: `
    <div class="form-control w-full" *ngIf="field && form">
      <!-- Label -->
      <label class="label" *ngIf="field.ui?.label">
        <span class="label-text">{{ field.ui.label }}</span>
        <span class="label-text-alt text-error" *ngIf="isRequired()">*</span>
      </label>

      <!-- Input based on type -->
      <ng-container [ngSwitch]="field.type">
        <!-- Text Input -->
        <input
          *ngSwitchCase="'text'"
          [formControlName]="fieldName"
          type="text"
          class="input input-bordered w-full"
          [class.input-error]="hasError()"
          [placeholder]="field.ui?.placeholder || ''"
        />

        <!-- Number Input -->
        <input
          *ngSwitchCase="'number'"
          [formControlName]="fieldName"
          type="number"
          class="input input-bordered w-full"
          [class.input-error]="hasError()"
          [placeholder]="field.ui?.placeholder || ''"
        />

        <!-- Email Input -->
        <input
          *ngSwitchCase="'email'"
          [formControlName]="fieldName"
          type="email"
          class="input input-bordered w-full"
          [class.input-error]="hasError()"
          [placeholder]="field.ui?.placeholder || ''"
        />

        <!-- Select/Dropdown -->
        <select
          *ngSwitchCase="'select'"
          [formControlName]="fieldName"
          class="select select-bordered w-full"
          [class.select-error]="hasError()"
        >
          <option value="" disabled selected *ngIf="field.ui?.placeholder">
            {{ field.ui.placeholder }}
          </option>
          <option *ngFor="let option of field.ui?.props?.options" [value]="option.value">
            {{ option.label }}
          </option>
        </select>

        <!-- Textarea -->
        <textarea
          *ngSwitchCase="'textarea'"
          [formControlName]="fieldName"
          class="textarea textarea-bordered w-full"
          [class.textarea-error]="hasError()"
          [placeholder]="field.ui?.placeholder || ''"
          [attr.rows]="field.ui?.props?.rows || 3"
        ></textarea>

        <!-- Checkbox -->
        <label class="label cursor-pointer justify-start gap-2" *ngSwitchCase="'checkbox'">
          <input
            [formControlName]="fieldName"
            type="checkbox"
            class="checkbox checkbox-primary"
            [class.checkbox-error]="hasError()"
          />
          <span class="label-text">{{ field.ui?.label || fieldName }}</span>
        </label>

        <!-- Radio Group -->
        <div *ngSwitchCase="'radio'" class="flex flex-col gap-2">
          <label
            class="label cursor-pointer justify-start gap-2"
            *ngFor="let option of field.ui?.props?.options"
          >
            <input
              [formControlName]="fieldName"
              type="radio"
              class="radio radio-primary"
              [class.radio-error]="hasError()"
              [value]="option.value"
            />
            <span class="label-text">{{ option.label }}</span>
          </label>
        </div>

        <!-- Computed/Display Only -->
        <div *ngSwitchCase="'computed'" class="bg-base-200 p-3 rounded-lg">
          <span class="font-mono">{{ computedValue | number: '1.0-2' }}</span>
        </div>

        <!-- Default fallback -->
        <input
          *ngSwitchDefault
          [formControlName]="fieldName"
          type="text"
          class="input input-bordered w-full"
          [class.input-error]="hasError()"
          [placeholder]="field.ui?.placeholder || ''"
        />
      </ng-container>

      <!-- Hint text -->
      <label class="label" *ngIf="field.ui?.hint && !hasError()">
        <span class="label-text-alt">{{ field.ui.hint }}</span>
      </label>

      <!-- Error messages -->
      <label class="label" *ngIf="hasError()">
        <span class="label-text-alt text-error">{{ getErrorMessage() }}</span>
      </label>
    </div>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class EavFieldComponent implements OnInit, OnDestroy {
  @Input() fieldName!: string;
  @Input() field!: NgEavField;
  @Input() form!: FormGroup;

  computedValue: unknown;
  private destroy$ = new Subject<void>();

  constructor(
    private formService: EavFormService,
    private engineService: EavEngineService,
  ) {}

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

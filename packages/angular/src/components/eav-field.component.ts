import { DecimalPipe, NgComponentOutlet } from '@angular/common';
import { Component, ChangeDetectionStrategy, computed, inject, input } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ReactiveFormsModule, FormGroup } from '@angular/forms';
import type { EngineValue } from '@eav/core';

import { EavFieldType, EavValidationRule } from '../constants';
import { NgEavField } from '../schema-transform';
import { EavEngineService } from '../services/eav-engine.service';
import { EavFieldRegistryService } from '../services/eav-field-registry.service';
import { EavFormService } from '../services/eav-form.service';

interface EavError {
  message: string;
  rule?: string;
}

@Component({
  selector: 'eav-field',
  standalone: true,
  imports: [ReactiveFormsModule, DecimalPipe, NgComponentOutlet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (field() && activeForm()) {
      <div [formGroup]="activeForm()!" class="eav-field">
        @if (customRenderer()) {
          <ng-container *ngComponentOutlet="customRenderer()!; inputs: customRendererInputs()" />
        } @else {
          @if (field().ui?.label && !hideLabel() && field().type !== FieldType.Checkbox) {
            <label class="block text-sm font-medium text-dim mb-1.5" [attr.for]="inputId()">
              {{ field().ui!.label }}
              @if (isRequired()) {
                <span class="text-danger" aria-hidden="true">*</span>
              }
            </label>
          }

          @switch (field().type) {
            @case (FieldType.Computed) {
              <div
                class="flex items-center justify-between h-10 px-3 bg-page border border-line rounded-md"
                [attr.data-cy]="fieldName() + '-computed'"
                role="status"
                [attr.aria-label]="(field().ui?.label || fieldName()) + ' computed value'"
              >
                <span class="text-xs text-muted font-medium">Auto</span>
                <span class="font-mono text-sm text-dim">
                  @if (isNumericComputed()) {
                    {{ numericComputedValue() | number: '1.2-2' }}
                  } @else {
                    {{ computedValue() ?? '' }}
                  }
                </span>
              </div>
            }
            @case (FieldType.Textarea) {
              <textarea
                [id]="inputId()"
                [formControlName]="controlName()"
                [readonly]="isReadonly()"
                [attr.data-cy]="fieldName() + '-input'"
                class="w-full min-h-[80px] px-3 py-2 text-sm text-foreground bg-surface border border-line rounded-md placeholder:text-muted hover:border-line-hover focus:border-brand focus:ring-2 focus:ring-brand/10 transition-all"
                [class.border-danger]="hasError()"
                [class.bg-danger-soft]="hasError()"
                [placeholder]="field().ui?.placeholder || ''"
                [attr.aria-invalid]="hasError()"
                [attr.aria-describedby]="describedBy()"
                rows="3"
              ></textarea>
            }
            @case (FieldType.Select) {
              <select
                [id]="inputId()"
                [formControlName]="controlName()"
                [disabled]="isReadonly()"
                [attr.data-cy]="fieldName() + '-input'"
                class="w-full h-10 px-3 text-sm text-foreground bg-surface border border-line rounded-md hover:border-line-hover focus:border-brand focus:ring-2 focus:ring-brand/10 transition-all"
                [class.border-danger]="hasError()"
                [attr.aria-invalid]="hasError()"
                [attr.aria-describedby]="describedBy()"
              >
                @for (opt of field().ui?.options || []; track opt.value) {
                  <option [value]="opt.value">{{ opt.label }}</option>
                }
              </select>
            }
            @case (FieldType.Checkbox) {
              <label class="inline-flex items-center gap-2 text-sm text-foreground">
                <input
                  type="checkbox"
                  [id]="inputId()"
                  [formControlName]="controlName()"
                  [disabled]="isReadonly()"
                  [attr.data-cy]="fieldName() + '-input'"
                  class="h-4 w-4 rounded border-line text-brand focus:ring-brand/20"
                  [attr.aria-invalid]="hasError()"
                  [attr.aria-describedby]="describedBy()"
                />
                <span>
                  {{ field().ui?.label || fieldName() }}
                  @if (isRequired()) {
                    <span class="text-danger" aria-hidden="true">*</span>
                  }
                </span>
              </label>
            }
            @case (FieldType.Radio) {
              <div
                class="flex flex-wrap items-center gap-4"
                role="radiogroup"
                [attr.data-cy]="fieldName() + '-input'"
                [attr.aria-invalid]="hasError()"
                [attr.aria-describedby]="describedBy()"
              >
                @for (opt of field().ui?.options || []; track opt.value) {
                  <label class="inline-flex items-center gap-2 text-sm text-foreground">
                    <input
                      type="radio"
                      [name]="controlName()"
                      [formControlName]="controlName()"
                      [value]="opt.value"
                      [disabled]="isReadonly()"
                      class="h-4 w-4 border-line text-brand focus:ring-brand/20"
                    />
                    <span>{{ opt.label }}</span>
                  </label>
                }
              </div>
            }
            @default {
              <input
                [id]="inputId()"
                [formControlName]="controlName()"
                [readonly]="isReadonly()"
                [attr.data-cy]="fieldName() + '-input'"
                [type]="inputType()"
                class="w-full h-10 px-3 text-sm text-foreground bg-surface border border-line rounded-md placeholder:text-muted hover:border-line-hover focus:border-brand focus:ring-2 focus:ring-brand/10 transition-all"
                [class.border-danger]="hasError()"
                [class.bg-danger-soft]="hasError()"
                [class.focus:border-danger]="hasError()"
                [class.focus:ring-danger/10]="hasError()"
                [placeholder]="field().ui?.placeholder || ''"
                [attr.aria-invalid]="hasError()"
                [attr.aria-describedby]="describedBy()"
                [attr.aria-required]="isRequired()"
              />
            }
          }

          <div class="mt-1.5 min-h-[1rem]">
            @if (hasError()) {
              <p [id]="errorId()" class="text-xs text-danger font-medium" role="alert">
                {{ getErrorMessage() }}
              </p>
            } @else if (field().ui?.hint && !hideLabel()) {
              <p [id]="hintId()" class="text-xs text-muted">{{ field().ui!.hint }}</p>
            }
          </div>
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
  private readonly fieldRegistry = inject(EavFieldRegistryService, { optional: true });

  private readonly engineState = toSignal(this.engineService.state$, { initialValue: {} });

  readonly controlName = computed(() => this.formService.getControlName(this.fieldName()));
  readonly activeForm = computed(() => this.form() ?? this.formService.getForm());
  readonly isReadonly = computed(() => this.formService.isReadonly());
  readonly customRenderer = computed(() =>
    this.fieldRegistry?.get(this.field().ui?.component ?? this.field().type),
  );
  readonly customRendererInputs = computed(() => ({
    fieldName: this.fieldName(),
    field: this.field(),
    form: this.activeForm(),
    controlName: this.controlName(),
    readonly: this.isReadonly(),
  }));
  readonly inputId = computed(() => `eav-field-${this.controlName()}`);
  readonly errorId = computed(() => `${this.inputId()}-error`);
  readonly hintId = computed(() => `${this.inputId()}-hint`);

  readonly describedBy = computed(() => {
    if (this.hasError()) return this.errorId();
    if (this.field().ui?.hint && !this.hideLabel()) return this.hintId();
    return null;
  });

  readonly inputType = computed(() => {
    const t = this.field().type;
    if (t === EavFieldType.Number) return 'number';
    if (t === EavFieldType.Email) return 'email';
    if (t === EavFieldType.Date) return 'date';
    return 'text';
  });

  readonly computedValue = computed<EngineValue | undefined>(() => {
    const snapshot = this.engineState() as Record<string, unknown>;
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
    if (!errors) return 'Invalid value';
    if (errors['eav']) return (errors['eav'] as EavError).message;
    if (errors['required']) return 'Required';
    if (errors['email']) return 'Invalid email';
    return 'Invalid value';
  }

  isRequired(): boolean {
    return this.field().validations?.some((v) => v.rule === EavValidationRule.Required) ?? false;
  }
}

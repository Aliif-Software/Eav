import { DecimalPipe, NgComponentOutlet } from '@angular/common';
import { Component, ChangeDetectionStrategy, computed, inject, input } from '@angular/core';
import { FieldTree, FormField } from '@angular/forms/signals';
import type { EngineValue } from '@eav/core';

import { EavFieldType, EavValidationRule } from '../constants';
import { NgEavField } from '../schema-transform';
import { EavEngineService } from '../services/eav-engine.service';
import { EavFieldRegistryService } from '../services/eav-field-registry.service';
import { EavFormService, EavSignalField, EavSignalForm } from '../services/eav-form.service';

@Component({
  selector: 'eav-field',
  standalone: true,
  imports: [FormField, DecimalPipe, NgComponentOutlet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (field() && (field().type === FieldType.Computed || fieldTree())) {
      <div class="eav-field">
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
                [formField]="stringField()!"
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
                [formField]="stringField()!"
                [attr.data-cy]="fieldName() + '-input'"
                class="w-full h-10 px-3 text-sm text-foreground bg-surface border border-line rounded-md hover:border-line-hover focus:border-brand focus:ring-2 focus:ring-brand/10 transition-all"
                [class.border-danger]="hasError()"
                [attr.aria-invalid]="hasError()"
                [attr.aria-describedby]="describedBy()"
              >
                @for (opt of field().ui?.options || []; track opt.value) {
                  <option [value]="toStringValue(opt.value)">{{ opt.label }}</option>
                }
              </select>
            }
            @case (FieldType.Checkbox) {
              <label class="inline-flex items-center gap-2 text-sm text-foreground">
                <input
                  type="checkbox"
                  [id]="inputId()"
                  [formField]="booleanField()!"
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
                      [formField]="stringField()!"
                      [value]="toStringValue(opt.value)"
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
                [type]="inputType()"
                [formField]="scalarField()!"
                [attr.data-cy]="fieldName() + '-input'"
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
  readonly form = input<EavSignalForm | undefined>(undefined);
  readonly hideLabel = input(false);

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
  readonly stringField = computed(
    () => this.fieldTree() as unknown as FieldTree<string, string> | null,
  );
  readonly booleanField = computed(
    () => this.fieldTree() as unknown as FieldTree<boolean, string> | null,
  );
  readonly scalarField = computed(
    () => this.fieldTree() as unknown as FieldTree<string | number | null, string> | null,
  );

  readonly isReadonly = computed(() => this.formService.isReadonly());
  readonly customRenderer = computed(() =>
    this.fieldRegistry?.get(this.field().ui?.component ?? this.field().type),
  );
  readonly customRendererInputs = computed(() => ({
    fieldName: this.fieldName(),
    field: this.field(),
    form: this.activeForm(),
    fieldTree: this.fieldTree(),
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
    const snapshot = this.engineService.state();
    const node = snapshot[this.fieldName()] as { kind: string; value: EngineValue } | undefined;
    return node?.kind === 'value' ? node.value : undefined;
  });

  readonly isNumericComputed = computed(() => typeof this.computedValue() === 'number');
  readonly numericComputedValue = computed<number | null>(() => {
    const val = this.computedValue();
    return typeof val === 'number' ? val : null;
  });

  toStringValue(val: unknown): string {
    return val === null || val === undefined ? '' : String(val);
  }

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

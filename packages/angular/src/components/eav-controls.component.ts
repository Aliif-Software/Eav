import { DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, Type, computed, inject, input } from '@angular/core';
import { FormField } from '@angular/forms/signals';
import type { EngineValue } from '@eav/core';

import { EavFieldType } from '../constants';
import { NgEavField } from '../schema-transform';
import { EavEngineService } from '../services/eav-engine.service';
import { EavFormService, EavSignalField, EavSignalForm } from '../services/eav-form.service';

const INPUT_CLASS =
  'w-full h-10 px-3 text-sm text-foreground bg-surface border border-line rounded-md placeholder:text-muted hover:border-line-hover focus:border-brand focus:ring-2 focus:ring-brand/10 transition-all';

/** Strongly typed control component for text, email, and date fields (`FieldTree<string, string>`). */
@Component({
  selector: 'eav-text-control',
  standalone: true,
  imports: [FormField],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (controlField(); as cf) {
      <input
        [id]="inputId()"
        [type]="inputType()"
        [formField]="cf"
        [attr.data-cy]="fieldName() + '-input'"
        [class]="inputClass"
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
  `,
})
export class EavTextControlComponent {
  readonly fieldName = input.required<string>();
  readonly field = input.required<NgEavField>();
  readonly form = input<EavSignalForm | null>(null);
  readonly fieldTree = input<EavSignalField | null>(null);
  readonly controlName = input('');
  readonly inputId = input('');
  readonly describedBy = input<string | null>(null);
  readonly hasError = input(false);
  readonly isRequired = input(false);
  readonly readonly = input(false);

  readonly inputClass = INPUT_CLASS;
  private readonly formService = inject(EavFormService);
  private readonly engineService = inject(EavEngineService);

  readonly controlField = computed(() => {
    this.engineService.version();
    return this.formService.getStringField(this.fieldName());
  });

  readonly inputType = computed(() => {
    const t = this.field().type;
    if (t === EavFieldType.Email) return 'email';
    if (t === EavFieldType.Date) return 'date';
    return 'text';
  });
}

/** Strongly typed control component for numeric fields (`FieldTree<number | null, string>`). */
@Component({
  selector: 'eav-number-control',
  standalone: true,
  imports: [FormField],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (controlField(); as cf) {
      <input
        type="number"
        [id]="inputId()"
        [formField]="cf"
        [attr.data-cy]="fieldName() + '-input'"
        [class]="inputClass"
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
  `,
})
export class EavNumberControlComponent {
  readonly fieldName = input.required<string>();
  readonly field = input.required<NgEavField>();
  readonly form = input<EavSignalForm | null>(null);
  readonly fieldTree = input<EavSignalField | null>(null);
  readonly controlName = input('');
  readonly inputId = input('');
  readonly describedBy = input<string | null>(null);
  readonly hasError = input(false);
  readonly isRequired = input(false);
  readonly readonly = input(false);

  readonly inputClass = INPUT_CLASS;
  private readonly formService = inject(EavFormService);
  private readonly engineService = inject(EavEngineService);

  readonly controlField = computed(() => {
    this.engineService.version();
    return this.formService.getNumberField(this.fieldName());
  });
}

/** Strongly typed control component for textarea fields (`FieldTree<string, string>`). */
@Component({
  selector: 'eav-textarea-control',
  standalone: true,
  imports: [FormField],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (controlField(); as cf) {
      <textarea
        [id]="inputId()"
        [formField]="cf"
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
  `,
})
export class EavTextareaControlComponent {
  readonly fieldName = input.required<string>();
  readonly field = input.required<NgEavField>();
  readonly form = input<EavSignalForm | null>(null);
  readonly fieldTree = input<EavSignalField | null>(null);
  readonly controlName = input('');
  readonly inputId = input('');
  readonly describedBy = input<string | null>(null);
  readonly hasError = input(false);
  readonly isRequired = input(false);
  readonly readonly = input(false);

  private readonly formService = inject(EavFormService);
  private readonly engineService = inject(EavEngineService);

  readonly controlField = computed(() => {
    this.engineService.version();
    return this.formService.getStringField(this.fieldName());
  });
}

/** Strongly typed control component for select dropdowns (`FieldTree<string, string>`). */
@Component({
  selector: 'eav-select-control',
  standalone: true,
  imports: [FormField],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (controlField(); as cf) {
      <select
        [id]="inputId()"
        [formField]="cf"
        [attr.data-cy]="fieldName() + '-input'"
        [class]="inputClass"
        [class.border-danger]="hasError()"
        [attr.aria-invalid]="hasError()"
        [attr.aria-describedby]="describedBy()"
      >
        @for (opt of field().ui?.options || []; track opt.value) {
          <option [value]="toStringValue(opt.value)">{{ opt.label }}</option>
        }
      </select>
    }
  `,
})
export class EavSelectControlComponent {
  readonly fieldName = input.required<string>();
  readonly field = input.required<NgEavField>();
  readonly form = input<EavSignalForm | null>(null);
  readonly fieldTree = input<EavSignalField | null>(null);
  readonly controlName = input('');
  readonly inputId = input('');
  readonly describedBy = input<string | null>(null);
  readonly hasError = input(false);
  readonly isRequired = input(false);
  readonly readonly = input(false);

  readonly inputClass = INPUT_CLASS;
  private readonly formService = inject(EavFormService);
  private readonly engineService = inject(EavEngineService);

  readonly controlField = computed(() => {
    this.engineService.version();
    return this.formService.getStringField(this.fieldName());
  });

  toStringValue(val: unknown): string {
    return val === null || val === undefined ? '' : String(val);
  }
}

/** Strongly typed control component for boolean checkbox fields (`FieldTree<boolean, string>`). */
@Component({
  selector: 'eav-checkbox-control',
  standalone: true,
  imports: [FormField],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (controlField(); as cf) {
      <label class="inline-flex items-center gap-2 text-sm text-foreground">
        <input
          type="checkbox"
          [id]="inputId()"
          [formField]="cf"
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
  `,
})
export class EavCheckboxControlComponent {
  readonly fieldName = input.required<string>();
  readonly field = input.required<NgEavField>();
  readonly form = input<EavSignalForm | null>(null);
  readonly fieldTree = input<EavSignalField | null>(null);
  readonly controlName = input('');
  readonly inputId = input('');
  readonly describedBy = input<string | null>(null);
  readonly hasError = input(false);
  readonly isRequired = input(false);
  readonly readonly = input(false);

  private readonly formService = inject(EavFormService);
  private readonly engineService = inject(EavEngineService);

  readonly controlField = computed(() => {
    this.engineService.version();
    return this.formService.getBooleanField(this.fieldName());
  });
}

/** Strongly typed control component for radio button groups (`FieldTree<string, string>`). */
@Component({
  selector: 'eav-radio-control',
  standalone: true,
  imports: [FormField],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (controlField(); as cf) {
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
              [formField]="cf"
              [value]="toStringValue(opt.value)"
              class="h-4 w-4 border-line text-brand focus:ring-brand/20"
            />
            <span>{{ opt.label }}</span>
          </label>
        }
      </div>
    }
  `,
})
export class EavRadioControlComponent {
  readonly fieldName = input.required<string>();
  readonly field = input.required<NgEavField>();
  readonly form = input<EavSignalForm | null>(null);
  readonly fieldTree = input<EavSignalField | null>(null);
  readonly controlName = input('');
  readonly inputId = input('');
  readonly describedBy = input<string | null>(null);
  readonly hasError = input(false);
  readonly isRequired = input(false);
  readonly readonly = input(false);

  private readonly formService = inject(EavFormService);
  private readonly engineService = inject(EavEngineService);

  readonly controlField = computed(() => {
    this.engineService.version();
    return this.formService.getStringField(this.fieldName());
  });

  toStringValue(val: unknown): string {
    return val === null || val === undefined ? '' : String(val);
  }
}

/** Strongly typed display component for rule-computed fields. */
@Component({
  selector: 'eav-computed-control',
  standalone: true,
  imports: [DecimalPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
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
  `,
})
export class EavComputedControlComponent {
  readonly fieldName = input.required<string>();
  readonly field = input.required<NgEavField>();
  readonly form = input<EavSignalForm | null>(null);
  readonly fieldTree = input<EavSignalField | null>(null);
  readonly controlName = input('');
  readonly inputId = input('');
  readonly describedBy = input<string | null>(null);
  readonly hasError = input(false);
  readonly isRequired = input(false);
  readonly readonly = input(false);

  private readonly engineService = inject(EavEngineService);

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
}

export const DEFAULT_EAV_FIELD_RENDERERS: Record<string, Type<unknown>> = {
  [EavFieldType.Text]: EavTextControlComponent,
  [EavFieldType.Email]: EavTextControlComponent,
  [EavFieldType.Date]: EavTextControlComponent,
  [EavFieldType.Number]: EavNumberControlComponent,
  [EavFieldType.Textarea]: EavTextareaControlComponent,
  [EavFieldType.Select]: EavSelectControlComponent,
  [EavFieldType.Checkbox]: EavCheckboxControlComponent,
  [EavFieldType.Radio]: EavRadioControlComponent,
  [EavFieldType.Computed]: EavComputedControlComponent,
};

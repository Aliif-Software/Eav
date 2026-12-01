import { ChangeDetectionStrategy, Component, computed } from '@angular/core';
import { FormField } from '@angular/forms/signals';

import { EavControlBase } from './eav-control-base';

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
        @for (opt of resolvedOptions(); track opt.value) {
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
export class EavRadioControlComponent extends EavControlBase {
  readonly controlField = computed(() => {
    this.observeEngine();
    return this.formService.getStringField(this.fieldName());
  });

  readonly resolvedOptions = computed(() =>
    (this.field().ui?.options ?? []).map((opt) => ({
      value: opt.value,
      label: this.resolveOptionLabel(opt.value, opt.label),
    })),
  );
}

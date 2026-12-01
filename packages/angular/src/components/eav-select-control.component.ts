import { ChangeDetectionStrategy, Component, computed } from '@angular/core';
import { FormField } from '@angular/forms/signals';

import { EavControlBase } from './eav-control-base';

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
        @for (opt of resolvedOptions(); track opt.value) {
          <option [value]="toStringValue(opt.value)">{{ opt.label }}</option>
        }
      </select>
    }
  `,
})
export class EavSelectControlComponent extends EavControlBase {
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

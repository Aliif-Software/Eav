import { ChangeDetectionStrategy, Component, computed } from '@angular/core';
import { FormField } from '@angular/forms/signals';

import { EAV_CONTROL_STYLES, EavControlBase } from './eav-control-base';

/** Strongly typed control component for radio button groups (`FieldTree<string, string>`). */
@Component({
  selector: 'eav-radio-control',
  standalone: true,
  imports: [FormField],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [EAV_CONTROL_STYLES],
  template: `
    @if (controlField(); as cf) {
      <div
        class="eav-radio-group"
        role="radiogroup"
        [attr.data-eav-field]="fieldName()"
        [attr.aria-invalid]="hasError()"
        [attr.aria-describedby]="describedBy()"
      >
        @for (opt of resolvedOptions(); track opt.value) {
          <label class="eav-radio-option">
            <input
              type="radio"
              [formField]="cf"
              [value]="toStringValue(opt.value)"
              class="eav-radio-input"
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

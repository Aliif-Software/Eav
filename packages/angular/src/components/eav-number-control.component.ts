import { ChangeDetectionStrategy, Component, computed } from '@angular/core';
import { FormField } from '@angular/forms/signals';

import { EavControlBase } from './eav-control-base';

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
export class EavNumberControlComponent extends EavControlBase {
  readonly controlField = computed(() => {
    this.observeEngine();
    return this.formService.getNumberField(this.fieldName());
  });
}

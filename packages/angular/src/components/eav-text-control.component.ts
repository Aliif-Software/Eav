import { ChangeDetectionStrategy, Component, computed } from '@angular/core';
import { FormField } from '@angular/forms/signals';

import { EavFieldType } from '../constants';
import { EavControlBase } from './eav-control-base';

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
export class EavTextControlComponent extends EavControlBase {
  readonly controlField = computed(() => {
    this.observeEngine();
    return this.formService.getStringField(this.fieldName());
  });

  readonly inputType = computed(() => {
    const type = this.field().type;
    if (type === EavFieldType.Email) return 'email';
    if (type === EavFieldType.Date) return 'date';
    return 'text';
  });
}

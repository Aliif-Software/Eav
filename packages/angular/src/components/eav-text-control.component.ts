import { ChangeDetectionStrategy, Component, computed } from '@angular/core';
import { FormField } from '@angular/forms/signals';

import { EavFieldType } from '../constants';
import { EAV_CONTROL_STYLES, EavControlBase } from './eav-control-base';

/** Strongly typed control component for text, email, and date fields (`FieldTree<string, string>`). */
@Component({
  selector: 'eav-text-control',
  standalone: true,
  imports: [FormField],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [EAV_CONTROL_STYLES],
  template: `
    @if (controlField(); as cf) {
      <input
        [id]="inputId()"
        [type]="inputType()"
        [formField]="cf"
        [attr.data-eav-field]="fieldName()"
        [class]="inputClass"
        [class.eav-input-error]="hasError()"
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

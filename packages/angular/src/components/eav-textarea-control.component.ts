import { ChangeDetectionStrategy, Component, computed } from '@angular/core';
import { FormField } from '@angular/forms/signals';

import { EAV_CONTROL_STYLES, EavControlBase } from './eav-control-base';

/** Strongly typed control component for textarea fields (`FieldTree<string, string>`). */
@Component({
  selector: 'eav-textarea-control',
  standalone: true,
  imports: [FormField],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [EAV_CONTROL_STYLES],
  template: `
    @if (controlField(); as cf) {
      <textarea
        [id]="inputId()"
        [formField]="cf"
        [attr.data-eav-field]="fieldName()"
        class="eav-input eav-textarea"
        [class.eav-input-error]="hasError()"
        [placeholder]="field().ui?.placeholder || ''"
        [attr.aria-invalid]="hasError()"
        [attr.aria-describedby]="describedBy()"
        rows="3"
      ></textarea>
    }
  `,
})
export class EavTextareaControlComponent extends EavControlBase {
  readonly controlField = computed(() => {
    this.observeEngine();
    return this.formService.getStringField(this.fieldName());
  });
}

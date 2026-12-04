import { ChangeDetectionStrategy, Component, computed } from '@angular/core';
import { FormField } from '@angular/forms/signals';

import { EAV_CONTROL_STYLES, EavControlBase } from './eav-control-base';

/** Strongly typed control component for boolean checkbox fields (`FieldTree<boolean, string>`). */
@Component({
  selector: 'eav-checkbox-control',
  standalone: true,
  imports: [FormField],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [EAV_CONTROL_STYLES],
  template: `
    @if (controlField(); as cf) {
      <label class="eav-checkbox-label">
        <input
          type="checkbox"
          [id]="inputId()"
          [formField]="cf"
          [attr.data-eav-field]="fieldName()"
          class="eav-checkbox-input"
          [attr.aria-invalid]="hasError()"
          [attr.aria-describedby]="describedBy()"
        />
        <span>
          {{ resolvedLabel() }}
          @if (isRequired()) {
            <span class="eav-required-mark" aria-hidden="true">*</span>
          }
        </span>
      </label>
    }
  `,
})
export class EavCheckboxControlComponent extends EavControlBase {
  readonly controlField = computed(() => {
    this.observeEngine();
    return this.formService.getBooleanField(this.fieldName());
  });
}

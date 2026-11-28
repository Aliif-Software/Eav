import { ChangeDetectionStrategy, Component, computed } from '@angular/core';
import { FormField } from '@angular/forms/signals';

import { EavControlBase } from './eav-control-base';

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
export class EavCheckboxControlComponent extends EavControlBase {
  readonly controlField = computed(() => {
    this.observeEngine();
    return this.formService.getBooleanField(this.fieldName());
  });
}

import { ChangeDetectionStrategy, Component, computed } from '@angular/core';
import { FormField } from '@angular/forms/signals';

import { EavControlBase } from './eav-control-base';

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
export class EavTextareaControlComponent extends EavControlBase {
  readonly controlField = computed(() => {
    this.observeEngine();
    return this.formService.getStringField(this.fieldName());
  });
}

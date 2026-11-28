import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

import { EavFieldType } from '../constants';
import { NgEavField } from '../schema-transform';

/**
 * Shared layout shell for EAV form fields.
 *
 * Centralizes label rendering, required indicators, level-based typography, hints, and validation
 * error alerts so control renderers only focus on the form input itself.
 */
@Component({
  selector: 'eav-field-shell',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="eav-field" [attr.data-level]="level()">
      @if (showHeaderLabel()) {
        <label [class]="labelClass()" [attr.for]="inputId()">
          {{ field().ui!.label }}
          @if (isRequired()) {
            <span class="text-danger" aria-hidden="true">*</span>
          }
        </label>
      }

      <ng-content />

      <div class="mt-1.5 min-h-[1rem]">
        @if (hasError()) {
          <p [id]="errorId()" class="text-xs text-danger font-medium" role="alert">
            {{ errorMessage() }}
          </p>
        } @else if (showHint()) {
          <p [id]="hintId()" class="text-xs text-muted">{{ field().ui!.hint }}</p>
        }
      </div>
    </div>
  `,
})
export class EavFieldShellComponent {
  readonly fieldName = input.required<string>();
  readonly field = input.required<NgEavField>();
  readonly inputId = input.required<string>();
  readonly errorId = input.required<string>();
  readonly hintId = input.required<string>();
  readonly hideLabel = input(false);
  readonly isRequired = input(false);
  readonly hasError = input(false);
  readonly errorMessage = input('Invalid value');
  readonly level = input(0);

  readonly showHeaderLabel = computed(
    () =>
      Boolean(this.field().ui?.label) &&
      !this.hideLabel() &&
      this.field().type !== EavFieldType.Checkbox,
  );

  readonly showHint = computed(() => Boolean(this.field().ui?.hint) && !this.hideLabel());

  readonly labelClass = computed(() =>
    this.level() > 0
      ? 'block text-xs font-medium text-dim mb-1'
      : 'block text-sm font-medium text-dim mb-1.5',
  );
}

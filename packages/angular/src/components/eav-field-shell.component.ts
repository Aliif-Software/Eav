import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

import { EavFieldType } from '../constants';
import { NgEavField } from '../schema-transform';
import { EAV_TEXT_RESOLVER } from '../services/eav-text-resolver';
import { tryInjectOptional } from '../try-inject';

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
  styles: [
    `
      .eav-field-label {
        display: block;
        font-size: 0.875rem;
        font-weight: 500;
        color: var(--eav-color-dim, CanvasText);
        margin-bottom: 0.375rem;
      }
      .eav-field-label-nested {
        display: block;
        font-size: 0.75rem;
        font-weight: 500;
        color: var(--eav-color-dim, CanvasText);
        margin-bottom: 0.25rem;
      }
      .eav-required-mark {
        color: var(--eav-color-danger, currentColor);
      }
      .eav-field-feedback {
        margin-top: 0.375rem;
        min-height: 1rem;
      }
      .eav-field-error {
        margin: 0;
        font-size: 0.75rem;
        font-weight: 500;
        color: var(--eav-color-danger, currentColor);
      }
      .eav-field-hint {
        margin: 0;
        font-size: 0.75rem;
        color: var(--eav-color-muted, GrayText);
      }
    `,
  ],
  template: `
    <div class="eav-field" [attr.data-level]="level()">
      @if (showHeaderLabel()) {
        <label [class]="labelClass()" [attr.for]="inputId()">
          {{ resolvedLabel() }}
          @if (isRequired()) {
            <span class="eav-required-mark" aria-hidden="true">*</span>
          }
        </label>
      }

      <ng-content />

      <div class="eav-field-feedback">
        @if (hasError()) {
          <p [id]="errorId()" class="eav-field-error" role="alert">
            {{ errorMessage() }}
          </p>
        } @else if (showHint()) {
          <p [id]="hintId()" class="eav-field-hint">{{ resolvedHint() }}</p>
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

  private readonly textResolver = tryInjectOptional(EAV_TEXT_RESOLVER);

  readonly resolvedLabel = computed(
    () => this.textResolver?.label?.(this.fieldName(), this.field()) ?? this.field().ui?.label,
  );

  readonly resolvedHint = computed(
    () => this.textResolver?.hint?.(this.fieldName(), this.field()) ?? this.field().ui?.hint,
  );

  readonly showHeaderLabel = computed(
    () =>
      Boolean(this.resolvedLabel()) &&
      !this.hideLabel() &&
      this.field().type !== EavFieldType.Checkbox,
  );

  readonly showHint = computed(() => Boolean(this.resolvedHint()) && !this.hideLabel());

  readonly labelClass = computed(() =>
    this.level() > 0 ? 'eav-field-label-nested' : 'eav-field-label',
  );
}

import { DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed } from '@angular/core';

import { EAV_CONTROL_STYLES, EavControlBase } from './eav-control-base';

/** Strongly typed display component for rule-computed fields. */
@Component({
  selector: 'eav-computed-control',
  standalone: true,
  imports: [DecimalPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [EAV_CONTROL_STYLES],
  template: `
    <div
      class="eav-computed-box"
      [attr.data-eav-field]="fieldName()"
      role="status"
      [attr.aria-label]="(field().ui?.label || fieldName()) + ' computed value'"
    >
      <span class="eav-computed-badge">Auto</span>
      <span class="eav-computed-value">
        @if (isNumericComputed()) {
          {{ numericComputedValue() | number: '1.2-2' }}
        } @else {
          {{ computedValue() ?? '' }}
        }
      </span>
    </div>
  `,
})
export class EavComputedControlComponent extends EavControlBase {
  readonly computedValue = this.engineService.selectValue(() => this.fieldName());

  readonly isNumericComputed = computed(() => typeof this.computedValue() === 'number');
  readonly numericComputedValue = computed<number | null>(() => {
    const value = this.computedValue();
    return typeof value === 'number' ? value : null;
  });
}

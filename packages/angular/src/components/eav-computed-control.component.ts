import { DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed } from '@angular/core';

import { EavControlBase } from './eav-control-base';

/** Strongly typed display component for rule-computed fields. */
@Component({
  selector: 'eav-computed-control',
  standalone: true,
  imports: [DecimalPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div
      class="flex items-center justify-between h-10 px-3 bg-page border border-line rounded-md"
      [attr.data-cy]="fieldName() + '-computed'"
      role="status"
      [attr.aria-label]="(field().ui?.label || fieldName()) + ' computed value'"
    >
      <span class="text-xs text-muted font-medium">Auto</span>
      <span class="font-mono text-sm text-dim">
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

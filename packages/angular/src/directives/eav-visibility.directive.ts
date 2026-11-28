import { Directive, computed, inject, input } from '@angular/core';

import { EavEngineService } from '../services/eav-engine.service';

/**
 * Attribute directive that conditionally shows/hides elements based on EAV engine visibility rules
 * using declarative host bindings and computed signals (no imperative effect() or Renderer2).
 *
 * Usage: `<div [eavVisibility]="'discountRate'">...</div>`
 */
@Directive({
  selector: '[eavVisibility]',
  standalone: true,
  host: {
    '[style.display]': 'displayStyle()',
    '[attr.aria-hidden]': 'ariaHidden()',
  },
})
export class EavVisibilityDirective {
  readonly fieldPath = input.required<string>({ alias: 'eavVisibility' });

  private readonly engineService = inject(EavEngineService);

  readonly isVisible = computed<boolean>(() => {
    const path = this.fieldPath();
    this.engineService.version();
    if (!this.engineService.isCompiled()) return true;
    try {
      return this.engineService.isFieldVisible(path);
    } catch {
      return true;
    }
  });

  readonly displayStyle = computed<string | null>(() => (this.isVisible() ? null : 'none'));
  readonly ariaHidden = computed<string | null>(() => (this.isVisible() ? null : 'true'));
}

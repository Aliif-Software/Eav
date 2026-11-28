import { Directive, ElementRef, Renderer2, effect, inject, input } from '@angular/core';

import { EavEngineService } from '../services/eav-engine.service';

/**
 * Attribute directive that conditionally shows/hides elements based on EAV engine visibility rules.
 * Usage: `<div [eavVisibility]="'discountRate'">...</div>`
 */
@Directive({
  selector: '[eavVisibility]',
  standalone: true,
})
export class EavVisibilityDirective {
  readonly fieldPath = input.required<string>({ alias: 'eavVisibility' });

  private readonly el = inject(ElementRef);
  private readonly renderer = inject(Renderer2);
  private readonly engineService = inject(EavEngineService);

  constructor() {
    effect(() => {
      const path = this.fieldPath();
      this.engineService.version();
      this.updateVisibility(path);
    });
  }

  private updateVisibility(path: string): void {
    try {
      const shouldShow = this.engineService.isFieldVisible(path);
      this.renderer.setStyle(this.el.nativeElement, 'display', shouldShow ? '' : 'none');
    } catch {
      this.renderer.setStyle(this.el.nativeElement, 'display', '');
    }
  }
}

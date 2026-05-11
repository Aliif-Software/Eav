import { Directive, input, inject, DestroyRef, effect, ElementRef, Renderer2 } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';

import { EavEngineService } from '../services/eav-engine.service';

/**
 * Attribute directive that conditionally shows/hides elements based on EAV engine visibility rules.
 * Usage: <div [eavVisibility]="'Discount'">...</div>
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
  private readonly destroyRef = inject(DestroyRef);

  constructor() {
    let currentPath: string | undefined;

    effect(() => {
      currentPath = this.fieldPath();
      this.updateVisibility(currentPath);
    });

    this.engineService.state$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => {
      if (currentPath !== undefined) {
        this.updateVisibility(currentPath);
      }
    });
  }

  private updateVisibility(path: string): void {
    try {
      const visibility = this.engineService.evaluateVisibility();
      const shouldShow = visibility[path] !== false;
      this.renderer.setStyle(this.el.nativeElement, 'display', shouldShow ? '' : 'none');
    } catch {
      this.renderer.setStyle(this.el.nativeElement, 'display', '');
    }
  }
}

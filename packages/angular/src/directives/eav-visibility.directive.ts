import { Directive, Input, OnInit, OnDestroy, ElementRef, Renderer2 } from '@angular/core';
import { Subject } from 'rxjs';
import { takeUntil } from 'rxjs/operators';

import { EavEngineService } from '../services/eav-engine.service';

/**
 * Attribute directive that conditionally shows/hides elements based on EAV engine visibility rules.
 * Usage: <div [eavVisibility]="'Discount'">...</div>
 */
@Directive({
  selector: '[eavVisibility]',
  standalone: true,
})
export class EavVisibilityDirective implements OnInit, OnDestroy {
  @Input('eavVisibility') fieldPath!: string;

  private destroy$ = new Subject<void>();
  private isVisible = true;

  constructor(
    private el: ElementRef,
    private renderer: Renderer2,
    private engineService: EavEngineService,
  ) {}

  ngOnInit(): void {
    if (!this.fieldPath) {
      throw new Error('eavVisibility directive requires a fieldPath input');
    }

    // Initial evaluation
    this.updateVisibility();

    // Subscribe to state changes
    this.engineService.state$.pipe(takeUntil(this.destroy$)).subscribe(() => {
      this.updateVisibility();
    });
  }

  private updateVisibility(): void {
    try {
      const visibility = this.engineService.evaluateVisibility();
      const shouldShow = visibility[this.fieldPath] !== false;

      if (shouldShow !== this.isVisible) {
        this.isVisible = shouldShow;
        this.renderer.setStyle(this.el.nativeElement, 'display', shouldShow ? '' : 'none');
      }
    } catch {
      // If engine is not ready, default to visible
      this.renderer.setStyle(this.el.nativeElement, 'display', '');
    }
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }
}

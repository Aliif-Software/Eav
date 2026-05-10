import { Component, effect, inject, input, signal, DestroyRef } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ReactiveFormsModule, FormGroup } from '@angular/forms';

import { NgEavSchema } from '../schema-transform';
import { EavEngineService } from '../services/eav-engine.service';
import { EavFormService } from '../services/eav-form.service';

/** Main form component that hosts EAV-powered forms with daisyUI styling. */
@Component({
  selector: 'eav-form',
  standalone: true,
  imports: [ReactiveFormsModule],
  providers: [EavFormService],
  template: `
    @if (form()) {
      <form [formGroup]="form()!" (ngSubmit)="onSubmit()" class="eav-form">
        <ng-content></ng-content>
      </form>
    }
  `,
  styles: [
    `
      .eav-form {
        display: flex;
        flex-direction: column;
        gap: 1rem;
      }
    `,
  ],
})
export class EavFormComponent {
  readonly schema = input.required<NgEavSchema>();
  readonly submitLabel = input('Submit');

  readonly form = signal<FormGroup | null>(null);

  private readonly engineService = inject(EavEngineService);
  private readonly formService = inject(EavFormService);
  private readonly destroyRef = inject(DestroyRef);

  constructor() {
    effect(() => {
      const s = this.schema();
      if (!s) return;
      const group = this.formService.createForm(s);
      this.form.set(group);
    });

    this.engineService.state$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((state) => {
      console.log('Form state updated:', state);
    });
  }

  onSubmit(): void {
    const group = this.form();
    if (group?.valid) {
      console.log('Form submitted:', group.value);
    }
  }
}

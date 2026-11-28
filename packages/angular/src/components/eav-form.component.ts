import { Component, effect, inject, input, output, signal, DestroyRef } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ReactiveFormsModule, FormGroup } from '@angular/forms';

import { NgEavSchema } from '../schema-transform';
import { EavEngineService } from '../services/eav-engine.service';
import { EavFormService } from '../services/eav-form.service';

/**
 * Host component for EAV-powered forms.
 *
 * Projected content resolves DI from the declaring parent, so the parent host must provide
 * services: `providers: provideEavForm()`.
 */
@Component({
  selector: 'eav-form',
  standalone: true,
  imports: [ReactiveFormsModule],
  template: `
    @if (form()) {
      <form
        [formGroup]="form()!"
        (ngSubmit)="onSubmit()"
        class="eav-form"
        [attr.aria-busy]="disabled() ? 'true' : null"
      >
        <fieldset [disabled]="disabled()" class="eav-form-fieldset">
          <ng-content></ng-content>
        </fieldset>
      </form>
    }
  `,
  styles: [
    `
      .eav-form {
        display: contents;
      }
      .eav-form-fieldset {
        border: 0;
        margin: 0;
        padding: 0;
        min-inline-size: 0;
      }
    `,
  ],
})
export class EavFormComponent {
  readonly schema = input.required<NgEavSchema>();
  readonly submitLabel = input('Submit');
  readonly disabled = input(false);
  readonly readonly = input(false);

  readonly formReady = output<FormGroup>();
  readonly valueChange = output<Record<string, unknown>>();
  readonly statusChange = output<'VALID' | 'INVALID' | 'PENDING' | 'DISABLED'>();
  readonly submitted = output<Record<string, unknown>>();

  readonly form = signal<FormGroup | null>(null);

  private readonly engineService = inject(EavEngineService);
  private readonly formService = inject(EavFormService);
  private readonly destroyRef = inject(DestroyRef);

  constructor() {
    effect(() => {
      this.formService.setReadonly(this.readonly());
    });

    effect((onCleanup) => {
      const s = this.schema();
      if (!s) return;
      const group = this.formService.createForm(s);
      this.form.set(group);
      this.formReady.emit(group);

      const valueSub = group.valueChanges
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe((values) => {
          this.valueChange.emit(values as Record<string, unknown>);
        });
      const statusSub = group.statusChanges
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe((status) => {
          this.statusChange.emit(status as 'VALID' | 'INVALID' | 'PENDING' | 'DISABLED');
        });

      onCleanup(() => {
        valueSub.unsubscribe();
        statusSub.unsubscribe();
      });
    });
  }

  /** Expose engine service for parent hosts. */
  get engine(): EavEngineService {
    return this.engineService;
  }

  get formServiceRef(): EavFormService {
    return this.formService;
  }

  onSubmit(): void {
    const group = this.form();
    if (!group) return;
    if (this.readonly() || this.disabled()) return;
    this.submitted.emit(group.value as Record<string, unknown>);
  }
}

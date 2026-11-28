import { Component, effect, inject, input, output, signal, untracked } from '@angular/core';
import { FormRoot } from '@angular/forms/signals';

import { NgEavSchema } from '../schema-transform';
import { EavEngineService } from '../services/eav-engine.service';
import {
  EavFormModel,
  EavFormService,
  EavFormStatus,
  EavSignalForm,
} from '../services/eav-form.service';

/**
 * Host component for EAV-powered Angular Signal Forms (`@angular/forms/signals`).
 *
 * Projected content resolves DI from the declaring parent, so the parent host must provide
 * services: `providers: provideEavForm()`.
 */
@Component({
  selector: 'eav-form',
  standalone: true,
  imports: [FormRoot],
  template: `
    @if (form()) {
      <form
        [formRoot]="form()!"
        (submit)="onSubmit()"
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

  readonly formReady = output<EavSignalForm>();
  readonly valueChange = output<EavFormModel>();
  readonly statusChange = output<EavFormStatus>();
  readonly submitted = output<EavFormModel>();

  readonly form = signal<EavSignalForm | null>(null);

  private readonly engineService = inject(EavEngineService);
  private readonly formService = inject(EavFormService);

  constructor() {
    effect(() => {
      this.formService.setReadonly(this.readonly());
    });

    effect(() => {
      this.formService.setDisabled(this.disabled());
    });

    effect(() => {
      const s = this.schema();
      if (!s) return;
      const fieldTree = untracked(() => this.formService.createForm(s));
      this.form.set(fieldTree);
      this.formReady.emit(fieldTree);
    });

    let valueInitialized = false;
    effect(() => {
      const val = this.formService.value();
      if (!this.form()) return;
      if (valueInitialized) {
        this.valueChange.emit(val);
      }
      valueInitialized = true;
    });

    let statusInitialized = false;
    effect(() => {
      const currentStatus = this.formService.status();
      if (!this.form()) return;
      if (statusInitialized) {
        this.statusChange.emit(currentStatus);
      }
      statusInitialized = true;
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
    const fieldTree = this.form();
    if (!fieldTree) return;
    if (this.readonly() || this.disabled()) return;
    fieldTree().markAsTouched();
    this.submitted.emit(fieldTree().value());
  }
}

import { CommonModule } from '@angular/common';
import { Component, Input, OnInit, OnDestroy, Provider } from '@angular/core';
import { ReactiveFormsModule, FormGroup } from '@angular/forms';
import { Subject } from 'rxjs';
import { takeUntil } from 'rxjs/operators';

import { NgEavSchema } from '../schema-transform';
import { EavEngineService } from '../services/eav-engine.service';
import { EavFormService } from '../services/eav-form.service';

/** Main form component that hosts EAV-powered forms with daisyUI styling. */
@Component({
  selector: 'eav-form',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule],
  providers: [EavFormService],
  template: `
    <form [formGroup]="form" (ngSubmit)="onSubmit()" class="eav-form">
      <ng-content></ng-content>
    </form>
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
export class EavFormComponent implements OnInit, OnDestroy {
  @Input() schema!: NgEavSchema;
  @Input() submitLabel = 'Submit';

  form!: FormGroup;
  private destroy$ = new Subject<void>();

  constructor(
    private engineService: EavEngineService,
    private formService: EavFormService,
  ) {}

  ngOnInit(): void {
    if (!this.schema) {
      throw new Error('EavFormComponent requires a schema input');
    }

    this.form = this.formService.createForm(this.schema);

    // Listen to engine state changes
    this.engineService.state$.pipe(takeUntil(this.destroy$)).subscribe((state) => {
      console.log('Form state updated:', state);
    });
  }

  onSubmit(): void {
    if (this.form.valid) {
      console.log('Form submitted:', this.form.value);
      // Emit submit event with form values
    }
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }
}

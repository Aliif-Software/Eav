import type { ValidationSummary } from '@aliifsoftware/eav-core';
import {
  ChangeDetectionStrategy,
  Component,
  OnChanges,
  OnDestroy,
  OnInit,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { FormRoot } from '@angular/forms/signals';
import type { Subscription } from 'rxjs';

import { NgEavField, NgEavSchema } from '../schema-transform';
import { EavEngineService } from '../services/eav-engine.service';
import {
  EavFormModel,
  EavFormService,
  EavFormStatus,
  EavSignalForm,
} from '../services/eav-form.service';
import { EavNodeComponent } from './eav-node.component';

export interface EavRootNodeEntry {
  key: string;
  field: NgEavField;
}

/**
 * Host component for EAV-powered Angular Signal Forms (`@angular/forms/signals`).
 *
 * Automatically renders the full schema tree via `<eav-node>` when no custom content is projected
 * into `<eav-form [schema]="schema" />`, or renders custom projected layouts when children are
 * provided.
 */
@Component({
  selector: 'eav-form',
  standalone: true,
  imports: [FormRoot, EavNodeComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (form(); as activeForm) {
      <form
        [formRoot]="activeForm"
        (submit)="onSubmit($event)"
        novalidate
        class="eav-form"
        [attr.aria-busy]="disabled() ? 'true' : null"
      >
        <fieldset [disabled]="disabled()" class="eav-form-fieldset">
          <ng-content>
            <div class="eav-form-fields">
              @for (entry of rootEntries(); track entry.key) {
                <eav-node [path]="entry.key" [field]="entry.field" [level]="0" />
              }
            </div>
          </ng-content>
        </fieldset>
      </form>
    }
  `,
})
export class EavFormComponent implements OnInit, OnChanges, OnDestroy {
  readonly schema = input.required<NgEavSchema>();
  readonly disabled = input(false);
  readonly readonly = input(false);

  readonly formReady = output<EavSignalForm>();
  readonly valueChange = output<EavFormModel>();
  readonly statusChange = output<EavFormStatus>();
  readonly submitted = output<EavFormModel>();
  readonly invalidSubmit = output<ValidationSummary>();

  private readonly engineService = inject(EavEngineService);
  private readonly formService = inject(EavFormService);
  private readonly activeForm = signal<EavSignalForm | null>(null);
  private lastCompiledSchema: NgEavSchema | null = null;
  private lastEmittedValue: EavFormModel | undefined;
  private lastEmittedStatus: EavFormStatus | undefined;
  private unsubModelSync: (() => void) | null = null;
  private validationSub: Subscription | null = null;
  private submitting = false;
  private destroyed = false;

  /** Compiled Signal Form managed via component lifecycle hooks (`ngOnInit` / `ngOnChanges`). */
  readonly form = this.activeForm.asReadonly();

  readonly rootEntries = computed<EavRootNodeEntry[]>(() => {
    this.activeForm();
    const uiSchema = this.formService.getUiSchema() ?? this.schema();
    if (!uiSchema?.fields) return [];
    return Object.entries(uiSchema.fields).map(([key, field]) => ({ key, field }));
  });

  constructor() {
    this.formService.bindHostInputs({
      readonly: this.readonly,
      disabled: this.disabled,
    });
  }

  ngOnInit(): void {
    this.syncSchema();
    this.ensureSubscriptions();
  }

  ngOnChanges(): void {
    this.syncSchema();
    this.ensureSubscriptions();
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    this.unsubModelSync?.();
    this.unsubModelSync = null;
    this.validationSub?.unsubscribe();
    this.validationSub = null;
  }

  private ensureSubscriptions(): void {
    if (!this.unsubModelSync) {
      this.unsubModelSync = this.formService.onModelSync(() => {
        this.emitFormChanges();
      });
    }
    if (!this.validationSub) {
      this.validationSub = this.engineService.validations$.subscribe(() => {
        if (this.formService.isSyncingModel()) return;
        this.emitFormChanges();
      });
    }
  }

  private syncSchema(): void {
    const s = this.schema();
    if (!s) return;
    if (this.lastCompiledSchema === s) {
      this.emitFormChanges();
      return;
    }
    const compiled = this.formService.createForm(s);
    this.lastCompiledSchema = s;
    this.activeForm.set(compiled);
    this.lastEmittedValue = this.formService.value();
    this.lastEmittedStatus = this.formService.status();
    this.formReady.emit(compiled);
  }

  private emitFormChanges(): void {
    if (!this.activeForm()) return;
    const nextValue = this.formService.value();
    if (nextValue !== this.lastEmittedValue) {
      this.lastEmittedValue = nextValue;
      this.valueChange.emit(nextValue);
    }
    const nextStatus = this.formService.status();
    if (nextStatus !== this.lastEmittedStatus) {
      this.lastEmittedStatus = nextStatus;
      this.statusChange.emit(nextStatus);
    }
  }

  /** Expose engine service for parent hosts. */
  get engine(): EavEngineService {
    return this.engineService;
  }

  get formServiceRef(): EavFormService {
    return this.formService;
  }

  async onSubmit(event?: Event): Promise<void> {
    event?.preventDefault();
    const fieldTree = this.activeForm();
    if (!fieldTree) return;
    if (this.destroyed || this.readonly() || this.disabled() || this.submitting) return;
    this.submitting = true;
    try {
      fieldTree().markAsTouched();
      const summary = await this.engineService.getValidationSummary();
      if (this.destroyed || !summary) return;
      if (summary.ready) {
        this.submitted.emit(fieldTree().value());
        return;
      }
      this.invalidSubmit.emit(summary);
    } finally {
      this.submitting = false;
    }
  }
}

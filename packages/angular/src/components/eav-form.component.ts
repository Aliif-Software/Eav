import {
  ChangeDetectionStrategy,
  Component,
  OnChanges,
  computed,
  inject,
  input,
  output,
  untracked,
} from '@angular/core';
import { FormRoot } from '@angular/forms/signals';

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
        (submit)="onSubmit()"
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
      .eav-form-fields {
        display: flex;
        flex-direction: column;
        gap: 1.5rem;
      }
    `,
  ],
})
export class EavFormComponent implements OnChanges {
  readonly schema = input.required<NgEavSchema>();
  readonly submitLabel = input('Submit');
  readonly disabled = input(false);
  readonly readonly = input(false);

  readonly formReady = output<EavSignalForm>();
  readonly valueChange = output<EavFormModel>();
  readonly statusChange = output<EavFormStatus>();
  readonly submitted = output<EavFormModel>();

  private readonly engineService = inject(EavEngineService);
  private readonly formService = inject(EavFormService);
  private lastCompiledSchema: NgEavSchema | null = null;

  /**
   * Exposes the compiled Signal Form (compiling in untracked context if accessed before
   * ngOnChanges).
   */
  readonly form = computed<EavSignalForm | null>(() => {
    const s = this.schema();
    if (!s) return null;
    return untracked(() => this.compileIfNeeded(s));
  });

  readonly rootEntries = computed<EavRootNodeEntry[]>(() => {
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

  ngOnChanges(): void {
    const s = this.schema();
    if (!s) return;
    this.compileIfNeeded(s);
  }

  private compileIfNeeded(schema: NgEavSchema): EavSignalForm | null {
    if (this.lastCompiledSchema === schema) {
      return this.formService.getForm();
    }
    this.lastCompiledSchema = schema;
    const compiled = this.formService.createForm(schema);
    this.formReady.emit(compiled);
    return compiled;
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

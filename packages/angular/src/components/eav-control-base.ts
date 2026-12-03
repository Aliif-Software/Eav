import { Directive, computed, inject, input } from '@angular/core';

import { NgEavField } from '../schema-transform';
import { EavEngineService } from '../services/eav-engine.service';
import { EavFormService, EavSignalField, EavSignalForm } from '../services/eav-form.service';
import { EAV_TEXT_RESOLVER } from '../services/eav-text-resolver';
import { tryInjectOptional } from '../try-inject';

const INPUT_CLASS =
  'w-full h-10 px-3 text-sm text-foreground bg-surface border border-line rounded-md placeholder:text-muted hover:border-line-hover focus:border-brand focus:ring-2 focus:ring-brand/10 transition-all';

/** Shared inputs, services, and helpers for all built-in control renderers. */
@Directive()
export abstract class EavControlBase {
  readonly fieldName = input.required<string>();
  readonly field = input.required<NgEavField>();
  readonly form = input<EavSignalForm | null>(null);
  readonly fieldTree = input<EavSignalField | null>(null);
  readonly controlName = input('');
  readonly inputId = input('');
  readonly describedBy = input<string | null>(null);
  readonly hasError = input(false);
  readonly isRequired = input(false);
  readonly readonly = input(false);

  readonly inputClass = INPUT_CLASS;

  protected readonly formService = inject(EavFormService);
  protected readonly engineService = inject(EavEngineService);
  protected readonly textResolver = tryInjectOptional(EAV_TEXT_RESOLVER);

  readonly resolvedLabel = computed(
    () =>
      this.textResolver?.label?.(this.fieldName(), this.field()) ??
      this.field().ui?.label ??
      this.fieldName(),
  );

  /** Subscribe a computed accessor to engine state changes. */
  protected observeEngine(): void {
    this.engineService.version();
  }

  protected resolveOptionLabel(value: string | number | boolean, fallbackLabel: string): string {
    return this.textResolver?.option?.(value, fallbackLabel, this.fieldName()) ?? fallbackLabel;
  }

  toStringValue(value: unknown): string {
    return value === null || value === undefined ? '' : String(value);
  }
}

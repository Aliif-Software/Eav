import { Directive, computed, inject, input } from '@angular/core';

import { NgEavField } from '../schema-transform';
import { EavEngineService } from '../services/eav-engine.service';
import { EavFormService, EavSignalField, EavSignalForm } from '../services/eav-form.service';
import { EAV_TEXT_RESOLVER } from '../services/eav-text-resolver';
import { tryInjectOptional } from '../try-inject';

const INPUT_CLASS = 'eav-input';

export const EAV_CONTROL_STYLES = `
  .eav-input {
    width: 100%;
    height: 2.5rem;
    padding: 0 0.75rem;
    font-size: 0.875rem;
    line-height: 1.25rem;
    color: var(--eav-color-foreground, FieldText);
    background-color: var(--eav-color-surface, Field);
    border: 1px solid var(--eav-color-line, ButtonBorder);
    border-radius: 0.375rem;
    transition:
      border-color 150ms,
      box-shadow 150ms,
      background-color 150ms;
  }
  .eav-input::placeholder {
    color: var(--eav-color-muted, GrayText);
  }
  .eav-input:hover {
    border-color: var(--eav-color-line-hover, Highlight);
  }
  .eav-input:focus {
    outline: none;
    border-color: var(--eav-color-brand, AccentColor);
    box-shadow: 0 0 0 2px color-mix(in srgb, var(--eav-color-brand, AccentColor) 10%, transparent);
  }
  .eav-input-error {
    border-color: var(--eav-color-danger, currentColor);
    background-color: var(--eav-color-danger-soft, Field);
  }
  .eav-input-error:focus {
    border-color: var(--eav-color-danger, currentColor);
    box-shadow: 0 0 0 2px color-mix(in srgb, var(--eav-color-danger, currentColor) 10%, transparent);
  }
  .eav-textarea {
    min-height: 5rem;
    height: auto;
    padding: 0.5rem 0.75rem;
  }
  .eav-checkbox-label {
    display: inline-flex;
    align-items: center;
    gap: 0.5rem;
    font-size: 0.875rem;
    color: var(--eav-color-foreground, CanvasText);
  }
  .eav-checkbox-input {
    width: 1rem;
    height: 1rem;
    border-radius: 0.25rem;
    border: 1px solid var(--eav-color-line, ButtonBorder);
    accent-color: var(--eav-color-brand, AccentColor);
  }
  .eav-radio-group {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 1rem;
  }
  .eav-radio-option {
    display: inline-flex;
    align-items: center;
    gap: 0.5rem;
    font-size: 0.875rem;
    color: var(--eav-color-foreground, CanvasText);
  }
  .eav-radio-input {
    width: 1rem;
    height: 1rem;
    border: 1px solid var(--eav-color-line, ButtonBorder);
    accent-color: var(--eav-color-brand, AccentColor);
  }
  .eav-computed-box {
    display: flex;
    align-items: center;
    justify-content: space-between;
    height: 2.5rem;
    padding: 0 0.75rem;
    background-color: var(--eav-color-page, ButtonFace);
    border: 1px solid var(--eav-color-line, ButtonBorder);
    border-radius: 0.375rem;
  }
  .eav-computed-badge {
    font-size: 0.75rem;
    font-weight: 500;
    color: var(--eav-color-muted, GrayText);
  }
  .eav-computed-value {
    font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    font-size: 0.875rem;
    color: var(--eav-color-dim, CanvasText);
  }
  .eav-required-mark {
    color: var(--eav-color-danger, currentColor);
  }
`;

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

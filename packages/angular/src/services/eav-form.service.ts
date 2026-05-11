import { Injectable, OnDestroy, inject, signal } from '@angular/core';
import {
  FormGroup,
  FormControl,
  AbstractControl,
  Validators,
  ValidatorFn,
  ValidationErrors,
} from '@angular/forms';
import { EavField } from '@eav/core';
import { Subject } from 'rxjs';
import { takeUntil } from 'rxjs/operators';

import { EavValidationRule } from '../constants';
import { NgEavSchema, NgEavField, SchemaTransform } from '../schema-transform';
import { EavEngineService } from './eav-engine.service';

/**
 * Service that bridges EAV Engine with Angular Reactive Forms. Creates FormGroup instances synced
 * with the EAV engine state.
 *
 * NOTE: Control names use safe keys (canonical paths with dots and brackets replaced) to avoid
 * conflicts with Angular's dot-notation path traversal in FormGroup.get().
 */
@Injectable()
export class EavFormService implements OnDestroy {
  private readonly engineService = inject(EavEngineService);

  private readonly destroy$ = new Subject<void>();
  private readonly formSignal = signal<FormGroup | null>(null);
  /** Maps safe control names to canonical EAV paths */
  private safeKeyToCanonical = new Map<string, string>();
  /** Maps canonical EAV paths to safe control names */
  private canonicalToSafeKey = new Map<string, string>();
  /** Maps authoring paths to canonical paths */
  private fieldPathMap = new Map<string, string>();
  private uiSchema?: NgEavSchema;
  private isSyncing = false;

  /** Get the current UI schema */
  public getUiSchema(): NgEavSchema | undefined {
    return this.uiSchema;
  }

  /**
   * Create a FormGroup from an NgEavSchema. Subsequent calls to syncControls() will keep the form
   * in sync as collection items are added or removed by the engine.
   */
  public createForm(schema: NgEavSchema): FormGroup {
    this.uiSchema = schema;

    // 1. Compile engine if not already done
    if (!this.engineService.isCompiled()) {
      const transformer = new SchemaTransform();
      const result = transformer.transform(schema);
      this.engineService.compile(result.coreSchema);
      this.fieldPathMap = result.pathMaps.toCanonical;
    }

    // 2. Build controls from current engine schema
    this.safeKeyToCanonical.clear();
    this.canonicalToSafeKey.clear();

    const controls = this.buildControls(schema);

    if (this.formSignal()) {
      // Patch existing form — keeps subscriptions alive
      this.applyControlDiff(controls);
    } else {
      const group = new FormGroup(controls);
      this.formSignal.set(group);

      // Bidirectional sync: form → engine
      group.valueChanges.pipe(takeUntil(this.destroy$)).subscribe((values) => {
        if (!this.isSyncing) this.syncToEngine(values as Record<string, unknown>);
      });

      // Bidirectional sync: engine → form (also handles collection add/remove)
      this.engineService.state$.pipe(takeUntil(this.destroy$)).subscribe(() => {
        if (!this.isSyncing && this.uiSchema) this.syncFromEngine();
      });
    }

    return this.formSignal()!;
  }

  // ---------------------------------------------------------------------------
  // Public query API used by components
  // ---------------------------------------------------------------------------

  public getForm(): FormGroup | null {
    return this.formSignal();
  }

  /** Get value at a canonical path from the engine (includes computed fields). */
  public getFieldValue(canonicalPath: string): unknown {
    return this.engineService.getValue(canonicalPath);
  }

  public hasError(canonicalPath: string): boolean {
    const control = this.getControl(canonicalPath);
    return control ? control.invalid && (control.touched || control.dirty) : false;
  }

  public getErrors(canonicalPath: string): ValidationErrors | null {
    return this.getControl(canonicalPath)?.errors ?? null;
  }

  public getControl(canonicalPath: string): AbstractControl | null {
    const group = this.formSignal();
    if (!group) return null;
    return group.get(this.toSafeKey(canonicalPath));
  }

  public getControlName(canonicalPath: string): string {
    return this.toSafeKey(canonicalPath);
  }

  // ---------------------------------------------------------------------------
  // Private helpers
  // ---------------------------------------------------------------------------

  private buildControls(schema: NgEavSchema): Record<string, AbstractControl> {
    const engineSchema = this.engineService.getSchema();
    const controls: Record<string, AbstractControl> = {};

    Object.entries(engineSchema).forEach(([canonicalPath, coreField]) => {
      // Only editable (non-computed) value fields get a form control
      if (coreField.value !== undefined && !coreField.rule) {
        const safeKey = this.toSafeKey(canonicalPath);
        this.safeKeyToCanonical.set(safeKey, canonicalPath);
        this.canonicalToSafeKey.set(canonicalPath, safeKey);

        const engineVal = this.engineService.getValue(canonicalPath);
        const initialValue = engineVal !== undefined ? engineVal : coreField.value;
        const authoringField = this.resolveUiField(schema, canonicalPath);

        controls[safeKey] = new FormControl(initialValue, {
          validators: this.createValidators(authoringField, coreField),
        });
      }
    });

    return controls;
  }

  /**
   * Diff the desired set of controls against the live FormGroup: add missing ones, remove stale
   * ones, and update safe-key maps. Called by syncFromEngine to handle collection add/remove
   * without rebuilding the whole form.
   */
  private applyControlDiff(nextControls: Record<string, AbstractControl>): void {
    const group = this.formSignal();
    if (!group) return;

    // Add new controls
    Object.entries(nextControls).forEach(([key, control]) => {
      if (!group.contains(key)) {
        group.addControl(key, control, { emitEvent: false });
      }
    });

    // Remove stale controls
    Object.keys(group.controls).forEach((key) => {
      if (!nextControls[key]) {
        group.removeControl(key, { emitEvent: false });
      }
    });
  }

  /** Resolve the authoring NgEavField for any canonical path (handles collection indices). */
  private resolveUiField(schema: NgEavSchema, path: string): NgEavField | undefined {
    // Strip indices: "items[0].quantity" → "items.quantity"
    const normalizedPath = path.replace(/\[\d+\]/g, '');
    const parts = normalizedPath.split('.');

    let current: NgEavField | undefined;
    let currentFields = schema.fields;

    for (const part of parts) {
      current = currentFields[part];
      if (!current) return undefined;

      if (current.collection?.itemSchema && typeof current.collection.itemSchema === 'object') {
        currentFields = (current.collection.itemSchema as NgEavSchema).fields;
      }
    }

    return current;
  }

  private toSafeKey(canonicalPath: string): string {
    return canonicalPath.replace(/\./g, '__').replace(/\[/g, '_').replace(/\]/g, '_');
  }

  private createValidators(authoringField?: NgEavField, coreField?: EavField): ValidatorFn[] {
    const validators: ValidatorFn[] = [];
    const validations = authoringField?.validations ?? coreField?.validations;
    if (validations) {
      validations.forEach((v) => validators.push(this.createValidator(v)));
    }
    return validators;
  }

  private createValidator(validation: { rule: string; message: string }): ValidatorFn {
    const rule = validation.rule.trim();
    if (rule === EavValidationRule.Required) return Validators.required;
    if (rule === EavValidationRule.Email) return Validators.email;

    const minMatch = rule.match(/^value\s*>=?\s*(\d+(?:\.\d+)?)$/);
    if (minMatch) return Validators.min(Number(minMatch[1]));

    const maxMatch = rule.match(/^value\s*<=?\s*(\d+(?:\.\d+)?)$/);
    if (maxMatch) return Validators.max(Number(maxMatch[1]));

    return Validators.nullValidator;
  }

  /** Form → Engine: coerce number fields and dispatch changes in a single batch. */
  private syncToEngine(values: Record<string, unknown>): void {
    this.isSyncing = true;
    try {
      this.engineService.batch((dispatch) => {
        Object.entries(values).forEach(([safeKey, value]) => {
          const path = this.safeKeyToCanonical.get(safeKey);
          if (!path) return;

          let engineVal = value;
          if (this.uiSchema) {
            const fieldDef = this.resolveUiField(this.uiSchema, path);
            if (fieldDef?.type === 'number' && typeof value === 'string' && value.trim() !== '') {
              const n = Number(value);
              engineVal = isNaN(n) ? value : n;
            }
          }
          dispatch({
            type: 'SET_VALUE',
            path,
            payload: engineVal as number | string | boolean | null,
          });
        });
      });
    } finally {
      this.isSyncing = false;
    }
  }

  /**
   * Engine → Form: on each engine state emission, sync existing control values AND add/remove
   * controls for newly appended or removed collection items.
   */
  private syncFromEngine(): void {
    if (!this.formSignal() || !this.uiSchema) return;
    this.isSyncing = true;
    try {
      // Rebuild maps and compute the full desired control set from the current engine schema
      this.safeKeyToCanonical.clear();
      this.canonicalToSafeKey.clear();
      const nextControls = this.buildControls(this.uiSchema);

      // Structural diff (add new, remove old)
      this.applyControlDiff(nextControls);

      // Value sync for existing controls
      const group = this.formSignal();
      this.safeKeyToCanonical.forEach((path, safeKey) => {
        const control = group?.get(safeKey);
        if (control) {
          const engineVal = this.engineService.getValue(path);
          if (engineVal !== undefined && engineVal !== control.value) {
            control.setValue(engineVal, { emitEvent: false });
          }
        }
      });
    } finally {
      this.isSyncing = false;
    }
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }
}

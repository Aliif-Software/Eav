import { Injectable, OnDestroy } from '@angular/core';
import { FormGroup, FormControl, AbstractControl, Validators, ValidatorFn, ValidationErrors } from '@angular/forms';
import { EavField } from '@eav/core';
import { Subject } from 'rxjs';
import { takeUntil } from 'rxjs/operators';

import { NgEavSchema, NgEavField, SchemaTransform } from '../schema-transform';
import { EavValidationRule } from '../constants';
import { EavEngineService } from './eav-engine.service';

/**
 * Service that bridges EAV Engine with Angular Reactive Forms. Creates FormGroup instances synced
 * with the EAV engine state.
 *
 * NOTE: Control names use safe keys (canonical paths with dots replaced by __) to avoid conflicts
 * with Angular's dot-notation path traversal in FormGroup.get().
 */
@Injectable()
export class EavFormService implements OnDestroy {
  private destroy$ = new Subject<void>();
  private formGroup: FormGroup | null = null;
  /** Maps safe control names to canonical EAV paths */
  private safeKeyToCanonical = new Map<string, string>();
  /** Maps canonical EAV paths to safe control names */
  private canonicalToSafeKey = new Map<string, string>();
  /** Maps authoring paths to canonical paths */
  private fieldPathMap = new Map<string, string>();
  private uiSchema?: NgEavSchema;
  private isSyncing = false;

  constructor(private engineService: EavEngineService) {}

  /** Get the current UI schema */
  public getUiSchema(): NgEavSchema | undefined {
    return this.uiSchema;
  }

  /**
   * Create a FormGroup from an NgEavSchema. Control names use safe keys (underscores instead of
   * dots) to support nested paths.
   */
  public createForm(schema: NgEavSchema): FormGroup {
    this.uiSchema = schema;

    // 1. Compile engine if needed
    if (!this.engineService.isCompiled()) {
      const transformer = new SchemaTransform();
      const result = transformer.transform(schema);
      this.engineService.compile(result.coreSchema);
      this.fieldPathMap = result.pathMaps.toCanonical;
    }

    // 2. Discover all current fields from engine (including dynamic ones)
    const engineSchema = this.engineService.getSchema();

    // Clear previous mappings
    this.safeKeyToCanonical.clear();
    this.canonicalToSafeKey.clear();

    const controls: Record<string, AbstractControl> = {};

    Object.entries(engineSchema).forEach(([canonicalPath, coreField]) => {
      // Find matching UI field if possible
      const authoringField = this.resolveUiField(schema, canonicalPath);

      // Only create form controls for non-computed value fields
      if (coreField.value !== undefined && !coreField.rule) {
        const safeKey = this.toSafeKey(canonicalPath);
        this.safeKeyToCanonical.set(safeKey, canonicalPath);
        this.canonicalToSafeKey.set(canonicalPath, safeKey);

        // Use existing value from engine as primary source of truth
        const engineVal = this.engineService.getValue(canonicalPath);
        const initialValue = engineVal !== undefined ? engineVal : coreField.value;

        controls[safeKey] = new FormControl(initialValue, {
          validators: this.createValidators(authoringField, coreField),
        });
      }
    });

    // 3. Update or create the FormGroup
    if (this.formGroup) {
      const currentControls = Object.keys(this.formGroup.controls);
      const nextControls = Object.keys(controls);

      nextControls.forEach((key) => {
        if (!this.formGroup!.contains(key)) {
          this.formGroup!.addControl(key, controls[key], { emitEvent: false });
        } else {
          // Sync existing control with engine value if it differs
          const control = this.formGroup!.get(key);
          const newVal = (controls[key] as FormControl).value;
          if (control && control.value !== newVal) {
            control.setValue(newVal, { emitEvent: false });
          }
        }
      });

      currentControls.forEach((key) => {
        if (!controls[key]) {
          this.formGroup!.removeControl(key, { emitEvent: false });
        }
      });
    } else {
      this.formGroup = new FormGroup(controls);

      // 4. Set up bidirectional sync
      this.formGroup.valueChanges.pipe(takeUntil(this.destroy$)).subscribe((values) => {
        if (!this.isSyncing) {
          this.syncToEngine(values);
        }
      });

      this.engineService.state$.pipe(takeUntil(this.destroy$)).subscribe(() => {
        if (!this.isSyncing) {
          this.syncFromEngine();
        }
      });
    }

    return this.formGroup;
  }

  /** Resolve UI field definition for any path (handles indices like items[0].quantity) */
  private resolveUiField(schema: NgEavSchema, path: string): NgEavField | undefined {
    // 1. Try exact match in fieldPathMap (authoring name -> canonical path)
    // Actually we need the reverse: canonical path -> authoring definition

    // Normalize path by stripping indices: items[0].quantity -> items.quantity
    const normalizedPath = path.replace(/\[\d+\]/g, '');
    const parts = normalizedPath.split('.');

    let current: NgEavField | undefined;
    let currentFields = schema.fields;

    for (const part of parts) {
      current = currentFields[part];
      if (!current) return undefined;

      if (current.collection?.itemSchema && typeof current.collection.itemSchema === 'object') {
        currentFields = (current.collection.itemSchema as NgEavSchema).fields;
      } else if ((current as any).fields) {
        currentFields = (current as any).fields;
      }
    }

    return current;
  }

  private toSafeKey(canonicalPath: string): string {
    return canonicalPath.replace(/\./g, '__').replace(/\[/g, '_').replace(/\]/g, '_');
  }

  public getControlName(path: string): string {
    return this.toSafeKey(path);
  }

  public getForm(): FormGroup | null {
    return this.formGroup;
  }

  public getFieldValue(fieldName: string): unknown {
    const path = this.fieldPathMap.get(fieldName) || fieldName;
    return this.engineService.getValue(path);
  }

  public hasError(fieldName: string): boolean {
    const control = this.getControl(fieldName);
    return control ? control.invalid && (control.touched || control.dirty) : false;
  }

  public getErrors(fieldName: string): ValidationErrors | null {
    const control = this.getControl(fieldName);
    return control?.errors || null;
  }

  public getControl(fieldName: string): AbstractControl | null {
    if (!this.formGroup) return null;
    const safeKey = this.toSafeKey(fieldName);
    return this.formGroup.get(safeKey);
  }

  private createValidators(authoringField?: NgEavField, coreField?: EavField): ValidatorFn[] {
    const validators: ValidatorFn[] = [];
    const validations = authoringField?.validations || coreField?.validations;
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

  private syncToEngine(values: Record<string, unknown>): void {
    this.isSyncing = true;
    try {
      this.engineService.batch(() => {
        Object.entries(values).forEach(([safeKey, value]) => {
          const path = this.safeKeyToCanonical.get(safeKey);
          if (path) {
            this.engineService.setValue(path, value);
          }
        });
      });
    } finally {
      this.isSyncing = false;
    }
  }

  private syncFromEngine(): void {
    if (!this.formGroup) return;
    this.isSyncing = true;
    try {
      this.safeKeyToCanonical.forEach((path, safeKey) => {
        const control = this.formGroup!.get(safeKey);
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

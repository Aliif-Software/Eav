import { Injectable, OnDestroy } from '@angular/core';
import { FormGroup, FormControl, AbstractControl, Validators } from '@angular/forms';
import { EavField } from '@eav/core';
import { Subject } from 'rxjs';
import { takeUntil } from 'rxjs/operators';

import { NgEavSchema, NgEavField, SchemaTransform } from '../schema-transform';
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

  constructor(private engineService: EavEngineService) {}

  /**
   * Create a FormGroup from an NgEavSchema. Control names use safe keys (underscores instead of
   * dots) to support nested paths.
   */
  public createForm(schema: NgEavSchema): FormGroup {
    // Transform to core schema and compile
    const transformer = new SchemaTransform();
    const result = transformer.transform(schema);
    this.engineService.compile(result.coreSchema);
    this.fieldPathMap = result.pathMaps.toCanonical;

    // Clear previous mappings
    this.safeKeyToCanonical.clear();
    this.canonicalToSafeKey.clear();

    // Create form controls for all value fields (including nested)
    const controls: Record<string, AbstractControl> = {};

    // Use flattened coreSchema which includes all fields (including nested)
    Object.entries(result.coreSchema).forEach(([canonicalPath, coreField]) => {
      // Get authoring field metadata if available
      const authoringPath = result.pathMaps.toAuthoring.get(canonicalPath);
      const authoringField = authoringPath ? this.getFieldByPath(schema, authoringPath) : undefined;

      if (coreField.value !== undefined && !coreField.rule) {
        // Only create form controls for non-computed fields
        const initialValue = coreField.value;
        // Create a safe key by replacing dots with double underscores
        const safeKey = this.toSafeKey(canonicalPath);
        this.safeKeyToCanonical.set(safeKey, canonicalPath);
        this.canonicalToSafeKey.set(canonicalPath, safeKey);
        controls[safeKey] = new FormControl(initialValue, {
          validators: this.createValidators(authoringField, coreField),
        });
      }
    });

    this.formGroup = new FormGroup(controls);

    // Sync form changes to engine
    this.formGroup.valueChanges.pipe(takeUntil(this.destroy$)).subscribe((values) => {
      this.syncToEngine(values);
    });

    // Sync engine changes to form
    this.engineService.state$.pipe(takeUntil(this.destroy$)).subscribe(() => {
      this.syncFromEngine();
    });

    return this.formGroup;
  }

  /** Convert canonical path (e.g., "Address.City") to safe key (e.g., "Address__City") */
  private toSafeKey(canonicalPath: string): string {
    return canonicalPath.replace(/\./g, '__');
  }

  /** Convert safe key back to canonical path */
  private toCanonicalPath(safeKey: string): string {
    return safeKey.replace(/__/g, '.');
  }

  /** Get the underlying FormGroup */
  public getForm(): FormGroup | null {
    return this.formGroup;
  }

  /** Get field value from engine (including computed fields) */
  public getFieldValue(fieldName: string): unknown {
    const path = this.fieldPathMap.get(fieldName);
    if (!path) return undefined;
    return this.engineService.getValue(path);
  }

  /** Check if field has a validation error */
  public hasError(fieldName: string): boolean {
    if (!this.formGroup) return false;
    // fieldName could be authoring path or safe key - try both
    const canonicalPath = this.fieldPathMap.get(fieldName) || fieldName;
    const safeKey = this.canonicalToSafeKey.get(canonicalPath) || fieldName;
    const control = this.formGroup.get(safeKey);
    return control ? control.invalid && control.touched : false;
  }

  /** Get validation errors for a field */
  public getErrors(fieldName: string): Record<string, unknown> | null {
    if (!this.formGroup) return null;
    // fieldName could be authoring path or safe key - try both
    const canonicalPath = this.fieldPathMap.get(fieldName) || fieldName;
    const safeKey = this.canonicalToSafeKey.get(canonicalPath) || fieldName;
    const control = this.formGroup.get(safeKey);
    return control?.errors || null;
  }

  /** Get control by field name (handles both authoring paths and safe keys) */
  public getControl(fieldName: string): AbstractControl | null {
    if (!this.formGroup) return null;
    const canonicalPath = this.fieldPathMap.get(fieldName) || fieldName;
    const safeKey = this.canonicalToSafeKey.get(canonicalPath) || fieldName;
    return this.formGroup.get(safeKey);
  }

  private createValidators(authoringField?: NgEavField, coreField?: EavField): any[] {
    const validators: any[] = [];

    // Use validations from authoring field or core field
    const validations = authoringField?.validations || coreField?.validations;
    if (validations) {
      validations.forEach((validation) => {
        // Map validation rules to Angular validators
        // This is a simplified version - real implementation would be more sophisticated
        validators.push(this.createValidator(validation));
      });
    }

    return validators;
  }

  /** Helper to get a field from the authoring schema by path */
  private getFieldByPath(schema: NgEavSchema, path: string): NgEavField | undefined {
    if (!path) return undefined;
    const parts = path.split('.');
    let current: Record<string, NgEavField> | undefined = schema.fields;

    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      if (!part || !current) return undefined;

      const field = current[part];
      if (!field) return undefined;

      if (i === parts.length - 1) {
        return field;
      }

      // Handle nested fields - check if it has sub-fields
      if ('fields' in field && field.fields) {
        current = field.fields as Record<string, NgEavField>;
      } else {
        return undefined;
      }
    }

    return undefined;
  }

  private createValidator(validation: { rule: string; message: string }): any {
    const rule = validation.rule.trim();

    // Map common EAV validation rules to Angular validators
    // required
    if (rule === 'required') {
      return Validators.required;
    }

    // email
    if (rule === 'email') {
      return Validators.email;
    }

    // min: value >= N  or  value > N
    const minMatch = rule.match(/^value\s*>=?\s*(\d+(?:\.\d+)?)$/);
    if (minMatch) {
      return Validators.min(Number(minMatch[1]));
    }

    // max: value <= N  or  value < N
    const maxMatch = rule.match(/^value\s*<=?\s*(\d+(?:\.\d+)?)$/);
    if (maxMatch) {
      return Validators.max(Number(maxMatch[1]));
    }

    // minLength: length >= N
    const minLenMatch = rule.match(/^length\s*>=?\s*(\d+)$/);
    if (minLenMatch) {
      return Validators.minLength(Number(minLenMatch[1]));
    }

    // maxLength: length <= N
    const maxLenMatch = rule.match(/^length\s*<=?\s*(\d+)$/);
    if (maxLenMatch) {
      return Validators.maxLength(Number(maxLenMatch[1]));
    }

    const patternMatch = rule.match(/^matches\s*\(\s*['"`](.+?)['"`]\s*\)$/);
    if (patternMatch && patternMatch[1]) {
      return Validators.pattern(new RegExp(patternMatch[1]));
    }

    const comparisonMatch = rule.match(/^(\w+)\s*(>=|<=|>|<)\s*(.+)$/);
    if (comparisonMatch) {
      const operator = comparisonMatch[2];
      const rawValue = comparisonMatch[3];
      if (!rawValue) return Validators.nullValidator;
      const compareValue = isNaN(Number(rawValue)) ? rawValue : Number(rawValue);

      return (control: AbstractControl) => {
        if (!control.value) return null;
        let valid = false;
        const value = control.value;

        switch (operator) {
          case '>':
            valid = value > compareValue;
            break;
          case '>=':
            valid = value >= compareValue;
            break;
          case '<':
            valid = value < compareValue;
            break;
          case '<=':
            valid = value <= compareValue;
            break;
        }

        return valid ? null : { eav: { message: validation.message, rule } };
      };
    }

    return Validators.nullValidator;
  }

  private syncToEngine(values: Record<string, unknown>): void {
    // Values are keyed by safe keys - convert back to canonical paths
    Object.entries(values).forEach(([safeKey, value]) => {
      const canonicalPath = this.safeKeyToCanonical.get(safeKey);
      if (canonicalPath) {
        this.engineService.setValue(canonicalPath, value);
      }
    });
  }

  private syncFromEngine(): void {
    if (!this.formGroup) return;

    // Update any form controls that correspond to computed fields
    // (fields with both a rule and an initial value)
    for (const [safeKey, canonicalPath] of this.safeKeyToCanonical) {
      const control = this.formGroup.get(safeKey);
      if (!control) continue;

      const currentValue = this.engineService.getValue(canonicalPath);
      if (currentValue !== undefined && currentValue !== control.value) {
        control.setValue(currentValue, { emitEvent: false });
      }
    }
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }
}

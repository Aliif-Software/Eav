import type { EavField, EavSchema } from '@aliifsoftware/eav-core';

import { EavFieldType } from '../constants';
import type { NgEavField } from '../schema-transform';
import type { EavFormModel, EavFormValue } from './eav-form.types';

export interface EavModelDeps {
  getSchema(): Readonly<EavSchema>;
  getValue(path: string): unknown;
  resolveField(path: string): NgEavField | undefined;
}

export function toNumberOrNull(value: unknown): number | null {
  if (value === null || value === '' || value === undefined) return null;
  if (typeof value === 'number') return Number.isNaN(value) ? null : value;
  if (typeof value !== 'string' || value.trim() === '') return null;
  const parsed = Number(value);
  return Number.isNaN(parsed) ? null : parsed;
}

/** Builds and normalizes the flat Signal Form model from engine values and schema defaults. */
export class EavFormModelBuilder {
  constructor(private readonly deps: EavModelDeps) {}

  buildModel(): EavFormModel {
    const model: EavFormModel = {};
    for (const [path, field] of Object.entries(this.deps.getSchema())) {
      if (field.rule || field.collection) continue;
      model[path] = this.getEffectiveValue(path, field);
    }
    return model;
  }

  getEffectiveValue(path: string, coreField?: EavField): EavFormValue {
    const raw = this.deps.getValue(path);
    if (raw !== undefined) return this.normalizeValue(path, raw);
    const field = coreField ?? this.deps.getSchema()[path];
    if (field?.value !== undefined) return this.normalizeValue(path, field.value);
    return this.getDefaultValue(path);
  }

  normalizeValue(path: string, value: unknown): EavFormValue {
    const type = this.deps.resolveField(path)?.type;
    if (type === EavFieldType.Number) return toNumberOrNull(value);
    if (type === EavFieldType.Checkbox) return Boolean(value);
    if (value === null || value === undefined) return '';
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
      return value;
    }
    return String(value);
  }

  private getDefaultValue(path: string): EavFormValue {
    const type = this.deps.resolveField(path)?.type;
    if (type === EavFieldType.Number) return null;
    if (type === EavFieldType.Checkbox) return false;
    return '';
  }
}

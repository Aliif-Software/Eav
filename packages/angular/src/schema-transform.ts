import { EavField, EavSchema, EngineValue, PrecisionMode } from '@eav/core';

// Authoring schema types (rich UI metadata)
export interface NgEavSchema {
  version: string;
  fields: Record<string, NgEavField>;
  metadata?: Record<string, unknown>;
}

export interface NgEavField {
  type: string; // "number", "text", "select", etc.
  value?: EngineValue;
  rule?: string;
  validations?: ValidationRule[];
  precision?: PrecisionMode;
  ui?: UiMetadata;
  collection?: CollectionMetadata;
  visibility?: VisibilityRule;
  dependencies?: string[];
  /** Nested object fields (flattened into dotted paths in core schema). */
  fields?: Record<string, NgEavField>;
}

export interface ValidationRule {
  rule: string;
  message: string;
  severity?: 'error' | 'warning';
}

export interface UiMetadata {
  label?: string;
  placeholder?: string;
  hint?: string;
  layout?: {
    row?: number;
    col?: number;
    span?: number;
  };
  component?: string;
  props?: Record<string, unknown>;
  /** Options for select / radio fields */
  options?: Array<{ label: string; value: string | number | boolean }>;
}

export interface CollectionMetadata {
  /** Inline item schema, or a string key resolved via SchemaTransform registry. */
  itemSchema: NgEavSchema | string;
}

export interface VisibilityRule {
  rule: string;
}

// Transform result
export interface SchemaTransformResult {
  coreSchema: EavSchema;
  uiSchema: NgEavSchema;
  pathMaps: {
    toCanonical: Map<string, string>;
    toAuthoring: Map<string, string>;
  };
}

export interface SchemaTransformOptions {
  /** Named collection item schemas for `collection.itemSchema: "Name"` references. */
  schemaRegistry?: Record<string, NgEavSchema>;
}

// Path grammar: segment ("[" index "]")? ("." segment)*
const PATH_SEPARATOR = '.';

export class SchemaTransform {
  constructor(private readonly options: SchemaTransformOptions = {}) {}

  transform(authoring: NgEavSchema): SchemaTransformResult {
    if (!authoring.version || authoring.version.trim() === '') {
      throw new Error('Schema version is required');
    }

    const toCanonical = new Map<string, string>();
    const toAuthoring = new Map<string, string>();
    const coreFields: EavSchema = {};

    this.transformFields(authoring.fields, '', coreFields, toCanonical, toAuthoring);

    return {
      coreSchema: coreFields,
      uiSchema: this.resolveUiSchema(authoring, ''),
      pathMaps: { toCanonical, toAuthoring },
    };
  }

  private resolveUiSchema(schema: NgEavSchema, parentPath: string): NgEavSchema {
    return {
      ...schema,
      fields: this.resolveUiFields(schema.fields, parentPath),
    };
  }

  private resolveUiFields(
    fields: Record<string, NgEavField>,
    parentPath: string,
  ): Record<string, NgEavField> {
    const resolvedFields: Record<string, NgEavField> = {};

    for (const [key, field] of Object.entries(fields)) {
      const currentPath = parentPath ? `${parentPath}.${key}` : key;
      const cloned: NgEavField = { ...field };

      if (field.collection) {
        const resolvedItem = this.resolveItemSchema(field.collection.itemSchema, currentPath);
        cloned.collection = {
          ...field.collection,
          itemSchema: this.resolveUiSchema(resolvedItem, currentPath),
        };
      }

      if (field.fields) {
        cloned.fields = this.resolveUiFields(field.fields, currentPath);
      }

      resolvedFields[key] = cloned;
    }

    return resolvedFields;
  }

  private resolveItemSchema(itemSchema: NgEavSchema | string, path: string): NgEavSchema {
    if (typeof itemSchema !== 'string') {
      return itemSchema;
    }
    const resolved = this.options.schemaRegistry?.[itemSchema];
    if (!resolved) {
      throw new Error(
        `Unknown collection schema reference "${itemSchema}" at "${path}". ` +
          'Register it via SchemaTransformOptions.schemaRegistry.',
      );
    }
    return resolved;
  }

  private toCoreField(field: NgEavField, path: string): EavField {
    const coreField: EavField = {};
    if (field.value !== undefined) coreField.value = field.value;
    if (field.rule !== undefined) coreField.rule = field.rule;
    if (field.precision !== undefined) coreField.precision = field.precision;
    if (field.validations !== undefined) coreField.validations = field.validations;
    if (field.visibility !== undefined) coreField.visibility = { ...field.visibility };
    if (field.collection) {
      const itemSchema = this.resolveItemSchema(field.collection.itemSchema, path);
      coreField.collection = { itemSchema: this.transformToCoreFields(itemSchema.fields) };
    }
    return coreField;
  }

  private transformFields(
    fields: Record<string, NgEavField>,
    parentPath: string,
    coreFields: EavSchema,
    toCanonical: Map<string, string>,
    toAuthoring: Map<string, string>,
  ): void {
    for (const [key, field] of Object.entries(fields)) {
      const currentPath = parentPath ? `${parentPath}.${key}` : key;

      if (key.includes('.') || key.includes('[') || key.includes(']')) {
        throw new Error(
          `Invalid field key "${key}" at path "${currentPath}". ` +
            'Keys cannot contain ".", "[", or "]" in v0.1',
        );
      }

      if (field.collection) {
        const coreField = this.toCoreField(field, currentPath);
        coreFields[currentPath] = coreField;
        toCanonical.set(currentPath, currentPath);
        toAuthoring.set(currentPath, currentPath);
      } else if (field.fields) {
        this.transformFields(field.fields, currentPath, coreFields, toCanonical, toAuthoring);
      } else {
        const coreField = this.toCoreField(field, currentPath);
        coreFields[currentPath] = coreField;
        toCanonical.set(currentPath, currentPath);
        toAuthoring.set(currentPath, currentPath);
      }
    }
  }

  private transformToCoreFields(fields: Record<string, NgEavField>): Record<string, EavField> {
    const coreFields: Record<string, EavField> = {};
    for (const [key, field] of Object.entries(fields)) {
      coreFields[key] = this.toCoreField(field, key);
    }
    return coreFields;
  }

  canonicalize(path: string): string {
    const parts = path.split(PATH_SEPARATOR);
    const canonicalParts: string[] = [];

    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      if (part === undefined) continue;

      const nextPart = parts[i + 1];
      if (nextPart !== undefined && /^\d+$/.test(nextPart)) {
        canonicalParts.push(`${part}[${nextPart}]`);
        i++;
      } else {
        canonicalParts.push(part);
      }
    }

    return canonicalParts.join(PATH_SEPARATOR);
  }

  validatePath(path: string): boolean {
    if (!path || path.trim() === '') {
      return false;
    }

    const segments = path.split(PATH_SEPARATOR);

    for (const segment of segments) {
      const bracketMatch = segment.match(/^(\w+)\[(\d+|\*)\]$/);

      if (bracketMatch) {
        continue;
      }

      if (!/^\w+$/.test(segment)) {
        return false;
      }
    }

    return true;
  }
}

export function createCanonicalPath(parts: Array<string | number>): string {
  return parts
    .map((part) => {
      if (typeof part === 'number') {
        return `[${part}]`;
      }
      if (part === '*') {
        return `[*]`;
      }
      return part;
    })
    .join('.')
    .replace(/\.\[/g, '[');
}

export function parseCanonicalPath(path: string): Array<string | number> {
  const parts: Array<string | number> = [];
  const segments = path.split(PATH_SEPARATOR);

  for (const segment of segments) {
    const match = segment.match(/^(\w+)\[(\d+|\*)\]$/);

    if (!match) {
      parts.push(segment);
      continue;
    }

    const [, name, index] = match;
    if (!name || !index) {
      parts.push(segment);
      continue;
    }

    parts.push(name);
    parts.push(index === '*' ? '*' : parseInt(index, 10));
  }

  return parts;
}

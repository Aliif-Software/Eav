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
}

export interface CollectionMetadata {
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

// Path grammar: segment ("[" index "]")? ("." segment)*
const PATH_SEPARATOR = '.';

export class SchemaTransform {
  transform(authoring: NgEavSchema): SchemaTransformResult {
    const toCanonical = new Map<string, string>();
    const toAuthoring = new Map<string, string>();
    const coreFields: EavSchema = {};

    // Transform fields recursively
    this.transformFields(authoring.fields, '', coreFields, toCanonical, toAuthoring);

    return {
      coreSchema: coreFields,
      uiSchema: authoring,
      pathMaps: { toCanonical, toAuthoring },
    };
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

      // Check for invalid characters in key
      if (key.includes('.') || key.includes('[') || key.includes(']')) {
        throw new Error(
          `Invalid field key "${key}" at path "${currentPath}". ` +
            'Keys cannot contain ".", "[", or "]" in v0.1',
        );
      }

      if (field.collection) {
        // Collection field - preserve collection metadata for engine
        const itemSchema = field.collection.itemSchema;
        if (typeof itemSchema === 'string') {
          throw new Error(
            `String collection schema references are not yet supported at "${currentPath}". ` +
              'Use an inline schema object instead.',
          );
        }
        const coreField: EavField = {
          collection: { itemSchema: this.transformToCoreFields(itemSchema.fields) },
        };
        if (field.value !== undefined) coreField.value = field.value;
        if (field.rule !== undefined) coreField.rule = field.rule;
        if (field.precision !== undefined) coreField.precision = field.precision;
        if (field.validations !== undefined) coreField.validations = field.validations;
        coreFields[currentPath] = coreField;
        toCanonical.set(currentPath, currentPath);
        toAuthoring.set(currentPath, currentPath);
      } else if ('fields' in field && field.fields) {
        // Nested object with fields - recursively transform
        this.transformFields(
          field.fields as Record<string, NgEavField>,
          currentPath,
          coreFields,
          toCanonical,
          toAuthoring,
        );
      } else {
        // Regular field
        const canonicalPath = currentPath;

        // Add to core schema (strip UI metadata, keep validations)
        const coreField: {
          value?: EngineValue;
          rule?: string;
          precision?: PrecisionMode;
          validations?: ValidationRule[];
        } = {};
        if (field.value !== undefined) coreField.value = field.value;
        if (field.rule !== undefined) coreField.rule = field.rule;
        if (field.precision !== undefined) coreField.precision = field.precision;
        if (field.validations !== undefined) coreField.validations = field.validations;
        coreFields[canonicalPath] = coreField;

        // Add bidirectional mapping
        toCanonical.set(currentPath, canonicalPath);
        toAuthoring.set(canonicalPath, currentPath);
      }
    }
  }

  private transformToCoreFields(fields: Record<string, NgEavField>): Record<string, EavField> {
    const coreFields: Record<string, EavField> = {};
    for (const [key, field] of Object.entries(fields)) {
      const coreField: EavField = {};
      if (field.value !== undefined) coreField.value = field.value;
      if (field.rule !== undefined) coreField.rule = field.rule;
      if (field.precision !== undefined) coreField.precision = field.precision;
      if (field.validations !== undefined) coreField.validations = field.validations;
      if (field.collection) {
        const itemSchema = field.collection.itemSchema;
        if (typeof itemSchema === 'string') {
          throw new Error(
            `String collection schema references are not yet supported at "${key}". ` +
              'Use an inline schema object instead.',
          );
        }
        coreField.collection = { itemSchema: this.transformToCoreFields(itemSchema.fields) };
      }
      coreFields[key] = coreField;
    }
    return coreFields;
  }

  // Canonicalize a path (ensure consistent format)
  canonicalize(path: string): string {
    // Normalize array notation: Items.0 -> Items[0]
    // But keep wildcard as-is: Items[*]

    // Replace "Items.0.Price" with "Items[0].Price"
    // But don't change "Items.Name" or "Items[*]"

    const parts = path.split(PATH_SEPARATOR);
    const canonicalParts: string[] = [];

    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      if (part === undefined) continue;

      // Check if next part is numeric (should be index)
      const nextPart = parts[i + 1];
      if (nextPart !== undefined && /^\d+$/.test(nextPart)) {
        // This part + next numeric part = indexed access
        canonicalParts.push(`${part}[${nextPart}]`);
        i++; // Skip the numeric part
      } else {
        canonicalParts.push(part);
      }
    }

    return canonicalParts.join(PATH_SEPARATOR);
  }

  // Validate path format
  validatePath(path: string): boolean {
    // Path should not be empty
    if (!path || path.trim() === '') {
      return false;
    }

    // Path segments should not contain special characters (except in brackets)
    const segments = path.split(PATH_SEPARATOR);

    for (const segment of segments) {
      // Check for bracket syntax
      const bracketMatch = segment.match(/^(\w+)\[(\d+|\*)\]$/);

      if (bracketMatch) {
        // Valid bracket notation: Items[0] or Items[*]
        continue;
      }

      // Plain identifier
      if (!/^\w+$/.test(segment)) {
        return false;
      }
    }

    return true;
  }
}

// Helper to create canonical path from parts
export function createCanonicalPath(parts: Array<string | number>): string {
  return parts
    .map((part, _index) => {
      if (typeof part === 'number') {
        // Previous part should use bracket notation
        return `[${part}]`;
      }
      if (part === '*') {
        return `[*]`;
      }
      return part;
    })
    .join('.')
    .replace(/\.\[/g, '['); // Fix: "Items.[0]" -> "Items[0]"
}

// Helper to parse canonical path
export function parseCanonicalPath(path: string): Array<string | number> {
  const parts: Array<string | number> = [];
  const segments = path.split(PATH_SEPARATOR);

  for (const segment of segments) {
    const match = segment.match(/^(\w+)\[(\d+|\*)\]$/);

    // Early return: if not a bracket notation, push as-is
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

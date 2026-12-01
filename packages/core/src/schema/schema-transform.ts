import { ErrorCode } from '../constants';
import { EavProtocolError } from '../core/errors';
import type {
  EavField,
  EavSchema,
  EngineValue,
  FieldValidationRule,
  FieldVisibilityRule,
  PrecisionMode,
} from '../core/model';

/** Authoring schema with version and rich UI/structural metadata. */
export interface AuthoringSchema {
  version: string;
  fields: Record<string, AuthoringField>;
  metadata?: Record<string, unknown>;
}

/**
 * Optional text resolver for localized labels, hints, validation messages, and option labels across
 * UI adapters.
 */
export interface EavTextResolver {
  label?(path: string, field: AuthoringField): string | undefined;
  hint?(path: string, field: AuthoringField): string | undefined;
  error?(messageOrCode: string, path: string, field: AuthoringField): string | undefined;
  option?(
    value: string | number | boolean,
    fallbackLabel: string,
    path: string,
  ): string | undefined;
}

export interface AuthoringField {
  type: string;
  value?: EngineValue;
  rule?: string;
  validations?: FieldValidationRule[];
  precision?: PrecisionMode;
  ui?: UiMetadata;
  collection?: CollectionMetadata;
  visibility?: VisibilityRule;
  dependencies?: string[];
  /** Nested object fields (flattened into dotted paths in core schema). */
  fields?: Record<string, AuthoringField>;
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
  /** Inline item schema, or a string key resolved via SchemaTransformOptions.schemaRegistry. */
  itemSchema: AuthoringSchema | string;
}

export type VisibilityRule = FieldVisibilityRule;

export interface SchemaTransformResult {
  schemaVersion: string;
  coreSchema: EavSchema;
  uiSchema: AuthoringSchema;
  pathMaps: {
    toCanonical: Map<string, string>;
    toAuthoring: Map<string, string>;
  };
}

export interface SchemaTransformOptions {
  /** Named collection item schemas for `collection.itemSchema: "Name"` references. */
  schemaRegistry?: Record<string, AuthoringSchema>;
}

const PATH_SEPARATOR = '.';

/** Type guard detecting whether a schema object is a versioned AuthoringSchema vs flat EavSchema. */
export function isAuthoringSchema(schema: EavSchema | AuthoringSchema): schema is AuthoringSchema {
  return (
    typeof schema === 'object' &&
    schema !== null &&
    typeof (schema as AuthoringSchema).version === 'string' &&
    typeof (schema as AuthoringSchema).fields === 'object' &&
    (schema as AuthoringSchema).fields !== null &&
    !(
      'rule' in (schema as AuthoringSchema).fields &&
      typeof (schema as AuthoringSchema).fields['rule'] === 'string'
    )
  );
}

export class SchemaTransform {
  constructor(private readonly options: SchemaTransformOptions = {}) {}

  transform(authoring: AuthoringSchema): SchemaTransformResult {
    if (!authoring.version || authoring.version.trim() === '') {
      throw new EavProtocolError(ErrorCode.InvalidSchemaVersion, 'Schema version is required');
    }

    const toCanonical = new Map<string, string>();
    const toAuthoring = new Map<string, string>();
    const coreFields: EavSchema = {};

    this.transformFields(authoring.fields, '', coreFields, toCanonical, toAuthoring);
    const resolvedUiSchema = this.resolveUiSchema(authoring);

    return {
      schemaVersion: authoring.version,
      coreSchema: coreFields,
      uiSchema: resolvedUiSchema,
      pathMaps: { toCanonical, toAuthoring },
    };
  }

  private resolveItemSchema(itemSchema: AuthoringSchema | string, path: string): AuthoringSchema {
    if (typeof itemSchema !== 'string') {
      return itemSchema;
    }
    const resolved = this.options.schemaRegistry?.[itemSchema];
    if (!resolved) {
      throw new EavProtocolError(
        ErrorCode.CompileInvalidMetadata,
        `Unknown collection schema reference "${itemSchema}" at "${path}". ` +
          'Register it via SchemaTransformOptions.schemaRegistry.',
      );
    }
    return resolved;
  }

  private resolveUiSchema(schema: AuthoringSchema, parentPath: string = ''): AuthoringSchema {
    const resolvedFields: Record<string, AuthoringField> = {};

    for (const [key, field] of Object.entries(schema.fields)) {
      const currentPath = parentPath ? `${parentPath}.${key}` : key;
      resolvedFields[key] = this.resolveUiField(field, currentPath);
    }

    const clone: AuthoringSchema = {
      ...schema,
      fields: resolvedFields,
    };
    if (schema.metadata !== undefined) {
      clone.metadata = { ...schema.metadata };
    }
    return clone;
  }

  private resolveUiField(field: AuthoringField, path: string): AuthoringField {
    const clone: AuthoringField = { ...field };
    if (field.validations !== undefined) {
      clone.validations = field.validations.map((v) => ({ ...v }));
    }
    if (field.visibility !== undefined) {
      clone.visibility = { ...field.visibility };
    }
    if (field.dependencies !== undefined) {
      clone.dependencies = [...field.dependencies];
    }
    if (field.ui !== undefined) {
      clone.ui = { ...field.ui };
    }
    if (field.collection !== undefined) {
      const target = this.resolveItemSchema(field.collection.itemSchema, path);
      clone.collection = {
        ...field.collection,
        itemSchema: this.resolveUiSchema(target, path),
      };
    }
    if (field.fields !== undefined) {
      const nested: Record<string, AuthoringField> = {};
      for (const [nestedKey, nestedField] of Object.entries(field.fields)) {
        nested[nestedKey] = this.resolveUiField(nestedField, `${path}.${nestedKey}`);
      }
      clone.fields = nested;
    }
    return clone;
  }

  private toCoreField(field: AuthoringField, path: string): EavField {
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
    fields: Record<string, AuthoringField>,
    parentPath: string,
    coreFields: EavSchema,
    toCanonical: Map<string, string>,
    toAuthoring: Map<string, string>,
  ): void {
    for (const [key, field] of Object.entries(fields)) {
      const currentPath = parentPath ? `${parentPath}.${key}` : key;

      if (key.includes('.') || key.includes('[') || key.includes(']')) {
        throw new EavProtocolError(
          ErrorCode.CompileInvalidMetadata,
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

  private transformToCoreFields(fields: Record<string, AuthoringField>): Record<string, EavField> {
    const coreFields: Record<string, EavField> = {};
    this.transformFields(fields, '', coreFields, new Map(), new Map());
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

import { ErrorCode, EvalPhase } from '../constants';
import { extractDependencies } from '../graph/dependency-graph';
import type { Parser } from '../parser/parser';
import { EavProtocolError } from './errors';
import type {
  EavField,
  EavSchema,
  EvalError,
  IBlackboard,
  PatchMetadataCommand,
  ValueNode,
} from './model';
import { cloneEvalError } from './transaction';
import type { CompiledField } from './visibility-runtime';

/** Resolve a single raw AST dependency relative to an owning concrete path. */
export function canonicalizeSingleDependency(
  path: string,
  dep: string,
  indices: readonly RegExpMatchArray[],
  itemPrefix: string | undefined,
  schema?: EavSchema,
): string {
  const parentMatch = dep.match(/^\$parent(\d*)\.(.+)$/);
  if (parentMatch) {
    const level = parentMatch[1] ? Number(parentMatch[1]) : 1;
    const remainder = parentMatch[2] ?? '';
    const target = indices[indices.length - 1 - level];
    if (target && target.index !== undefined) {
      return `${path.slice(0, target.index + target[0].length)}.${remainder}`;
    }
    return remainder;
  }
  if (dep.startsWith('$')) return dep;
  if (!itemPrefix) return dep;
  if (dep.includes('[')) return dep;
  const siblingPath = `${itemPrefix}.${dep}`;
  if (schema && !Object.hasOwn(schema, siblingPath) && Object.hasOwn(schema, dep)) {
    return dep;
  }
  return siblingPath;
}

/** Canonicalize relative sibling dependencies for concrete collection item paths (`col[0].field`). */
export function canonicalizeItemDependencies(
  path: string,
  dependencies: string[],
  schema?: EavSchema,
): string[] {
  const indices = [...path.matchAll(/\[(\d+)\]/g)];
  const itemMatch = path.match(/^(.*\[\d+\])\.(.+)$/);
  const itemPrefix = itemMatch?.[1];

  return dependencies.map((dep) =>
    canonicalizeSingleDependency(path, dep, indices, itemPrefix, schema),
  );
}

/** Check whether a dependency identifier resolves in a schema or nested collection itemSchema. */
export function resolveDependencyInSchema(dep: string, schema: EavSchema): boolean {
  if (schema[dep]) return true;

  let fields: Record<string, EavField> = schema;
  const parts = dep.split('.');

  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    if (part === undefined) return false;
    const collectionMatch = part.match(/^(.+)\[(?:\*|\d+)\]$/);

    if (collectionMatch) {
      const collectionName = collectionMatch[1];
      if (!collectionName) return false;
      const collectionField = fields[collectionName];
      if (!collectionField?.collection?.itemSchema) return false;
      fields = collectionField.collection.itemSchema;
      continue;
    }

    const field = fields[part];
    if (!field) return false;
    if (i === parts.length - 1) return true;

    if (!field.collection?.itemSchema) return false;
    fields = field.collection.itemSchema;
  }

  return true;
}

/** Validate all rules and static dependencies in a schema prior to compilation. */
export function validateSchemaDefinition(
  schema: EavSchema,
  parser: Parser,
  resolveDep: (dep: string, s: EavSchema) => boolean = resolveDependencyInSchema,
): void {
  const fieldPaths = new Set(Object.keys(schema));

  for (const [path, field] of Object.entries(schema)) {
    if (field.rule !== undefined) {
      if (field.rule === '' || field.rule.trim() === '') {
        throw new EavProtocolError(
          ErrorCode.CompileInvalidSyntax,
          `COMPILE_INVALID_SYNTAX: Empty rule at path "${path}"`,
        );
      }
      const parseResult = parser.parse(field.rule);
      if (!parseResult.ok) {
        throw new EavProtocolError(
          ErrorCode.CompileInvalidSyntax,
          `COMPILE_INVALID_SYNTAX: Invalid rule at "${path}": ${parseResult.error.message}`,
        );
      }
      const deps = extractDependencies(parseResult.node);
      for (const dep of deps) {
        const normalizedDep = dep.replace(/\[\d+\]/g, '[*]');
        if (!fieldPaths.has(dep) && !fieldPaths.has(normalizedDep) && !resolveDep(dep, schema)) {
          throw new EavProtocolError(
            ErrorCode.CompileUndefinedIdentifier,
            `COMPILE_UNDEFINED_IDENTIFIER: Rule at "${path}" references undefined identifier "${dep}"`,
          );
        }
      }
    }
  }
}

/** Validate a PATCH_METADATA command's rule and visibility rule syntax. */
export function validatePatchMetadataCommand(
  command: PatchMetadataCommand,
  parser: Parser,
): EvalError | null {
  const { payload } = command;
  if (payload.rule !== undefined) {
    if (payload.rule === '' || payload.rule.trim() === '') {
      return {
        code: ErrorCode.CompileInvalidMetadata,
        message: `Empty rule in PATCH_METADATA at path "${command.path}"`,
        path: command.path,
        phase: EvalPhase.Compile,
      };
    }
    const parseResult = parser.parse(payload.rule);
    if (!parseResult.ok) {
      return {
        code: ErrorCode.CompileInvalidMetadata,
        message: `Invalid rule syntax: ${parseResult.error.message}`,
        path: command.path,
        phase: EvalPhase.Compile,
      };
    }
  }

  if (payload.visibility !== undefined) {
    if (!payload.visibility.rule || payload.visibility.rule.trim() === '') {
      return {
        code: ErrorCode.CompileInvalidMetadata,
        message: `Empty visibility rule in PATCH_METADATA at path "${command.path}"`,
        path: command.path,
        phase: EvalPhase.Compile,
      };
    }
    const parseResult = parser.parse(payload.visibility.rule);
    if (!parseResult.ok) {
      return {
        code: ErrorCode.CompileInvalidMetadata,
        message: `Invalid visibility rule syntax: ${parseResult.error.message}`,
        path: command.path,
        phase: EvalPhase.Compile,
      };
    }
  }

  return null;
}

export function cloneField(field: EavField): EavField {
  const clone: EavField = {
    ...field,
  };
  if (field.validations) {
    clone.validations = field.validations.map((validation) => ({ ...validation }));
  }
  if (field.visibility) {
    clone.visibility = { ...field.visibility };
  }
  if (field.collection) {
    clone.collection = {
      itemSchema: cloneSchema(field.collection.itemSchema),
    };
  }
  return clone;
}

export function cloneSchema(schema: EavSchema): EavSchema {
  const clone: EavSchema = {};
  for (const [path, field] of Object.entries(schema)) {
    clone[path] = cloneField(field);
  }
  return clone;
}

export function cloneCompiledField(compiled: CompiledField): CompiledField {
  const copy: CompiledField = {
    path: compiled.path,
    field: cloneField(compiled.field),
    dependencies: [...compiled.dependencies],
  };

  if (compiled.ruleAST !== undefined) {
    copy.ruleAST = compiled.ruleAST;
  }
  if (compiled.visibilityAST !== undefined) {
    copy.visibilityAST = compiled.visibilityAST;
  }
  if (compiled.rawRuleDependencies !== undefined) {
    copy.rawRuleDependencies = [...compiled.rawRuleDependencies];
  }
  if (compiled.rawVisibilityDependencies !== undefined) {
    copy.rawVisibilityDependencies = [...compiled.rawVisibilityDependencies];
  }

  return copy;
}

export function cloneValueNode(node: ValueNode): ValueNode {
  if (node.kind === 'value') {
    return {
      kind: 'value',
      value: Array.isArray(node.value) ? structuredClone(node.value) : node.value,
    };
  }
  return { kind: 'error', error: cloneEvalError(node.error) };
}

export function createReadOnlyBlackboardView(
  blackboard: IBlackboard,
  cloneNode: (node: ValueNode) => ValueNode = cloneValueNode,
): IBlackboard {
  return {
    get: (path: string) => {
      const node = blackboard.get(path);
      return node ? cloneNode(node) : undefined;
    },
    set: () => {
      throw new EavProtocolError(
        ErrorCode.ReadOnlyBlackboard,
        'Blackboard is read-only through the public engine API',
      );
    },
    delete: () => {
      throw new EavProtocolError(
        ErrorCode.ReadOnlyBlackboard,
        'Blackboard is read-only through the public engine API',
      );
    },
    snapshot: () => {
      const snapshot: Record<string, ValueNode> = {};
      for (const [path, node] of Object.entries(blackboard.snapshot())) {
        snapshot[path] = cloneNode(node);
      }
      return Object.freeze(snapshot);
    },
  };
}

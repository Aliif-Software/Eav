import type { ParseResult } from '../parser/ast';
import type { Evaluator } from '../parser/evaluator';
import type { EavField, EavSchema, ValueNode } from './model';

export interface CompiledField {
  path: string;
  field: EavField;
  ruleAST?: ParseResult;
  visibilityAST?: ParseResult;
  dependencies: string[];
}

/**
 * Build an evaluation context snapshot merging pending changes, deletions, and collection sibling
 * short-name aliases for `col[i].field` paths.
 */
export function buildEvaluationContextForPath(
  path: string,
  snapshot: Readonly<Record<string, ValueNode>>,
  pendingContext: Readonly<Record<string, ValueNode>>,
  pendingDeletedPaths: ReadonlySet<string>,
): Record<string, ValueNode> {
  const context: Record<string, ValueNode> = { ...snapshot };

  if (pendingDeletedPaths.size > 0) {
    for (const deletedPath of pendingDeletedPaths) {
      delete context[deletedPath];
    }
  }
  if (Object.keys(pendingContext).length > 0) {
    Object.assign(context, pendingContext);
  }

  const itemMatch = path.match(/^(.*\[\d+\])\.(.+)$/);
  if (itemMatch) {
    const siblingPrefix = `${itemMatch[1]!}.`;
    for (const [fullPath, node] of Object.entries(context)) {
      if (fullPath.startsWith(siblingPrefix)) {
        const shortName = fullPath.slice(siblingPrefix.length);
        if (!context[shortName]) {
          context[shortName] = node;
        }
      }
    }
  }

  return context;
}

/** Evaluate visibility for a single field path against a pre-built evaluation context. */
export function evaluateFieldVisibility(
  field: EavField | undefined,
  compiled: CompiledField | undefined,
  evaluator: Evaluator,
  context: Record<string, ValueNode>,
): boolean {
  if (!field?.visibility?.rule || !compiled?.visibilityAST?.ok) {
    return !field?.visibility?.rule;
  }

  const evalResult = evaluator.evaluate(compiled.visibilityAST.node, context);
  return evalResult.ok ? Boolean(evalResult.value) : false;
}

/**
 * Evaluate visibility for all fields in schema. Reuses `baseContext` for scalar paths and builds
 * per-item context for collection item paths (`col[i].field`) so sibling short names resolve.
 */
export function evaluateAllVisibility(
  schema: EavSchema,
  compiledFields: ReadonlyMap<string, CompiledField>,
  evaluator: Evaluator,
  baseContext: Record<string, ValueNode>,
  buildContextForPath: (path: string) => Record<string, ValueNode>,
): Record<string, boolean> {
  const result: Record<string, boolean> = {};

  for (const [path, field] of Object.entries(schema)) {
    const compiled = compiledFields.get(path);
    if (!field.visibility?.rule || !compiled?.visibilityAST?.ok) {
      result[path] = !field.visibility?.rule;
      continue;
    }

    const context = /\[\d+\]\./.test(path) ? buildContextForPath(path) : baseContext;
    result[path] = evaluateFieldVisibility(field, compiled, evaluator, context);
  }

  return result;
}

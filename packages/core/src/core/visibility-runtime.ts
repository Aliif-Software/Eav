import type { ParseResult } from '../parser/ast';
import type { Evaluator } from '../parser/evaluator';
import type { EavField, EavSchema, EvalError, ValueNode } from './model';

export interface CompiledField {
  path: string;
  field: EavField;
  ruleAST?: ParseResult;
  visibilityAST?: ParseResult;
  dependencies: string[];
  rawRuleDependencies?: string[];
  rawVisibilityDependencies?: string[];
}

export type VisibilityEvaluatorResolver = (compiled: CompiledField) => Evaluator;

/** Bind `$index`, `$item.index`, and ancestor `$parent*.index` entries for a concrete item path. */
export function bindRowIndexAliases(
  path: string,
  context: Record<string, ValueNode>,
): RegExpMatchArray[] {
  const indexMatches = [...path.matchAll(/\[(\d+)\]/g)];
  if (indexMatches.length === 0) return indexMatches;

  for (let level = indexMatches.length - 2; level >= 0; level--) {
    const match = indexMatches[level];
    if (!match) continue;
    const alias =
      level === indexMatches.length - 2 ? '$parent' : `$parent${indexMatches.length - 1 - level}`;
    context[`${alias}.index`] = { kind: 'value', value: Number(match[1]) };
  }

  const innermost = indexMatches[indexMatches.length - 1];
  if (innermost) {
    const idx = Number(innermost[1]);
    context['$index'] = { kind: 'value', value: idx };
    context['$item.index'] = { kind: 'value', value: idx };
  }

  return indexMatches;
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

  const indexMatches = bindRowIndexAliases(path, context);
  if (indexMatches.length > 0) {
    const itemMatch = path.match(/^(.*\[\d+\])\.(.+)$/);
    const itemPrefix = itemMatch?.[1];
    if (itemPrefix) {
      const siblingPrefix = `${itemPrefix}.`;
      for (const [fullPath, node] of Object.entries(context)) {
        if (fullPath.startsWith(siblingPrefix)) {
          const shortName = fullPath.slice(siblingPrefix.length);
          context[shortName] = node;
        }
      }
    }

    for (let level = indexMatches.length - 2; level >= 0; level--) {
      const match = indexMatches[level];
      if (!match || match.index === undefined) continue;
      const rowPrefix = `${path.slice(0, match.index + match[0].length)}.`;
      const alias =
        level === indexMatches.length - 2 ? '$parent' : `$parent${indexMatches.length - 1 - level}`;
      for (const [fullPath, node] of Object.entries(context)) {
        if (fullPath.startsWith(rowPrefix)) {
          const shortName = fullPath.slice(rowPrefix.length);
          context[`${alias}.${shortName}`] = node;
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
  resolveEvaluator?: VisibilityEvaluatorResolver,
  onError?: (error: EvalError) => void,
): boolean {
  if (!field?.visibility?.rule || !compiled?.visibilityAST?.ok) {
    return !field?.visibility?.rule;
  }

  const selected = resolveEvaluator ? resolveEvaluator(compiled) : evaluator;
  const evalResult = selected.evaluate(compiled.visibilityAST.node, context);
  if (!evalResult.ok) {
    onError?.(evalResult.error);
    return false;
  }
  return Boolean(evalResult.value);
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
  resolveEvaluator?: VisibilityEvaluatorResolver,
  onError?: (path: string, error: EvalError) => void,
): Record<string, boolean> {
  const result: Record<string, boolean> = {};

  for (const [path, field] of Object.entries(schema)) {
    const compiled = compiledFields.get(path);
    if (!field.visibility?.rule || !compiled?.visibilityAST?.ok) {
      result[path] = !field.visibility?.rule;
      continue;
    }

    const context = /\[\d+\]\./.test(path) ? buildContextForPath(path) : baseContext;
    result[path] = evaluateFieldVisibility(
      field,
      compiled,
      evaluator,
      context,
      resolveEvaluator,
      onError ? (err) => onError(path, err) : undefined,
    );
  }

  return result;
}

import { ValidationRuleName } from '../constants';
import type { EavField, EavSchema } from '../core/model';
import { DependencyGraph, extractDependencies } from '../graph/dependency-graph';
import { Parser } from '../parser/parser';

export type SchemaLintSeverity = 'error' | 'warning' | 'info';

export interface SchemaLintIssue {
  severity: SchemaLintSeverity;
  code: string;
  path?: string;
  message: string;
}

export interface SchemaLintResult {
  ok: boolean;
  issues: SchemaLintIssue[];
}

/**
 * Static analysis for EAV schemas (no engine compile required for basic checks). Detects empty
 * rules, unparseable expressions, missing dependencies, dependency cycles, and unused fields.
 */
export function lintSchema(schema: EavSchema): SchemaLintResult {
  const issues: SchemaLintIssue[] = [];
  const parser = new Parser();
  const dependencyGraph = new DependencyGraph();
  const fieldPaths = new Set(Object.keys(schema));
  const referenced = new Set<string>();

  for (const [path, field] of Object.entries(schema)) {
    lintField(path, field, parser, dependencyGraph, fieldPaths, referenced, issues, schema);
  }

  const cycles = dependencyGraph.detectCycles();
  for (const cycle of cycles) {
    issues.push({
      severity: 'error',
      code: 'CYCLE_DETECTED',
      ...(cycle[0] ? { path: cycle[0] } : {}),
      message: `Dependency cycle detected: ${cycle.join(' -> ')}`,
    });
  }

  for (const path of fieldPaths) {
    const field = schema[path];
    if (!field) continue;
    const isInput = field.value !== undefined && !field.rule;
    const isCollection = !!field.collection;
    if (!isInput && !isCollection && !referenced.has(path) && field.rule) {
      issues.push({
        severity: 'info',
        code: 'UNUSED_COMPUTED',
        path,
        message: `Computed field "${path}" is not referenced by other rules`,
      });
    }
  }

  const ok = !issues.some((i) => i.severity === 'error');
  return { ok, issues };
}

function lintField(
  path: string,
  field: EavField,
  parser: Parser,
  dependencyGraph: DependencyGraph,
  fieldPaths: Set<string>,
  referenced: Set<string>,
  issues: SchemaLintIssue[],
  schema: EavSchema,
): void {
  const allDeps: string[] = [];

  if (field.rule !== undefined) {
    if (field.rule.trim() === '') {
      issues.push({
        severity: 'error',
        code: 'EMPTY_RULE',
        path,
        message: `Empty rule at "${path}"`,
      });
    } else {
      const parseResult = parser.parse(field.rule);
      if (!parseResult.ok) {
        issues.push({
          severity: 'error',
          code: 'INVALID_RULE_SYNTAX',
          path,
          message: `Invalid rule at "${path}": ${parseResult.error.message}`,
        });
      } else {
        const deps = extractDependencies(parseResult.node);
        allDeps.push(...deps);
        for (const dep of deps) {
          referenced.add(dep);
          referenced.add(dep.replace(/\[\d+\]/g, '[*]'));
          if (!dep.startsWith('$') && !resolvesDependency(dep, schema, fieldPaths)) {
            issues.push({
              severity: 'error',
              code: 'UNDEFINED_DEPENDENCY',
              path,
              message: `Rule at "${path}" references undefined identifier "${dep}"`,
            });
          }
        }
      }
    }
  }

  if (field.visibility?.rule !== undefined) {
    if (field.visibility.rule.trim() === '') {
      issues.push({
        severity: 'error',
        code: 'EMPTY_VISIBILITY',
        path,
        message: `Empty visibility rule at "${path}"`,
      });
    } else {
      const parseResult = parser.parse(field.visibility.rule);
      if (!parseResult.ok) {
        issues.push({
          severity: 'error',
          code: 'INVALID_VISIBILITY_SYNTAX',
          path,
          message: `Invalid visibility at "${path}": ${parseResult.error.message}`,
        });
      } else {
        const deps = extractDependencies(parseResult.node);
        allDeps.push(...deps);
        for (const dep of deps) {
          referenced.add(dep);
          referenced.add(dep.replace(/\[\d+\]/g, '[*]'));
          if (!dep.startsWith('$') && !resolvesDependency(dep, schema, fieldPaths)) {
            issues.push({
              severity: 'error',
              code: 'UNDEFINED_DEPENDENCY',
              path,
              message: `Visibility rule at "${path}" references undefined identifier "${dep}"`,
            });
          }
        }
      }
    }
  }

  dependencyGraph.register(path, allDeps);
  lintValidations(path, field, parser, issues);

  if (field.collection?.itemSchema) {
    for (const [itemKey, itemField] of Object.entries(field.collection.itemSchema)) {
      const itemPath = `${path}[*].${itemKey}`;

      if (itemField.rule !== undefined) {
        if (itemField.rule.trim() === '') {
          issues.push({
            severity: 'error',
            code: 'EMPTY_RULE',
            path: itemPath,
            message: `Empty rule on collection item field "${itemKey}"`,
          });
        } else {
          const parseResult = parser.parse(itemField.rule);
          if (!parseResult.ok) {
            issues.push({
              severity: 'error',
              code: 'INVALID_RULE_SYNTAX',
              path: itemPath,
              message: `Invalid rule at "${itemPath}": ${parseResult.error.message}`,
            });
          }
        }
      }

      if (itemField.visibility?.rule !== undefined) {
        if (itemField.visibility.rule.trim() === '') {
          issues.push({
            severity: 'error',
            code: 'EMPTY_VISIBILITY',
            path: itemPath,
            message: `Empty visibility rule at "${itemPath}"`,
          });
        } else {
          const parseResult = parser.parse(itemField.visibility.rule);
          if (!parseResult.ok) {
            issues.push({
              severity: 'error',
              code: 'INVALID_VISIBILITY_SYNTAX',
              path: itemPath,
              message: `Invalid visibility at "${itemPath}": ${parseResult.error.message}`,
            });
          }
        }
      }

      lintValidations(itemPath, itemField, parser, issues);
    }
  }
}

function lintValidations(
  path: string,
  field: EavField,
  parser: Parser,
  issues: SchemaLintIssue[],
): void {
  if (!field.validations) return;
  for (const v of field.validations) {
    if (
      v.rule === ValidationRuleName.Required ||
      v.rule === ValidationRuleName.RequiredTrue ||
      v.rule === ValidationRuleName.Email
    ) {
      continue;
    }
    if (v.rule.trim() === '') {
      issues.push({
        severity: 'error',
        code: 'EMPTY_VALIDATION',
        path,
        message: `Empty validation rule at "${path}"`,
      });
      continue;
    }
    const parseResult = parser.parse(v.rule);
    if (!parseResult.ok) {
      issues.push({
        severity: 'error',
        code: 'INVALID_VALIDATION_SYNTAX',
        path,
        message: `Invalid validation at "${path}": ${parseResult.error.message}`,
      });
    }
  }
}

function resolvesDependency(dep: string, schema: EavSchema, fieldPaths: Set<string>): boolean {
  if (fieldPaths.has(dep)) return true;
  const normalized = dep.replace(/\[\d+\]/g, '[*]');
  if (fieldPaths.has(normalized)) return true;

  let fields: Record<string, EavField> = schema;
  const parts = dep.split('.');
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i]!;
    const collectionMatch = part.match(/^(.+)\[(?:\*|\d+)\]$/);
    if (collectionMatch) {
      const collectionName = collectionMatch[1]!;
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

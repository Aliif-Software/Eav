import { describe, expect, it } from 'vitest';

import { HiddenValueBehavior, type ValueNode } from '../src/core/model';
import { FunctionRegistry } from '../src/core/registry';
import {
  buildEvaluationContextForPath,
  evaluateFieldVisibility,
  type CompiledField,
} from '../src/core/visibility-runtime';
import { Evaluator } from '../src/parser/evaluator';
import { Parser } from '../src/parser/parser';

describe('buildEvaluationContextForPath', () => {
  it('binds ancestor row aliases and indices for nested collections', () => {
    const snapshot: Record<string, ValueNode> = {
      'groups[0].name': { kind: 'value', value: 'A' },
      'groups[0].items[2].amount': { kind: 'value', value: 100 },
    };

    const context = buildEvaluationContextForPath(
      'groups[0].items[2].amount',
      snapshot,
      {},
      new Set(),
    );

    expect(context['$parent.name']).toMatchObject({ kind: 'value', value: 'A' });
    expect(context['$parent.index']).toMatchObject({ kind: 'value', value: 0 });
    expect(context['$index']).toMatchObject({ kind: 'value', value: 2 });
    expect(context['amount']).toMatchObject({ kind: 'value', value: 100 });
  });

  it('evaluates $parent scope inside a visibility rule', () => {
    const snapshot: Record<string, ValueNode> = {
      'groups[0].name': { kind: 'value', value: 'A' },
      'groups[0].items[2].amount': { kind: 'value', value: 100 },
    };
    const parser = new Parser();
    const rule = "$parent.name == 'A'";
    const parsed = parser.parse(rule);
    if (!parsed.ok) throw new Error(parsed.error.message);

    const field = {
      visibility: { rule, onHide: HiddenValueBehavior.Preserve },
    };
    const compiled: CompiledField = {
      path: 'groups[0].items[2].amount',
      field,
      dependencies: [],
      visibilityAST: parsed,
    };
    const evaluator = new Evaluator(FunctionRegistry.createWithBuiltins());
    const context = buildEvaluationContextForPath(compiled.path, snapshot, {}, new Set());

    expect(evaluateFieldVisibility(field, compiled, evaluator, context)).toBe(true);
  });
});

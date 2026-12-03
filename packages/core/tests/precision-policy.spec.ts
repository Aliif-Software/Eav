import { describe, it, expect } from 'vitest';

import { ErrorCode } from '../src/constants';
import type { ValueNode } from '../src/core/model';
import { FunctionRegistry } from '../src/core/registry';
import { Evaluator } from '../src/parser/evaluator';
import { Parser } from '../src/parser/parser';
import {
  Ieee754Adapter,
  NumericMode,
  PrecisionEvaluator,
  PrecisionPolicy,
  ScaledBigIntDecimalAdapter,
} from '../src/precision';

describe('PrecisionPolicy', () => {
  it('should enforce precision without promotion', () => {
    const policy = new PrecisionPolicy(false);
    expect(policy.getResultPrecision('STANDARD', 'STANDARD')).toBe('STANDARD');
    expect(policy.getResultPrecision('STANDARD', 'DECIMAL')).toBeNull();
  });

  it('should promote precision when enabled', () => {
    const policy = new PrecisionPolicy(true);
    expect(policy.getResultPrecision('STANDARD', 'DECIMAL')).toBe('DECIMAL');
    expect(policy.getResultPrecision('DECIMAL', 'SCIENTIFIC')).toBe('SCIENTIFIC');
  });
});

describe('PrecisionEvaluator', () => {
  it('should evaluate with precision checking', () => {
    const mockEvaluator = {
      evaluate: () => ({ ok: true, value: 42 }),
    };
    const policy = new PrecisionPolicy(true);
    const evaluator = new PrecisionEvaluator(mockEvaluator as any, policy, () => 'STANDARD');

    const result = evaluator.evaluateWithPrecision(null as any, {});
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value).toBe(42);
    }
  });
});

describe('NumericAdapter', () => {
  it('keeps IEEE 754 behavior for the default adapter', () => {
    const adapter = new Ieee754Adapter();
    expect(adapter.mode).toBe(NumericMode.Ieee754);
    expect(adapter.add(0.1, 0.2)).toBe(0.30000000000000004);
  });

  it('uses scaled integers for decimal arithmetic', () => {
    const adapter = new ScaledBigIntDecimalAdapter();
    expect(adapter.mode).toBe(NumericMode.FixedDecimal);
    expect(adapter.add(0.1, 0.2)).toBe(0.3);
    expect(adapter.mul(1.1, 3)).toBe(3.3);
    expect(adapter.round(1.2345678, 2)).toBe(1.23);
    expect(adapter.round(1.2345678, 8)).toBe(1.2345678);
    expect(adapter.round(-1.5, 0)).toBe(-2);
    expect(Number.isNaN(adapter.add(1e305, 1e305))).toBe(true);
  });

  it('keeps decimal aggregates exact without clobbering ROUND', () => {
    const parser = new Parser();
    const evaluator = new Evaluator(
      FunctionRegistry.createWithBuiltins(),
      new ScaledBigIntDecimalAdapter(),
    );
    const evaluate = (expression: string) => {
      const parsed = parser.parse(expression);
      if (!parsed.ok) throw new Error(parsed.error.message);
      return evaluator.evaluate(parsed.node, {
        values: { kind: 'value', value: [0.1, 0.2] },
      });
    };

    expect(evaluate('SUM_IF(values, $item > 0)')).toEqual({ ok: true, value: 0.3 });
    expect(evaluate('ROUND(1.12345678, 8)')).toEqual({ ok: true, value: 1.12345678 });
    expect(evaluate('ROUND(-1.5, 0)')).toEqual({ ok: true, value: -2 });
    const overflow = evaluate('POWER(10, 305) + 1');
    expect(overflow.ok).toBe(false);
    if (!overflow.ok) expect(overflow.error.code).toBe(ErrorCode.EvalNumericOverflow);
  });

  it('adds large decimal magnitudes without a safe integer ceiling', () => {
    const adapter = new ScaledBigIntDecimalAdapter();
    expect(adapter.add(10_000_000_000, 250_000_000.25)).toBe(10_250_000_000.25);
    expect(adapter.mul(1e12, 0.025)).toBe(25_000_000_000);
  });

  it('parses exponent notation and rounds half away from zero with string math', () => {
    const adapter = new ScaledBigIntDecimalAdapter();
    expect(adapter.add(1e-7, 0)).toBe(0);
    expect(adapter.round(1.2345675, 6)).toBe(1.234568);
    expect(adapter.round(-1.2345675, 6)).toBe(-1.234568);
  });

  it('rejects extreme floats without float multiplication', () => {
    const adapter = new ScaledBigIntDecimalAdapter();
    expect(Number.isNaN(adapter.add(1e305, 1e305))).toBe(true);
    expect(Number.isNaN(adapter.mul(1e305, 1))).toBe(true);
  });

  it('rounds decimal halves away from zero', () => {
    const parser = new Parser();
    const evaluator = new Evaluator(
      FunctionRegistry.createWithBuiltins(),
      new ScaledBigIntDecimalAdapter(),
    );
    const evaluate = (expression: string) => {
      const parsed = parser.parse(expression);
      if (!parsed.ok) throw new Error(parsed.error.message);
      return evaluator.evaluate(parsed.node, {});
    };

    expect(evaluate('ROUND(1.005, 2)')).toEqual({ ok: true, value: 1.01 });
    expect(evaluate('ROUND(-1.005, 2)')).toEqual({ ok: true, value: -1.01 });
    expect(evaluate('ROUND(35.855, 2)')).toEqual({ ok: true, value: 35.86 });
    expect(evaluate('ROUND(125, -1)')).toEqual({ ok: true, value: 130 });
    expect(evaluate('ROUND(1.12345678, 8)')).toEqual({ ok: true, value: 1.12345678 });
  });

  it('accumulates decimal aggregates exactly above one billion', () => {
    const parser = new Parser();
    const evaluator = new Evaluator(
      FunctionRegistry.createWithBuiltins(),
      new ScaledBigIntDecimalAdapter(),
    );
    const parsed = parser.parse('SUM(10000000000, 0.1, 0.2)');
    if (!parsed.ok) throw new Error(parsed.error.message);
    expect(evaluator.evaluate(parsed.node, {})).toEqual({ ok: true, value: 10000000000.3 });
  });

  it('rounds values below half a scaled unit to zero', () => {
    const parser = new Parser();
    const evaluator = new Evaluator(
      FunctionRegistry.createWithBuiltins(),
      new ScaledBigIntDecimalAdapter(),
    );
    const evaluate = (expression: string) => {
      const parsed = parser.parse(expression);
      if (!parsed.ok) throw new Error(parsed.error.message);
      return evaluator.evaluate(parsed.node, {});
    };

    expect(evaluate('ROUND(5, -2)')).toEqual({ ok: true, value: 0 });
    expect(evaluate('ROUND(50, -3)')).toEqual({ ok: true, value: 0 });
    const adapter = new ScaledBigIntDecimalAdapter();
    expect(adapter.round(9e-7, 2)).toBe(0);
    expect(adapter.add(5e-8, 0)).toBe(0);
    expect(adapter.add(5e-7, 0)).toBe(0.000001);
  });

  it('accumulates many small decimals onto a large base in BigInt', () => {
    const itemCount = 100;
    const expression = `SUM(100000000000000${', 0.01'.repeat(itemCount)})`;
    const parser = new Parser();
    const evaluator = new Evaluator(
      FunctionRegistry.createWithBuiltins(),
      new ScaledBigIntDecimalAdapter(),
    );
    const parsed = parser.parse(expression);
    if (!parsed.ok) throw new Error(parsed.error.message);
    expect(evaluator.evaluate(parsed.node, {})).toEqual({ ok: true, value: 100000000000001 });
  });

  it('reports the expected operand type for decimal SUM_IF errors', () => {
    const parser = new Parser();
    const evaluator = new Evaluator(
      FunctionRegistry.createWithBuiltins(),
      new ScaledBigIntDecimalAdapter(),
    );
    const evaluate = (expression: string, context: Record<string, ValueNode>) => {
      const parsed = parser.parse(expression);
      if (!parsed.ok) throw new Error(parsed.error.message);
      return evaluator.evaluate(parsed.node, context);
    };

    const badSource = evaluate('SUM_IF(items, $item > 0)', {
      items: { kind: 'value', value: 5 },
    });
    expect(badSource.ok).toBe(false);
    if (!badSource.ok) expect(badSource.error.message).toContain('expected array');

    const badPredicate = evaluate('SUM_IF(items, $item)', {
      items: { kind: 'value', value: [1] },
    });
    expect(badPredicate.ok).toBe(false);
    if (!badPredicate.ok) expect(badPredicate.error.message).toContain('expected boolean');
  });
});

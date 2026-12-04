import { describe, it, expect } from 'vitest';

import { ErrorCode } from '../src/constants';
import { PrecisionMode, type ValueNode } from '../src/core/model';
import { FunctionRegistry } from '../src/core/registry';
import { Evaluator } from '../src/parser/evaluator';
import { Parser } from '../src/parser/parser';
import {
  Ieee754Adapter,
  NumericMode,
  PrecisionPolicy,
  ScaledBigIntDecimalAdapter,
} from '../src/precision';

describe('PrecisionPolicy', () => {
  it('should enforce precision without promotion', () => {
    const policy = new PrecisionPolicy(false);
    expect(policy.getResultPrecision(PrecisionMode.Standard, PrecisionMode.Standard)).toBe(
      PrecisionMode.Standard,
    );
    expect(policy.getResultPrecision(PrecisionMode.Standard, PrecisionMode.Decimal)).toBeNull();
  });

  it('should promote precision when enabled', () => {
    const policy = new PrecisionPolicy(true);
    expect(policy.getResultPrecision(PrecisionMode.Standard, PrecisionMode.Decimal)).toBe(
      PrecisionMode.Decimal,
    );
    expect(policy.getResultPrecision(PrecisionMode.Decimal, PrecisionMode.Standard)).toBe(
      PrecisionMode.Decimal,
    );
    expect(policy.getDefaultPrecision()).toBe(PrecisionMode.Standard);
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

  it('adds decimal magnitudes safely within 1e9 bounds without mantissa drift', () => {
    const adapter = new ScaledBigIntDecimalAdapter();
    expect(adapter.add(100_000_000, 250_000_000.25)).toBe(350_000_000.25);
    expect(adapter.mul(1e8, 0.025)).toBe(2_500_000);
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

  it('accumulates decimal aggregates exactly within 1e9 bounds', () => {
    const parser = new Parser();
    const evaluator = new Evaluator(
      FunctionRegistry.createWithBuiltins(),
      new ScaledBigIntDecimalAdapter(),
    );
    const parsed = parser.parse('SUM(900000000, 0.1, 0.2)');
    if (!parsed.ok) throw new Error(parsed.error.message);
    expect(evaluator.evaluate(parsed.node, {})).toEqual({ ok: true, value: 900000000.3 });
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

  it('accumulates many small decimals onto a large base in BigInt without IEEE-754 drift', () => {
    const itemCount = 100;
    const expression = `SUM(100000000${', 0.01'.repeat(itemCount)})`;
    const parser = new Parser();
    const evaluator = new Evaluator(
      FunctionRegistry.createWithBuiltins(),
      new ScaledBigIntDecimalAdapter(),
    );
    const parsed = parser.parse(expression);
    if (!parsed.ok) throw new Error(parsed.error.message);
    expect(evaluator.evaluate(parsed.node, {})).toEqual({ ok: true, value: 100000001 });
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

  it('enforces the 1e9 decimal magnitude ceiling across inputs, multiplication, division, SUM, and AVG', () => {
    const adapter = new ScaledBigIntDecimalAdapter();
    expect(adapter.add(1e9, 0)).toBe(1e9);
    expect(adapter.add(-1e9, 0)).toBe(-1e9);
    expect(Number.isNaN(adapter.add(1e9 + 1, 0))).toBe(true);
    expect(Number.isNaN(adapter.add(-1e9 - 1, 0))).toBe(true);
    expect(Number.isNaN(adapter.add(1e9, 1))).toBe(true);
    expect(Number.isNaN(adapter.sub(-1e9, 1))).toBe(true);
    expect(Number.isNaN(adapter.mul(1e9, 1e9))).toBe(true);
    expect(Number.isNaN(adapter.div(1e9, 0.000001))).toBe(true);
    expect(Number.isNaN(adapter.sum([6e8, 6e8]))).toBe(true);
    expect(Number.isNaN(adapter.avg([6e8, 6e8]))).toBe(true);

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

    expect(evaluate('1000000000 + 0')).toEqual({ ok: true, value: 1e9 });
    expect(evaluate('-1000000000 + 0')).toEqual({ ok: true, value: -1e9 });

    for (const overflowExpr of [
      '1000000001 + 0',
      '1000000000 + 1',
      '1000000000 * 1000000000',
      '1000000000 / 0.000001',
      'SUM(600000000, 600000000)',
      'AVG(600000000, 600000000)',
    ]) {
      const result = evaluate(overflowExpr);
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe(ErrorCode.EvalNumericOverflow);
      }
    }
  });

  it('rounds positive and negative half-away-from-zero boundaries consistently at 6-decimal scale', () => {
    const adapter = new ScaledBigIntDecimalAdapter();
    expect(adapter.add(0.0000005, 0)).toBe(0.000001);
    expect(adapter.add(-0.0000005, 0)).toBe(-0.000001);
    expect(adapter.add(0.00000049, 0)).toBe(0);
    expect(adapter.add(-0.00000049, 0)).toBe(0);
    expect(adapter.round(1.005, 2)).toBe(1.01);
    expect(adapter.round(-1.005, 2)).toBe(-1.01);
    expect(adapter.round(2.5, 0)).toBe(3);
    expect(adapter.round(-2.5, 0)).toBe(-3);
  });
});

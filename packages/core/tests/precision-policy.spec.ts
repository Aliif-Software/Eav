import { describe, it, expect } from 'vitest';

import { ErrorCode } from '../src/constants';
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
});

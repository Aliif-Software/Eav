import { describe, it, expect } from 'vitest';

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
  });
});

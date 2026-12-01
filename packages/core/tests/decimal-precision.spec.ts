import { describe, expect, it } from 'vitest';

import { EngineLimit, RoundingMode } from '../src/constants';
import { roundFixed, roundSignificant } from '../src/precision';

describe('decimal-precision', () => {
  it('avoids IEEE-754 half-up drift on currency values', () => {
    expect(roundFixed(1.005, 2, RoundingMode.HalfUp)).toBe('1.01');
    expect(roundFixed('35.855', 2, RoundingMode.HalfUp)).toBe('35.86');
    expect(roundFixed('2.5', 0, RoundingMode.HalfEven)).toBe('2');
    expect(roundFixed('3.5', 0, RoundingMode.HalfEven)).toBe('4');
  });

  it('supports shorthand decimals (.5, 5.), signs, floor/ceil, and scientific notation', () => {
    expect(roundFixed('.5', 0, RoundingMode.HalfUp)).toBe('1');
    expect(roundFixed('.5', 2)).toBe('0.50');
    expect(roundFixed('5.', 2)).toBe('5.00');
    expect(roundFixed('-0.001', 2, RoundingMode.Ceil)).toBe('0.00');
    expect(roundFixed('-0.001', 2, RoundingMode.Floor)).toBe('-0.01');
    expect(roundFixed(1e-7, 8)).toBe('0.00000010');
    expect(roundFixed(-0, 2)).toBe('0.00');
  });

  it('computes significant figures accurately including carry overflow', () => {
    expect(roundSignificant('0.004567', 3)).toBe('0.00457');
    expect(roundSignificant('9.996', 3)).toBe('10.0');
    expect(roundSignificant('-9.996', 3)).toBe('-10.0');
    expect(roundSignificant('12345', 3)).toBe('12300');
    expect(roundSignificant(0, 3)).toBe('0.00');
    expect(roundSignificant('.5', 2)).toBe('0.50');
    expect(roundSignificant('5.', 3)).toBe('5.00');
  });

  it('rejects malformed input and out-of-range precision or exponent bounds', () => {
    expect(() => roundFixed('.', 2)).toThrow(RangeError);
    expect(() => roundFixed('', 2)).toThrow(RangeError);
    expect(() => roundFixed(Number.NaN, 2)).toThrow(RangeError);
    expect(() => roundFixed(Number.POSITIVE_INFINITY, 2)).toThrow(RangeError);
    expect(() => roundFixed('1.23', -1)).toThrow(RangeError);
    expect(() => roundFixed('1.23', EngineLimit.MaxDecimalPrecisionDigits + 1)).toThrow(RangeError);
    expect(() => roundSignificant('1.23', 0)).toThrow(RangeError);
    expect(() => roundSignificant('1.23', EngineLimit.MaxDecimalPrecisionDigits + 1)).toThrow(
      RangeError,
    );
    expect(() => roundFixed(`1e${EngineLimit.MaxDecimalExponentMagnitude + 1}`, 2)).toThrow(
      RangeError,
    );
    expect(() =>
      roundFixed(`0.${'0'.repeat(EngineLimit.MaxDecimalPrecisionDigits + 1)}1`, 2),
    ).toThrow(RangeError);
  });
});

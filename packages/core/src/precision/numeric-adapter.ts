import { EngineLimit } from '../constants';
import { formatScaled, roundDecimal, scaleDecimal } from './decimal';

export const NumericMode = {
  Ieee754: 'ieee754',
  FixedDecimal: 'fixed-decimal',
} as const;
export type NumericMode = (typeof NumericMode)[keyof typeof NumericMode];

export interface NumericAdapter {
  readonly mode: NumericMode;
  add(left: number, right: number): number;
  sub(left: number, right: number): number;
  mul(left: number, right: number): number;
  div(left: number, right: number): number;
  round(value: number, scale: number): number;
  sum(values: readonly number[]): number;
  avg(values: readonly number[]): number | null;
}

const SCALED_DECIMAL_PLACES = EngineLimit.ScaledDecimalPlaces;
const SCALE = 10 ** SCALED_DECIMAL_PLACES;
const SCALE_BIGINT = BigInt(SCALE);
const MAX_DECIMAL_MAGNITUDE = EngineLimit.MaxDecimalMagnitude;

export class Ieee754Adapter implements NumericAdapter {
  readonly mode = NumericMode.Ieee754;

  add(left: number, right: number): number {
    return left + right;
  }

  sub(left: number, right: number): number {
    return left - right;
  }

  mul(left: number, right: number): number {
    return left * right;
  }

  div(left: number, right: number): number {
    return left / right;
  }

  round(value: number, scale: number): number {
    return roundDecimal(value, scale);
  }

  sum(values: readonly number[]): number {
    let total = 0;
    for (const value of values) total += value;
    return total;
  }

  avg(values: readonly number[]): number | null {
    if (values.length === 0) return null;
    return this.sum(values) / values.length;
  }
}

export class ScaledBigIntDecimalAdapter implements NumericAdapter {
  readonly mode = NumericMode.FixedDecimal;

  add(left: number, right: number): number {
    const a = this.toScaled(left);
    const b = this.toScaled(right);
    return a === null || b === null ? NaN : this.fromScaled(a + b);
  }

  sub(left: number, right: number): number {
    const a = this.toScaled(left);
    const b = this.toScaled(right);
    return a === null || b === null ? NaN : this.fromScaled(a - b);
  }

  mul(left: number, right: number): number {
    const a = this.toScaled(left);
    const b = this.toScaled(right);
    return a === null || b === null ? NaN : this.fromScaled(this.divideRound(a * b, SCALE_BIGINT));
  }

  div(left: number, right: number): number {
    const a = this.toScaled(left);
    const b = this.toScaled(right);
    if (a === null || b === null || b === 0n) return NaN;
    return this.fromScaled(this.divideRound(a * SCALE_BIGINT, b));
  }

  round(value: number, scale: number): number {
    return roundDecimal(value, scale);
  }

  sum(values: readonly number[]): number {
    const total = this.sumScaled(values);
    return total === null ? NaN : this.fromScaled(total);
  }

  avg(values: readonly number[]): number | null {
    if (values.length === 0) return null;
    const total = this.sumScaled(values);
    if (total === null) return NaN;
    return this.fromScaled(this.divideRound(total, BigInt(values.length)));
  }

  private sumScaled(values: readonly number[]): bigint | null {
    let total = 0n;
    for (const value of values) {
      const scaled = this.toScaled(value);
      if (scaled === null) return null;
      total += scaled;
    }
    return total;
  }

  private divideRound(numerator: bigint, denominator: bigint): bigint {
    const negative = numerator < 0n !== denominator < 0n;
    const left = numerator < 0n ? -numerator : numerator;
    const right = denominator < 0n ? -denominator : denominator;
    const quotient = left / right;
    const remainder = left % right;
    const rounded = remainder * 2n >= right ? quotient + 1n : quotient;
    return negative ? -rounded : rounded;
  }

  private toScaled(value: number): bigint | null {
    if (!Number.isFinite(value) || Math.abs(value) > MAX_DECIMAL_MAGNITUDE) return null;
    return scaleDecimal(value, SCALED_DECIMAL_PLACES);
  }

  private fromScaled(value: bigint): number {
    return formatScaled(value, SCALED_DECIMAL_PLACES);
  }
}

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
}

const SCALED_DECIMAL_PLACES = 6;
const SCALE = 10 ** SCALED_DECIMAL_PLACES;
const SCALE_BIGINT = BigInt(SCALE);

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
    const factor = 10 ** scale;
    return Math.round(value * factor) / factor;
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
    if (!Number.isFinite(value) || !Number.isInteger(scale) || Math.abs(scale) > 100) {
      return NaN;
    }
    const factor = 10 ** scale;
    if (!Number.isFinite(factor) || factor > SCALE || factor < 1) {
      const scaled = Math.sign(value) * Math.round(Math.abs(value) * factor);
      const result = scaled / factor;
      return result === 0 ? 0 : result;
    }
    const scaled = this.toScaled(value);
    if (scaled === null) return NaN;
    const divisor = BigInt(SCALE / factor);
    const result = Number(this.divideRound(scaled, divisor)) / factor;
    return result === 0 ? 0 : result;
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
    const scaled = Math.round(value * SCALE);
    if (!Number.isSafeInteger(scaled)) return null;
    return BigInt(scaled);
  }

  private fromScaled(value: bigint): number {
    return Number(value) / SCALE;
  }
}

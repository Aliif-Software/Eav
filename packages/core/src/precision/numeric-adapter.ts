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
    return this.fromScaled(this.toScaled(left) + this.toScaled(right));
  }

  sub(left: number, right: number): number {
    return this.fromScaled(this.toScaled(left) - this.toScaled(right));
  }

  mul(left: number, right: number): number {
    return this.fromScaled((this.toScaled(left) * this.toScaled(right)) / SCALE_BIGINT);
  }

  div(left: number, right: number): number {
    const denominator = this.toScaled(right);
    if (denominator === 0n) return NaN;
    return this.fromScaled((this.toScaled(left) * SCALE_BIGINT) / denominator);
  }

  round(value: number, scale: number): number {
    const factor = 10 ** scale;
    return this.fromScaled(BigInt(Math.round(value * factor)) * (SCALE_BIGINT / BigInt(factor)));
  }

  private toScaled(value: number): bigint {
    return BigInt(Math.round(value * SCALE));
  }

  private fromScaled(value: bigint): number {
    return Number(value) / SCALE;
  }
}

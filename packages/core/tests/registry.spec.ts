import { describe, it, expect, beforeEach } from 'vitest';

import type { FunctionDefinition } from '../src/core/model';
import { FunctionRegistry } from '../src/core/registry';

describe('FunctionRegistry', () => {
  let registry: FunctionRegistry;

  beforeEach(() => {
    registry = new FunctionRegistry();
  });

  describe('basic operations', () => {
    it('should register and retrieve a function', () => {
      const fn: FunctionDefinition = {
        name: 'TEST',
        arity: 0,
        evaluate: () => ({ ok: true, value: 'test' }),
      };

      registry.register(fn);
      const retrieved = registry.get('TEST');

      expect(retrieved).toBe(fn);
    });

    it('should return undefined for unknown function', () => {
      expect(registry.get('UNKNOWN')).toBeUndefined();
    });

    it('should throw when registering duplicate name', () => {
      const fn1: FunctionDefinition = {
        name: 'DUPLICATE',
        arity: 0,
        evaluate: () => ({ ok: true, value: 1 }),
      };

      const fn2: FunctionDefinition = {
        name: 'DUPLICATE',
        arity: 1,
        evaluate: () => ({ ok: true, value: 2 }),
      };

      registry.register(fn1);
      expect(() => registry.register(fn2)).toThrow('already registered');
    });

    it('should register a raw-value function with variadic arity by default', () => {
      registry.registerFunction(
        'DOUBLE_SUM',
        (args) => args.reduce<number>((sum, value) => sum + Number(value), 0) * 2,
      );

      const fn = registry.get('DOUBLE_SUM')!;

      expect(fn.arity).toBe('variadic');
      expect(fn.evaluate([1, 2, 3])).toEqual({ ok: true, value: 12 });
    });

    it('should register a raw-value function with explicit arity', () => {
      registry.registerFunction('DOUBLE', 1, ([value]) => Number(value) * 2);

      const fn = registry.get('DOUBLE')!;

      expect(fn.arity).toBe(1);
      expect(fn.evaluate([4])).toEqual({ ok: true, value: 8 });
    });

    it('should preserve structured function errors', () => {
      registry.registerFunction('FAIL', 0, () => ({
        ok: false,
        error: {
          code: 'EVAL_INVALID_ARGUMENTS',
          message: 'Custom failure',
        },
      }));

      const fn = registry.get('FAIL')!;

      expect(fn.evaluate([])).toEqual({
        ok: false,
        error: {
          code: 'EVAL_INVALID_ARGUMENTS',
          message: 'Custom failure',
        },
      });
    });
  });

  describe('freeze lifecycle', () => {
    it('should not be frozen initially', () => {
      expect(registry.isFrozen()).toBe(false);
    });

    it('should freeze when freeze() called', () => {
      registry.freeze();
      expect(registry.isFrozen()).toBe(true);
    });

    it('should throw when registering after freeze', () => {
      registry.freeze();

      const fn: FunctionDefinition = {
        name: 'LATE',
        arity: 0,
        evaluate: () => ({ ok: true, value: 'late' }),
      };

      expect(() => registry.register(fn)).toThrow('registry is frozen');
    });
  });

  describe('built-in functions', () => {
    beforeEach(() => {
      registry = FunctionRegistry.createWithBuiltins();
      registry.freeze();
    });

    describe('ABS', () => {
      it('should return absolute value of positive number', () => {
        const abs = registry.get('ABS')!;
        const result = abs.evaluate([5]);

        expect(result).toEqual({ ok: true, value: 5 });
      });

      it('should return absolute value of negative number', () => {
        const abs = registry.get('ABS')!;
        const result = abs.evaluate([-5]);

        expect(result).toEqual({ ok: true, value: 5 });
      });

      it('should return error for non-number', () => {
        const abs = registry.get('ABS')!;
        const result = abs.evaluate(['not a number']);

        expect(result.ok).toBe(false);
        if (!result.ok) {
          expect(result.error.code).toBe('EVAL_TYPE_MISMATCH');
        }
      });
    });

    describe('MIN', () => {
      it('should return minimum of two numbers', () => {
        const min = registry.get('MIN')!;
        const result = min.evaluate([5, 3]);

        expect(result).toEqual({ ok: true, value: 3 });
      });

      it('should handle negative numbers', () => {
        const min = registry.get('MIN')!;
        const result = min.evaluate([-5, -3]);

        expect(result).toEqual({ ok: true, value: -5 });
      });

      it('should accept variadic arguments', () => {
        const min = registry.get('MIN')!;
        expect(min.arity).toBe('variadic');
        expect(min.evaluate([9, 3, 7, 1])).toEqual({ ok: true, value: 1 });
      });

      it('should return error for non-numbers', () => {
        const min = registry.get('MIN')!;
        const result = min.evaluate([1, 'two']);

        expect(result.ok).toBe(false);
        if (!result.ok) {
          expect(result.error.code).toBe('EVAL_TYPE_MISMATCH');
        }
      });
    });

    describe('MAX', () => {
      it('should return maximum of two numbers', () => {
        const max = registry.get('MAX')!;
        const result = max.evaluate([5, 3]);

        expect(result).toEqual({ ok: true, value: 5 });
      });

      it('should handle negative numbers', () => {
        const max = registry.get('MAX')!;
        const result = max.evaluate([-5, -3]);

        expect(result).toEqual({ ok: true, value: -3 });
      });

      it('should accept variadic arguments', () => {
        const max = registry.get('MAX')!;
        expect(max.arity).toBe('variadic');
        expect(max.evaluate([9, 3, 7, 1])).toEqual({ ok: true, value: 9 });
      });
    });

    describe('ROUND', () => {
      it('should round 1.4 down to 1', () => {
        const round = registry.get('ROUND')!;
        const result = round.evaluate([1.4]);

        expect(result).toEqual({ ok: true, value: 1 });
      });

      it('should round 1.5 up to 2', () => {
        const round = registry.get('ROUND')!;
        const result = round.evaluate([1.5]);

        expect(result).toEqual({ ok: true, value: 2 });
      });

      it('should round negative numbers', () => {
        const round = registry.get('ROUND')!;
        const result = round.evaluate([-1.5]);

        // JavaScript Math.round(-1.5) returns -1 (rounds toward nearest integer, halves toward +Infinity)
        expect(result).toEqual({ ok: true, value: -1 });
      });
    });
  });
});

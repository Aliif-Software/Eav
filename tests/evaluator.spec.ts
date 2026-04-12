import { describe, it, expect, beforeEach } from 'vitest';
import { Evaluator } from '../src/parser/evaluator';
import { Parser } from '../src/parser/parser';
import { FunctionRegistry } from '../src/core/registry';
import { ValueNode } from '../src/core/model';

describe('Evaluator', () => {
  let registry: FunctionRegistry;
  let evaluator: Evaluator;
  let parser: Parser;

  beforeEach(() => {
    registry = FunctionRegistry.createWithBuiltins();
    registry.freeze();
    evaluator = new Evaluator(registry);
    parser = new Parser();
  });

  const createContext = (values: Record<string, unknown>): Record<string, ValueNode> => {
    const context: Record<string, ValueNode> = {};
    for (const [key, value] of Object.entries(values)) {
      context[key] = { kind: 'value', value: value as any };
    }
    return context;
  };

  describe('literals', () => {
    it('should evaluate number literal', () => {
      const parseResult = parser.parse('42');
      expect(parseResult.ok).toBe(true);
      
      if (parseResult.ok) {
        const evalResult = evaluator.evaluate(parseResult.node, {});
        expect(evalResult).toEqual({ ok: true, value: 42 });
      }
    });

    it('should evaluate string literal', () => {
      const parseResult = parser.parse('"hello"');
      expect(parseResult.ok).toBe(true);
      
      if (parseResult.ok) {
        const evalResult = evaluator.evaluate(parseResult.node, {});
        expect(evalResult).toEqual({ ok: true, value: 'hello' });
      }
    });
  });

  describe('identifiers', () => {
    it('should evaluate defined identifier', () => {
      const parseResult = parser.parse('Price');
      const context = createContext({ Price: 100 });
      
      if (parseResult.ok) {
        const evalResult = evaluator.evaluate(parseResult.node, context);
        expect(evalResult).toEqual({ ok: true, value: 100 });
      }
    });

    it('should return error for undefined identifier', () => {
      const parseResult = parser.parse('UndefinedVar');
      
      if (parseResult.ok) {
        const evalResult = evaluator.evaluate(parseResult.node, {});
        expect(evalResult.ok).toBe(false);
        if (!evalResult.ok) {
          expect(evalResult.error.code).toBe('EVAL_UNDEFINED_RUNTIME_VALUE');
        }
      }
    });

    it('should propagate error from context', () => {
      const parseResult = parser.parse('ErrorField');
      const context: Record<string, ValueNode> = {
        ErrorField: {
          kind: 'error',
          error: {
            code: 'EVAL_DIVISION_BY_ZERO',
            message: 'Previous error'
          }
        }
      };
      
      if (parseResult.ok) {
        const evalResult = evaluator.evaluate(parseResult.node, context);
        expect(evalResult.ok).toBe(false);
        if (!evalResult.ok) {
          expect(evalResult.error.code).toBe('EVAL_DIVISION_BY_ZERO');
        }
      }
    });
  });

  describe('arithmetic operations', () => {
    it('should add two numbers', () => {
      const parseResult = parser.parse('10 + 20');
      
      if (parseResult.ok) {
        const evalResult = evaluator.evaluate(parseResult.node, {});
        expect(evalResult).toEqual({ ok: true, value: 30 });
      }
    });

    it('should subtract two numbers', () => {
      const parseResult = parser.parse('20 - 10');
      
      if (parseResult.ok) {
        const evalResult = evaluator.evaluate(parseResult.node, {});
        expect(evalResult).toEqual({ ok: true, value: 10 });
      }
    });

    it('should multiply two numbers', () => {
      const parseResult = parser.parse('6 * 7');
      
      if (parseResult.ok) {
        const evalResult = evaluator.evaluate(parseResult.node, {});
        expect(evalResult).toEqual({ ok: true, value: 42 });
      }
    });

    it('should divide two numbers', () => {
      const parseResult = parser.parse('20 / 4');
      
      if (parseResult.ok) {
        const evalResult = evaluator.evaluate(parseResult.node, {});
        expect(evalResult).toEqual({ ok: true, value: 5 });
      }
    });

    it('should return error for division by zero', () => {
      const parseResult = parser.parse('10 / 0');
      
      if (parseResult.ok) {
        const evalResult = evaluator.evaluate(parseResult.node, {});
        expect(evalResult.ok).toBe(false);
        if (!evalResult.ok) {
          expect(evalResult.error.code).toBe('EVAL_DIVISION_BY_ZERO');
        }
      }
    });

    it('should return error for type mismatch in arithmetic', () => {
      const parseResult = parser.parse('10 + "string"');
      
      if (parseResult.ok) {
        const evalResult = evaluator.evaluate(parseResult.node, {});
        expect(evalResult.ok).toBe(false);
        if (!evalResult.ok) {
          expect(evalResult.error.code).toBe('EVAL_TYPE_MISMATCH');
        }
      }
    });

    it('should handle operator precedence', () => {
      const parseResult = parser.parse('1 + 2 * 3');
      
      if (parseResult.ok) {
        const evalResult = evaluator.evaluate(parseResult.node, {});
        expect(evalResult).toEqual({ ok: true, value: 7 }); // 1 + (2 * 3), not (1 + 2) * 3
      }
    });
  });

  describe('comparison operations', () => {
    it('should evaluate greater than', () => {
      const parseResult = parser.parse('5 > 3');
      
      if (parseResult.ok) {
        const evalResult = evaluator.evaluate(parseResult.node, {});
        expect(evalResult).toEqual({ ok: true, value: true });
      }
    });

    it('should evaluate less than', () => {
      const parseResult = parser.parse('3 < 5');
      
      if (parseResult.ok) {
        const evalResult = evaluator.evaluate(parseResult.node, {});
        expect(evalResult).toEqual({ ok: true, value: true });
      }
    });

    it('should evaluate equality', () => {
      const parseResult = parser.parse('5 == 5');
      
      if (parseResult.ok) {
        const evalResult = evaluator.evaluate(parseResult.node, {});
        expect(evalResult).toEqual({ ok: true, value: true });
      }
    });

    it('should evaluate inequality', () => {
      const parseResult = parser.parse('5 != 3');
      
      if (parseResult.ok) {
        const evalResult = evaluator.evaluate(parseResult.node, {});
        expect(evalResult).toEqual({ ok: true, value: true });
      }
    });

    it('should return type error for mismatched equality', () => {
      const parseResult = parser.parse('5 == "5"');
      
      if (parseResult.ok) {
        const evalResult = evaluator.evaluate(parseResult.node, {});
        expect(evalResult.ok).toBe(false);
        if (!evalResult.ok) {
          expect(evalResult.error.code).toBe('EVAL_TYPE_MISMATCH');
        }
      }
    });
  });

  describe('function calls', () => {
    it('should call ABS with positive number', () => {
      const parseResult = parser.parse('ABS(5)');
      
      if (parseResult.ok) {
        const evalResult = evaluator.evaluate(parseResult.node, {});
        expect(evalResult).toEqual({ ok: true, value: 5 });
      }
    });

    it('should call ABS with negative number', () => {
      const parseResult = parser.parse('ABS(-5)');
      
      if (parseResult.ok) {
        const evalResult = evaluator.evaluate(parseResult.node, {});
        expect(evalResult).toEqual({ ok: true, value: 5 });
      }
    });

    it('should call MIN', () => {
      const parseResult = parser.parse('MIN(10, 20)');
      
      if (parseResult.ok) {
        const evalResult = evaluator.evaluate(parseResult.node, {});
        expect(evalResult).toEqual({ ok: true, value: 10 });
      }
    });

    it('should call MAX', () => {
      const parseResult = parser.parse('MAX(10, 20)');
      
      if (parseResult.ok) {
        const evalResult = evaluator.evaluate(parseResult.node, {});
        expect(evalResult).toEqual({ ok: true, value: 20 });
      }
    });

    it('should call ROUND', () => {
      const parseResult = parser.parse('ROUND(3.7)');
      
      if (parseResult.ok) {
        const evalResult = evaluator.evaluate(parseResult.node, {});
        expect(evalResult).toEqual({ ok: true, value: 4 });
      }
    });

    it('should return error for unknown function', () => {
      const parseResult = parser.parse('UNKNOWN(1)');
      
      if (parseResult.ok) {
        const evalResult = evaluator.evaluate(parseResult.node, {});
        expect(evalResult.ok).toBe(false);
        if (!evalResult.ok) {
          expect(evalResult.error.code).toBe('EVAL_UNKNOWN_FUNCTION');
        }
      }
    });

    it('should return error for wrong arity', () => {
      const parseResult = parser.parse('ABS(1, 2)');
      
      if (parseResult.ok) {
        const evalResult = evaluator.evaluate(parseResult.node, {});
        expect(evalResult.ok).toBe(false);
        if (!evalResult.ok) {
          expect(evalResult.error.code).toBe('EVAL_INVALID_ARGUMENTS');
        }
      }
    });
  });

  describe('complex expressions', () => {
    it('should evaluate Price * Tax', () => {
      const parseResult = parser.parse('Price * Tax');
      const context = createContext({ Price: 100, Tax: 0.1 });
      
      if (parseResult.ok) {
        const evalResult = evaluator.evaluate(parseResult.node, context);
        expect(evalResult).toEqual({ ok: true, value: 10 });
      }
    });

    it('should evaluate (A + B) * C', () => {
      const parseResult = parser.parse('(A + B) * C');
      const context = createContext({ A: 10, B: 20, C: 2 });
      
      if (parseResult.ok) {
        const evalResult = evaluator.evaluate(parseResult.node, context);
        expect(evalResult).toEqual({ ok: true, value: 60 });
      }
    });

    it('should evaluate ABS(Price - Discount)', () => {
      const parseResult = parser.parse('ABS(Price - Discount)');
      const context = createContext({ Price: 100, Discount: 120 });
      
      if (parseResult.ok) {
        const evalResult = evaluator.evaluate(parseResult.node, context);
        expect(evalResult).toEqual({ ok: true, value: 20 });
      }
    });
  });

  describe('undefined handling', () => {
    it('should return EVAL_UNDEFINED_RUNTIME_VALUE when operand is undefined', () => {
      const parseResult = parser.parse('A + 5');
      // A is not in context
      
      if (parseResult.ok) {
        const evalResult = evaluator.evaluate(parseResult.node, {});
        expect(evalResult.ok).toBe(false);
        if (!evalResult.ok) {
          expect(evalResult.error.code).toBe('EVAL_UNDEFINED_RUNTIME_VALUE');
        }
      }
    });

    it('should propagate undefined through function calls', () => {
      const parseResult = parser.parse('ABS(A)');
      
      if (parseResult.ok) {
        const evalResult = evaluator.evaluate(parseResult.node, {});
        expect(evalResult.ok).toBe(false);
        if (!evalResult.ok) {
          expect(evalResult.error.code).toBe('EVAL_UNDEFINED_RUNTIME_VALUE');
        }
      }
    });
  });
});

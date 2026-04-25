import { describe, it, expect, beforeEach, afterEach } from 'vitest';

import {
  EavEngine,
  Parser,
  Evaluator,
  DependencyGraph,
  extractDependencies,
  PrecisionPolicy,
  EavSchema,
} from '../src';

describe('E2E Integration', () => {
  let engine: EavEngine;
  let parser: Parser;

  beforeEach(() => {
    engine = new EavEngine();
    parser = new Parser();
  });

  afterEach(() => {
    engine.destroy();
  });

  describe('MVP Vertical Slice', () => {
    it('should compile schema and dispatch value change', () => {
      // Schema from final-draft.md Section 17
      const schema: EavSchema = {
        Price: { value: 100 },
        Tax: { value: 0.1 },
        Total: { rule: 'Price * Tax' },
      };

      engine.compile(schema);

      // Verify initial state
      expect(engine.getBlackboard().get('Price')).toEqual({ kind: 'value', value: 100 });
      expect(engine.getBlackboard().get('Tax')).toEqual({ kind: 'value', value: 0.1 });

      // Dispatch price change
      const changeSet = engine.dispatch({
        path: 'Price',
        type: 'SET_VALUE',
        payload: 200,
        origin: 'USER',
      });

      // Verify ChangeSet
      expect(changeSet.changes['Price']).toBe(200);
      expect(changeSet.transactionId).toBeDefined();
      expect(changeSet.timestamp).toBeDefined();
      expect(changeSet.errors).toEqual({});
    });

    it('should notify subscribers of changes', () => {
      const schema: EavSchema = {
        Price: { value: 100 },
      };

      engine.compile(schema);

      const changesets: any[] = [];
      const unsubscribe = engine.subscribe((cs) => changesets.push(cs));

      engine.dispatch({
        path: 'Price',
        type: 'SET_VALUE',
        payload: 200,
        origin: 'USER',
      });

      expect(changesets).toHaveLength(1);
      expect(changesets[0].changes['Price']).toBe(200);

      unsubscribe();
    });
  });

  describe('Parser + Evaluator Integration', () => {
    it('should parse and evaluate simple expression', () => {
      const schema: EavSchema = {
        A: { value: 10 },
        B: { value: 20 },
        Sum: { rule: 'A + B' },
      };

      engine.compile(schema);

      // Parse the rule
      const parseResult = parser.parse('A + B');
      expect(parseResult.ok).toBe(true);

      if (parseResult.ok) {
        // Create evaluator with engine's registry
        const evaluator = new Evaluator(engine.getFunctionRegistry());

        // Evaluate against engine's blackboard
        const context = engine.getBlackboard().snapshot();
        const evalResult = evaluator.evaluate(parseResult.node, context);

        expect(evalResult).toEqual({ ok: true, value: 30 });
      }
    });

    it('should parse and evaluate function call', () => {
      const parseResult = parser.parse('ABS(-42)');
      expect(parseResult.ok).toBe(true);

      if (parseResult.ok) {
        const evaluator = new Evaluator(engine.getFunctionRegistry());
        const evalResult = evaluator.evaluate(parseResult.node, {});

        expect(evalResult).toEqual({ ok: true, value: 42 });
      }
    });
  });

  describe('Dependency Graph Integration', () => {
    it('should extract dependencies from parsed AST', () => {
      const parseResult = parser.parse('Price * Tax + Discount');
      expect(parseResult.ok).toBe(true);

      if (parseResult.ok) {
        const deps = extractDependencies(parseResult.node);
        expect(deps).toContain('Price');
        expect(deps).toContain('Tax');
        expect(deps).toContain('Discount');
      }
    });

    it('should build dependency graph and create execution plan', () => {
      const graph = new DependencyGraph();

      // Total depends on Price and Tax
      graph.register('Total', ['Price', 'Tax']);
      // GrandTotal depends on Total
      graph.register('GrandTotal', ['Total']);

      // Get execution plan when Price changes
      const plan = graph.getExecutionPlan(['Price']);

      // Both Total and GrandTotal should be in plan
      expect(plan).toContain('Total');
      expect(plan).toContain('GrandTotal');

      // Total should come before GrandTotal
      expect(plan.indexOf('Total')).toBeLessThan(plan.indexOf('GrandTotal'));
    });

    it('should detect cycles in dependency graph', () => {
      const graph = new DependencyGraph();

      // Create cycle: A -> B -> A
      graph.register('B', ['A']);
      graph.register('A', ['B']);

      const cycles = graph.detectCycles();

      expect(cycles).toHaveLength(1);
      expect(cycles[0]).toContain('A');
      expect(cycles[0]).toContain('B');
    });
  });

  describe('Precision Policy Integration', () => {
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

    it('should wire precision into engine evaluation', () => {
      const schema: EavSchema = {
        Price: { value: 10.5, precision: 'DECIMAL' },
        Tax: { value: 0.08, precision: 'DECIMAL' },
        Total: { rule: 'Price * (1 + Tax)', precision: 'DECIMAL' },
      };

      engine.compile(schema);
      const state = engine.getBlackboard().snapshot();
      expect(state['Total']?.kind).toBe('value');
    });
  });

  describe('Batch Operations', () => {
    it('should execute batch of commands atomically', () => {
      const schema: EavSchema = {
        A: { value: 1 },
        B: { value: 2 },
        C: { value: 3 },
      };

      engine.compile(schema);

      const changeSet = engine.batch((dispatch) => {
        dispatch({ path: 'A', type: 'SET_VALUE', payload: 10, origin: 'USER' });
        dispatch({ path: 'B', type: 'SET_VALUE', payload: 20, origin: 'USER' });
        dispatch({ path: 'C', type: 'SET_VALUE', payload: 30, origin: 'USER' });
      });

      expect(Object.keys(changeSet.changes)).toHaveLength(3);
      expect(changeSet.changes['A']).toBe(10);
      expect(changeSet.changes['B']).toBe(20);
      expect(changeSet.changes['C']).toBe(30);
    });

    it('should rollback batch on error', () => {
      const schema: EavSchema = {
        A: { value: 1 },
      };

      engine.compile(schema);

      expect(() => {
        engine.batch((dispatch) => {
          dispatch({ path: 'A', type: 'SET_VALUE', payload: 999, origin: 'USER' });
          throw new Error('Intentional error');
        });
      }).toThrow('Intentional error');

      // A should remain unchanged
      expect(engine.getBlackboard().get('A')).toEqual({ kind: 'value', value: 1 });
    });
  });

  describe('Complex Expression', () => {
    it('should handle chained operations', () => {
      const schema: EavSchema = {
        Price: { value: 100 },
        Quantity: { value: 5 },
        Discount: { value: 10 },
        Total: { rule: 'Price * Quantity - Discount' },
      };

      engine.compile(schema);

      const parseResult = parser.parse('Price * Quantity - Discount');
      expect(parseResult.ok).toBe(true);

      if (parseResult.ok) {
        const evaluator = new Evaluator(engine.getFunctionRegistry());
        const context = engine.getBlackboard().snapshot();
        const evalResult = evaluator.evaluate(parseResult.node, context);

        // 100 * 5 - 10 = 490
        expect(evalResult).toEqual({ ok: true, value: 490 });
      }
    });

    it('should handle function composition', () => {
      const parseResult = parser.parse('MAX(ABS(-5), ABS(-10))');
      expect(parseResult.ok).toBe(true);

      if (parseResult.ok) {
        const evaluator = new Evaluator(engine.getFunctionRegistry());
        const evalResult = evaluator.evaluate(parseResult.node, {});

        // MAX(5, 10) = 10
        expect(evalResult).toEqual({ ok: true, value: 10 });
      }
    });
  });

  describe('Engine Isolation', () => {
    it('should maintain independent state between engines', () => {
      const engine1 = new EavEngine();
      const engine2 = new EavEngine();

      engine1.compile({ A: { value: 1 } });
      engine2.compile({ B: { value: 2 } });

      expect(engine1.getBlackboard().get('A')).toEqual({ kind: 'value', value: 1 });
      expect(engine1.getBlackboard().get('B')).toBeUndefined();

      expect(engine2.getBlackboard().get('B')).toEqual({ kind: 'value', value: 2 });
      expect(engine2.getBlackboard().get('A')).toBeUndefined();

      engine1.destroy();
      engine2.destroy();
    });
  });
});

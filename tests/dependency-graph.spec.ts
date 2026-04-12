import { describe, it, expect, beforeEach } from 'vitest';
import { DependencyGraph, extractDependencies } from '../src/graph/dependency-graph';
import { Parser } from '../src/parser/parser';

describe('DependencyGraph', () => {
  let graph: DependencyGraph;

  beforeEach(() => {
    graph = new DependencyGraph();
  });

  describe('basic operations', () => {
    it('should register dependencies', () => {
      graph.register('Total', ['Price', 'Tax']);
      
      expect(graph.hasPath('Total')).toBe(true);
      expect(graph.getDependencies('Total')).toContain('Price');
      expect(graph.getDependencies('Total')).toContain('Tax');
    });

    it('should return empty array for unknown path', () => {
      expect(graph.getDependencies('Unknown')).toEqual([]);
    });

    it('should check if path exists', () => {
      graph.register('A', ['B']);
      
      expect(graph.hasPath('A')).toBe(true);
      expect(graph.hasPath('B')).toBe(false); // B is a dependency, not a target
    });

    it('should replace dependencies when re-registering same target', () => {
      graph.register('X', ['A']);
      expect(graph.getDependencies('X')).toEqual(['A']);

      graph.register('X', ['B']);
      const deps = graph.getDependencies('X');
      expect(deps).toEqual(['B']);
      expect(deps).not.toContain('A');
    });
  });

  describe('execution plan', () => {
    it('should create plan for single change', () => {
      graph.register('Total', ['Price', 'Tax']);
      
      const plan = graph.getExecutionPlan(['Price']);
      
      expect(plan).toContain('Total');
    });

    it('should order dependencies before dependents', () => {
      // A -> B -> C (C depends on B, B depends on A)
      graph.register('B', ['A']);
      graph.register('C', ['B']);
      
      const plan = graph.getExecutionPlan(['A']);
      
      // A must come before B, B before C
      const indexA = plan.indexOf('A');
      const indexB = plan.indexOf('B');
      const indexC = plan.indexOf('C');
      
      expect(indexA).toBeLessThan(indexB);
      expect(indexB).toBeLessThan(indexC);
    });

    it('should handle multiple dependents', () => {
      // Both B and C depend on A
      graph.register('B', ['A']);
      graph.register('C', ['A']);
      
      const plan = graph.getExecutionPlan(['A']);
      
      expect(plan).toContain('B');
      expect(plan).toContain('C');
      expect(plan.indexOf('A')).toBeLessThan(plan.indexOf('B'));
      expect(plan.indexOf('A')).toBeLessThan(plan.indexOf('C'));
    });

    it('should return only affected nodes', () => {
      graph.register('A', ['X']);
      graph.register('B', ['Y']);
      
      const plan = graph.getExecutionPlan(['X']);
      
      expect(plan).toContain('A');
      expect(plan).not.toContain('B');
    });
  });

  describe('cycle detection', () => {
    it('should detect simple cycle', () => {
      // A -> B -> A
      graph.register('B', ['A']);
      graph.register('A', ['B']); // Creates cycle
      
      const cycles = graph.detectCycles();
      
      expect(cycles).toHaveLength(1);
      expect(cycles[0]).toContain('A');
      expect(cycles[0]).toContain('B');
    });

    it('should detect cycle of three nodes', () => {
      // A -> B -> C -> A
      graph.register('B', ['A']);
      graph.register('C', ['B']);
      graph.register('A', ['C']);
      
      const cycles = graph.detectCycles();
      
      expect(cycles).toHaveLength(1);
      expect(cycles[0]).toHaveLength(3);
    });

    it('should return empty array when no cycles', () => {
      graph.register('B', ['A']);
      graph.register('C', ['B']);
      
      const cycles = graph.detectCycles();
      
      expect(cycles).toHaveLength(0);
    });

    it('should detect self-reference', () => {
      graph.register('A', ['A']);
      
      const cycles = graph.detectCycles();
      
      expect(cycles).toHaveLength(1);
      expect(cycles[0]).toEqual(['A']);
    });
  });

  describe('dynamic edges', () => {
    it('should track wildcard paths', () => {
      graph.register('Total', ['Items[*].Price']);
      
      expect(graph.hasPath('Total')).toBe(true);
    });

    it('should expand wildcards', () => {
      graph.register('Total', ['Items[*].Price']);
      
      graph.expandWildcard('Items[*].Price', [
        'Items[0].Price',
        'Items[1].Price',
        'Items[2].Price'
      ]);
      
      const plan = graph.getExecutionPlan(['Items[0].Price']);
      expect(plan).toContain('Total');
    });

    it('should reset dynamic edges', () => {
      graph.register('Total', ['Items[*].Price']);
      graph.expandWildcard('Items[*].Price', ['Items[0].Price']);
      
      // Verify it works before reset
      let plan = graph.getExecutionPlan(['Items[0].Price']);
      expect(plan).toContain('Total');
      
      graph.resetDynamic();
      
      // After reset, dynamic edges should be cleared
      // Total should NOT be in plan because wildcard expansion was reset
      plan = graph.getExecutionPlan(['Items[0].Price']);
      expect(plan).not.toContain('Total');
      
      // But if we re-expand the wildcard, it should work again
      graph.expandWildcard('Items[*].Price', ['Items[0].Price']);
      plan = graph.getExecutionPlan(['Items[0].Price']);
      expect(plan).toContain('Total');
    });
  });

  describe('reset', () => {
    it('should clear dynamic edges on reset', () => {
      graph.register('A', ['B']);
      graph.expandWildcard('B', ['B1', 'B2']);
      
      graph.resetDynamic();
      
      // Static edges remain
      expect(graph.hasPath('A')).toBe(true);
    });
  });
});

describe('extractDependencies', () => {
  const parser = new Parser();

  it('should extract simple identifier', () => {
    const result = parser.parse('Price');
    expect(result.ok).toBe(true);
    
    if (result.ok) {
      const deps = extractDependencies(result.node);
      expect(deps).toContain('Price');
    }
  });

  it('should extract multiple identifiers', () => {
    const result = parser.parse('Price * Tax');
    expect(result.ok).toBe(true);
    
    if (result.ok) {
      const deps = extractDependencies(result.node);
      expect(deps).toContain('Price');
      expect(deps).toContain('Tax');
    }
  });

  it('should extract member expression', () => {
    const result = parser.parse('Address.City');
    expect(result.ok).toBe(true);
    
    if (result.ok) {
      const deps = extractDependencies(result.node);
      expect(deps).toContain('Address.City');
    }
  });

  it('should extract index expression', () => {
    const result = parser.parse('Items[0]');
    expect(result.ok).toBe(true);
    
    if (result.ok) {
      const deps = extractDependencies(result.node);
      expect(deps).toContain('Items[0]');
    }
  });

  it('should extract wildcard expression', () => {
    const result = parser.parse('Items[*].Price');
    expect(result.ok).toBe(true);
    
    if (result.ok) {
      const deps = extractDependencies(result.node);
      expect(deps).toContain('Items[*].Price');
    }
  });

  it('should extract dependencies from function args', () => {
    const result = parser.parse('ABS(Price)');
    expect(result.ok).toBe(true);
    
    if (result.ok) {
      const deps = extractDependencies(result.node);
      expect(deps).toContain('Price');
    }
  });

  it('should not include duplicates', () => {
    const result = parser.parse('Price + Price');
    expect(result.ok).toBe(true);
    
    if (result.ok) {
      const deps = extractDependencies(result.node);
      expect(deps.filter(d => d === 'Price')).toHaveLength(1);
    }
  });

  it('should handle complex expression', () => {
    const result = parser.parse('(Price * Quantity) + Tax');
    expect(result.ok).toBe(true);
    
    if (result.ok) {
      const deps = extractDependencies(result.node);
      expect(deps).toContain('Price');
      expect(deps).toContain('Quantity');
      expect(deps).toContain('Tax');
    }
  });
});

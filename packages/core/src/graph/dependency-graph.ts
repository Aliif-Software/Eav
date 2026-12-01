import { ErrorCode } from '../constants';
import { EavProtocolError } from '../core/errors';
import { ASTNode } from '../parser/ast';

export interface IDependencyGraph {
  register(target: string, dependencies: string[]): void;
  unregister(target: string): void;
  getExecutionPlan(changedPaths: string[]): string[];
  resetDynamic(): void;
  hasPath(path: string): boolean;
  getDependencies(path: string): string[];
}

export class DependencyGraph implements IDependencyGraph {
  // Static dependencies (known at compile time)
  private staticEdges = new Map<string, Set<string>>();

  // Dynamic dependencies (runtime-expanded wildcards)
  private dynamicEdges = new Map<string, Map<string, Set<string>>>();

  // Track which paths have wildcards
  private wildcardPaths = new Set<string>();

  register(target: string, dependencies: string[]): void {
    // Replace previous static dependencies for target
    this.staticEdges.delete(target);
    this.dynamicEdges.delete(target);

    // Track wildcard usage for target
    const hasWildcard = dependencies.some((dep) => dep.includes('[*]'));
    if (hasWildcard) {
      this.wildcardPaths.add(target);
    } else {
      this.wildcardPaths.delete(target);
    }

    this.staticEdges.set(target, new Set(dependencies));
  }

  unregister(target: string): void {
    this.staticEdges.delete(target);
    this.dynamicEdges.delete(target);
    this.wildcardPaths.delete(target);
  }

  getExecutionPlan(changedPaths: string[]): string[] {
    // Combine all edges
    const allEdges = new Map<string, Set<string>>();

    // Add static edges
    for (const [target, deps] of this.staticEdges) {
      allEdges.set(target, new Set(deps));
    }

    // Add dynamic edges
    for (const [target, buckets] of this.dynamicEdges) {
      if (!allEdges.has(target)) {
        allEdges.set(target, new Set());
      }
      for (const dep of this.flattenDynamic(buckets)) {
        allEdges.get(target)!.add(dep);
      }
    }

    const reverseEdges = this.buildReverseEdges(allEdges);

    // Find all affected nodes
    const affected = new Set<string>(changedPaths);
    const toProcess = [...changedPaths];

    while (toProcess.length > 0) {
      const current = toProcess.pop();
      if (current === undefined) break;

      for (const target of reverseEdges.get(current) ?? []) {
        if (!affected.has(target)) {
          affected.add(target);
          toProcess.push(target);
        }
      }
    }

    // Topologically sort affected nodes
    return this.topologicalSort(Array.from(affected), allEdges, reverseEdges);
  }

  resetDynamic(): void {
    this.dynamicEdges.clear();
  }

  clearDynamicEdgesForPrefix(prefix: string): void {
    for (const [target, buckets] of this.dynamicEdges) {
      for (const wildcardPath of [...buckets.keys()]) {
        if (wildcardPath.startsWith(prefix)) {
          buckets.delete(wildcardPath);
        }
      }
      if (buckets.size === 0) {
        this.dynamicEdges.delete(target);
      }
    }
  }

  private flattenDynamic(buckets: Map<string, Set<string>>): Set<string> {
    const all = new Set<string>();
    for (const concretePaths of buckets.values()) {
      for (const path of concretePaths) {
        all.add(path);
      }
    }
    return all;
  }

  clone(): DependencyGraph {
    const copy = new DependencyGraph();

    for (const [target, deps] of this.staticEdges) {
      copy.staticEdges.set(target, new Set(deps));
    }

    for (const [target, buckets] of this.dynamicEdges) {
      const copied = new Map<string, Set<string>>();
      for (const [wildcardPath, concretePaths] of buckets) {
        copied.set(wildcardPath, new Set(concretePaths));
      }
      copy.dynamicEdges.set(target, copied);
    }

    for (const wildcardPath of this.wildcardPaths) {
      copy.wildcardPaths.add(wildcardPath);
    }

    return copy;
  }

  hasPath(path: string): boolean {
    return this.staticEdges.has(path) || this.dynamicEdges.has(path);
  }

  getDependencies(path: string): string[] {
    const staticDeps = this.staticEdges.get(path);
    const dynamicBuckets = this.dynamicEdges.get(path);

    const all = new Set<string>();
    if (staticDeps) {
      for (const dep of staticDeps) all.add(dep);
    }
    if (dynamicBuckets) {
      for (const dep of this.flattenDynamic(dynamicBuckets)) all.add(dep);
    }

    return Array.from(all);
  }

  // Dynamic expansion for wildcards
  replaceWildcardEdges(wildcardPath: string, concretePaths: string[]): void {
    // wildcardPath is like "Items[*].Price"
    // concretePaths are like ["Items[0].Price", "Items[1].Price"]
    for (const [target, deps] of this.staticEdges) {
      if (!deps.has(wildcardPath)) continue;
      let buckets = this.dynamicEdges.get(target);
      if (!buckets) {
        buckets = new Map<string, Set<string>>();
        this.dynamicEdges.set(target, buckets);
      }
      buckets.set(wildcardPath, new Set(concretePaths));
    }
  }

  // Tarjan SCC algorithm for cycle detection
  detectCycles(): string[][] {
    const cycles: string[][] = [];
    const index = new Map<string, number>();
    const lowlink = new Map<string, number>();
    const onStack = new Set<string>();
    const stack: string[] = [];
    let currentIndex = 0;

    const allNodes = new Set<string>();
    for (const [target, deps] of this.staticEdges) {
      allNodes.add(target);
      for (const dep of deps) allNodes.add(dep);
    }

    const strongconnect = (node: string): void => {
      index.set(node, currentIndex);
      lowlink.set(node, currentIndex);
      currentIndex++;
      stack.push(node);
      onStack.add(node);

      const deps = this.staticEdges.get(node);
      if (deps) {
        for (const dep of deps) {
          if (!index.has(dep)) {
            strongconnect(dep);
            lowlink.set(node, Math.min(lowlink.get(node)!, lowlink.get(dep)!));
          } else if (onStack.has(dep)) {
            lowlink.set(node, Math.min(lowlink.get(node)!, index.get(dep)!));
          }
        }
      }

      if (lowlink.get(node) === index.get(node)) {
        const scc: string[] = [];
        let w: string;
        do {
          w = stack.pop()!;
          onStack.delete(w);
          scc.push(w);
        } while (w !== node);

        // Detect cycles: SCC with > 1 node, or self-reference
        if (scc.length > 1) {
          cycles.push(scc);
        } else if (scc.length === 1) {
          // Check for self-reference (A -> A)
          const singleNode = scc[0]!;
          const deps = this.staticEdges.get(singleNode);
          if (deps?.has(singleNode)) {
            cycles.push(scc);
          }
        }
      }
    };

    for (const node of allNodes) {
      if (!index.has(node)) {
        strongconnect(node);
      }
    }

    return cycles;
  }

  private buildReverseEdges(edges: Map<string, Set<string>>): Map<string, string[]> {
    const reverse = new Map<string, string[]>();
    for (const [target, deps] of edges) {
      for (const dep of deps) {
        const targets = reverse.get(dep);
        if (targets) {
          targets.push(target);
        } else {
          reverse.set(dep, [target]);
        }
      }
    }
    return reverse;
  }

  private topologicalSort(
    nodes: string[],
    edges: Map<string, Set<string>>,
    reverseEdges: Map<string, string[]> = this.buildReverseEdges(edges),
  ): string[] {
    const nodeSet = new Set(nodes);
    const inDegree = new Map<string, number>();

    for (const node of nodes) {
      inDegree.set(node, 0);
    }

    for (const node of nodes) {
      for (const dep of edges.get(node) ?? []) {
        if (nodeSet.has(dep)) {
          inDegree.set(node, (inDegree.get(node) ?? 0) + 1);
        }
      }
    }

    const queue = nodes.filter((node) => inDegree.get(node) === 0);
    const result: string[] = [];

    while (queue.length > 0) {
      const current = queue.shift();
      if (current === undefined) break;
      result.push(current);

      for (const target of reverseEdges.get(current) ?? []) {
        if (!nodeSet.has(target)) continue;
        const newDegree = (inDegree.get(target) ?? 0) - 1;
        inDegree.set(target, newDegree);
        if (newDegree === 0) {
          queue.push(target);
        }
      }
    }

    if (result.length !== nodes.length) {
      throw new EavProtocolError(
        ErrorCode.CompileCycleDetected,
        'Cycle detected in dependency graph',
      );
    }

    return result;
  }
}

// Extract dependencies from AST
export function extractDependencies(ast: ASTNode): string[] {
  const deps = new Set<string>();

  const extract = (node: ASTNode, _currentPath: string = ''): void => {
    switch (node.type) {
      case 'Identifier':
        deps.add(node.name);
        break;

      case 'MemberExpression':
        // Build path: Address.City
        const parentPath = getPathFromNode(node.object);
        deps.add(`${parentPath}.${node.property}`);
        break;

      case 'IndexExpression':
        // Build path: Items[0]
        const objPath = getPathFromNode(node.object);
        deps.add(`${objPath}[${node.index}]`);
        break;

      case 'WildcardExpression':
        // Build path: Items[*]
        const wildcardObjPath = getPathFromNode(node.object);
        deps.add(`${wildcardObjPath}[*]`);
        break;

      case 'BinaryExpression':
        extract(node.left);
        extract(node.right);
        break;

      case 'ConditionalExpression':
        extract(node.test);
        extract(node.consequent);
        extract(node.alternate);
        break;

      case 'CallExpression':
        for (const arg of node.args) {
          extract(arg);
        }
        break;

      case 'Literal':
        // Literals have no dependencies
        break;
    }
  };

  const getPathFromNode = (node: ASTNode): string => {
    switch (node.type) {
      case 'Identifier':
        return node.name;
      case 'MemberExpression':
        return `${getPathFromNode(node.object)}.${node.property}`;
      case 'IndexExpression':
        return `${getPathFromNode(node.object)}[${node.index}]`;
      case 'WildcardExpression':
        return `${getPathFromNode(node.object)}[*]`;
      default:
        return '';
    }
  };

  extract(ast);
  return Array.from(deps);
}

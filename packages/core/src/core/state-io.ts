import type {
  EavField,
  EavSchema,
  EngineValue,
  EvalError,
  ExportedEngineState,
  FieldExplanation,
  FieldValidationRule,
  ValueNode,
} from './model';

/** Pure: snapshot blackboard → portable state blob. */
export function buildExportedState(
  snapshot: Readonly<Record<string, ValueNode>>,
  schemaVersion?: string,
): ExportedEngineState {
  const values: Record<string, EngineValue> = {};
  const errors: Record<string, EvalError> = {};
  for (const [path, node] of Object.entries(snapshot)) {
    if (node.kind === 'value') {
      values[path] = Array.isArray(node.value) ? structuredClone(node.value) : node.value;
    } else {
      errors[path] = { ...node.error };
    }
  }
  const state: ExportedEngineState = { version: 1, values, errors };
  if (schemaVersion !== undefined) {
    state.schemaVersion = schemaVersion;
  }
  return state;
}

/** Pure: max collection index required per collection path from state keys. */
export function neededCollectionMaxIndex(state: ExportedEngineState): Map<string, number> {
  const needed = new Map<string, number>();
  const allPaths = [...Object.keys(state.values), ...Object.keys(state.errors)];
  for (const path of allPaths) {
    const match = path.match(/^(.+)\[(\d+)\]\./);
    if (!match) continue;
    const collectionPath = match[1]!;
    const index = parseInt(match[2]!, 10);
    const prev = needed.get(collectionPath) ?? -1;
    if (index > prev) needed.set(collectionPath, index);
  }
  return needed;
}

/** Pure: set of present indices per collection from state keys. */
export function presentCollectionIndices(state: ExportedEngineState): Map<string, Set<number>> {
  const present = new Map<string, Set<number>>();
  const allPaths = [...Object.keys(state.values), ...Object.keys(state.errors)];
  for (const path of allPaths) {
    const match = path.match(/^(.+)\[(\d+)\]\./);
    if (!match) continue;
    const collectionPath = match[1]!;
    const index = parseInt(match[2]!, 10);
    if (!present.has(collectionPath)) present.set(collectionPath, new Set());
    present.get(collectionPath)!.add(index);
  }
  return present;
}

/** Pure: concrete indices currently materialised under a collection in schema. */
export function existingCollectionIndices(schema: EavSchema, collectionPath: string): number[] {
  const prefix = `${collectionPath}[`;
  const existing: number[] = [];
  for (const schemaPath of Object.keys(schema)) {
    if (!schemaPath.startsWith(prefix)) continue;
    const m = schemaPath.slice(prefix.length).match(/^(\d+)/);
    if (m?.[1]) existing.push(parseInt(m[1], 10));
  }
  return Array.from(new Set(existing)).sort((a, b) => a - b);
}

export interface ExplainInput {
  path: string;
  field: EavField | undefined;
  dependencies: string[];
  dependents: string[];
  node: ValueNode | undefined;
  visible: boolean;
}

/** Pure: assemble a FieldExplanation from precomputed pieces. */
export function buildFieldExplanation(input: ExplainInput): FieldExplanation {
  const { path, field, dependencies, dependents, node, visible } = input;
  const validations: FieldValidationRule[] = field?.validations
    ? field.validations.map((v) => ({ ...v }))
    : [];

  const explanation: FieldExplanation = {
    path,
    exists: field !== undefined,
    dependencies: [...dependencies],
    dependents: [...dependents],
    visible,
    validations,
  };

  if (field?.rule !== undefined) explanation.rule = field.rule;
  if (field?.visibility?.rule !== undefined) explanation.visibilityRule = field.visibility.rule;
  if (node?.kind === 'value') explanation.value = node.value;
  if (node?.kind === 'error') explanation.error = { ...node.error };

  return explanation;
}

/** Pure: which compiled targets list `path` (or wildcard-equivalent) as a dependency. */
export function findDependents(
  path: string,
  compiled: Iterable<{ path: string; dependencies: string[] }>,
): string[] {
  const normalized = path.replace(/\[\d+\]/g, '[*]');
  const dependents: string[] = [];
  for (const c of compiled) {
    if (c.dependencies.includes(path) || c.dependencies.includes(normalized)) {
      dependents.push(c.path);
    }
  }
  return dependents;
}

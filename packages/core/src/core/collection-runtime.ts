import { ErrorCode } from '../constants';
import type { DependencyGraph } from '../graph/dependency-graph';
import { EavProtocolError } from './errors';
import type {
  AppendItemCommand,
  EavField,
  EavSchema,
  IBlackboard,
  RemoveItemCommand,
} from './model';
import type { TransactionCoordinator } from './transaction';
import type { CompiledField } from './visibility-runtime';

/** Next free index for `collectionPath[i].…` entries in the schema. */
export function getNextCollectionIndex(schema: EavSchema, collectionPath: string): number {
  const prefix = `${collectionPath}[`;
  let maxIndex = -1;

  for (const path of Object.keys(schema)) {
    if (!path.startsWith(prefix)) continue;
    const remainder = path.slice(prefix.length);
    const match = remainder.match(/^(\d+)/);
    if (match?.[1]) {
      const idx = parseInt(match[1], 10);
      if (idx > maxIndex) maxIndex = idx;
    }
  }

  return maxIndex + 1;
}

/** Rebuild wildcard edges for all concrete paths under a collection. */
export function syncCollectionWildcards(
  schema: EavSchema,
  dependencyGraph: DependencyGraph,
  collectionPath: string,
): void {
  const normalizedRoot = collectionPath.replace(/\[\d+\]/g, '[*]');
  const clearPrefix = `${normalizedRoot}[`;
  dependencyGraph.clearDynamicEdgesForPrefix(clearPrefix);
  const concretePaths = new Set<string>();

  for (const path of Object.keys(schema)) {
    const normalizedPath = path.replace(/\[\d+\]/g, '[*]');
    if (normalizedPath.startsWith(clearPrefix) && !path.includes('[*]')) {
      concretePaths.add(path);
    }
  }

  const wildcardGroups = new Map<string, string[]>();
  for (const path of concretePaths) {
    const wildcardPath = path.replace(/\[\d+\]/g, '[*]');
    const group = wildcardGroups.get(wildcardPath);
    if (group) {
      group.push(path);
    } else {
      wildcardGroups.set(wildcardPath, [path]);
    }
  }

  for (const [wildcardPath, paths] of wildcardGroups) {
    dependencyGraph.replaceWildcardEdges(wildcardPath, paths);
  }
}

/** Concrete item indices present for a collection root path. */
export function listCollectionIndices(schema: EavSchema, collectionPath: string): number[] {
  const prefix = `${collectionPath}[`;
  const indices = new Set<number>();
  for (const path of Object.keys(schema)) {
    if (!path.startsWith(prefix)) continue;
    const remainder = path.slice(prefix.length);
    const match = remainder.match(/^(\d+)/);
    if (match?.[1]) indices.add(parseInt(match[1], 10));
  }
  return Array.from(indices).sort((a, b) => a - b);
}

/** Materialize a new collection item index in schema, compile fields, and stage values. */
export function executeAppendCollectionItem(
  command: AppendItemCommand,
  schema: EavSchema,
  compiledFields: Map<string, CompiledField>,
  dependencyGraph: DependencyGraph,
  blackboard: IBlackboard,
  transactionCoordinator: TransactionCoordinator,
  compileField: (path: string, field: EavField) => void,
  recomputeField: (path: string) => void,
  explicitIndex?: number,
  useIncrementalWildcards: boolean = false,
  onRowMaterialized?: (index: number) => void,
): { index: number; paths: string[] } {
  const collectionField = schema[command.path];
  if (!collectionField?.collection?.itemSchema) {
    throw new EavProtocolError(
      ErrorCode.CompileInvalidMetadata,
      `COMPILE_INVALID_METADATA: No collection schema defined at "${command.path}"`,
    );
  }

  const nextIndex = explicitIndex ?? getNextCollectionIndex(schema, command.path);
  const itemSchema = collectionField.collection.itemSchema;
  const overrides = command.payload || {};

  const newFields: Array<{ path: string; field: EavField }> = [];
  for (const [fieldName, fieldDef] of Object.entries(itemSchema)) {
    const itemPath = `${command.path}[${nextIndex}].${fieldName}`;
    const newValue = overrides[fieldName] !== undefined ? overrides[fieldName] : fieldDef.value;
    const newField: EavField = { ...fieldDef };
    if (newValue !== undefined) {
      newField.value = newValue;
    }

    schema[itemPath] = newField;
    newFields.push({ path: itemPath, field: newField });
  }

  for (const { path, field } of newFields) {
    compileField(path, field);
  }

  const newPaths = newFields.map((entry) => entry.path);
  if (useIncrementalWildcards) {
    for (const path of newPaths) {
      const wildcardPath = path.replace(/\[\d+\]/g, '[*]');
      dependencyGraph.addWildcardEdge(wildcardPath, path);
    }
  } else {
    syncCollectionWildcards(schema, dependencyGraph, command.path);
  }

  onRowMaterialized?.(nextIndex);

  for (const path of newPaths) {
    const compiled = compiledFields.get(path);
    if (compiled?.ruleAST?.ok) {
      recomputeField(path);
    }
  }

  for (const path of newPaths) {
    const node = transactionCoordinator.getPendingNode(path) ?? blackboard.get(path);
    if (node) {
      transactionCoordinator.stageNode(path, node, true);
    }
  }

  return { index: nextIndex, paths: newPaths };
}

/**
 * Remove all fields for a collection item index from schema, graph, and stage deletions. Returns
 * removed field paths (empty array when nothing existed at that index).
 */
export function executeRemoveCollectionItem(
  command: RemoveItemCommand,
  schema: EavSchema,
  compiledFields: Map<string, CompiledField>,
  dependencyGraph: DependencyGraph,
  blackboard: IBlackboard,
  transactionCoordinator: TransactionCoordinator,
  useIncrementalWildcards: boolean = false,
): string[] {
  const collectionField = schema[command.path];
  if (!collectionField?.collection?.itemSchema) {
    throw new EavProtocolError(
      ErrorCode.CompileInvalidMetadata,
      `COMPILE_INVALID_METADATA: No collection schema defined at "${command.path}"`,
    );
  }

  const index = command.index;
  const itemSchema = collectionField.collection.itemSchema;
  const removedPaths: string[] = [];

  for (const fieldName of Object.keys(itemSchema)) {
    const itemPath = `${command.path}[${index}].${fieldName}`;
    if (!(itemPath in schema)) continue;
    removedPaths.push(itemPath);
    dependencyGraph.unregister(itemPath);
    compiledFields.delete(itemPath);
    delete schema[itemPath];
    if (!transactionCoordinator.isActive()) {
      blackboard.delete(itemPath);
    }
  }

  if (removedPaths.length === 0) return removedPaths;

  if (useIncrementalWildcards) {
    for (const path of removedPaths) {
      const wildcardPath = path.replace(/\[\d+\]/g, '[*]');
      dependencyGraph.removeWildcardEdge(wildcardPath, path);
    }
  } else {
    syncCollectionWildcards(schema, dependencyGraph, command.path);
  }

  for (const path of removedPaths) {
    transactionCoordinator.stageDeletion(path);
  }
  return removedPaths;
}

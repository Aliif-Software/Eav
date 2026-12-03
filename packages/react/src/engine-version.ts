import type {
  ChangeSet,
  CollectionRowEntry,
  EavEngineWithValidation,
  ValidationResult,
} from '@aliifsoftware/eav-core';

export interface EngineStoreSnapshot {
  readonly version: number;
  readonly changeSet: ChangeSet | null;
  readonly validations: readonly ValidationResult[];
}

export interface EavCollectionRow {
  readonly key: string;
  readonly index: number;
  readonly path: string;
}

const EMPTY_STORE_SNAPSHOT: EngineStoreSnapshot = Object.freeze({
  version: 0,
  changeSet: null,
  validations: Object.freeze([]),
});

const engineVersions = new WeakMap<EavEngineWithValidation, number>();
const lastEngineChangeSets = new WeakMap<EavEngineWithValidation, ChangeSet>();
const engineStoreSnapshots = new WeakMap<EavEngineWithValidation, EngineStoreSnapshot>();
const engineNotifiers = new WeakMap<EavEngineWithValidation, Set<() => void>>();
const collectionRowSnapshots = new WeakMap<
  EavEngineWithValidation,
  Map<
    string,
    { readonly source: readonly CollectionRowEntry[]; readonly rows: readonly EavCollectionRow[] }
  >
>();

export function hasChangeSetEntries(changeSet: ChangeSet | null): boolean {
  if (!changeSet) return false;
  return (
    Object.keys(changeSet.changes).length > 0 ||
    changeSet.deletedPaths.length > 0 ||
    Object.keys(changeSet.errors).length > 0 ||
    Object.keys(changeSet.visibilityChanges).length > 0
  );
}

/** Bump an engine's version, ignoring duplicate emissions of the same ChangeSet. */
export function bumpEngineVersion(engine: EavEngineWithValidation, changeSet?: ChangeSet): void {
  if (changeSet) {
    if (lastEngineChangeSets.get(engine) === changeSet) return;
    lastEngineChangeSets.set(engine, changeSet);
  }
  const previous = engineVersions.get(engine) ?? (engine.isCompiled() ? 1 : 0);
  engineVersions.set(engine, previous + 1);
}

export function registerEngineNotifier(
  engine: EavEngineWithValidation,
  listener: () => void,
): () => void {
  let listeners = engineNotifiers.get(engine);
  if (!listeners) {
    listeners = new Set();
    engineNotifiers.set(engine, listeners);
  }
  listeners.add(listener);
  return () => {
    listeners?.delete(listener);
  };
}

export function notifyEngineListeners(engine: EavEngineWithValidation): void {
  const listeners = engineNotifiers.get(engine);
  if (!listeners) return;
  for (const listener of Array.from(listeners)) listener();
}

/** Optional external-store helper for state ChangeSet subscriptions. */
export function subscribeEngine(
  engine: EavEngineWithValidation,
  onStoreChange: () => void,
): () => void {
  return engine.subscribe((changeSet) => {
    bumpEngineVersion(engine, changeSet);
    onStoreChange();
  });
}

/** Subscribes to state changes, validation updates (including async), and schema compiles. */
export function subscribeEngineField(
  engine: EavEngineWithValidation,
  onStoreChange: () => void,
): () => void {
  const unsubState = subscribeEngine(engine, onStoreChange);
  const unsubValidation = engine.subscribeToValidations(() => {
    onStoreChange();
  });
  const unsubCompile = engine.subscribeToCompiles(() => {
    onStoreChange();
  });
  return () => {
    unsubState();
    unsubValidation();
    unsubCompile();
  };
}

/** Subscribes to state changes and schema compiles for collection structure consumers. */
export function subscribeEngineStructure(
  engine: EavEngineWithValidation,
  onStoreChange: () => void,
): () => void {
  const unsubState = subscribeEngine(engine, onStoreChange);
  const unsubCompile = engine.subscribeToCompiles(() => {
    onStoreChange();
  });
  return () => {
    unsubState();
    unsubCompile();
  };
}

export function getEngineSnapshot(engine: EavEngineWithValidation): number {
  return engineVersions.get(engine) ?? (engine.isCompiled() ? 1 : 0);
}

export function getEngineStoreSnapshot(engine: EavEngineWithValidation): EngineStoreSnapshot {
  return engineStoreSnapshots.get(engine) ?? EMPTY_STORE_SNAPSHOT;
}

export function publishEngineStoreSnapshot(
  engine: EavEngineWithValidation,
  changeSet: ChangeSet | null,
): EngineStoreSnapshot {
  if (changeSet && lastEngineChangeSets.get(engine) === changeSet) {
    const existing = engineStoreSnapshots.get(engine);
    if (existing) return existing;
  }
  bumpEngineVersion(engine, changeSet ?? undefined);
  const snapshot: EngineStoreSnapshot = Object.freeze({
    version: getEngineSnapshot(engine),
    changeSet,
    validations: Object.freeze(engine.getValidationResults()),
  });
  engineStoreSnapshots.set(engine, snapshot);
  return snapshot;
}

/** Updates validations in the store snapshot without bumping state version or changing ChangeSet. */
export function publishValidationStoreSnapshot(
  engine: EavEngineWithValidation,
): EngineStoreSnapshot {
  const previous = engineStoreSnapshots.get(engine) ?? EMPTY_STORE_SNAPSHOT;
  const snapshot: EngineStoreSnapshot = Object.freeze({
    version: previous.version,
    changeSet: previous.changeSet,
    validations: Object.freeze(engine.getValidationResults()),
  });
  engineStoreSnapshots.set(engine, snapshot);
  return snapshot;
}

export function publishIfUnpublishedChange(
  engine: EavEngineWithValidation,
  changeSet: ChangeSet,
): void {
  if (!hasChangeSetEntries(changeSet)) return;
  if (lastEngineChangeSets.get(engine) === changeSet) return;
  publishEngineStoreSnapshot(engine, changeSet);
  notifyEngineListeners(engine);
}

/**
 * Returns a referentially stable frozen snapshot of collection rows for useSyncExternalStore.
 * Unrelated field edits leave the core row array reference unchanged, producing zero extra
 * renders.
 */
export function getCachedCollectionRows(
  engine: EavEngineWithValidation,
  collectionPath: string,
): readonly EavCollectionRow[] {
  const coreRows = engine.getCollectionRows(collectionPath);
  let byPath = collectionRowSnapshots.get(engine);
  if (!byPath) {
    byPath = new Map();
    collectionRowSnapshots.set(engine, byPath);
  }
  const cached = byPath.get(collectionPath);
  if (cached && cached.source === coreRows) {
    return cached.rows;
  }
  const rows: readonly EavCollectionRow[] = Object.freeze(
    coreRows.map((row) =>
      Object.freeze({
        key: row.key,
        index: row.index,
        path: `${collectionPath}[${row.index}]`,
      }),
    ),
  );
  byPath.set(collectionPath, { source: coreRows, rows });
  return rows;
}

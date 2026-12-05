import type {
  ChangeSet,
  CollectionRowEntry,
  EavEngine,
  EavValidation,
  EngineValue,
  FieldSlice,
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

const engineVersions = new WeakMap<EavEngine, number>();
const lastEngineChangeSets = new WeakMap<EavEngine, ChangeSet>();
const engineStoreSnapshots = new WeakMap<EavEngine, EngineStoreSnapshot>();
const engineNotifiers = new WeakMap<EavEngine, Set<() => void>>();
const engineValidations = new WeakMap<EavEngine, EavValidation>();
const bareFieldSlices = new WeakMap<EavEngine, Map<string, FieldSlice>>();
const collectionRowSnapshots = new WeakMap<
  EavEngine,
  Map<
    string,
    { readonly source: readonly CollectionRowEntry[]; readonly rows: readonly EavCollectionRow[] }
  >
>();

export function registerEngineValidation(engine: EavEngine, validation: EavValidation): void {
  engineValidations.set(engine, validation);
}

export function getRegisteredValidation(engine: EavEngine): EavValidation | undefined {
  return engineValidations.get(engine);
}

function bareValuesEqual(left: EngineValue | undefined, right: EngineValue | undefined): boolean {
  if (Object.is(left, right)) return true;
  if (!Array.isArray(left) || !Array.isArray(right)) return false;
  if (left.length !== right.length) return false;
  return left.every((item, idx) => bareValuesEqual(item, right[idx]));
}

function cloneBareValue(value: EngineValue): EngineValue {
  if (!Array.isArray(value)) return value;
  return Object.freeze(value.map((item) => cloneBareValue(item))) as EngineValue;
}

export function getEngineFieldSlice(
  engine: EavEngine,
  path: string,
  validation?: EavValidation,
): FieldSlice {
  const activeValidation = validation ?? engineValidations.get(engine);
  if (activeValidation) {
    return activeValidation.getFieldSlice(path);
  }
  const compiled = engine.isCompiled();
  const node = engine.getBlackboard().get(path);
  const value = node?.kind === 'value' ? node.value : undefined;
  const visible = compiled ? engine.isFieldVisible(path) : true;
  let byPath = bareFieldSlices.get(engine);
  if (!byPath) {
    byPath = new Map();
    bareFieldSlices.set(engine, byPath);
  }
  const cached = byPath.get(path);
  if (cached && cached.visible === visible && bareValuesEqual(cached.value, value)) {
    return cached;
  }
  const slice: FieldSlice = Object.freeze({
    path,
    value: value !== undefined ? cloneBareValue(value) : undefined,
    visible,
    validation: undefined,
    isValid: true,
    error: undefined,
  });
  byPath.set(path, slice);
  return slice;
}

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
export function bumpEngineVersion(engine: EavEngine, changeSet?: ChangeSet): void {
  if (changeSet) {
    if (lastEngineChangeSets.get(engine) === changeSet) return;
    lastEngineChangeSets.set(engine, changeSet);
  }
  const previous = engineVersions.get(engine) ?? (engine.isCompiled() ? 1 : 0);
  engineVersions.set(engine, previous + 1);
}

export function registerEngineNotifier(engine: EavEngine, listener: () => void): () => void {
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

export function notifyEngineListeners(engine: EavEngine): void {
  const listeners = engineNotifiers.get(engine);
  if (!listeners) return;
  for (const listener of Array.from(listeners)) listener();
}

/** Optional external-store helper for state ChangeSet subscriptions. */
export function subscribeEngine(engine: EavEngine, onStoreChange: () => void): () => void {
  return engine.subscribe((changeSet) => {
    bumpEngineVersion(engine, changeSet);
    onStoreChange();
  });
}

/** Subscribes to state changes, validation updates (including async), and schema compiles. */
export function subscribeEngineField(
  engine: EavEngine,
  onStoreChange: () => void,
  validation?: EavValidation,
): () => void {
  const unsubState = subscribeEngine(engine, onStoreChange);
  const activeValidation = validation ?? engineValidations.get(engine);
  const unsubValidation = activeValidation?.subscribeToValidations(() => {
    onStoreChange();
  });
  const unsubCompile = engine.subscribeToCompiles(() => {
    onStoreChange();
  });
  return () => {
    unsubState();
    unsubValidation?.();
    unsubCompile();
  };
}

/** Subscribes to state changes and schema compiles for collection structure consumers. */
export function subscribeEngineStructure(engine: EavEngine, onStoreChange: () => void): () => void {
  const unsubState = subscribeEngine(engine, onStoreChange);
  const unsubCompile = engine.subscribeToCompiles(() => {
    onStoreChange();
  });
  return () => {
    unsubState();
    unsubCompile();
  };
}

export function getEngineSnapshot(engine: EavEngine): number {
  return engineVersions.get(engine) ?? (engine.isCompiled() ? 1 : 0);
}

export function getEngineStoreSnapshot(engine: EavEngine): EngineStoreSnapshot {
  return engineStoreSnapshots.get(engine) ?? EMPTY_STORE_SNAPSHOT;
}

export function getLastEngineChangeSet(engine: EavEngine): ChangeSet | null {
  return lastEngineChangeSets.get(engine) ?? getEngineStoreSnapshot(engine).changeSet;
}

export function publishEngineStoreSnapshot(
  engine: EavEngine,
  changeSet: ChangeSet | null,
  validation?: EavValidation,
): EngineStoreSnapshot {
  if (changeSet === null) {
    lastEngineChangeSets.delete(engine);
  }
  if (changeSet && lastEngineChangeSets.get(engine) === changeSet) {
    const existing = engineStoreSnapshots.get(engine);
    if (existing) return existing;
  }
  bumpEngineVersion(engine, changeSet ?? undefined);
  const activeValidation = validation ?? engineValidations.get(engine);
  const snapshot: EngineStoreSnapshot = Object.freeze({
    version: getEngineSnapshot(engine),
    changeSet,
    validations: Object.freeze(activeValidation?.getValidationResults() ?? []),
  });
  engineStoreSnapshots.set(engine, snapshot);
  return snapshot;
}

/** Updates validations in the store snapshot without bumping state version or changing ChangeSet. */
export function publishValidationStoreSnapshot(
  engine: EavEngine,
  validation?: EavValidation,
): EngineStoreSnapshot {
  const previous = engineStoreSnapshots.get(engine) ?? EMPTY_STORE_SNAPSHOT;
  const activeValidation = validation ?? engineValidations.get(engine);
  const snapshot: EngineStoreSnapshot = Object.freeze({
    version: previous.version,
    changeSet: previous.changeSet,
    validations: Object.freeze(activeValidation?.getValidationResults() ?? []),
  });
  engineStoreSnapshots.set(engine, snapshot);
  return snapshot;
}

export function publishIfUnpublishedChange(
  engine: EavEngine,
  changeSet: ChangeSet,
  validation?: EavValidation,
): void {
  if (!hasChangeSetEntries(changeSet)) return;
  if (lastEngineChangeSets.get(engine) === changeSet) return;
  publishEngineStoreSnapshot(engine, changeSet, validation);
  notifyEngineListeners(engine);
}

/**
 * Returns a referentially stable frozen snapshot of collection rows for useSyncExternalStore.
 * Unrelated field edits leave the core row array reference unchanged, producing zero extra
 * renders.
 */
export function getCachedCollectionRows(
  engine: EavEngine,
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

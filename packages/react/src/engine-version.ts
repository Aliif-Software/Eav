import type { ChangeSet, EavEngineWithValidation } from '@aliifsoftware/eav-core';

const engineVersions = new WeakMap<EavEngineWithValidation, number>();
const lastEngineChangeSets = new WeakMap<EavEngineWithValidation, ChangeSet>();

/** Bump an engine's version, ignoring duplicate emissions of the same ChangeSet. */
export function bumpEngineVersion(engine: EavEngineWithValidation, changeSet?: ChangeSet): void {
  if (changeSet) {
    if (lastEngineChangeSets.get(engine) === changeSet) return;
    lastEngineChangeSets.set(engine, changeSet);
  }
  const previous = engineVersions.get(engine) ?? (engine.isCompiled() ? 1 : 0);
  engineVersions.set(engine, previous + 1);
}

/** Optional external-store helper for fine-grained subscriptions. */
export function subscribeEngine(
  engine: EavEngineWithValidation,
  onStoreChange: () => void,
): () => void {
  return engine.subscribe((changeSet) => {
    bumpEngineVersion(engine, changeSet);
    onStoreChange();
  });
}

export function getEngineSnapshot(engine: EavEngineWithValidation): number {
  return engineVersions.get(engine) ?? (engine.isCompiled() ? 1 : 0);
}

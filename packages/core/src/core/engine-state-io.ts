import { CommandOrigin, CommandType, ErrorCode } from '../constants';
import { EavProtocolError } from './errors';
import type {
  ActionCommand,
  ChangeSet,
  CollectionRowEntry,
  EavSchema,
  ExportedEngineState,
  IBlackboard,
} from './model';
import {
  buildExportedState,
  existingCollectionIndices,
  presentCollectionIndices,
} from './state-io';

export interface EngineStateIoHost {
  getSchemaVersion(): string | undefined;
  getBlackboard(): IBlackboard;
  getSchema(): EavSchema;
  isCompiled(): boolean;
  batch(fn: (dispatch: (cmd: ActionCommand) => void) => void): ChangeSet;
  exportCollectionRows?(): Record<string, readonly CollectionRowEntry[]>;
  restoreCollectionRows?(rows?: Readonly<Record<string, readonly CollectionRowEntry[]>>): void;
}

export interface EngineStateIoHooks {
  materializeItem(collectionPath: string, index: number): void;
  recomputeCollectionDependents(collectionPath: string): void;
}

export function exportEngineState(host: EngineStateIoHost): ExportedEngineState {
  if (!host.isCompiled()) {
    throw new EavProtocolError(
      ErrorCode.EngineNotCompiled,
      'Engine not compiled. Call compile() first.',
    );
  }
  return buildExportedState(
    host.getBlackboard().snapshot(),
    host.getSchemaVersion(),
    host.exportCollectionRows?.(),
  );
}

export function importEngineState(
  host: EngineStateIoHost,
  hooks: EngineStateIoHooks,
  state: ExportedEngineState,
): ChangeSet {
  if (!host.isCompiled()) {
    throw new EavProtocolError(
      ErrorCode.EngineNotCompiled,
      'Engine not compiled. Call compile() first.',
    );
  }
  if (state.version !== 1) {
    throw new EavProtocolError(
      ErrorCode.UnsupportedStateVersion,
      `Unsupported state version: ${String((state as { version: unknown }).version)}`,
    );
  }

  return host.batch((dispatch) => {
    ensureCollectionStructure(host, hooks, state);

    for (const [path, value] of Object.entries(state.values)) {
      const field = host.getSchema()[path];
      if (field && !field.rule) {
        dispatch({
          type: CommandType.SetValue,
          path,
          payload: value,
          origin: CommandOrigin.System,
        });
      }
    }

    for (const [path, field] of Object.entries(host.getSchema())) {
      if (field.rule || field.collection || /\[\d+\]\./.test(path)) continue;
      if (!(path in state.values) && host.getBlackboard().get(path) !== undefined) {
        if (field.value !== undefined) {
          dispatch({
            type: CommandType.SetValue,
            path,
            payload: field.value,
            origin: CommandOrigin.System,
          });
        } else {
          dispatch({ type: CommandType.Delete, path, origin: CommandOrigin.System });
        }
      }
    }

    pruneCollections(host, state, dispatch);
    host.restoreCollectionRows?.(state.rowKeys);
  });
}

function ensureCollectionStructure(
  host: EngineStateIoHost,
  hooks: EngineStateIoHooks,
  state: ExportedEngineState,
): void {
  const entries = Array.from(presentCollectionIndices(state).entries()).sort(
    ([a], [b]) => a.length - b.length,
  );
  for (const [collectionPath, indices] of entries) {
    if (!host.getSchema()[collectionPath]?.collection) continue;
    const existing = new Set(existingCollectionIndices(host.getSchema(), collectionPath));
    let appended = false;
    for (const index of [...indices].sort((a, b) => a - b)) {
      if (existing.has(index)) continue;
      hooks.materializeItem(collectionPath, index);
      existing.add(index);
      appended = true;
    }
    if (appended) hooks.recomputeCollectionDependents(collectionPath);
  }
}

function pruneCollections(
  host: EngineStateIoHost,
  state: ExportedEngineState,
  dispatch: (cmd: ActionCommand) => void,
): void {
  const present = presentCollectionIndices(state);
  for (const [path, field] of Object.entries(host.getSchema())) {
    if (!field.collection) continue;
    const keep = present.get(path) ?? new Set<number>();
    const unique = existingCollectionIndices(host.getSchema(), path).sort((a, b) => b - a);
    for (const index of unique) {
      if (!keep.has(index)) {
        dispatch({ type: CommandType.RemoveItem, path, index, origin: CommandOrigin.System });
      }
    }
  }
}

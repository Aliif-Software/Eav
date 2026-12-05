import {
  EngineHistory,
  type EavEngine,
  type HistorySnapshot,
  type MigrationPolicy,
} from '@aliifsoftware/eav-core';
import { useCallback, useState, useSyncExternalStore } from 'react';

import { useEavEngineContext } from './ui/eav-form';

export interface UseEavHistoryResult {
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly depth: { readonly undo: number; readonly redo: number };
  undo(): boolean;
  redo(): boolean;
  clear(): void;
  migrate(policy: MigrationPolicy): void;
}

const EMPTY_HISTORY_SNAPSHOT: HistorySnapshot = Object.freeze({
  version: 0,
  canUndo: false,
  canRedo: false,
  depth: Object.freeze({ undo: 0, redo: 0 }),
});

/** React wrapper around EngineHistory with no render-time ref writes. */
export function useEavHistory(engine?: EavEngine): UseEavHistoryResult {
  const engineContext = useEavEngineContext();
  const target = engine ?? engineContext?.engine;
  if (!target) {
    throw new Error('useEavHistory requires an engine or an enclosing <EavForm>.');
  }

  const [state, setState] = useState(() => ({
    target,
    history: new EngineHistory(target),
  }));
  let history = state.history;
  if (state.target !== target) {
    history = new EngineHistory(target);
    setState({ target, history });
  }

  const subscribe = useCallback(
    (onStoreChange: () => void) => history.subscribe(onStoreChange),
    [history],
  );
  const getSnapshot = useCallback(() => history.getSnapshot(), [history]);
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, () => EMPTY_HISTORY_SNAPSHOT);

  return {
    canUndo: snapshot.canUndo,
    canRedo: snapshot.canRedo,
    depth: snapshot.depth,
    undo: useCallback(() => history.undo(), [history]),
    redo: useCallback(() => history.redo(), [history]),
    clear: useCallback(() => history.clear(), [history]),
    migrate: useCallback((policy: MigrationPolicy) => history.migrate(policy), [history]),
  };
}

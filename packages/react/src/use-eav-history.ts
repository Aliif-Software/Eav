import {
  EngineHistory,
  type EavEngineWithValidation,
  type ExportedEngineState,
  type HistorySnapshot,
} from '@aliifsoftware/eav-core';
import { useCallback, useRef, useSyncExternalStore } from 'react';

import { useEavFormContext } from './ui/eav-form';

export interface UseEavHistoryResult {
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly depth: { undo: number; redo: number };
  undo(): boolean;
  redo(): boolean;
  clear(): void;
  migrate(
    policy:
      | { kind: 'clear' }
      | { kind: 'transform'; transform: (state: ExportedEngineState) => ExportedEngineState },
  ): void;
}

const EMPTY_HISTORY_SNAPSHOT: HistorySnapshot = {
  version: 0,
  canUndo: false,
  canRedo: false,
  depth: { undo: 0, redo: 0 },
};

/** First-class React wrapper around EngineHistory, scoped to one engine. */
export function useEavHistory(engine?: EavEngineWithValidation): UseEavHistoryResult {
  const formContext = useEavFormContext();
  const target = engine ?? formContext?.engine.engine;
  if (!target) {
    throw new Error('useEavHistory requires an engine or an enclosing <EavForm>.');
  }

  const targetRef = useRef(target);
  const historyRef = useRef<EngineHistory | null>(null);
  if (targetRef.current !== target) {
    targetRef.current = target;
    historyRef.current = null;
  }
  if (!historyRef.current) {
    historyRef.current = new EngineHistory(target);
  }
  const history = historyRef.current;

  const subscribe = useCallback(
    (onStoreChange: () => void) => history.subscribe(onStoreChange),
    [history],
  );
  const getSnapshot = useCallback(() => history.getSnapshot(), [history]);
  const getServerSnapshot = useCallback(() => EMPTY_HISTORY_SNAPSHOT, []);
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  return {
    canUndo: snapshot.canUndo,
    canRedo: snapshot.canRedo,
    depth: snapshot.depth,
    undo: useCallback(() => history.undo(), [history]),
    redo: useCallback(() => history.redo(), [history]),
    clear: useCallback(() => history.clear(), [history]),
    migrate: useCallback(
      (
        policy:
          | { kind: 'clear' }
          | { kind: 'transform'; transform: (state: ExportedEngineState) => ExportedEngineState },
      ) => history.migrate(policy),
      [history],
    ),
  };
}

import {
  EngineHistory,
  type EavEngineWithValidation,
  type ExportedEngineState,
} from '@aliifsoftware/eav-core';
import { useCallback, useEffect, useRef } from 'react';

import { useEavFormContext } from './ui/eav-form';
import { useEngineVersion } from './use-eav-engine';

export interface UseEavHistoryResult {
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly depth: { undo: number; redo: number };
  undo(): boolean;
  redo(): boolean;
  clear(): void;
  migrate(
    transform: (state: ExportedEngineState) => ExportedEngineState,
    policy: { kind: 'clear' } | { kind: 'transform' },
  ): void;
}

/** First-class React wrapper around EngineHistory, scoped to one engine. */
export function useEavHistory(engine?: EavEngineWithValidation): UseEavHistoryResult {
  const formContext = useEavFormContext();
  const target = engine ?? formContext?.engine.engine;
  if (!target) {
    throw new Error('useEavHistory requires an engine or an enclosing <EavForm>.');
  }

  useEngineVersion(target);

  const historyRef = useRef<EngineHistory | null>(null);
  const targetRef = useRef(target);
  if (targetRef.current !== target) {
    historyRef.current?.detach();
    historyRef.current = new EngineHistory(target);
    targetRef.current = target;
  }
  if (!historyRef.current) {
    historyRef.current = new EngineHistory(target);
  }

  useEffect(() => {
    const history = historyRef.current;
    if (!history) return;
    history.attach();
    return () => history.detach();
  }, [target]);

  const history = historyRef.current;

  return {
    get canUndo() {
      return history.canUndo();
    },
    get canRedo() {
      return history.canRedo();
    },
    get depth() {
      return history.depth();
    },
    undo: useCallback(() => history.undo(), [history]),
    redo: useCallback(() => history.redo(), [history]),
    clear: useCallback(() => history.clear(), [history]),
    migrate: useCallback((transform, policy) => history.migrate(transform, policy), [history]),
  };
}

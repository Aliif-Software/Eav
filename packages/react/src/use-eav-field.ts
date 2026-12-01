import {
  CommandOrigin,
  CommandType,
  type EavEngineWithValidation,
  type EngineValue,
  type FieldSlice,
} from '@aliifsoftware/eav-core';
import { useCallback, useSyncExternalStore } from 'react';

import { publishIfUnpublishedChange, subscribeEngineField } from './engine-version';
import type { UseEavEngineResult } from './use-eav-engine';

export type EavEngineSource = UseEavEngineResult | EavEngineWithValidation;

function unwrapEngine(source: EavEngineSource): EavEngineWithValidation {
  return 'engine' in source ? source.engine : source;
}

export interface UseEavFieldResult {
  value: EngineValue | undefined;
  setValue: (value: EngineValue) => void;
  visible: boolean;
  validation: FieldSlice['validation'];
  error: string | undefined;
  getExplanation: () => ReturnType<UseEavEngineResult['explain']> | null;
  readonly explanation: ReturnType<UseEavEngineResult['explain']> | null;
}

/**
 * Field-level hook bound to a useEavEngine() result or raw EavEngineWithValidation instance. The
 * external-store snapshot is cached per field (value + visibility + validation), so unrelated field
 * edits produce zero extra renders in memoized consumers.
 */
export function useEavField(engineSource: EavEngineSource, path: string): UseEavFieldResult {
  const engine = unwrapEngine(engineSource);
  const subscribe = useCallback(
    (onStoreChange: () => void) => subscribeEngineField(engine, onStoreChange),
    [engine],
  );
  const getSnapshot = useCallback((): FieldSlice => engine.getFieldSlice(path), [engine, path]);
  const slice = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

  const setValue = useCallback(
    (value: EngineValue) => {
      const changeSet = engine.dispatch({
        type: CommandType.SetValue,
        path,
        payload: value,
        origin: CommandOrigin.User,
      });
      publishIfUnpublishedChange(engine, changeSet);
    },
    [engine, path],
  );
  const getExplanation = useCallback(
    () => (engine.isCompiled() ? engine.explain(path) : null),
    [engine, path],
  );

  return {
    value: slice.value,
    setValue,
    visible: slice.visible,
    validation: slice.validation,
    error: slice.error,
    getExplanation,
    get explanation() {
      return getExplanation();
    },
  };
}

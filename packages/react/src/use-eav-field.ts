import {
  CommandOrigin,
  CommandType,
  type EavEngine,
  type EavValidation,
  type EngineValue,
  type FieldSlice,
} from '@aliifsoftware/eav-core';
import { useCallback, useSyncExternalStore } from 'react';

import {
  getEngineFieldSlice,
  publishIfUnpublishedChange,
  subscribeEngineField,
} from './engine-version';
import type { UseEavEngineResult } from './use-eav-engine';

export type EavEngineSource = UseEavEngineResult | EavValidation | EavEngine;

function resolveEngineAndValidation(
  source: EavEngineSource,
  explicitValidation?: EavValidation,
): { readonly engine: EavEngine; readonly validation: EavValidation | undefined } {
  if ('engine' in source) {
    if ('validation' in source) {
      return { engine: source.engine, validation: explicitValidation ?? source.validation };
    }
    return { engine: source.engine, validation: explicitValidation ?? source };
  }
  return { engine: source, validation: explicitValidation };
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
 * Field-level hook bound to a useEavEngine() result, an EavValidation instance, or a raw EavEngine.
 * The external-store snapshot is cached per field (value + visibility + validation), so unrelated
 * field edits produce zero extra renders in memoized consumers.
 */
export function useEavField(
  engineSource: EavEngineSource,
  path: string,
  explicitValidation?: EavValidation,
): UseEavFieldResult {
  const { engine, validation } = resolveEngineAndValidation(engineSource, explicitValidation);
  const subscribe = useCallback(
    (onStoreChange: () => void) => subscribeEngineField(engine, path, onStoreChange, validation),
    [engine, path, validation],
  );
  const getSnapshot = useCallback(
    (): FieldSlice => getEngineFieldSlice(engine, path, validation),
    [engine, path, validation],
  );
  const slice = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

  const setValue = useCallback(
    (value: EngineValue) => {
      const changeSet = engine.dispatch({
        type: CommandType.SetValue,
        path,
        payload: value,
        origin: CommandOrigin.User,
      });
      publishIfUnpublishedChange(engine, changeSet, validation);
    },
    [engine, path, validation],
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

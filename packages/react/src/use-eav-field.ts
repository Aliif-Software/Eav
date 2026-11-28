import type { EngineValue, ValidationResult } from '@aliifsoftware/eav-core';
import { useCallback, useMemo } from 'react';

import type { UseEavEngineResult } from './use-eav-engine';

export interface UseEavFieldResult {
  value: EngineValue | undefined;
  setValue: (value: EngineValue) => void;
  visible: boolean;
  validation: ValidationResult | undefined;
  error: string | undefined;
  getExplanation: () => ReturnType<UseEavEngineResult['explain']> | null;
  readonly explanation: ReturnType<UseEavEngineResult['explain']> | null;
}

/** Field-level helper bound to a useEavEngine() result. */
export function useEavField(engineApi: UseEavEngineResult, path: string): UseEavFieldResult {
  const value = engineApi.getValue(path);
  const visible = engineApi.visibility[path] !== false;
  const validation = useMemo(
    () => engineApi.validations.find((v) => v.path === path),
    [engineApi.validations, path],
  );
  const setValue = useCallback(
    (v: EngineValue) => {
      engineApi.setValue(path, v);
    },
    [engineApi, path],
  );
  const getExplanation = useCallback(
    () => (engineApi.compiled ? engineApi.explain(path) : null),
    [engineApi, path],
  );

  return {
    value,
    setValue,
    visible,
    validation,
    error: validation?.errors[0]?.message,
    getExplanation,
    get explanation() {
      return getExplanation();
    },
  };
}

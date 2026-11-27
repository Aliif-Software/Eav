import {
  ActionCommand,
  ChangeSet,
  EavEngineWithValidation,
  EavSchema,
  EngineValue,
  ExportedEngineState,
  FieldExplanation,
  ValidationResult,
} from '@eav/core';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';

export interface UseEavEngineResult {
  compiled: boolean;
  compile: (schema: EavSchema) => void;
  dispatch: (command: ActionCommand) => ChangeSet;
  setValue: (path: string, value: EngineValue) => void;
  batch: (fn: (dispatch: (cmd: ActionCommand) => void) => void) => ChangeSet;
  getValue: (path: string) => EngineValue | undefined;
  snapshot: Record<string, unknown>;
  changeSet: ChangeSet | null;
  visibility: Record<string, boolean>;
  validations: ValidationResult[];
  explain: (path: string) => FieldExplanation;
  exportState: () => ExportedEngineState;
  importState: (state: ExportedEngineState) => ChangeSet;
  appendItem: (path: string, overrides?: Record<string, EngineValue>) => ChangeSet;
  removeItem: (path: string, index: number) => ChangeSet;
  engine: EavEngineWithValidation;
}

const engineVersions = new WeakMap<EavEngineWithValidation, number>();
const lastEngineChangeSets = new WeakMap<EavEngineWithValidation, ChangeSet>();

function bumpEngineVersion(engine: EavEngineWithValidation, cs?: ChangeSet): void {
  if (cs) {
    if (lastEngineChangeSets.get(engine) === cs) {
      return;
    }
    lastEngineChangeSets.set(engine, cs);
  }
  const current = engineVersions.get(engine) ?? (engine.isCompiled() ? 1 : 0);
  engineVersions.set(engine, current + 1);
}

/**
 * Thin React hook around EavEngineWithValidation. One engine instance per hook call — place at form
 * root.
 */
export function useEavEngine(initialSchema?: EavSchema): UseEavEngineResult {
  const engineRef = useRef<EavEngineWithValidation | null>(null);
  if (!engineRef.current) {
    const instance = new EavEngineWithValidation();
    if (initialSchema) {
      instance.compile(initialSchema);
      engineVersions.set(instance, 1);
    }
    engineRef.current = instance;
  }
  const engine = engineRef.current;

  const lastSchemaRef = useRef<EavSchema | undefined>(initialSchema);
  const lastStateRef = useRef<ExportedEngineState | null>(null);
  const destroyedRef = useRef(false);

  const [version, setVersion] = useState(0);
  const [changeSet, setChangeSet] = useState<ChangeSet | null>(null);
  const [validations, setValidations] = useState<ValidationResult[]>(() =>
    engine.isCompiled() ? engine.validateAll() : [],
  );

  useEffect(() => {
    if (destroyedRef.current) {
      destroyedRef.current = false;
      if (lastSchemaRef.current && !engine.isCompiled()) {
        engine.compile(lastSchemaRef.current);
        if (lastStateRef.current) {
          engine.importState(lastStateRef.current);
        }
        bumpEngineVersion(engine);
        setValidations(engine.validateAll());
        setVersion((v) => v + 1);
      }
    }

    const unsub = engine.subscribe((cs) => {
      bumpEngineVersion(engine, cs);
      setChangeSet(cs);
      setVersion((v) => v + 1);
    });
    const unsubVal = engine.subscribeToValidations((results) => {
      setValidations(results);
    });

    return () => {
      unsub();
      unsubVal();
      if (engine.isCompiled()) {
        lastStateRef.current = engine.exportState();
      }
      engine.destroy();
      destroyedRef.current = true;
    };
  }, [engine]);

  useEffect(() => {
    if (initialSchema && !engine.isCompiled() && !destroyedRef.current) {
      lastSchemaRef.current = initialSchema;
      engine.compile(initialSchema);
      bumpEngineVersion(engine);
      setValidations(engine.validateAll());
      setVersion((v) => v + 1);
    }
  }, [engine, initialSchema]);

  const compile = useCallback(
    (schema: EavSchema) => {
      lastSchemaRef.current = schema;
      lastStateRef.current = null;
      engine.compile(schema);
      bumpEngineVersion(engine);
      setValidations(engine.validateAll());
      setVersion((v) => v + 1);
    },
    [engine],
  );

  const dispatch = useCallback((command: ActionCommand) => engine.dispatch(command), [engine]);

  const setValue = useCallback(
    (path: string, value: EngineValue) => {
      engine.dispatch({ type: 'SET_VALUE', path, payload: value, origin: 'USER' });
    },
    [engine],
  );

  const batch = useCallback(
    (fn: (dispatch: (cmd: ActionCommand) => void) => void) => engine.batch(fn),
    [engine],
  );

  const getValue = useCallback(
    (path: string): EngineValue | undefined => {
      const node = engine.getBlackboard().get(path);
      return node?.kind === 'value' ? node.value : undefined;
    },
    [engine],
  );

  const explain = useCallback((path: string) => engine.explain(path), [engine]);
  const exportState = useCallback(() => engine.exportState(), [engine]);
  const importState = useCallback(
    (state: ExportedEngineState) => engine.importState(state),
    [engine],
  );
  const appendItem = useCallback(
    (path: string, overrides?: Record<string, EngineValue>) => engine.appendItem(path, overrides),
    [engine],
  );
  const removeItem = useCallback(
    (path: string, index: number) => engine.removeItem(path, index),
    [engine],
  );

  // version forces re-read of snapshot/visibility after changes
  const snapshot = useMemo(() => {
    void version;
    if (!engine.isCompiled()) return {};
    return engine.getBlackboard().snapshot() as Record<string, unknown>;
  }, [engine, version]);

  const visibility = useMemo(() => {
    void version;
    if (!engine.isCompiled()) return {};
    return engine.evaluateVisibility();
  }, [engine, version]);

  return {
    compiled: engine.isCompiled(),
    compile,
    dispatch,
    setValue,
    batch,
    getValue,
    snapshot,
    changeSet,
    visibility,
    validations,
    explain,
    exportState,
    importState,
    appendItem,
    removeItem,
    engine,
  };
}

/** Optional external-store helper for fine-grained subscriptions. */
export function subscribeEngine(
  engine: EavEngineWithValidation,
  onStoreChange: () => void,
): () => void {
  return engine.subscribe((cs) => {
    bumpEngineVersion(engine, cs);
    onStoreChange();
  });
}

export function getEngineSnapshot(engine: EavEngineWithValidation): number {
  return engineVersions.get(engine) ?? (engine.isCompiled() ? 1 : 0);
}

export function useEngineVersion(engine: EavEngineWithValidation): number {
  const subscribe = useCallback(
    (onChange: () => void) => subscribeEngine(engine, onChange),
    [engine],
  );
  const getSnapshot = useCallback(() => getEngineSnapshot(engine), [engine]);
  return useSyncExternalStore(subscribe, getSnapshot, () => 0);
}

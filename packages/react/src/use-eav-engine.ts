import {
  ActionCommand,
  AuthoringField,
  AuthoringSchema,
  ChangeSet,
  CompileOptions,
  CustomValidatorFn,
  EavEngineWithValidation,
  EavPlugin,
  EavSchema,
  EngineValue,
  ExportedEngineState,
  FieldExplanation,
  SchemaTransform,
  SchemaTransformOptions,
  ValidationResult,
  isAuthoringSchema,
} from '@eav/core';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';

const engineVersions = new WeakMap<EavEngineWithValidation, number>();
const lastEngineChangeSets = new WeakMap<EavEngineWithValidation, ChangeSet>();

function bumpEngineVersion(engine: EavEngineWithValidation, cs?: ChangeSet): void {
  if (cs) {
    if (lastEngineChangeSets.get(engine) === cs) {
      return;
    }
    lastEngineChangeSets.set(engine, cs);
  }
  const prev = engineVersions.get(engine) ?? (engine.isCompiled() ? 1 : 0);
  engineVersions.set(engine, prev + 1);
}

export interface UseEavEngineResult {
  compiled: boolean;
  schemaVersion: string | undefined;
  uiSchema: AuthoringSchema | undefined;
  resolveUiField: (path: string) => AuthoringField | undefined;
  compile: (
    schema: EavSchema | AuthoringSchema,
    options?: CompileOptions & SchemaTransformOptions,
  ) => void;
  registerValidator: (name: string, validate: CustomValidatorFn) => void;
  registerPlugin: (plugin: EavPlugin) => void;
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

function lookupUiField(
  schema: AuthoringSchema | undefined,
  path: string,
): AuthoringField | undefined {
  if (!schema) return undefined;
  const normalizedPath = path.replace(/\[\d+\]/g, '');
  const parts = normalizedPath.split('.');
  let current: AuthoringField | undefined;
  let currentFields = schema.fields;

  for (const part of parts) {
    current = currentFields[part];
    if (!current) return undefined;
    if (current.collection?.itemSchema && typeof current.collection.itemSchema === 'object') {
      currentFields = current.collection.itemSchema.fields;
    } else if (current.fields) {
      currentFields = current.fields;
    }
  }
  return current;
}

/**
 * Thin React hook around EavEngineWithValidation. Supports both flat EavSchema and versioned
 * AuthoringSchema. One engine instance per hook call — place at form root.
 */
export function useEavEngine(
  initialSchema?: EavSchema | AuthoringSchema,
  options?: CompileOptions & SchemaTransformOptions,
): UseEavEngineResult {
  const engineRef = useRef<EavEngineWithValidation | null>(null);
  const lastSchemaRef = useRef<EavSchema | AuthoringSchema | undefined>(initialSchema);
  const lastOptionsRef = useRef<(CompileOptions & SchemaTransformOptions) | undefined>(options);
  const uiSchemaRef = useRef<AuthoringSchema | undefined>(undefined);
  const lastStateRef = useRef<ExportedEngineState | null>(null);
  const destroyedRef = useRef(false);

  if (!engineRef.current) {
    const eng = new EavEngineWithValidation();
    if (initialSchema) {
      if (isAuthoringSchema(initialSchema)) {
        const res = new SchemaTransform(options).transform(initialSchema);
        uiSchemaRef.current = res.uiSchema;
        eng.compile(res.coreSchema, {
          ...options,
          schemaVersion: options?.schemaVersion ?? res.schemaVersion,
        });
      } else {
        uiSchemaRef.current = undefined;
        eng.compile(initialSchema, options);
      }
      bumpEngineVersion(eng);
    }
    engineRef.current = eng;
  }
  const engine = engineRef.current;

  const [version, setVersion] = useState(0);
  const [changeSet, setChangeSet] = useState<ChangeSet | null>(null);
  const [validations, setValidations] = useState<ValidationResult[]>(() =>
    engine.isCompiled() ? engine.validateAll() : [],
  );

  useEffect(() => {
    if (destroyedRef.current) {
      destroyedRef.current = false;
      if (lastSchemaRef.current && !engine.isCompiled()) {
        if (isAuthoringSchema(lastSchemaRef.current)) {
          const res = new SchemaTransform(lastOptionsRef.current).transform(lastSchemaRef.current);
          uiSchemaRef.current = res.uiSchema;
          engine.compile(res.coreSchema, {
            ...lastOptionsRef.current,
            schemaVersion: lastOptionsRef.current?.schemaVersion ?? res.schemaVersion,
          });
        } else {
          uiSchemaRef.current = undefined;
          engine.compile(lastSchemaRef.current, lastOptionsRef.current);
        }
        if (lastStateRef.current) {
          engine.importState(lastStateRef.current);
        }
        bumpEngineVersion(engine);
        setValidations(engine.validateAll());
        setVersion((v) => v + 1);
      }
    } else if (lastSchemaRef.current && !engine.isCompiled()) {
      if (isAuthoringSchema(lastSchemaRef.current)) {
        const res = new SchemaTransform(lastOptionsRef.current).transform(lastSchemaRef.current);
        uiSchemaRef.current = res.uiSchema;
        engine.compile(res.coreSchema, {
          ...lastOptionsRef.current,
          schemaVersion: lastOptionsRef.current?.schemaVersion ?? res.schemaVersion,
        });
      } else {
        uiSchemaRef.current = undefined;
        engine.compile(lastSchemaRef.current, lastOptionsRef.current);
      }
      bumpEngineVersion(engine);
      setValidations(engine.validateAll());
      setVersion((v) => v + 1);
    }

    const unsub = engine.subscribe((cs) => {
      bumpEngineVersion(engine, cs);
      setChangeSet(cs);
      setValidations(engine.validateAll());
      setVersion((v) => v + 1);
    });
    const unsubVal = engine.subscribeToValidations((results) => {
      setValidations(results);
    });

    // Sync in case a child useEffect mutated the engine before parent useEffect subscribed
    if (engine.isCompiled()) {
      setValidations(engine.validateAll());
      setVersion((v) => v + 1);
    }

    return () => {
      unsub();
      unsubVal();
    };
  }, [engine]);

  const compile = useCallback(
    (
      schema: EavSchema | AuthoringSchema,
      compileOpts?: CompileOptions & SchemaTransformOptions,
    ) => {
      lastSchemaRef.current = schema;
      lastOptionsRef.current = compileOpts;
      lastStateRef.current = null;
      destroyedRef.current = false;
      if (isAuthoringSchema(schema)) {
        const res = new SchemaTransform(compileOpts).transform(schema);
        uiSchemaRef.current = res.uiSchema;
        engine.compile(res.coreSchema, {
          ...compileOpts,
          schemaVersion: compileOpts?.schemaVersion ?? res.schemaVersion,
        });
      } else {
        uiSchemaRef.current = undefined;
        engine.compile(schema, compileOpts);
      }
      bumpEngineVersion(engine);
      setValidations(engine.validateAll());
      setVersion((v) => v + 1);
    },
    [engine],
  );

  const registerValidator = useCallback(
    (name: string, validate: CustomValidatorFn) => {
      engine.registerValidator(name, validate);
    },
    [engine],
  );

  const registerPlugin = useCallback(
    (plugin: EavPlugin) => {
      engine.registerPlugin(plugin);
    },
    [engine],
  );

  const resolveUiField = useCallback((path: string): AuthoringField | undefined => {
    return lookupUiField(uiSchemaRef.current, path);
  }, []);

  const syncAfterMutation = useCallback(
    (cs: ChangeSet): ChangeSet => {
      bumpEngineVersion(engine, cs);
      setChangeSet(cs);
      setValidations(engine.validateAll());
      setVersion((v) => v + 1);
      return cs;
    },
    [engine],
  );

  const dispatch = useCallback(
    (command: ActionCommand) => syncAfterMutation(engine.dispatch(command)),
    [engine, syncAfterMutation],
  );

  const setValue = useCallback(
    (path: string, value: EngineValue) => {
      syncAfterMutation(
        engine.dispatch({ type: 'SET_VALUE', path, payload: value, origin: 'USER' }),
      );
    },
    [engine, syncAfterMutation],
  );

  const batch = useCallback(
    (fn: (dispatch: (cmd: ActionCommand) => void) => void) => syncAfterMutation(engine.batch(fn)),
    [engine, syncAfterMutation],
  );

  const appendItem = useCallback(
    (path: string, overrides?: Record<string, EngineValue>) =>
      syncAfterMutation(engine.appendItem(path, overrides)),
    [engine, syncAfterMutation],
  );

  const removeItem = useCallback(
    (path: string, index: number) => syncAfterMutation(engine.removeItem(path, index)),
    [engine, syncAfterMutation],
  );

  const importState = useCallback(
    (state: ExportedEngineState) => syncAfterMutation(engine.importState(state)),
    [engine, syncAfterMutation],
  );

  const getValue = useCallback(
    (path: string): EngineValue | undefined => {
      const node = engine.getBlackboard().get(path);
      return node?.kind === 'value' ? node.value : undefined;
    },
    [engine],
  );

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
    schemaVersion: engine.getSchemaVersion(),
    uiSchema: uiSchemaRef.current,
    resolveUiField,
    compile,
    registerValidator,
    registerPlugin,
    dispatch,
    setValue,
    batch,
    getValue,
    snapshot,
    changeSet,
    visibility,
    validations,
    explain: (path: string) => engine.explain(path),
    exportState: () => engine.exportState(),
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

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
} from '@aliifsoftware/eav-core';
import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from 'react';

import { bumpEngineVersion, getEngineSnapshot, subscribeEngine } from './engine-version';

export { getEngineSnapshot, subscribeEngine } from './engine-version';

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

interface EngineSnapshot {
  version: number;
  changeSet: ChangeSet | null;
  validations: ValidationResult[];
}

const EMPTY_SNAPSHOT: EngineSnapshot = { version: 0, changeSet: null, validations: [] };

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

/** Thin React hook around EavEngineWithValidation. One engine instance per hook call. */
export function useEavEngine(
  initialSchema?: EavSchema | AuthoringSchema,
  options?: CompileOptions & SchemaTransformOptions,
): UseEavEngineResult {
  const engineRef = useRef<EavEngineWithValidation | null>(null);
  const lastSchemaRef = useRef<EavSchema | AuthoringSchema | undefined>(initialSchema);
  const lastOptionsRef = useRef<(CompileOptions & SchemaTransformOptions) | undefined>(options);
  const uiSchemaRef = useRef<AuthoringSchema | undefined>(undefined);
  const snapshotRef = useRef<EngineSnapshot | null>(null);
  const lastPublishedChangeSetRef = useRef<ChangeSet | null>(null);

  if (!engineRef.current) {
    const engine = new EavEngineWithValidation();
    if (initialSchema) {
      if (isAuthoringSchema(initialSchema)) {
        const result = new SchemaTransform(options).transform(initialSchema);
        uiSchemaRef.current = result.uiSchema;
        engine.compile(result.coreSchema, {
          ...options,
          schemaVersion: options?.schemaVersion ?? result.schemaVersion,
        });
      } else {
        uiSchemaRef.current = undefined;
        engine.compile(initialSchema, options);
      }
      bumpEngineVersion(engine);
    }
    engineRef.current = engine;
  }

  const engine = engineRef.current;

  if (snapshotRef.current === null) {
    snapshotRef.current = engine.isCompiled()
      ? {
          version: getEngineSnapshot(engine),
          changeSet: null,
          validations: engine.validateAll(),
        }
      : { ...EMPTY_SNAPSHOT };
  }

  const publishSnapshot = useCallback(
    (changeSet: ChangeSet) => {
      if (changeSet === lastPublishedChangeSetRef.current) return;
      lastPublishedChangeSetRef.current = changeSet;
      bumpEngineVersion(engine, changeSet);
      snapshotRef.current = {
        version: getEngineSnapshot(engine),
        changeSet,
        validations: engine.validateAll(),
      };
    },
    [engine],
  );

  const subscribe = useCallback(
    (onStoreChange: () => void) =>
      engine.subscribe((changeSet) => {
        publishSnapshot(changeSet);
        onStoreChange();
      }),
    [engine, publishSnapshot],
  );

  const getSnapshot = useCallback(() => snapshotRef.current as EngineSnapshot, [engine]);
  const getServerSnapshot = useCallback(() => EMPTY_SNAPSHOT, []);
  const storeSnapshot = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  useEffect(() => {
    if (engine.isCompiled() || !lastSchemaRef.current) return;
    const schema = lastSchemaRef.current;
    const compileOptions = lastOptionsRef.current;
    if (isAuthoringSchema(schema)) {
      const result = new SchemaTransform(compileOptions).transform(schema);
      uiSchemaRef.current = result.uiSchema;
      engine.compile(result.coreSchema, {
        ...compileOptions,
        schemaVersion: compileOptions?.schemaVersion ?? result.schemaVersion,
      });
    } else {
      uiSchemaRef.current = undefined;
      engine.compile(schema, compileOptions);
    }
    bumpEngineVersion(engine);
    snapshotRef.current = {
      version: getEngineSnapshot(engine),
      changeSet: null,
      validations: engine.validateAll(),
    };
  }, [engine]);

  const compile = useCallback(
    (
      schema: EavSchema | AuthoringSchema,
      compileOpts?: CompileOptions & SchemaTransformOptions,
    ) => {
      lastSchemaRef.current = schema;
      lastOptionsRef.current = compileOpts;
      if (isAuthoringSchema(schema)) {
        const result = new SchemaTransform(compileOpts).transform(schema);
        uiSchemaRef.current = result.uiSchema;
        engine.compile(result.coreSchema, {
          ...compileOpts,
          schemaVersion: compileOpts?.schemaVersion ?? result.schemaVersion,
        });
      } else {
        uiSchemaRef.current = undefined;
        engine.compile(schema, compileOpts);
      }
      bumpEngineVersion(engine);
      snapshotRef.current = {
        version: getEngineSnapshot(engine),
        changeSet: null,
        validations: engine.validateAll(),
      };
    },
    [engine],
  );

  const registerValidator = useCallback(
    (name: string, validate: CustomValidatorFn) => engine.registerValidator(name, validate),
    [engine],
  );

  const registerPlugin = useCallback(
    (plugin: EavPlugin) => engine.registerPlugin(plugin),
    [engine],
  );

  const resolveUiField = useCallback(
    (path: string): AuthoringField | undefined => lookupUiField(uiSchemaRef.current, path),
    [],
  );

  const dispatch = useCallback(
    (command: ActionCommand) => {
      const changeSet = engine.dispatch(command);
      publishSnapshot(changeSet);
      return changeSet;
    },
    [engine, publishSnapshot],
  );

  const setValue = useCallback(
    (path: string, value: EngineValue) => {
      const changeSet = engine.dispatch({
        type: 'SET_VALUE',
        path,
        payload: value,
        origin: 'USER',
      });
      publishSnapshot(changeSet);
    },
    [engine, publishSnapshot],
  );

  const batch = useCallback(
    (fn: (dispatch: (cmd: ActionCommand) => void) => void) => {
      const changeSet = engine.batch(fn);
      publishSnapshot(changeSet);
      return changeSet;
    },
    [engine, publishSnapshot],
  );

  const appendItem = useCallback(
    (path: string, overrides?: Record<string, EngineValue>) => {
      const changeSet = engine.appendItem(path, overrides);
      publishSnapshot(changeSet);
      return changeSet;
    },
    [engine, publishSnapshot],
  );

  const removeItem = useCallback(
    (path: string, index: number) => {
      const changeSet = engine.removeItem(path, index);
      publishSnapshot(changeSet);
      return changeSet;
    },
    [engine, publishSnapshot],
  );

  const importState = useCallback(
    (state: ExportedEngineState) => {
      const changeSet = engine.importState(state);
      publishSnapshot(changeSet);
      return changeSet;
    },
    [engine, publishSnapshot],
  );

  const getValue = useCallback(
    (path: string): EngineValue | undefined => {
      const node = engine.getBlackboard().get(path);
      return node?.kind === 'value' ? node.value : undefined;
    },
    [engine],
  );

  const snapshot = useMemo(() => {
    void storeSnapshot.version;
    if (!engine.isCompiled()) return {};
    return engine.getBlackboard().snapshot() as Record<string, unknown>;
  }, [engine, storeSnapshot.version]);

  const visibility = useMemo(() => {
    void storeSnapshot.version;
    if (!engine.isCompiled()) return {};
    return engine.evaluateVisibility();
  }, [engine, storeSnapshot.version]);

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
    changeSet: storeSnapshot.changeSet,
    visibility,
    validations: storeSnapshot.validations,
    explain: (path: string) => engine.explain(path),
    exportState: () => engine.exportState(),
    importState,
    appendItem,
    removeItem,
    engine,
  };
}

export function useEngineVersion(engine: EavEngineWithValidation): number {
  const subscribe = useCallback(
    (onStoreChange: () => void) => subscribeEngine(engine, onStoreChange),
    [engine],
  );
  const getSnapshot = useCallback(() => getEngineSnapshot(engine), [engine]);
  return useSyncExternalStore(subscribe, getSnapshot, () => 0);
}

import {
  ActionCommand,
  AuthoringField,
  AuthoringSchema,
  ChangeSet,
  CommandOrigin,
  CommandType,
  CompileOptions,
  CustomValidatorFn,
  EavEngineWithValidation,
  EavFunctionRegistration,
  EavPlugin,
  EavSchema,
  EngineValue,
  ExportedEngineState,
  FieldExplanation,
  FunctionArity,
  FunctionCallback,
  FunctionRegistrationOptions,
  SchemaTransform,
  SchemaTransformOptions,
  ValidationResult,
  isAuthoringSchema,
} from '@aliifsoftware/eav-core';
import { useCallback, useMemo, useState, useSyncExternalStore } from 'react';

import {
  getEngineSnapshot,
  getEngineStoreSnapshot,
  notifyEngineListeners,
  publishEngineStoreSnapshot,
  publishIfUnpublishedChange,
  publishValidationStoreSnapshot,
  registerEngineNotifier,
  subscribeEngine,
} from './engine-version';

export { getEngineStoreSnapshot, subscribeEngine } from './engine-version';

export type { EavFunctionRegistration } from '@aliifsoftware/eav-core';

export interface UseEavEngineOptions extends CompileOptions, SchemaTransformOptions {
  readonly functions?: readonly EavFunctionRegistration[];
  readonly validators?: Readonly<Record<string, CustomValidatorFn>>;
  readonly plugins?: readonly EavPlugin[];
}

export interface UseEavEngineResult {
  compiled: boolean;
  schemaVersion: string | undefined;
  uiSchema: AuthoringSchema | undefined;
  resolveUiField: (path: string) => AuthoringField | undefined;
  compile: (schema: EavSchema | AuthoringSchema, options?: UseEavEngineOptions) => void;
  registerFunction: (
    name: string,
    arity: FunctionArity,
    evaluate: FunctionCallback,
    options?: FunctionRegistrationOptions,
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
  validations: readonly ValidationResult[];
  explain: (path: string) => FieldExplanation;
  exportState: () => ExportedEngineState;
  importState: (state: ExportedEngineState) => ChangeSet;
  appendItem: (path: string, overrides?: Record<string, EngineValue>) => ChangeSet;
  removeItem: (path: string, index: number) => ChangeSet;
  engine: EavEngineWithValidation;
}

const uiSchemas = new WeakMap<EavEngineWithValidation, AuthoringSchema | undefined>();

function lookupUiField(
  schema: AuthoringSchema | undefined,
  path: string,
): AuthoringField | undefined {
  if (!schema) return undefined;
  const normalizedPath = path.replace(/\[\d+\]/g, '');
  const parts = normalizedPath.split('.');
  let current: AuthoringField | undefined;
  let fields: Record<string, AuthoringField> | undefined = schema.fields;
  for (const part of parts) {
    current = fields?.[part];
    if (!current) return undefined;
    const itemSchema: AuthoringSchema | string | undefined = current.collection?.itemSchema;
    fields = itemSchema && typeof itemSchema === 'object' ? itemSchema.fields : current.fields;
  }
  return current;
}

function registerEngineExtensions(
  target: EavEngineWithValidation,
  options?: UseEavEngineOptions,
): void {
  if (!options) return;
  if (options.functions) {
    for (const fn of options.functions) {
      target.registerFunction(
        fn.name,
        fn.arity,
        fn.evaluate,
        fn.pure !== undefined ? { pure: fn.pure } : undefined,
      );
    }
  }
  if (options.validators) {
    for (const [name, validate] of Object.entries(options.validators)) {
      target.registerValidator(name, validate);
    }
  }
  if (options.plugins) {
    for (const plugin of options.plugins) {
      target.registerPlugin(plugin);
    }
  }
}

/**
 * Thin React hook around EavEngineWithValidation. One engine per hook call, no render-time ref
 * writes.
 */
export function useEavEngine(
  initialSchema?: EavSchema | AuthoringSchema,
  options?: UseEavEngineOptions,
): UseEavEngineResult {
  const [engine] = useState(() => {
    const created = new EavEngineWithValidation();
    registerEngineExtensions(created, options);
    if (initialSchema) {
      if (isAuthoringSchema(initialSchema)) {
        const result = new SchemaTransform(options).transform(initialSchema);
        uiSchemas.set(created, result.uiSchema);
        created.compile(result.coreSchema, {
          ...options,
          schemaVersion: options?.schemaVersion ?? result.schemaVersion,
        });
      } else {
        uiSchemas.set(created, undefined);
        created.compile(initialSchema, options);
      }
    }
    publishEngineStoreSnapshot(created, null);
    return created;
  });

  const subscribe = useCallback(
    (onStoreChange: () => void) => {
      const unsubNotifier = registerEngineNotifier(engine, onStoreChange);
      const unsubState = engine.subscribe((changeSet) => {
        publishEngineStoreSnapshot(engine, changeSet);
        onStoreChange();
      });
      const unsubValidation = engine.subscribeToValidations(() => {
        publishValidationStoreSnapshot(engine);
        onStoreChange();
      });
      const unsubCompile = engine.subscribeToCompiles(() => {
        publishEngineStoreSnapshot(engine, null);
        onStoreChange();
      });
      return () => {
        unsubNotifier();
        unsubState();
        unsubValidation();
        unsubCompile();
      };
    },
    [engine],
  );
  const getSnapshot = useCallback(() => getEngineStoreSnapshot(engine), [engine]);
  const storeSnapshot = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

  const compile = useCallback(
    (schema: EavSchema | AuthoringSchema, compileOpts?: UseEavEngineOptions) => {
      registerEngineExtensions(engine, compileOpts);
      if (isAuthoringSchema(schema)) {
        const result = new SchemaTransform(compileOpts).transform(schema);
        uiSchemas.set(engine, result.uiSchema);
        engine.compile(result.coreSchema, {
          ...compileOpts,
          schemaVersion: compileOpts?.schemaVersion ?? result.schemaVersion,
        });
      } else {
        uiSchemas.set(engine, undefined);
        engine.compile(schema, compileOpts);
      }
      publishEngineStoreSnapshot(engine, null);
      notifyEngineListeners(engine);
    },
    [engine],
  );

  const registerFunction = useCallback(
    (
      name: string,
      arity: FunctionArity,
      evaluate: FunctionCallback,
      registrationOptions?: FunctionRegistrationOptions,
    ) => engine.registerFunction(name, arity, evaluate, registrationOptions),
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
    (path: string) => lookupUiField(uiSchemas.get(engine), path),
    [engine],
  );
  const dispatch = useCallback(
    (command: ActionCommand) => {
      const changeSet = engine.dispatch(command);
      publishIfUnpublishedChange(engine, changeSet);
      return changeSet;
    },
    [engine],
  );
  const setValue = useCallback(
    (path: string, value: EngineValue) => {
      const changeSet = engine.dispatch({
        type: CommandType.SetValue,
        path,
        payload: value,
        origin: CommandOrigin.User,
      });
      publishIfUnpublishedChange(engine, changeSet);
    },
    [engine],
  );
  const batch = useCallback(
    (fn: (dispatch: (cmd: ActionCommand) => void) => void) => {
      const changeSet = engine.batch(fn);
      publishIfUnpublishedChange(engine, changeSet);
      return changeSet;
    },
    [engine],
  );
  const appendItem = useCallback(
    (path: string, overrides?: Record<string, EngineValue>) => {
      const changeSet = engine.appendItem(path, overrides);
      publishIfUnpublishedChange(engine, changeSet);
      return changeSet;
    },
    [engine],
  );
  const removeItem = useCallback(
    (path: string, index: number) => {
      const changeSet = engine.removeItem(path, index);
      publishIfUnpublishedChange(engine, changeSet);
      return changeSet;
    },
    [engine],
  );
  const importState = useCallback(
    (state: ExportedEngineState) => {
      const changeSet = engine.importState(state);
      publishIfUnpublishedChange(engine, changeSet);
      return changeSet;
    },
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

  const snapshot = useMemo(() => {
    void storeSnapshot.version;
    return engine.isCompiled()
      ? (engine.getBlackboard().snapshot() as Record<string, unknown>)
      : {};
  }, [engine, storeSnapshot.version]);
  const visibility = useMemo(() => {
    void storeSnapshot.version;
    return engine.isCompiled() ? engine.evaluateVisibility() : {};
  }, [engine, storeSnapshot.version]);

  return {
    compiled: engine.isCompiled(),
    schemaVersion: engine.getSchemaVersion(),
    uiSchema: uiSchemas.get(engine),
    resolveUiField,
    compile,
    registerFunction,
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
    explain,
    exportState,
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
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

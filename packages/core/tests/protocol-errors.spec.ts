import { describe, expect, it } from 'vitest';

import {
  ArityKind,
  CommandOrigin,
  CommandType,
  DependencyGraph,
  EavEngine,
  EavProtocolError,
  EavValidation,
  EngineHistory,
  ErrorCode,
  InMemoryBlackboard,
  SchemaTransform,
  TransactionCoordinator,
  applyMigrations,
} from '../src';

function expectProtocolError(fn: () => unknown, code: ErrorCode, messageMatch?: RegExp): void {
  let caught: unknown;
  try {
    fn();
  } catch (err) {
    caught = err;
  }
  expect(caught).toBeInstanceOf(EavProtocolError);
  const protocolError = caught as EavProtocolError;
  expect(protocolError.code).toBe(code);
  if (messageMatch) {
    expect(protocolError.message).toMatch(messageMatch);
  }
}

describe('Unified EavProtocolError contract', () => {
  it('throws EngineNotCompiled across uncompiled engine and history operations', () => {
    const engine = new EavEngine();
    const history = new EngineHistory(engine);

    expectProtocolError(
      () =>
        engine.dispatch({
          type: CommandType.SetValue,
          path: 'a',
          payload: 1,
          origin: CommandOrigin.User,
        }),
      ErrorCode.EngineNotCompiled,
      /Engine not compiled/,
    );
    expectProtocolError(() => engine.batch(() => {}), ErrorCode.EngineNotCompiled);
    expectProtocolError(() => engine.execute([]), ErrorCode.EngineNotCompiled);
    expectProtocolError(() => engine.isFieldVisible('a'), ErrorCode.EngineNotCompiled);
    expectProtocolError(() => engine.evaluateVisibility(), ErrorCode.EngineNotCompiled);
    expectProtocolError(() => engine.explain('a'), ErrorCode.EngineNotCompiled);
    expectProtocolError(() => engine.exportState(), ErrorCode.EngineNotCompiled);
    expectProtocolError(
      () => engine.importState({ version: 1, values: {}, errors: {} }),
      ErrorCode.EngineNotCompiled,
    );
    expectProtocolError(() => engine.appendItem('items'), ErrorCode.EngineNotCompiled);
    expectProtocolError(() => engine.removeItem('items', 0), ErrorCode.EngineNotCompiled);
    expectProtocolError(
      () => engine.removeItemByKey('items', 'row-1'),
      ErrorCode.EngineNotCompiled,
    );
    expectProtocolError(() => history.attach(), ErrorCode.EngineNotCompiled);
  });

  it('throws typed compile errors for syntax, undefined identifier, and cycles', () => {
    const syntaxEngine = new EavEngine();
    expectProtocolError(
      () => syntaxEngine.compile({ a: { rule: '' } }),
      ErrorCode.CompileInvalidSyntax,
    );
    expectProtocolError(
      () => syntaxEngine.compile({ a: { value: 1 }, b: { rule: 'a +' } }),
      ErrorCode.CompileInvalidSyntax,
    );

    const undefEngine = new EavEngine();
    expectProtocolError(
      () => undefEngine.compile({ b: { rule: 'missing + 1' } }),
      ErrorCode.CompileUndefinedIdentifier,
    );

    const cycleEngine = new EavEngine();
    expectProtocolError(
      () => cycleEngine.compile({ a: { rule: 'b + 1' }, b: { rule: 'a + 1' } }),
      ErrorCode.CompileCycleDetected,
    );

    const graph = new DependencyGraph();
    graph.register('a', ['b']);
    graph.register('b', ['a']);
    expectProtocolError(() => graph.getExecutionPlan(['a']), ErrorCode.CompileCycleDetected);
  });

  it('throws typed metadata, state version, and read-only blackboard errors', () => {
    const engine = new EavEngine();
    engine.compile({ a: { value: 1 } });

    expectProtocolError(
      () =>
        engine.importState({
          version: 99 as unknown as 1,
          values: {},
          errors: {},
        }),
      ErrorCode.UnsupportedStateVersion,
      /Unsupported state version/,
    );

    expectProtocolError(
      () => engine.appendItem('notACollection'),
      ErrorCode.CompileInvalidMetadata,
    );
    expectProtocolError(
      () =>
        engine.dispatch({
          type: CommandType.PatchMetadata,
          path: 'a',
          payload: { rule: '' },
          origin: CommandOrigin.User,
        }),
      ErrorCode.CompileInvalidMetadata,
    );

    const blackboard = engine.getBlackboard();
    expectProtocolError(
      () => blackboard.set('a', { kind: 'value', value: 2 }),
      ErrorCode.ReadOnlyBlackboard,
    );
    expectProtocolError(() => blackboard.delete('a'), ErrorCode.ReadOnlyBlackboard);
  });

  it('throws typed transaction coordinator misuse errors', () => {
    const coordinator = new TransactionCoordinator(new InMemoryBlackboard());

    expectProtocolError(() => coordinator.commit(), ErrorCode.NoActiveTransaction);
    expectProtocolError(() => coordinator.rollback(), ErrorCode.NoActiveTransaction);
    expectProtocolError(
      () =>
        coordinator.applyCommand({
          type: CommandType.SetValue,
          path: 'a',
          payload: 1,
          origin: CommandOrigin.User,
        }),
      ErrorCode.NoActiveTransaction,
    );

    coordinator.begin();
    expectProtocolError(() => coordinator.begin(), ErrorCode.TransactionAlreadyActive);
    coordinator.rollback();
  });

  it('throws typed registry, validator, schema transform, migration, and derivation errors', () => {
    const engine = new EavEngine();
    const validation = new EavValidation(engine);
    engine.registerFunction('DOUBLE', { kind: ArityKind.Exact, count: 1 }, ([v]) => Number(v) * 2);

    expectProtocolError(
      () =>
        engine.registerFunction(
          'DOUBLE',
          { kind: ArityKind.Exact, count: 1 },
          ([v]) => Number(v) * 2,
        ),
      ErrorCode.DuplicateFunction,
    );
    expectProtocolError(
      () => validation.registerValidator('   ', () => true),
      ErrorCode.InvalidValidatorName,
    );

    engine.compile({ a: { value: 1 } });
    expectProtocolError(
      () =>
        engine.registerFunction(
          'TRIPLE',
          { kind: ArityKind.Exact, count: 1 },
          ([v]) => Number(v) * 3,
        ),
      ErrorCode.RegistryFrozen,
    );

    const transform = new SchemaTransform();
    expectProtocolError(
      () => transform.transform({ version: '', fields: {} }),
      ErrorCode.InvalidSchemaVersion,
    );
    expectProtocolError(
      () =>
        transform.transform({
          version: '1.0',
          fields: { 'bad.key': { type: 'text', value: '' } },
        }),
      ErrorCode.CompileInvalidMetadata,
    );
    expectProtocolError(
      () =>
        transform.transform({
          version: '1.0',
          fields: { items: { type: 'collection', collection: { itemSchema: 'MissingRef' } } },
        }),
      ErrorCode.CompileInvalidMetadata,
    );

    expectProtocolError(
      () => applyMigrations({ version: 1, values: {}, errors: {} }, {}, '2.0', []),
      ErrorCode.MigrationError,
    );

    const pluginEngine = new EavEngine();
    pluginEngine.registerPlugin({
      name: 'infinite-derive',
      init() {},
      deriveCommands(cmd) {
        if (cmd.type === CommandType.SetValue) {
          return [
            {
              type: CommandType.SetValue,
              path: 'a',
              payload: Number(cmd.payload) + 1,
              origin: CommandOrigin.System,
            },
          ];
        }
        return [];
      },
      onDestroy() {},
    });
    pluginEngine.compile({ a: { value: 0 } });
    expectProtocolError(
      () =>
        pluginEngine.dispatch({
          type: CommandType.SetValue,
          path: 'a',
          payload: 1,
          origin: CommandOrigin.User,
        }),
      ErrorCode.MaxDerivationPassesExceeded,
    );
  });
});

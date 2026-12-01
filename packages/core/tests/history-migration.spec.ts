import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

import { CommandOrigin, CommandType, ErrorCode, MigrationPolicyKind } from '../src/constants';
import { EavEngine } from '../src/core/engine';
import { EngineHistory } from '../src/core/history';
import { applyMigrations, ensureDefault, renamePath } from '../src/core/migration';
import { existingCollectionIndices } from '../src/core/state-io';

describe('EngineHistory', () => {
  let engine: EavEngine;
  let history: EngineHistory;

  beforeEach(() => {
    engine = new EavEngine();
    engine.compile({
      a: { value: 1 },
      b: { value: 2 },
      sum: { rule: 'a + b' },
    });
    history = new EngineHistory(engine);
    history.attach();
  });

  afterEach(() => {
    history.detach();
    engine.destroy();
  });

  it('undoes and redoes value edits', () => {
    engine.dispatch({
      type: CommandType.SetValue,
      path: 'a',
      payload: 10,
      origin: CommandOrigin.User,
    });
    expect(engine.getBlackboard().get('sum')).toMatchObject({ kind: 'value', value: 12 });

    expect(history.canUndo()).toBe(true);
    history.undo();
    expect(engine.getBlackboard().get('a')).toMatchObject({ kind: 'value', value: 1 });
    expect(engine.getBlackboard().get('sum')).toMatchObject({ kind: 'value', value: 3 });

    expect(history.canRedo()).toBe(true);
    history.redo();
    expect(engine.getBlackboard().get('a')).toMatchObject({ kind: 'value', value: 10 });
    expect(engine.getBlackboard().get('sum')).toMatchObject({ kind: 'value', value: 12 });
  });

  it('undoes and redoes collection row additions and removals', () => {
    const e = new EavEngine();
    e.compile({
      items: { collection: { itemSchema: { name: { value: 'Item' } } } },
      count: { rule: 'COUNT(items[*].name)' },
    });
    const h = new EngineHistory(e);
    h.attach();

    e.appendItem('items', { name: 'A' });
    expect(existingCollectionIndices(e.getSchema(), 'items')).toEqual([0]);
    h.undo();
    expect(existingCollectionIndices(e.getSchema(), 'items')).toEqual([]);
    h.redo();
    expect(existingCollectionIndices(e.getSchema(), 'items')).toEqual([0]);

    e.appendItem('items', { name: 'B' });
    e.removeItem('items', 0);
    expect(existingCollectionIndices(e.getSchema(), 'items')).toEqual([1]);

    h.undo();
    expect(existingCollectionIndices(e.getSchema(), 'items')).toEqual([0, 1]);
    expect(e.getBlackboard().get('items[0].name')).toMatchObject({ kind: 'value', value: 'A' });
    expect(e.getBlackboard().get('count')).toMatchObject({ kind: 'value', value: 2 });

    h.detach();
    e.destroy();
  });

  it('throws when attaching to an uncompiled engine', () => {
    const uncompiled = new EavEngine();
    const h = new EngineHistory(uncompiled);
    expect(() => h.attach()).toThrow('Engine not compiled. Call compile() first.');
    uncompiled.destroy();
  });

  it('undoes newly-set optional scalar field and deleted default scalar field', () => {
    const e = new EavEngine();
    e.compile({
      a: { value: 5 },
      optionalNote: {},
    });
    const h = new EngineHistory(e);
    h.attach();

    e.dispatch({
      type: CommandType.SetValue,
      path: 'optionalNote',
      payload: 'added',
      origin: CommandOrigin.User,
    });
    expect(e.getBlackboard().get('optionalNote')).toEqual({ kind: 'value', value: 'added' });

    h.undo();
    expect(e.getBlackboard().get('optionalNote')).toBeUndefined();

    e.dispatch({ type: CommandType.Delete, path: 'a', origin: CommandOrigin.User });
    expect(e.getBlackboard().get('a')).toBeUndefined();

    h.undo();
    expect(e.getBlackboard().get('a')).toEqual({ kind: 'value', value: 5 });

    h.detach();
    e.destroy();
  });

  it('clears history atomically on recompile under the beta.4 schema history policy', () => {
    engine.dispatch({
      type: CommandType.SetValue,
      path: 'a',
      payload: 5,
      origin: CommandOrigin.User,
    });
    expect(history.canUndo()).toBe(true);

    engine.compile({ a: { value: 1 } });
    expect(history.canUndo()).toBe(false);
    expect(history.canRedo()).toBe(false);
    expect(history.depth()).toEqual({ undo: 0, redo: 0 });

    history.migrate({ kind: MigrationPolicyKind.Clear });
    expect(history.canUndo()).toBe(false);
  });

  it('keeps a manual attach alive after a temporary subscriber unmounts', () => {
    const unsubscribe = history.subscribe(vi.fn());
    unsubscribe();

    engine.dispatch({
      type: CommandType.SetValue,
      path: 'a',
      payload: 7,
      origin: CommandOrigin.User,
    });
    expect(history.canUndo()).toBe(true);
  });

  it('does not notify a new subscriber synchronously during subscribe', () => {
    const fresh = new EngineHistory(engine);
    const listener = vi.fn();
    const unsubscribe = fresh.subscribe(listener);

    expect(listener).not.toHaveBeenCalled();
    unsubscribe();
  });

  it('attaches when compile happens after subscribe', () => {
    const deferredEngine = new EavEngine();
    const deferred = new EngineHistory(deferredEngine);
    const unsubscribe = deferred.subscribe(vi.fn());

    deferredEngine.compile({ a: { value: 1 } });
    deferredEngine.dispatch({
      type: CommandType.SetValue,
      path: 'a',
      payload: 2,
      origin: CommandOrigin.User,
    });

    expect(deferred.getSnapshot().canUndo).toBe(true);
    expect(deferred.undo()).toBe(true);
    expect(deferredEngine.getBlackboard().get('a')).toMatchObject({ kind: 'value', value: 1 });

    unsubscribe();
    deferredEngine.destroy();
  });

  it('notifies subscribers with a cached history snapshot', () => {
    const listener = vi.fn();
    const unsubscribe = history.subscribe(listener);

    expect(history.getSnapshot().canUndo).toBe(false);
    engine.dispatch({
      type: CommandType.SetValue,
      path: 'a',
      payload: 5,
      origin: CommandOrigin.User,
    });

    expect(listener).toHaveBeenCalled();
    expect(history.getSnapshot().canUndo).toBe(true);
    unsubscribe();
  });
});

describe('applyMigrations', () => {
  it('renames paths across versions', () => {
    const result = applyMigrations(
      { version: 1, values: { oldPrice: 42 }, errors: {} },
      { price: { value: 0 } },
      '1.0',
      '2.0',
      [
        {
          from: '1.0',
          to: '2.0',
          migrate: (s) => renamePath(s, 'oldPrice', 'price'),
        },
      ],
    );
    expect(result.steps).toEqual(['1.0→2.0']);
    expect(result.state.values['price']).toBe(42);
    expect(result.state.values['oldPrice']).toBeUndefined();
  });

  it('injects defaults', () => {
    const result = applyMigrations(
      { version: 1, values: {}, errors: {} },
      { taxRate: { value: 0.08 } },
      '1.0',
      '1.1',
      [
        {
          from: '1.0',
          to: '1.1',
          migrate: (s) => ensureDefault(s, 'taxRate', 0.08),
        },
      ],
    );
    expect(result.state.values['taxRate']).toBe(0.08);
  });

  it('throws when a step is missing', () => {
    expect(() =>
      applyMigrations({ version: 1, values: {}, errors: {} }, {}, '1.0', '3.0', [
        { from: '1.0', to: '2.0', migrate: (s) => s },
      ]),
    ).toThrow(/No migration path/);
  });

  it('deep-clones array values during migration', () => {
    const sourceArray = ['a', 'b'];
    const initial = { version: 1 as const, values: { list: sourceArray }, errors: {} };
    const result = applyMigrations(initial, {}, '1.0', '2.0', [
      {
        from: '1.0',
        to: '2.0',
        migrate: (s) => ensureDefault(s, 'otherList', ['x']),
      },
    ]);
    (result.state.values['list'] as string[]).push('c');
    expect(sourceArray).toEqual(['a', 'b']);
  });

  it('automatically infers source version from state.schemaVersion and stamps target schemaVersion', () => {
    const engine = new EavEngine();
    engine.compile({
      version: '1.0',
      fields: {
        oldPrice: { type: 'number', value: 99 },
      },
    });
    const exported = engine.exportState();
    expect(exported.schemaVersion).toBe('1.0');

    const migrated = applyMigrations(exported, { price: { value: 0 } }, '2.0', [
      {
        from: '1.0',
        to: '2.0',
        migrate: (s) => renamePath(s, 'oldPrice', 'price'),
      },
    ]);
    expect(migrated.from).toBe('1.0');
    expect(migrated.to).toBe('2.0');
    expect(migrated.state.schemaVersion).toBe('2.0');
    expect(migrated.state.values['price']).toBe(99);
    engine.destroy();
  });

  it('invokes EavPlugin onCompile, deriveCommands, and afterTransaction hooks', () => {
    const engine = new EavEngine();
    const events: string[] = [];

    engine.registerPlugin({
      name: 'audit-plugin',
      init: () => events.push('init'),
      onCompile: () => events.push('onCompile'),
      deriveCommands: (cmd) => {
        events.push(`derive:${cmd.type}:${cmd.path}`);
        if (cmd.type === CommandType.SetValue && cmd.path === 'a' && cmd.payload === 3) {
          return [
            { type: CommandType.SetValue, path: 'a', payload: 30, origin: CommandOrigin.System },
          ];
        }
        return [];
      },
      afterTransaction: (cs) => {
        events.push(`after:${Object.keys(cs.changes).join(',')}`);
      },
      onDestroy: () => events.push('onDestroy'),
    });

    engine.compile({ a: { value: 1 } });
    engine.dispatch({
      type: CommandType.SetValue,
      path: 'a',
      payload: 3,
      origin: CommandOrigin.User,
    });
    expect(engine.getBlackboard().get('a')).toEqual({ kind: 'value', value: 30 });
    engine.destroy();

    expect(events).toEqual([
      'init',
      'onCompile',
      'derive:SET_VALUE:a',
      'derive:SET_VALUE:a',
      'after:a',
      'onDestroy',
    ]);
  });

  it('rejects undo when a snapshot schema version differs from the engine', () => {
    const e = new EavEngine();
    e.compile({
      version: '1.0',
      fields: { a: { type: 'text', value: 'x' } },
    });
    const h = new EngineHistory(e);
    h.attach();

    e.dispatch({ type: CommandType.SetValue, path: 'a', payload: 'y', origin: CommandOrigin.User });
    h.migrate({
      kind: MigrationPolicyKind.Transform,
      transform: (state) => ({ ...state, schemaVersion: '2.0' }),
    });

    expect(() => h.undo()).toThrow(ErrorCode.HistorySchemaVersionMismatch);
    h.detach();
    e.destroy();
  });

  it('keeps the undo stack intact when undo hits a version mismatch', () => {
    const e = new EavEngine();
    e.compile({ version: '1.0', fields: { a: { type: 'text', value: 'x' } } });
    const h = new EngineHistory(e);
    h.attach();

    e.dispatch({ type: CommandType.SetValue, path: 'a', payload: 'y', origin: CommandOrigin.User });
    const before = h.depth();
    h.migrate({
      kind: MigrationPolicyKind.Transform,
      transform: (state) => ({ ...state, schemaVersion: '2.0' }),
    });

    expect(() => h.undo()).toThrow(ErrorCode.HistorySchemaVersionMismatch);
    expect(h.depth()).toEqual(before);
    expect(h.canUndo()).toBe(true);
    expect(h.canRedo()).toBe(false);

    h.detach();
    e.destroy();
  });

  it('keeps both stacks intact when redo hits a version mismatch', () => {
    const e = new EavEngine();
    e.compile({ version: '1.0', fields: { a: { type: 'text', value: 'x' } } });
    const h = new EngineHistory(e);
    h.attach();

    e.dispatch({ type: CommandType.SetValue, path: 'a', payload: 'y', origin: CommandOrigin.User });
    h.undo();
    const before = h.depth();
    h.migrate({
      kind: MigrationPolicyKind.Transform,
      transform: (state) => ({ ...state, schemaVersion: '2.0' }),
    });

    expect(() => h.redo()).toThrow(ErrorCode.HistorySchemaVersionMismatch);
    expect(h.depth()).toEqual(before);
    expect(h.canUndo()).toBe(false);
    expect(h.canRedo()).toBe(true);

    h.detach();
    e.destroy();
  });
});

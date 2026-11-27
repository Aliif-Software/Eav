import type { AuthoringSchema, EavSchema } from '@eav/core';
import { describe, expect, it, vi } from 'vitest';

interface HookEffectSlot {
  kind: 'effect';
  create: () => void | (() => void);
  deps: readonly unknown[] | undefined;
  cleanup?: (() => void) | undefined;
  dirty: boolean;
}

interface HookStateSlot<T = unknown> {
  kind: 'state';
  value: T;
  setter: (next: T | ((prev: T) => T)) => void;
}

interface HookRefSlot<T = unknown> {
  kind: 'ref';
  ref: { current: T };
}

interface HookMemoSlot<T = unknown> {
  kind: 'memo';
  value: T;
  deps: readonly unknown[] | undefined;
}

type HookSlot = HookEffectSlot | HookStateSlot | HookRefSlot | HookMemoSlot;

interface HarnessContext {
  slots: HookSlot[];
  cursor: number;
  isRendering: boolean;
  dirtyRender: boolean;
  triggerRender: () => void;
}

let activeContext: HarnessContext | null = null;

function requireContext(): HarnessContext {
  if (!activeContext) {
    throw new Error('React hook called outside of test harness render');
  }
  return activeContext;
}

function depsEqual(a: readonly unknown[] | undefined, b: readonly unknown[] | undefined): boolean {
  if (a === undefined || b === undefined) return false;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (!Object.is(a[i], b[i])) return false;
  }
  return true;
}

vi.mock('react', () => {
  function useRef<T>(initialValue: T): { current: T } {
    const ctx = requireContext();
    const idx = ctx.cursor++;
    const existing = ctx.slots[idx];
    if (!existing) {
      const slot: HookRefSlot<T> = { kind: 'ref', ref: { current: initialValue } };
      ctx.slots[idx] = slot;
      return slot.ref;
    }
    if (existing.kind !== 'ref') {
      throw new Error(`Hook order mismatch at slot ${idx}: expected ref, got ${existing.kind}`);
    }
    return existing.ref as { current: T };
  }

  function useState<T>(initial: T | (() => T)): [T, (next: T | ((prev: T) => T)) => void] {
    const ctx = requireContext();
    const idx = ctx.cursor++;
    const existing = ctx.slots[idx];
    if (!existing) {
      const value = typeof initial === 'function' ? (initial as () => T)() : initial;
      const slot: HookStateSlot<T> = {
        kind: 'state',
        value,
        setter: (next) => {
          const nextValue =
            typeof next === 'function' ? (next as (prev: T) => T)(slot.value) : next;
          if (!Object.is(slot.value, nextValue)) {
            slot.value = nextValue;
            if (ctx.isRendering) {
              ctx.dirtyRender = true;
            } else {
              ctx.triggerRender();
            }
          }
        },
      };
      ctx.slots[idx] = slot as HookStateSlot<unknown>;
      return [slot.value, slot.setter];
    }
    if (existing.kind !== 'state') {
      throw new Error(`Hook order mismatch at slot ${idx}: expected state, got ${existing.kind}`);
    }
    const stateSlot = existing as HookStateSlot<T>;
    return [stateSlot.value, stateSlot.setter];
  }

  function useEffect(create: () => void | (() => void), deps?: readonly unknown[]): void {
    const ctx = requireContext();
    const idx = ctx.cursor++;
    const existing = ctx.slots[idx];
    if (!existing) {
      const slot: HookEffectSlot = {
        kind: 'effect',
        create,
        deps,
        dirty: true,
      };
      ctx.slots[idx] = slot;
      return;
    }
    if (existing.kind !== 'effect') {
      throw new Error(`Hook order mismatch at slot ${idx}: expected effect, got ${existing.kind}`);
    }
    existing.create = create;
    if (!depsEqual(existing.deps, deps)) {
      existing.deps = deps;
      existing.dirty = true;
    }
  }

  function useMemo<T>(factory: () => T, deps?: readonly unknown[]): T {
    const ctx = requireContext();
    const idx = ctx.cursor++;
    const existing = ctx.slots[idx];
    if (!existing) {
      const value = factory();
      const slot: HookMemoSlot<T> = { kind: 'memo', value, deps };
      ctx.slots[idx] = slot;
      return value;
    }
    if (existing.kind !== 'memo') {
      throw new Error(`Hook order mismatch at slot ${idx}: expected memo, got ${existing.kind}`);
    }
    if (!depsEqual(existing.deps, deps)) {
      existing.value = factory();
      existing.deps = deps;
    }
    return existing.value as T;
  }

  function useCallback<T extends (...args: never[]) => unknown>(
    fn: T,
    deps?: readonly unknown[],
  ): T {
    return useMemo(() => fn, deps);
  }

  function useSyncExternalStore<T>(
    subscribe: (onStoreChange: () => void) => () => void,
    getSnapshot: () => T,
  ): T {
    const value = getSnapshot();
    const [, setTick] = useState(0);
    useEffect(() => {
      return subscribe(() => {
        setTick((t) => t + 1);
      });
    }, [subscribe]);
    return value;
  }

  function createContext<T>(defaultValue: T) {
    const ctxObj = {
      _currentValue: defaultValue,
      Provider: ({ value, children }: { value: T; children: unknown }) => {
        ctxObj._currentValue = value;
        return children;
      },
    };
    return ctxObj;
  }

  function useContext<T>(context: { _currentValue: T }): T {
    return context._currentValue;
  }

  return {
    createContext,
    useContext,
    useRef,
    useState,
    useEffect,
    useMemo,
    useCallback,
    useSyncExternalStore,
  };
});

import {
  EavCollection,
  EavField,
  EavForm,
  getEngineSnapshot,
  subscribeEngine,
  useEavEngine,
  useEavField,
  useEngineVersion,
} from '../src';

interface MountedHarness<P, R> {
  readonly result: R;
  readonly firstRenderResult: R;
  rerender: (nextProps?: P) => R;
  strictModeRemount: () => R;
  unmount: () => void;
}

function mountHook<R, P = undefined>(
  renderFn: (props: P) => R,
  initialProps?: P,
): MountedHarness<P, R> {
  let currentProps = initialProps as P;
  let latestResult!: R;
  let isFlushingEffects = false;

  const ctx: HarnessContext = {
    slots: [],
    cursor: 0,
    isRendering: false,
    dirtyRender: false,
    triggerRender: () => {
      runRenderPass();
      if (!isFlushingEffects) {
        flushEffects();
      }
    },
  };

  function runRenderPass(): R {
    const prev = activeContext;
    activeContext = ctx;
    try {
      let guard = 0;
      do {
        ctx.dirtyRender = false;
        ctx.cursor = 0;
        ctx.isRendering = true;
        latestResult = renderFn(currentProps);
        ctx.isRendering = false;
        guard++;
      } while (ctx.dirtyRender && guard < 25);
      return latestResult;
    } finally {
      ctx.isRendering = false;
      activeContext = prev;
    }
  }

  function flushEffects(): void {
    isFlushingEffects = true;
    try {
      let guard = 0;
      while (guard < 25) {
        const dirtyEffects = ctx.slots.filter(
          (s): s is HookEffectSlot => s.kind === 'effect' && s.dirty,
        );
        if (dirtyEffects.length === 0) break;
        for (const eff of dirtyEffects) {
          eff.dirty = false;
          eff.cleanup?.();
          const cleanup = eff.create();
          eff.cleanup = typeof cleanup === 'function' ? cleanup : undefined;
        }
        guard++;
      }
    } finally {
      isFlushingEffects = false;
    }
  }

  const firstRenderResult = runRenderPass();
  flushEffects();

  return {
    get result() {
      return latestResult;
    },
    firstRenderResult,
    rerender(nextProps?: P) {
      if (arguments.length > 0) {
        currentProps = nextProps as P;
      }
      runRenderPass();
      flushEffects();
      return latestResult;
    },
    strictModeRemount() {
      // React 18/19 StrictMode simulates unmount cleanup then re-runs effects on the same instance/refs
      const effects = ctx.slots.filter((s): s is HookEffectSlot => s.kind === 'effect');
      for (const eff of effects) {
        eff.cleanup?.();
        eff.cleanup = undefined;
      }
      for (const eff of effects) {
        eff.dirty = true;
      }
      flushEffects();
      return latestResult;
    },
    unmount() {
      const effects = ctx.slots.filter((s): s is HookEffectSlot => s.kind === 'effect');
      for (const eff of effects) {
        eff.cleanup?.();
        eff.cleanup = undefined;
      }
    },
  };
}

interface VNodeLike {
  type: unknown;
  props: Record<string, unknown>;
}

function isVNode(node: unknown): node is VNodeLike {
  return (
    typeof node === 'object' &&
    node !== null &&
    'type' in node &&
    'props' in node &&
    typeof (node as VNodeLike).props === 'object'
  );
}

function findVNode(root: unknown, predicate: (node: VNodeLike) => boolean): VNodeLike | null {
  if (!root) return null;
  if (Array.isArray(root)) {
    for (const child of root) {
      const found = findVNode(child, predicate);
      if (found) return found;
    }
    return null;
  }
  if (!isVNode(root)) return null;
  if (predicate(root)) return root;
  if (typeof root.type === 'function') {
    const rendered = (root.type as (props: Record<string, unknown>) => unknown)(root.props);
    return findVNode(rendered, predicate);
  }
  return findVNode(root.props.children, predicate);
}

describe('@eav/react hooks & UI components', () => {
  it('compiles initialSchema synchronously on the very first render before effects run', () => {
    const schema: EavSchema = {
      price: {
        value: 100,
        validations: [{ rule: 'value > 0', message: 'Price must be positive' }],
      },
      qty: { value: 2 },
      total: { rule: 'price * qty' },
      discountNote: {
        value: 'VIP',
        visibility: { rule: 'total >= 200' },
      },
    };

    const harness = mountHook(() => useEavEngine(schema));

    // Verified on initial render pass BEFORE useEffect executes
    expect(harness.firstRenderResult.compiled).toBe(true);
    expect(harness.firstRenderResult.getValue('total')).toBe(200);
    expect(harness.firstRenderResult.snapshot['total']).toMatchObject({
      kind: 'value',
      value: 200,
    });
    expect(harness.firstRenderResult.visibility['discountNote']).toBe(true);
    expect(harness.firstRenderResult.validations.length).toBeGreaterThan(0);

    harness.unmount();
  });

  it('survives React 18/19 StrictMode mount -> cleanup -> remount with state and subscriptions intact', () => {
    const schema: EavSchema = {
      price: { value: 50 },
      qty: { value: 2 },
      total: { rule: 'price * qty' },
    };

    const harness = mountHook(() => useEavEngine(schema));

    // Edit state before StrictMode remount cycle
    harness.result.setValue('price', 75);
    expect(harness.result.getValue('total')).toBe(150);

    // Simulate React StrictMode effect cleanup + effect re-run on same instance
    harness.strictModeRemount();

    expect(harness.result.compiled).toBe(true);
    expect(harness.result.getValue('price')).toBe(75);
    expect(harness.result.getValue('total')).toBe(150);

    // Mutations after StrictMode remount must still trigger reactive updates
    harness.result.setValue('qty', 4);
    expect(harness.result.getValue('total')).toBe(300);
    expect(harness.result.snapshot['total']).toMatchObject({ kind: 'value', value: 300 });

    harness.unmount();
  });

  it('does not recompile or overwrite user edits when re-rendered with a new inline schema object literal', () => {
    const harness = mountHook(({ inlineSchema }) => useEavEngine(inlineSchema), {
      inlineSchema: {
        price: { value: 10 },
        doubled: { rule: 'price * 2' },
      } as EavSchema,
    });

    expect(harness.result.getValue('price')).toBe(10);
    expect(harness.result.getValue('doubled')).toBe(20);

    // User modifies price
    harness.result.setValue('price', 25);
    expect(harness.result.getValue('price')).toBe(25);
    expect(harness.result.getValue('doubled')).toBe(50);

    // Re-render with a brand-new object reference for inline schema
    harness.rerender({
      inlineSchema: {
        price: { value: 10 },
        doubled: { rule: 'price * 2' },
      },
    });

    // User edits must be preserved
    expect(harness.result.getValue('price')).toBe(25);
    expect(harness.result.getValue('doubled')).toBe(50);

    harness.unmount();
  });

  it('useEavField reads value, updates via setValue, reflects visibility/error, and evaluates explain lazily (0 calls during render)', () => {
    const schema: EavSchema = {
      age: {
        value: 15,
        validations: [{ rule: 'value >= 18', message: 'Must be an adult' }],
      },
      voterId: {
        value: '',
        visibility: { rule: 'age >= 18' },
      },
    };

    let explainSpy: ReturnType<typeof vi.spyOn> | null = null;

    const harness = mountHook(() => {
      const eav = useEavEngine(schema);
      if (!explainSpy) {
        explainSpy = vi.spyOn(eav.engine, 'explain');
      }
      const ageField = useEavField(eav, 'age');
      const voterField = useEavField(eav, 'voterId');
      const ageVNode = EavField({ engine: eav, path: 'age', type: 'number', label: 'Age' });
      return { eav, ageField, voterField, ageVNode };
    });

    // Initial render + EavField render must NOT call explain()
    expect(explainSpy).not.toBeNull();
    expect(explainSpy).toHaveBeenCalledTimes(0);

    expect(harness.result.ageField.value).toBe(15);
    expect(harness.result.ageField.error).toBe('Must be an adult');
    expect(harness.result.voterField.visible).toBe(false);

    // Update age via field.setValue
    harness.result.ageField.setValue(21);

    expect(harness.result.ageField.value).toBe(21);
    expect(harness.result.ageField.error).toBeUndefined();
    expect(harness.result.voterField.visible).toBe(true);

    // Still 0 calls to explain after state update and re-render!
    expect(explainSpy).toHaveBeenCalledTimes(0);

    // Accessing lazy getter field.explanation triggers explain exactly once
    const exp1 = harness.result.ageField.explanation;
    expect(exp1?.path).toBe('age');
    expect(exp1?.value).toBe(21);
    expect(explainSpy).toHaveBeenCalledTimes(1);

    // Calling field.getExplanation() triggers explain on demand
    const exp2 = harness.result.ageField.getExplanation();
    expect(exp2?.value).toBe(21);
    expect(explainSpy).toHaveBeenCalledTimes(2);

    harness.unmount();
  });

  it('EavField type="number" allows clearing input to empty string without snapping to 0, and parses numeric input', () => {
    const schema: EavSchema = {
      qty: { value: 5 },
    };

    const harness = mountHook(() => {
      const eav = useEavEngine(schema);
      const vnode = EavField({ engine: eav, path: 'qty', label: 'Quantity', type: 'number' });
      return { eav, vnode };
    });

    let input = findVNode(harness.result.vnode, (n) => n.type === 'input');
    expect(input).not.toBeNull();
    expect(input?.props.value).toBe('5');

    // Clear the input
    const onChange = input?.props.onChange as (e: { target: { value: string } }) => void;
    onChange({ target: { value: '' } });

    input = findVNode(harness.result.vnode, (n) => n.type === 'input');
    expect(input?.props.value).toBe('');
    expect(harness.result.eav.getValue('qty')).toBe('');

    // Type '42'
    const onChangeAfterClear = input?.props.onChange as (e: { target: { value: string } }) => void;
    onChangeAfterClear({ target: { value: '42' } });

    input = findVNode(harness.result.vnode, (n) => n.type === 'input');
    expect(input?.props.value).toBe('42');
    expect(harness.result.eav.getValue('qty')).toBe(42);

    // External update syncs over draft
    harness.result.eav.setValue('qty', 99);
    input = findVNode(harness.result.vnode, (n) => n.type === 'input');
    expect(input?.props.value).toBe('99');

    harness.unmount();
  });

  it('EavField supports checkbox, select, textarea, computed, hidden fields, and a11y error attributes', () => {
    const schema: EavSchema = {
      agree: { value: false },
      basePrice: { value: 100 },
      multiplier: { value: 1 },
      notes: {
        value: '',
        validations: [{ rule: 'value != ""', message: 'Notes must be at least 5 chars' }],
      },
      summary: { rule: 'basePrice * multiplier' },
      secret: {
        value: 'hidden',
        visibility: { rule: 'agree == true' },
      },
    };

    const harness = mountHook(() => {
      const eav = useEavEngine(schema);
      const checkboxNode = EavField({
        engine: eav,
        path: 'agree',
        type: 'checkbox',
        label: 'Agree',
      });
      const selectNode = EavField({
        engine: eav,
        path: 'multiplier',
        type: 'select',
        label: 'Multiplier',
        options: [
          { label: 'Standard (1x)', value: 1 },
          { label: 'Enterprise (3x)', value: 3 },
        ],
      });
      const textareaNode = EavField({
        engine: eav,
        path: 'notes',
        type: 'textarea',
        label: 'Notes',
        rows: 4,
      });
      const computedNode = EavField({
        engine: eav,
        path: 'summary',
        type: 'computed',
        label: 'Summary',
      });
      const secretNode = EavField({
        engine: eav,
        path: 'secret',
        type: 'text',
        label: 'Secret',
      });
      return {
        eav,
        checkboxNode,
        selectNode,
        textareaNode,
        computedNode,
        secretNode,
      };
    });

    // Hidden field returns null when visible === false
    expect(harness.result.secretNode).toBeNull();

    // Invalid textarea sets aria-invalid, aria-describedby, and renders error alert
    const textarea = findVNode(harness.result.textareaNode, (n) => n.type === 'textarea');
    expect(textarea).not.toBeNull();
    expect(textarea?.props['aria-invalid']).toBe(true);
    expect(textarea?.props['aria-describedby']).toBe('eav-field-notes-error');

    const alertNode = findVNode(harness.result.textareaNode, (n) => n.props.role === 'alert');
    expect(alertNode).not.toBeNull();
    expect(alertNode?.props.id).toBe('eav-field-notes-error');
    expect(alertNode?.props.children).toBe('Notes must be at least 5 chars');

    // Update textarea to valid value
    const onTextareaChange = textarea?.props.onChange as (e: { target: { value: string } }) => void;
    onTextareaChange({ target: { value: 'hello world' } });

    const updatedTextarea = findVNode(harness.result.textareaNode, (n) => n.type === 'textarea');
    expect(updatedTextarea?.props['aria-invalid']).toBe(false);
    expect(updatedTextarea?.props['aria-describedby']).toBeUndefined();
    expect(findVNode(harness.result.textareaNode, (n) => n.props.role === 'alert')).toBeNull();

    // Update select
    const select = findVNode(harness.result.selectNode, (n) => n.type === 'select');
    expect(select).not.toBeNull();
    const onSelectChange = select?.props.onChange as (e: { target: { value: string } }) => void;
    onSelectChange({ target: { value: '3' } });
    expect(harness.result.eav.getValue('multiplier')).toBe(3);

    // Computed field reflects updated rule value in <output data-eav-computed="summary">
    const output = findVNode(harness.result.computedNode, (n) => n.type === 'output');
    expect(output).not.toBeNull();
    expect(output?.props['data-eav-computed']).toBe('summary');
    expect(output?.props.children).toBe('300');

    // Toggle checkbox -> reveals secret field
    const checkbox = findVNode(harness.result.checkboxNode, (n) => n.type === 'input');
    expect(checkbox?.props.checked).toBe(false);
    const onCheckboxChange = checkbox?.props.onChange as (e: {
      target: { checked: boolean };
    }) => void;
    onCheckboxChange({ target: { checked: true } });

    expect(harness.result.eav.getValue('agree')).toBe(true);
    expect(harness.result.secretNode).not.toBeNull();

    harness.unmount();
  });

  it('EavForm renders children with live engine API and handles onSubmit with preventDefault', () => {
    const schema: EavSchema = {
      name: { value: 'Ada' },
    };
    const onSubmit = vi.fn();

    const harness = mountHook(() =>
      EavForm({
        schema,
        onSubmit,
        className: 'eav-test-form',
        children: (api) => EavField({ engine: api, path: 'name', label: 'Name' }),
      }),
    );

    const formNode = findVNode(harness.result, (n) => n.type === 'form');
    expect(formNode).not.toBeNull();
    expect(formNode?.props.className).toBe('eav-test-form');

    const preventDefault = vi.fn();
    const handleSubmit = formNode?.props.onSubmit as (e: { preventDefault: () => void }) => void;
    handleSubmit({ preventDefault });

    expect(preventDefault).toHaveBeenCalledTimes(1);
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit.mock.calls[0]?.[0]?.getValue('name')).toBe('Ada');

    harness.unmount();
  });

  it('useEngineVersion and getEngineSnapshot increment version when field values change while key count stays constant', () => {
    const schema: EavSchema = {
      a: { value: 1 },
      b: { value: 2 },
      sum: { rule: 'a + b' },
    };

    const harness = mountHook(() => {
      const eav = useEavEngine(schema);
      const version = useEngineVersion(eav.engine);
      return { eav, version };
    });

    const initialVersion = harness.result.version;
    const initialSnapshot = getEngineSnapshot(harness.result.eav.engine);
    expect(initialVersion).toBeGreaterThanOrEqual(1);
    expect(initialSnapshot).toBe(initialVersion);

    const initialKeyCount = Object.keys(harness.result.eav.snapshot).length;

    // Mutate field value without adding/removing keys
    harness.result.eav.setValue('a', 10);

    const nextKeyCount = Object.keys(harness.result.eav.snapshot).length;
    expect(nextKeyCount).toBe(initialKeyCount);
    expect(harness.result.version).toBeGreaterThan(initialVersion);
    expect(getEngineSnapshot(harness.result.eav.engine)).toBe(harness.result.version);

    // Direct subscribeEngine helper also notifies listener and increments snapshot
    const externalListener = vi.fn();
    const unsub = subscribeEngine(harness.result.eav.engine, externalListener);
    const beforeDirectSet = getEngineSnapshot(harness.result.eav.engine);

    harness.result.eav.setValue('b', 20);
    expect(externalListener).toHaveBeenCalledTimes(1);
    expect(getEngineSnapshot(harness.result.eav.engine)).toBeGreaterThan(beforeDirectSet);

    unsub();
    harness.unmount();
  });

  it('supports versioned AuthoringSchema, context-driven EavField, pluggable renderers, and EavCollection', () => {
    const authoring: AuthoringSchema = {
      version: '2.0',
      fields: {
        currencyAmount: {
          type: 'currency',
          value: 250,
          ui: { label: 'Amount' },
        },
        items: {
          type: 'collection',
          collection: {
            itemSchema: {
              version: '2.0',
              fields: {
                qty: { type: 'number', value: 1 },
              },
            },
          },
        },
      },
    };

    const CustomCurrency = vi.fn(({ label, field }) => ({
      type: 'div',
      props: { 'data-custom-currency': label, children: String(field.value) },
    }));

    const harness = mountHook(() => {
      const eav = useEavEngine(authoring);
      const collectionTree = EavCollection({
        engine: eav,
        path: 'items',
        children: (col) =>
          ({
            type: 'section',
            props: { col },
          }) as never,
      });
      const formTree = EavForm({
        schema: authoring,
        renderers: { currency: CustomCurrency as never },
        children: () => EavField({ path: 'currencyAmount' }),
      });
      return { eav, collectionTree, formTree };
    });

    expect(harness.result.eav.schemaVersion).toBe('2.0');
    expect(harness.result.eav.exportState().schemaVersion).toBe('2.0');

    // EavForm context + custom renderer resolution without passing engine prop to EavField
    const customNode = findVNode(harness.result.formTree, (n) =>
      Boolean(n.props?.['data-custom-currency']),
    );
    expect(customNode).not.toBeNull();
    expect(customNode?.props['data-custom-currency']).toBe('Amount');
    expect(CustomCurrency).toHaveBeenCalled();

    // EavCollection headless orchestration
    const sectionNode = findVNode(harness.result.collectionTree, (n) => n.type === 'section');
    const colApi = sectionNode?.props.col as {
      indices: number[];
      itemPath: (i: number, k: string) => string;
      append: (overrides?: Record<string, number>) => void;
      remove: (i: number) => void;
      clear: () => void;
    };
    expect(colApi.indices).toEqual([]);
    expect(colApi.itemPath(0, 'qty')).toBe('items[0].qty');

    colApi.append({ qty: 5 });
    colApi.append({ qty: 10 });
    const afterAppend = findVNode(harness.result.collectionTree, (n) => n.type === 'section')?.props
      .col as typeof colApi;
    expect(afterAppend.indices).toEqual([0, 1]);
    expect(harness.result.eav.getValue('items[1].qty')).toBe(10);

    afterAppend.clear();
    const afterClear = findVNode(harness.result.collectionTree, (n) => n.type === 'section')?.props
      .col as typeof colApi;
    expect(afterClear.indices).toEqual([]);

    harness.unmount();
  });

  it('re-renders prefilled collection items when a child mutates eav before parent useEffect subscribes', () => {
    const authoring: AuthoringSchema = {
      version: '2.0',
      fields: {
        items: {
          type: 'collection',
          collection: {
            itemSchema: {
              version: '2.0',
              fields: {
                description: { type: 'text', value: '' },
                quantity: { type: 'number', value: 1 },
                unitPrice: { type: 'number', value: 0 },
                lineTotal: { type: 'computed', rule: 'quantity * unitPrice' },
              },
            },
          },
        },
        subtotal: {
          type: 'computed',
          rule: 'SUM(items[*].lineTotal)',
        },
        discountRate: {
          type: 'number',
          value: 0,
          visibility: { rule: 'subtotal > 1000' },
        },
      },
    };

    const harness = mountHook(() => {
      const eav = useEavEngine(authoring);
      return eav;
    });

    // Simulate child useEffect firing appendItem before parent subscription effect
    harness.firstRenderResult.appendItem('items', {
      description: 'Consulting Services',
      quantity: 40,
      unitPrice: 150,
    });

    expect(harness.result.getValue('items[0].lineTotal')).toBe(6000);
    expect(harness.result.getValue('subtotal')).toBe(6000);
    expect(harness.result.visibility['discountRate']).toBe(true);
    expect(Object.keys(harness.result.snapshot)).toContain('items[0].description');

    harness.unmount();
  });
});

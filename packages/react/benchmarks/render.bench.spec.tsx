// @vitest-environment jsdom
import type { EavSchema } from '@aliifsoftware/eav-core';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { memo } from 'react';
import { afterEach, describe, expect, it } from 'vitest';

import { EavField, EavForm } from '../src/ui';
import { useEavEngineLifecycle } from '../src/use-eav-engine';
import { useEavField } from '../src/use-eav-field';

afterEach(cleanup);

function buildLargeSchema(count: number): { schema: EavSchema; paths: string[] } {
  const schema: EavSchema = {
    f0: { value: 1 },
    f1: { rule: 'f0 * 2' },
  };
  const paths = ['f0', 'f1'];
  for (let i = 2; i < count; i += 1) {
    const path = `f${i}`;
    schema[path] = { value: i };
    paths.push(path);
  }
  return { schema, paths };
}

function measureReactFormScale(fieldCount: number) {
  const { schema, paths } = buildLargeSchema(fieldCount);
  let formShellRenders = 0;
  let fieldWrapperRenders = 0;

  const ProbeField = memo(function ProbeField({ path }: { path: string }) {
    fieldWrapperRenders += 1;
    const type = path === 'f0' ? 'number' : path === 'f1' ? 'computed' : 'text';
    return <EavField path={path} label={path} type={type} />;
  });

  function FormHost({ pathsToRender }: { pathsToRender: readonly string[] }) {
    formShellRenders += 1;
    return (
      <div>
        {pathsToRender.map((path) => (
          <ProbeField key={path} path={path} />
        ))}
      </div>
    );
  }

  const mountStart = performance.now();
  render(
    <EavForm schema={schema} onValidSubmit={() => {}}>
      <FormHost pathsToRender={paths} />
    </EavForm>,
  );
  const mountMs = performance.now() - mountStart;

  const rendersAfterMount = fieldWrapperRenders;
  expect(formShellRenders).toBe(1);
  expect(rendersAfterMount).toBe(fieldCount);

  const input = document.getElementById('eav-field-f0');
  if (!input) throw new Error('Expected #eav-field-f0');
  const editStart = performance.now();
  fireEvent.change(input, { target: { value: '42' } });
  const editMs = performance.now() - editStart;

  return {
    fieldCount,
    mountMs,
    editMs,
    formShellRenders,
    fieldShellDelta: fieldWrapperRenders - rendersAfterMount,
  };
}

function measureHookStoreScale(fieldCount: number) {
  const { schema, paths } = buildLargeSchema(fieldCount);
  let totalHookRenders = 0;
  let f0HookRenders = 0;
  let f1HookRenders = 0;
  let untouchedHookRenders = 0;
  let setF0: ((val: number) => void) | null = null;

  const Leaf = memo(function Leaf({
    path,
    engine,
  }: {
    path: string;
    engine: ReturnType<typeof useEavEngineLifecycle>['engine'];
  }) {
    const field = useEavField(engine, path);
    totalHookRenders += 1;
    if (path === 'f0') {
      f0HookRenders += 1;
      setF0 = (val) => field.setValue(val);
    } else if (path === 'f1') {
      f1HookRenders += 1;
    } else {
      untouchedHookRenders += 1;
    }
    return null;
  });

  function Harness() {
    const api = useEavEngineLifecycle(schema);
    return (
      <>
        {paths.map((path) => (
          <Leaf key={path} path={path} engine={api.engine} />
        ))}
      </>
    );
  }

  const mountStart = performance.now();
  render(<Harness />);
  const mountMs = performance.now() - mountStart;
  const baselineTotal = totalHookRenders;
  const baselineUntouched = untouchedHookRenders;

  if (!setF0) throw new Error('Expected setF0 setter');
  const triggerEdit = setF0 as (val: number) => void;
  const editStart = performance.now();
  act(() => {
    triggerEdit(42);
  });
  const editMs = performance.now() - editStart;

  return {
    fieldCount,
    mountMs,
    editMs,
    deltaTotalRenders: totalHookRenders - baselineTotal,
    f0Delta: f0HookRenders - 1,
    f1Delta: f1HookRenders - 1,
    untouchedDelta: untouchedHookRenders - baselineUntouched,
  };
}

describe('React subscription scalability benchmarks', () => {
  it('handles 1,000 EavField instances under static EavForm with zero shell or unrelated re-renders', () => {
    const result = measureReactFormScale(1000);
    console.info(
      `[react-bench] 1,000 EavFields: mount=${result.mountMs.toFixed(1)}ms, edit=${result.editMs.toFixed(1)}ms, formShellRenders=${result.formShellRenders}, unrelatedFieldShellDelta=${result.fieldShellDelta}`,
    );
    expect(result.formShellRenders).toBe(1);
    expect(result.fieldShellDelta).toBe(0);
    expect(screen.getByText('84')).toBeTruthy();
    expect(result.editMs).toBeLessThan(200);
  });

  it('handles 10,000 useEavField subscriptions with O(affected) renders and low edit latency', () => {
    const result = measureHookStoreScale(10_000);
    console.info(
      `[react-bench] 10,000 fields (useEavField): mount=${result.mountMs.toFixed(1)}ms, edit=${result.editMs.toFixed(1)}ms, deltaTotal=${result.deltaTotalRenders} (f0=${result.f0Delta}, f1=${result.f1Delta}, untouched=${result.untouchedDelta})`,
    );
    expect(result.f0Delta).toBe(1);
    expect(result.f1Delta).toBe(1);
    expect(result.untouchedDelta).toBe(0);
    expect(result.deltaTotalRenders).toBe(2);
    expect(result.editMs).toBeLessThan(500);
  });

  it('handles 50,000 useEavField subscriptions with O(affected) renders', () => {
    const result = measureHookStoreScale(50_000);
    console.info(
      `[react-bench] 50,000 fields (useEavField): mount=${result.mountMs.toFixed(1)}ms, edit=${result.editMs.toFixed(1)}ms, deltaTotal=${result.deltaTotalRenders} (f0=${result.f0Delta}, f1=${result.f1Delta}, untouched=${result.untouchedDelta})`,
    );
    expect(result.f0Delta).toBe(1);
    expect(result.f1Delta).toBe(1);
    expect(result.untouchedDelta).toBe(0);
    expect(result.deltaTotalRenders).toBe(2);
    expect(result.editMs).toBeLessThan(1500);
  }, 20_000);
});

import '@angular/compiler';
import { InjectionToken, createEnvironmentInjector, runInInjectionContext } from '@angular/core';
import { describe, expect, it } from 'vitest';

import { EavEngineService } from '../../src/services/eav-engine.service';
import { EavHistoryService } from '../../src/services/eav-history.service';
import { tryInjectOptional } from '../../src/try-inject';

describe('headless Angular DI safety', () => {
  it('returns null outside an injection context and rethrows unrelated provider errors', () => {
    const token = new InjectionToken<string>('HEADLESS_TEST_TOKEN');
    expect(tryInjectOptional(token)).toBeNull();

    const failingToken = new InjectionToken<string>('FAILING_PROVIDER_TOKEN');
    const injector = createEnvironmentInjector(
      [
        {
          provide: failingToken,
          useFactory: () => {
            throw new Error('Factory boom');
          },
        },
      ],
      null as never,
    );

    try {
      expect(() => runInInjectionContext(injector, () => tryInjectOptional(failingToken))).toThrow(
        'Factory boom',
      );
    } finally {
      injector.destroy();
    }
  });

  it('constructs EavHistoryService headlessly with computed signals and attaches after compile', () => {
    const engineService = new EavEngineService();
    const history = new EavHistoryService(engineService);

    expect(history.canUndo()).toBe(false);
    expect(history.canRedo()).toBe(false);
    expect(history.depth()).toEqual({ undo: 0, redo: 0 });

    engineService.compile({ a: { value: 1 } });
    expect(history.canUndo()).toBe(false);

    engineService.setValue('a', 2);
    expect(history.canUndo()).toBe(true);
    expect(history.depth()).toEqual({ undo: 1, redo: 0 });

    expect(history.undo()).toBe(true);
    expect(engineService.getValue('a')).toBe(1);
    expect(history.canUndo()).toBe(false);
    expect(history.canRedo()).toBe(true);
    expect(history.depth()).toEqual({ undo: 0, redo: 1 });

    expect(history.redo()).toBe(true);
    expect(engineService.getValue('a')).toBe(2);

    history.ngOnDestroy();
    engineService.ngOnDestroy();
  });
});

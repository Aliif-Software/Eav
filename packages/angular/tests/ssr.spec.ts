import '@angular/compiler';
import {
  CommandOrigin,
  CommandType,
  HiddenValueBehavior,
  type EavSchema,
} from '@aliifsoftware/eav-core';
import { NgModule, createEnvironmentInjector, createNgModule } from '@angular/core';
import { describe, expect, it } from 'vitest';

import { EavEngineService, provideEavEngine } from '../src/services/eav-engine.service';
import { EavFormService, provideEavForm } from '../src/services/eav-form.service';
import { EavHistoryService, provideEavHistory } from '../src/services/eav-history.service';

@NgModule()
class SsrRootModule {}

describe('Angular SSR / non-DOM runtime smoke test', () => {
  it('compiles, dispatches, evaluates visibility, and undoes/redoes without DOM globals', () => {
    expect(typeof window).toBe('undefined');
    expect(typeof document).toBe('undefined');
    expect(typeof localStorage).toBe('undefined');

    const schema: EavSchema = {
      subtotal: { value: 500 },
      discountRate: {
        value: 0.1,
        visibility: { rule: 'subtotal > 1000', onHide: HiddenValueBehavior.Omit },
      },
      promoCode: {
        value: 'VIP',
        visibility: { rule: 'subtotal > 1000', onHide: HiddenValueBehavior.Reset },
      },
      discount: { rule: 'subtotal * COALESCE(discountRate, 0)' },
      total: { rule: 'subtotal - discount' },
    };

    const rootModuleRef = createNgModule(SsrRootModule);
    const injector = createEnvironmentInjector(
      [...provideEavEngine(schema), provideEavHistory()],
      rootModuleRef.injector,
    );

    try {
      const engine = injector.get(EavEngineService);
      const history = injector.get(EavHistoryService);

      expect(engine.isCompiled()).toBe(true);
      expect(engine.isFieldVisible('discountRate')).toBe(false);
      expect(engine.isFieldVisible('promoCode')).toBe(false);
      expect(engine.getValue('promoCode')).toBeNull();
      expect(engine.getValue('discount')).toBe(0);
      expect(engine.getValue('total')).toBe(500);
      expect(history.canUndo()).toBe(false);

      engine.dispatch({
        type: CommandType.SetValue,
        path: 'subtotal',
        payload: 2000,
        origin: CommandOrigin.User,
      });

      expect(engine.isFieldVisible('discountRate')).toBe(true);
      expect(engine.isFieldVisible('promoCode')).toBe(true);
      expect(engine.evaluateVisibility()).toMatchObject({
        subtotal: true,
        discountRate: true,
        promoCode: true,
        discount: true,
        total: true,
      });
      expect(engine.getValue('discount')).toBe(200);
      expect(engine.getValue('total')).toBe(1800);
      expect(history.canUndo()).toBe(true);

      expect(history.undo()).toBe(true);
      expect(engine.isFieldVisible('discountRate')).toBe(false);
      expect(engine.getValue('total')).toBe(500);
      expect(history.canRedo()).toBe(true);

      expect(history.redo()).toBe(true);
      expect(engine.isFieldVisible('discountRate')).toBe(true);
      expect(engine.getValue('total')).toBe(1800);
    } finally {
      injector.destroy();
      rootModuleRef.destroy();
    }
  });

  it('scopes form DOM ID prefixes per root injector for deterministic SSR hydration', () => {
    const requestOneRoot = createNgModule(SsrRootModule);
    const requestOneFirstFormInjector = createEnvironmentInjector(
      [...provideEavForm()],
      requestOneRoot.injector,
    );
    const requestOneSecondFormInjector = createEnvironmentInjector(
      [...provideEavForm()],
      requestOneRoot.injector,
    );

    const requestTwoRoot = createNgModule(SsrRootModule);
    const requestTwoFirstFormInjector = createEnvironmentInjector(
      [...provideEavForm()],
      requestTwoRoot.injector,
    );

    try {
      const req1Form1 = requestOneFirstFormInjector.get(EavFormService);
      const req1Form2 = requestOneSecondFormInjector.get(EavFormService);
      const req2Form1 = requestTwoFirstFormInjector.get(EavFormService);

      expect(req1Form1.getFieldIdPrefix()).toBe('eav-form-1');
      expect(req1Form2.getFieldIdPrefix()).toBe('eav-form-2');
      expect(req2Form1.getFieldIdPrefix()).toBe('eav-form-1');
    } finally {
      requestOneFirstFormInjector.destroy();
      requestOneSecondFormInjector.destroy();
      requestOneRoot.destroy();
      requestTwoFirstFormInjector.destroy();
      requestTwoRoot.destroy();
    }
  });
});

import '@angular/compiler';
import { Injector, StaticProvider, runInInjectionContext } from '@angular/core';
import { describe, expect, it } from 'vitest';

import { InvoiceDemoComponent } from '../../src/demo/invoice-demo.component';
import { invoiceSchema } from '../../src/demo/invoice.schema';
import { EavEngineService } from '../../src/services/eav-engine.service';
import { EavFormService, provideEavForm } from '../../src/services/eav-form.service';

function createInvoiceFormScope() {
  const providers = provideEavForm().map((p) =>
    typeof p === 'function'
      ? ({ provide: p, useClass: p, deps: [] } as StaticProvider)
      : (p as StaticProvider),
  );
  const injector = Injector.create({ providers });
  const engineService = injector.get(EavEngineService);
  const formService = runInInjectionContext(injector, () => new EavFormService());
  const form = formService.createForm(invoiceSchema);

  return {
    engineService,
    formService,
    form,
    destroy: () => {
      formService.ngOnDestroy();
      engineService.ngOnDestroy();
    },
  };
}

describe('InvoiceDemoComponent & invoiceSchema integration', () => {
  it('should compile invoiceSchema with default customer fields and zeroed computed totals', () => {
    const scope = createInvoiceFormScope();

    expect(scope.engineService.getValue('customerName')).toBe('Acme Corporation');
    expect(scope.engineService.getValue('customerEmail')).toBe('billing@acme.com');
    expect(scope.engineService.getValue('taxRate')).toBe(0.08);
    expect(scope.engineService.getValue('itemCount')).toBe(0);
    expect(scope.engineService.getValue('subtotal')).toBe(0);
    expect(scope.engineService.getValue('discountAmount')).toBe(0);
    expect(scope.engineService.getValue('taxableAmount')).toBe(0);
    expect(scope.engineService.getValue('taxAmount')).toBe(0);
    expect(scope.engineService.getValue('total')).toBe(0);

    scope.destroy();
  });

  it('should keep discountRate hidden when subtotal <= 1000 and show it when subtotal > 1000', () => {
    const scope = createInvoiceFormScope();

    // Initially subtotal = 0 -> discountRate hidden
    expect(scope.engineService.isFieldVisible('discountRate')).toBe(false);

    // At exactly subtotal = 1000 -> still hidden (rule is subtotal > 1000)
    scope.engineService.appendItem('items', {
      description: 'Consulting',
      quantity: 10,
      unitPrice: 100,
    });
    expect(scope.engineService.getValue('items[0].lineTotal')).toBe(1000);
    expect(scope.engineService.getValue('subtotal')).toBe(1000);
    expect(scope.engineService.isFieldVisible('discountRate')).toBe(false);

    // Increase quantity to 11 -> subtotal = 1100 -> discountRate becomes visible
    scope.formService.getControl('items[0].quantity')?.setValue(11);
    expect(scope.engineService.getValue('subtotal')).toBe(1100);
    expect(scope.engineService.isFieldVisible('discountRate')).toBe(true);

    scope.destroy();
  });

  it('should calculate line totals, discountAmount, taxableAmount, taxAmount, and total across items', () => {
    const scope = createInvoiceFormScope();

    scope.engineService.appendItem('items', {
      description: 'Architecture Review',
      quantity: 10,
      unitPrice: 150,
    });
    scope.engineService.appendItem('items', {
      description: 'Implementation',
      quantity: 5,
      unitPrice: 100,
    });

    expect(scope.engineService.getValue('itemCount')).toBe(2);
    expect(scope.engineService.getValue('items[0].lineTotal')).toBe(1500);
    expect(scope.engineService.getValue('items[1].lineTotal')).toBe(500);
    expect(scope.engineService.getValue('subtotal')).toBe(2000);

    // Apply 10% discount
    scope.formService.getControl('discountRate')?.setValue(0.1);
    expect(scope.engineService.getValue('discountAmount')).toBe(200);
    expect(scope.engineService.getValue('taxableAmount')).toBe(1800);
    expect(scope.engineService.getValue('taxAmount')).toBe(144);
    expect(scope.engineService.getValue('total')).toBe(1944);

    scope.destroy();
  });

  it('should format blackboard nodes via InvoiceDemoComponent.prototype.getNodeValue', () => {
    const getNodeValue = InvoiceDemoComponent.prototype.getNodeValue;
    expect(getNodeValue({ kind: 'value', value: 1250 })).toBe('1250');
    expect(getNodeValue({ kind: 'error', error: 'DivByZero' })).toBe('ERROR');
    expect(getNodeValue(null)).toBe('-');
    expect(getNodeValue({})).toBe('-');
  });
});

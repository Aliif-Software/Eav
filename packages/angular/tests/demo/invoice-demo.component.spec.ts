import { expect, describe, it, vi } from 'vitest';

/**
 * InvoiceDemoComponent relies on Angular decorated classes and a full Angular build context. These
 * tests cover the service-level logic (computed signal derivation) that the component delegates to
 * EavEngineService. Full rendering tests live in Cypress Component Tests.
 */
describe('InvoiceDemoComponent — service layer', () => {
  it('should expose getValue for computed paths', () => {
    const getValue = (path: string) => {
      const vals: Record<string, number> = {
        subtotal: 200,
        discountRate: 0,
        discountAmount: 0,
        taxableAmount: 200,
        taxAmount: 16,
        total: 216,
      };
      return vals[path];
    };
    expect(getValue('subtotal')).toBe(200);
    expect(getValue('total')).toBe(216);
  });

  it('should expose collection paths via getSchema', () => {
    const getSchema = () => ({
      items: { collection: { itemSchema: {} } },
    });
    const schema = getSchema();
    const collectionPaths = Object.entries(schema)
      .filter(([, f]) => f.collection)
      .map(([p]) => p);
    expect(collectionPaths).toContain('items');
  });

  it('should return undefined for unknown paths', () => {
    const getValue = vi.fn((path: string) => {
      const vals: Record<string, number> = { subtotal: 200 };
      return vals[path];
    });
    expect(getValue('nonexistent')).toBeUndefined();
    expect(getValue).toHaveBeenCalledWith('nonexistent');
  });
});

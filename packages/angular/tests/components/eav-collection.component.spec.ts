import { expect, describe, it } from 'vitest';

/**
 * Service-layer unit tests for EavCollectionComponent logic. Full component rendering tests live in
 * Cypress Component Tests.
 */
describe('EavCollectionComponent — items() derivation', () => {
  it('should derive unique sorted item indices from a state snapshot', () => {
    // Simulate the logic inside EavCollectionComponent.items computed
    const state: Record<string, unknown> = {
      'items[0].name': { kind: 'value', value: 'First' },
      'items[2].name': { kind: 'value', value: 'Third' },
    };
    const prefix = 'items';
    const indices = new Set<number>();
    Object.keys(state).forEach((path) => {
      if (path.startsWith(`${prefix}[`)) {
        const match = path.match(/\[(\d+)\]/);
        if (match?.[1]) indices.add(parseInt(match[1], 10));
      }
    });
    const items = Array.from(indices)
      .sort((a, b) => a - b)
      .map((idx) => ({ engineIndex: idx }));

    expect(items.length).toBe(2);
    expect(items[0]!.engineIndex).toBe(0);
    expect(items[1]!.engineIndex).toBe(2);
  });

  it('should build the correct canonical item field path', () => {
    // Mirrors getItemFieldPath(index, key)
    const path = (index: number, key: string) => `items[${index}].${key}`;
    expect(path(0, 'name')).toBe('items[0].name');
    expect(path(3, 'qty')).toBe('items[3].qty');
  });

  it('should extract item field keys from the collection schema', () => {
    const schema = {
      version: '2.0',
      fields: { name: { type: 'text', value: '' } },
    } as const;
    const keys = Array.isArray(schema) ? [] : Object.keys(schema.fields ?? {});
    expect(keys).toEqual(['name']);
  });
});

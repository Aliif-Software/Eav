import { describe, expect, it } from 'vitest';

import { SchemaTransform } from '../src/schema/schema-transform';

describe('SchemaTransform nested collection fields', () => {
  it('flattens nested objects inside collection item schemas', () => {
    const result = new SchemaTransform().transform({
      version: '1.0',
      fields: {
        items: {
          type: 'collection',
          collection: {
            itemSchema: {
              version: '1.0',
              fields: {
                meta: {
                  type: 'object',
                  fields: {
                    sku: { type: 'text' },
                  },
                },
              },
            },
          },
        },
      },
    });

    expect(result.coreSchema['items']?.collection?.itemSchema).toHaveProperty('meta.sku');
  });
});

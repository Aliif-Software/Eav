import { describe, expect, it } from 'vitest';

import { SchemaTransform } from '../src/index';

describe('package entrypoint', () => {
  it('exports runtime-safe schema transform API', () => {
    const transformer = new SchemaTransform();
    expect(transformer).toBeInstanceOf(SchemaTransform);
  });
});

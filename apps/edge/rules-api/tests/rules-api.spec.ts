import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { ErrorCode, TimeZone } from '@aliifsoftware/eav-core';
import { rolldown } from 'rolldown';
import { describe, expect, it } from 'vitest';

import { ApiErrorCode, HttpStatus, app } from '../src/index';

const FIXED_CLOCK_MS = Date.UTC(2026, 2, 15, 12, 0, 0);
const EDGE_API_SOURCE_PATH = fileURLToPath(new URL('../src/index.ts', import.meta.url));
const SHARED_SCHEMA_SOURCE_PATH = fileURLToPath(
  new URL('../../../shared/invoice-schema.ts', import.meta.url),
);
const CORE_ENTRY_PATH = fileURLToPath(
  new URL('../../../../packages/core/src/index.ts', import.meta.url),
);

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
}

async function postJson(path: string, body: unknown): Promise<Response> {
  return app.request(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

describe('Cloudflare Workers Hono rules API', () => {
  it('evaluates the shared invoice schema and applies discount when subtotal > 1000', async () => {
    const response = await postJson('/evaluate', {
      items: [
        { description: 'Architecture Review', quantity: 10, unitPrice: 150 },
        { description: 'Implementation', quantity: 5, unitPrice: 100 },
      ],
      inputs: {
        discountRate: 0.1,
      },
      clock: FIXED_CLOCK_MS,
      timeZone: TimeZone.Utc,
      idPrefix: 'invoice-req',
    });

    expect(response.status).toBe(HttpStatus.Ok);
    const body = (await response.json()) as {
      values: Record<string, unknown>;
      errors: Record<string, unknown>;
      changeSet: { transactionId: string; timestamp: number };
      state: { schemaVersion: string };
    };

    expect(body.values['itemCount']).toBe(2);
    expect(body.values['subtotal']).toBe(2000);
    expect(body.values['discountAmount']).toBe(200);
    expect(body.values['taxableAmount']).toBe(1800);
    expect(body.values['taxAmount']).toBe(144);
    expect(body.values['total']).toBe(1944);
    expect(body.errors).toEqual({});
    expect(body.changeSet.transactionId).toBe('invoice-req-1');
    expect(body.changeSet.timestamp).toBe(FIXED_CLOCK_MS);
    expect(body.state.schemaVersion).toBe('2.0');
    expect('deterministic' in body).toBe(false);
  });

  it('keeps discountAmount at 0 when subtotal is at or below 1000', async () => {
    const response = await postJson('/evaluate', {
      items: [{ description: 'Advisory', quantity: 10, unitPrice: 100 }],
      inputs: {
        discountRate: 0.2,
      },
      clock: FIXED_CLOCK_MS,
    });

    expect(response.status).toBe(HttpStatus.Ok);
    const body = (await response.json()) as { values: Record<string, unknown> };
    expect(body.values['subtotal']).toBe(1000);
    expect(body.values['discountAmount']).toBe(0);
    expect(body.values['taxableAmount']).toBe(1000);
    expect(body.values['taxAmount']).toBe(80);
    expect(body.values['total']).toBe(1080);
  });

  it('produces identical replay payloads for identical clock, timeZone, and idPrefix', async () => {
    const payload = {
      items: [{ description: 'Audit', quantity: 4, unitPrice: 300 }],
      inputs: { discountRate: 0.15, taxRate: 0.1 },
      clock: FIXED_CLOCK_MS,
      timeZone: TimeZone.Utc,
      idPrefix: 'replay',
    };

    const first = await postJson('/evaluate', payload);
    const second = await postJson('/evaluate', payload);

    expect(first.status).toBe(HttpStatus.Ok);
    expect(second.status).toBe(HttpStatus.Ok);
    expect(await first.json()).toEqual(await second.json());
  });

  it('returns HTTP 400 with ErrorCode.InvalidTimeZone for invalid IANA time zones', async () => {
    const response = await postJson('/evaluate', {
      items: [{ description: 'Service', quantity: 1, unitPrice: 100 }],
      timeZone: 'Mars/Olympus_Mons',
    });

    expect(response.status).toBe(HttpStatus.BadRequest);
    const body = (await response.json()) as { error: { code: string; message: string } };
    expect(body.error.code).toBe(ErrorCode.InvalidTimeZone);
  });

  it('returns HTTP 400 on malformed JSON or invalid payloads', async () => {
    const badJson = await app.request('/evaluate', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{invalid-json',
    });
    expect(badJson.status).toBe(HttpStatus.BadRequest);
    const badJsonBody = (await badJson.json()) as { error: { code: string } };
    expect(badJsonBody.error.code).toBe(ApiErrorCode.InvalidJson);

    const missingPath = await postJson('/explain', {
      items: [{ description: 'Service', quantity: 1, unitPrice: 100 }],
    });
    expect(missingPath.status).toBe(HttpStatus.BadRequest);
    const missingPathBody = (await missingPath.json()) as { error: { code: string } };
    expect(missingPathBody.error.code).toBe(ApiErrorCode.InvalidPayload);
  });

  it('rejects nested plain objects inside inputs or items values with HTTP 400', async () => {
    const nestedInputResponse = await postJson('/evaluate', {
      inputs: {
        customerName: { nested: 'not-an-engine-value' },
      },
    });
    expect(nestedInputResponse.status).toBe(HttpStatus.BadRequest);
    const nestedInputBody = (await nestedInputResponse.json()) as { error: { code: string } };
    expect(nestedInputBody.error.code).toBe(ApiErrorCode.InvalidPayload);

    const nestedItemResponse = await postJson('/evaluate', {
      items: [{ description: { text: 'not-an-engine-value' }, quantity: 1, unitPrice: 10 }],
    });
    expect(nestedItemResponse.status).toBe(HttpStatus.BadRequest);
    const nestedItemBody = (await nestedItemResponse.json()) as { error: { code: string } };
    expect(nestedItemBody.error.code).toBe(ApiErrorCode.InvalidPayload);
  });

  it('explains a computed field and attaches an EvaluationTraceEvent on POST /explain', async () => {
    const response = await postJson('/explain', {
      path: 'total',
      items: [{ description: 'License', quantity: 2, unitPrice: 600 }],
      inputs: { discountRate: 0.1 },
      clock: FIXED_CLOCK_MS,
      timeZone: TimeZone.Utc,
      idPrefix: 'explain-tx',
    });

    expect(response.status).toBe(HttpStatus.Ok);
    const body = (await response.json()) as {
      explanation: {
        path: string;
        value: unknown;
        rule: string;
        dependencies: string[];
        dependents: string[];
        visible: boolean;
      };
      trace: {
        transactionId: string;
        triggeredPaths: string[];
        executionPlan: string[];
        evaluatedPaths: string[];
        durationMs: number;
      };
    };

    expect(body.explanation.path).toBe('total');
    expect(body.explanation.value).toBe(1166.4);
    expect(body.explanation.rule).toBe('taxableAmount + taxAmount');
    expect(body.explanation.dependencies).toEqual(['taxableAmount', 'taxAmount']);
    expect(body.explanation.visible).toBe(true);
    expect(body.trace.transactionId).toBe('explain-tx-1');
    expect(body.trace.evaluatedPaths).toContain('subtotal');
    expect(body.trace.evaluatedPaths).toContain('total');
    expect(body.trace.durationMs).toBeGreaterThanOrEqual(0);
    expect('deterministic' in body).toBe(false);
  });

  it('bundles as a platform-neutral ESM Worker with zero node:* imports and zero DOM globals', async () => {
    expect('window' in globalThis).toBe(false);
    expect('document' in globalThis).toBe(false);
    expect('localStorage' in globalThis).toBe(false);

    const sources = [
      readFileSync(EDGE_API_SOURCE_PATH, 'utf8'),
      readFileSync(SHARED_SCHEMA_SOURCE_PATH, 'utf8'),
    ];
    for (const source of sources) {
      const code = stripComments(source);
      expect(code).not.toMatch(/['"]node:/);
      expect(code).not.toMatch(/\b(window|document|localStorage|process|Buffer)\b/);
    }

    const bundle = await rolldown({
      input: EDGE_API_SOURCE_PATH,
      platform: 'neutral',
      treeshake: true,
      resolve: {
        alias: {
          '@aliifsoftware/eav-core': CORE_ENTRY_PATH,
        },
      },
    });
    try {
      const { output } = await bundle.generate({ format: 'esm' });
      const bundledCode = output
        .filter((item) => item.type === 'chunk')
        .map((chunk) => stripComments(chunk.code))
        .join('\n');

      expect(bundledCode.length).toBeGreaterThan(0);
      expect(bundledCode).not.toMatch(/['"]node:/);
      expect(bundledCode).not.toMatch(/\b(window|document|localStorage|process|Buffer)\b/);
    } finally {
      await bundle.close();
    }
  });
});

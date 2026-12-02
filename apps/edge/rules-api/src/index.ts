import {
  CommandOrigin,
  CommandType,
  EavEngineWithValidation,
  EavProtocolError,
  SchemaTransform,
  TimeZone,
  type ChangeSet,
  type EngineOptions,
  type EngineValue,
  type EvalError,
  type EvaluationTraceEvent,
  type ExportedEngineState,
  type FieldExplanation,
} from '@aliifsoftware/eav-core';
import { Hono } from 'hono';

import { createInvoiceSchema } from '../../../shared/invoice-schema';

export const HttpStatus = {
  Ok: 200,
  BadRequest: 400,
} as const;

export const ApiErrorCode = {
  InvalidJson: 'INVALID_JSON',
  InvalidPayload: 'INVALID_PAYLOAD',
} as const;

const ITEMS_COLLECTION_PATH = 'items';
const DEFAULT_ID_PREFIX = 'edge-tx';

interface EvaluateRequestBody {
  readonly inputs?: Record<string, EngineValue>;
  readonly items?: readonly Record<string, EngineValue>[];
  readonly invoiceDate?: string;
  readonly clock?: number;
  readonly timeZone?: string;
  readonly idPrefix?: string;
}

interface ExplainRequestBody extends EvaluateRequestBody {
  readonly path: string;
}

interface EvaluationRunResult {
  readonly values: Record<string, EngineValue>;
  readonly errors: Record<string, EvalError>;
  readonly changeSet: ChangeSet;
  readonly state: ExportedEngineState;
  readonly explanation?: FieldExplanation;
  readonly trace: EvaluationTraceEvent | null;
}

type ParseResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly code: string; readonly message: string };

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isEngineValue(value: unknown): value is EngineValue {
  if (
    value === null ||
    typeof value === 'string' ||
    typeof value === 'number' ||
    typeof value === 'boolean'
  ) {
    return typeof value === 'number' ? Number.isFinite(value) : true;
  }
  if (Array.isArray(value)) {
    return value.every((entry) => isEngineValue(entry));
  }
  return false;
}

function parseEngineValueRecord(
  value: unknown,
  fieldName: string,
): ParseResult<Record<string, EngineValue>> {
  if (!isPlainRecord(value)) {
    return {
      ok: false,
      code: ApiErrorCode.InvalidPayload,
      message: `Field "${fieldName}" must be a plain object`,
    };
  }
  const result: Record<string, EngineValue> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (!isEngineValue(entry)) {
      return {
        ok: false,
        code: ApiErrorCode.InvalidPayload,
        message: `Field "${fieldName}.${key}" must be a primitive or array EngineValue`,
      };
    }
    result[key] = entry;
  }
  return { ok: true, value: result };
}

function parseEvaluateBody(raw: unknown): ParseResult<EvaluateRequestBody> {
  if (!isPlainRecord(raw)) {
    return {
      ok: false,
      code: ApiErrorCode.InvalidPayload,
      message: 'Request body must be a JSON object',
    };
  }

  let inputs: Record<string, EngineValue> | undefined;
  if (raw['inputs'] !== undefined) {
    const parsedInputs = parseEngineValueRecord(raw['inputs'], 'inputs');
    if (!parsedInputs.ok) return parsedInputs;
    inputs = parsedInputs.value;
  }

  let items: Record<string, EngineValue>[] | undefined;
  if (raw['items'] !== undefined) {
    if (!Array.isArray(raw['items'])) {
      return {
        ok: false,
        code: ApiErrorCode.InvalidPayload,
        message: 'Field "items" must be an array of item objects',
      };
    }
    items = [];
    for (let i = 0; i < raw['items'].length; i += 1) {
      const parsedItem = parseEngineValueRecord(raw['items'][i], `items[${i}]`);
      if (!parsedItem.ok) return parsedItem;
      items.push(parsedItem.value);
    }
  }

  let invoiceDate: string | undefined;
  if (raw['invoiceDate'] !== undefined) {
    if (typeof raw['invoiceDate'] !== 'string' || raw['invoiceDate'].trim() === '') {
      return {
        ok: false,
        code: ApiErrorCode.InvalidPayload,
        message: 'Field "invoiceDate" must be a non-empty string',
      };
    }
    invoiceDate = raw['invoiceDate'];
  }

  let clock: number | undefined;
  if (raw['clock'] !== undefined) {
    if (typeof raw['clock'] !== 'number' || !Number.isFinite(raw['clock'])) {
      return {
        ok: false,
        code: ApiErrorCode.InvalidPayload,
        message: 'Field "clock" must be a finite epoch millisecond number',
      };
    }
    clock = raw['clock'];
  }

  let timeZone: string | undefined;
  if (raw['timeZone'] !== undefined) {
    if (typeof raw['timeZone'] !== 'string') {
      return {
        ok: false,
        code: ApiErrorCode.InvalidPayload,
        message: 'Field "timeZone" must be a string',
      };
    }
    timeZone = raw['timeZone'];
  }

  let idPrefix: string | undefined;
  if (raw['idPrefix'] !== undefined) {
    if (typeof raw['idPrefix'] !== 'string' || raw['idPrefix'].trim() === '') {
      return {
        ok: false,
        code: ApiErrorCode.InvalidPayload,
        message: 'Field "idPrefix" must be a non-empty string',
      };
    }
    idPrefix = raw['idPrefix'];
  }

  return {
    ok: true,
    value: {
      inputs,
      items,
      invoiceDate,
      clock,
      timeZone,
      idPrefix,
    },
  };
}

function parseExplainBody(raw: unknown): ParseResult<ExplainRequestBody> {
  const base = parseEvaluateBody(raw);
  if (!base.ok) return base;
  if (!isPlainRecord(raw) || typeof raw['path'] !== 'string' || raw['path'].trim() === '') {
    return {
      ok: false,
      code: ApiErrorCode.InvalidPayload,
      message: 'Field "path" must be a non-empty string',
    };
  }
  return {
    ok: true,
    value: {
      ...base.value,
      path: raw['path'],
    },
  };
}

function createSequentialIdGenerator(prefix: string): () => string {
  let sequence = 0;
  return () => {
    sequence += 1;
    return `${prefix}-${sequence}`;
  };
}

function executeInvoiceRules(
  payload: EvaluateRequestBody,
  explainPath?: string,
): EvaluationRunResult {
  const traces: EvaluationTraceEvent[] = [];
  const fixedClock = payload.clock;
  const options: EngineOptions = {
    timeZone: payload.timeZone ?? TimeZone.Utc,
    idGenerator: createSequentialIdGenerator(payload.idPrefix ?? DEFAULT_ID_PREFIX),
    ...(fixedClock !== undefined ? { clock: () => fixedClock } : {}),
    ...(explainPath !== undefined
      ? {
          onTrace: (event: EvaluationTraceEvent) => {
            traces.push(event);
          },
        }
      : {}),
  };

  const engine = new EavEngineWithValidation(undefined, undefined, options);
  try {
    const transformed = new SchemaTransform().transform(createInvoiceSchema(payload.invoiceDate));
    engine.compile(transformed.coreSchema, { schemaVersion: transformed.schemaVersion });

    const changeSet = engine.batch(() => {
      if (payload.items !== undefined) {
        for (const item of payload.items) {
          engine.dispatch({
            type: CommandType.AppendItem,
            path: ITEMS_COLLECTION_PATH,
            payload: item,
            origin: CommandOrigin.User,
          });
        }
      }
      if (payload.inputs !== undefined) {
        for (const [path, value] of Object.entries(payload.inputs)) {
          engine.dispatch({
            type: CommandType.SetValue,
            path,
            payload: value,
            origin: CommandOrigin.User,
          });
        }
      }
    });

    const snapshot = engine.getBlackboard().snapshot();
    const values: Record<string, EngineValue> = {};
    const errors: Record<string, EvalError> = {};
    for (const [fieldPath, node] of Object.entries(snapshot)) {
      if (node.kind === 'value') {
        values[fieldPath] = node.value;
      } else {
        errors[fieldPath] = node.error;
      }
    }

    return {
      values,
      errors,
      changeSet,
      state: engine.exportState(),
      ...(explainPath !== undefined ? { explanation: engine.explain(explainPath) } : {}),
      trace: traces[traces.length - 1] ?? null,
    };
  } finally {
    engine.destroy();
  }
}

export const app = new Hono();

app.get('/health', (c) => c.json({ status: 'ok' }, HttpStatus.Ok));

app.post('/evaluate', async (c) => {
  let rawBody: unknown;
  try {
    rawBody = await c.req.json();
  } catch {
    return c.json(
      { error: { code: ApiErrorCode.InvalidJson, message: 'Request body must be valid JSON' } },
      HttpStatus.BadRequest,
    );
  }

  const parsed = parseEvaluateBody(rawBody);
  if (!parsed.ok) {
    return c.json({ error: { code: parsed.code, message: parsed.message } }, HttpStatus.BadRequest);
  }

  try {
    const result = executeInvoiceRules(parsed.value);
    return c.json(
      {
        values: result.values,
        errors: result.errors,
        changeSet: result.changeSet,
        state: result.state,
      },
      HttpStatus.Ok,
    );
  } catch (error) {
    if (error instanceof EavProtocolError) {
      return c.json({ error: { code: error.code, message: error.message } }, HttpStatus.BadRequest);
    }
    throw error;
  }
});

app.post('/explain', async (c) => {
  let rawBody: unknown;
  try {
    rawBody = await c.req.json();
  } catch {
    return c.json(
      { error: { code: ApiErrorCode.InvalidJson, message: 'Request body must be valid JSON' } },
      HttpStatus.BadRequest,
    );
  }

  const parsed = parseExplainBody(rawBody);
  if (!parsed.ok) {
    return c.json({ error: { code: parsed.code, message: parsed.message } }, HttpStatus.BadRequest);
  }

  try {
    const result = executeInvoiceRules(parsed.value, parsed.value.path);
    return c.json(
      {
        explanation: result.explanation,
        trace: result.trace,
      },
      HttpStatus.Ok,
    );
  } catch (error) {
    if (error instanceof EavProtocolError) {
      return c.json({ error: { code: error.code, message: error.message } }, HttpStatus.BadRequest);
    }
    throw error;
  }
});

export default app;

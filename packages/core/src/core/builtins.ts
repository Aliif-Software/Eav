import { DateConstant, EngineLimit, ErrorCode } from '../constants';
import type { ASTNode } from '../parser/ast';
import { roundDecimal } from '../precision/decimal';
import {
  ArityKind,
  FunctionMode,
  FunctionName,
  type EvalResult,
  type EngineValue,
  type FunctionDefinition,
  type LazyEvalContext,
} from './model';
import { formatUtcIsoDate } from './runtime-clock';

function valueAt(args: readonly EngineValue[], index: number): EngineValue {
  const value = args[index];
  return value === undefined ? null : value;
}

function nodeAt(args: readonly ASTNode[], index: number): ASTNode {
  const node = args[index];
  if (node === undefined) {
    return { type: 'Literal', value: null };
  }
  return node;
}

function numericResult(value: EngineValue): EvalResult<EngineValue> {
  return { ok: true, value };
}

function typeMismatch(
  operation: string,
  value: EngineValue,
  expected: string,
): EvalResult<EngineValue> {
  return {
    ok: false,
    error: {
      code: ErrorCode.EvalTypeMismatch,
      message: `${operation} expected ${expected}, got ${typeof value}`,
    },
  };
}

type NumberCollection =
  | { readonly kind: 'values'; readonly values: number[] }
  | { readonly kind: 'error'; readonly error: EvalResult<EngineValue> };

function collectNumbers(args: readonly EngineValue[], operation: string): NumberCollection {
  const values: number[] = [];
  const add = (value: EngineValue): boolean => {
    if (value === null) return true;
    if (typeof value !== 'number') return false;
    values.push(value);
    return true;
  };
  for (const arg of args) {
    if (Array.isArray(arg)) {
      for (const item of arg) {
        if (!add(item)) return { kind: 'error', error: typeMismatch(operation, item, 'number') };
      }
      continue;
    }
    if (!add(arg)) return { kind: 'error', error: typeMismatch(operation, arg, 'number') };
  }
  return { kind: 'values', values };
}

export const absDefinition: FunctionDefinition = {
  name: FunctionName.Abs,
  mode: FunctionMode.Eager,
  arity: { kind: ArityKind.Exact, count: 1 },
  evaluate: (args) => {
    const x = valueAt(args, 0);
    if (typeof x !== 'number') return typeMismatch('ABS', x, 'number');
    return numericResult(Math.abs(x));
  },
};

export const minDefinition: FunctionDefinition = {
  name: FunctionName.Min,
  mode: FunctionMode.Eager,
  arity: { kind: ArityKind.Variadic, min: 1 },
  evaluate: (args) => {
    const collected = collectNumbers(args, FunctionName.Min);
    if (collected.kind === 'error') return collected.error;
    if (collected.values.length === 0) return numericResult(null);
    let min = Infinity;
    for (const value of collected.values) {
      if (value < min) min = value;
    }
    return numericResult(min);
  },
};

export const maxDefinition: FunctionDefinition = {
  name: FunctionName.Max,
  mode: FunctionMode.Eager,
  arity: { kind: ArityKind.Variadic, min: 1 },
  evaluate: (args) => {
    const collected = collectNumbers(args, FunctionName.Max);
    if (collected.kind === 'error') return collected.error;
    if (collected.values.length === 0) return numericResult(null);
    let max = -Infinity;
    for (const value of collected.values) {
      if (value > max) max = value;
    }
    return numericResult(max);
  },
};

export const roundDefinition: FunctionDefinition = {
  name: FunctionName.Round,
  mode: FunctionMode.Eager,
  arity: { kind: ArityKind.Exact, count: 2 },
  evaluate: (args) => {
    const x = valueAt(args, 0);
    const digits = valueAt(args, 1);
    if (typeof x !== 'number' || typeof digits !== 'number') {
      return {
        ok: false,
        error: { code: ErrorCode.EvalTypeMismatch, message: 'ROUND expected two numbers' },
      };
    }
    if (!Number.isInteger(digits) || Math.abs(digits) > EngineLimit.MaxRoundDigits) {
      return {
        ok: false,
        error: {
          code: ErrorCode.EvalInvalidArgument,
          message: `ROUND digits must be an integer between -${EngineLimit.MaxRoundDigits} and ${EngineLimit.MaxRoundDigits}, got ${digits}`,
        },
      };
    }
    return numericResult(roundDecimal(x, digits));
  },
};

export const sumDefinition: FunctionDefinition = {
  name: FunctionName.Sum,
  mode: FunctionMode.Eager,
  arity: { kind: ArityKind.Variadic, min: 1 },
  evaluate: (args) => {
    let total = 0;
    for (const arg of args) {
      if (arg === null) continue;
      if (typeof arg === 'number') {
        total += arg;
        continue;
      }
      if (!Array.isArray(arg)) {
        return {
          ok: false,
          error: {
            code: ErrorCode.EvalTypeMismatch,
            message: `SUM expected numbers, got ${typeof arg}`,
          },
        };
      }
      for (const item of arg) {
        if (item === null) continue;
        if (typeof item !== 'number') {
          return {
            ok: false,
            error: {
              code: ErrorCode.EvalTypeMismatch,
              message: `SUM expected numbers, got ${typeof item} in array`,
            },
          };
        }
        total += item;
      }
    }
    return numericResult(total);
  },
};

export const countDefinition: FunctionDefinition = {
  name: FunctionName.Count,
  mode: FunctionMode.Eager,
  arity: { kind: ArityKind.Variadic, min: 1 },
  evaluate: (args) => {
    let count = 0;
    for (const arg of args) {
      count += Array.isArray(arg) ? arg.length : 1;
    }
    return numericResult(count);
  },
};

export const avgDefinition: FunctionDefinition = {
  name: FunctionName.Avg,
  mode: FunctionMode.Eager,
  arity: { kind: ArityKind.Variadic, min: 1 },
  evaluate: (args) => {
    let total = 0;
    let count = 0;
    for (const arg of args) {
      if (arg === null) continue;
      if (typeof arg === 'number') {
        total += arg;
        count++;
        continue;
      }
      if (!Array.isArray(arg)) {
        return {
          ok: false,
          error: {
            code: ErrorCode.EvalTypeMismatch,
            message: `AVG expected numbers, got ${typeof arg}`,
          },
        };
      }
      for (const item of arg) {
        if (item === null) continue;
        if (typeof item !== 'number') {
          return {
            ok: false,
            error: {
              code: ErrorCode.EvalTypeMismatch,
              message: `AVG expected numbers, got ${typeof item} in array`,
            },
          };
        }
        total += item;
        count++;
      }
    }
    if (count === 0) return { ok: true, value: null };
    return numericResult(total / count);
  },
};

export const ifDefinition: FunctionDefinition = {
  name: FunctionName.If,
  mode: FunctionMode.Lazy,
  arity: { kind: ArityKind.Exact, count: 3 },
  evaluate: (args: readonly ASTNode[], ctx: LazyEvalContext): EvalResult<EngineValue> => {
    const condition = ctx.evaluate(nodeAt(args, 0));
    if (!condition.ok) return condition;
    if (typeof condition.value !== 'boolean') {
      return {
        ok: false,
        error: {
          code: ErrorCode.EvalTypeMismatch,
          message: `IF expected boolean condition, got ${typeof condition.value}`,
        },
      };
    }
    return ctx.evaluate(condition.value ? nodeAt(args, 1) : nodeAt(args, 2));
  },
};

export const coalesceDefinition: FunctionDefinition = {
  name: FunctionName.Coalesce,
  mode: FunctionMode.Lazy,
  arity: { kind: ArityKind.Variadic, min: 1 },
  evaluate: (args: readonly ASTNode[], ctx: LazyEvalContext): EvalResult<EngineValue> => {
    for (const arg of args) {
      const result = ctx.evaluate(arg);
      if (!result.ok) return result;
      if (result.value !== null) return result;
    }
    return { ok: true, value: null };
  },
};

export const isNullDefinition: FunctionDefinition = {
  name: FunctionName.IsNull,
  mode: FunctionMode.Eager,
  arity: { kind: ArityKind.Exact, count: 1 },
  evaluate: (args) => ({ ok: true, value: valueAt(args, 0) === null }),
};

export const sqrtDefinition: FunctionDefinition = {
  name: FunctionName.Sqrt,
  mode: FunctionMode.Eager,
  arity: { kind: ArityKind.Exact, count: 1 },
  evaluate: (args) => {
    const x = valueAt(args, 0);
    if (typeof x !== 'number') return typeMismatch('SQRT', x, 'number');
    if (x < 0) {
      return {
        ok: false,
        error: {
          code: ErrorCode.EvalInvalidArgument,
          message: 'SQRT cannot take a negative number',
        },
      };
    }
    return numericResult(Math.sqrt(x));
  },
};

export const powerDefinition: FunctionDefinition = {
  name: FunctionName.Power,
  mode: FunctionMode.Eager,
  arity: { kind: ArityKind.Exact, count: 2 },
  evaluate: (args) => {
    const base = valueAt(args, 0);
    const exp = valueAt(args, 1);
    if (typeof base !== 'number' || typeof exp !== 'number') {
      return {
        ok: false,
        error: { code: ErrorCode.EvalTypeMismatch, message: 'POWER expected two numbers' },
      };
    }
    return numericResult(Math.pow(base, exp));
  },
};

export const modDefinition: FunctionDefinition = {
  name: FunctionName.Mod,
  mode: FunctionMode.Eager,
  arity: { kind: ArityKind.Exact, count: 2 },
  evaluate: (args) => {
    const a = valueAt(args, 0);
    const b = valueAt(args, 1);
    if (typeof a !== 'number' || typeof b !== 'number') {
      return {
        ok: false,
        error: { code: ErrorCode.EvalTypeMismatch, message: 'MOD expected two numbers' },
      };
    }
    if (b === 0) {
      return {
        ok: false,
        error: { code: ErrorCode.EvalDivisionByZero, message: 'Modulo by zero' },
      };
    }
    return numericResult(a % b);
  },
};

export const ceilDefinition: FunctionDefinition = {
  name: FunctionName.Ceil,
  mode: FunctionMode.Eager,
  arity: { kind: ArityKind.Exact, count: 1 },
  evaluate: (args) => {
    const x = valueAt(args, 0);
    if (typeof x !== 'number') return typeMismatch('CEIL', x, 'number');
    return numericResult(Math.ceil(x));
  },
};

export const floorDefinition: FunctionDefinition = {
  name: FunctionName.Floor,
  mode: FunctionMode.Eager,
  arity: { kind: ArityKind.Exact, count: 1 },
  evaluate: (args) => {
    const x = valueAt(args, 0);
    if (typeof x !== 'number') return typeMismatch('FLOOR', x, 'number');
    return numericResult(Math.floor(x));
  },
};

export const concatDefinition: FunctionDefinition = {
  name: FunctionName.Concat,
  mode: FunctionMode.Eager,
  arity: { kind: ArityKind.Variadic, min: 1 },
  evaluate: (args) => {
    let result = '';
    for (const arg of args) {
      if (typeof arg !== 'string') {
        return {
          ok: false,
          error: {
            code: ErrorCode.EvalTypeMismatch,
            message: `CONCAT expected strings, got ${typeof arg}`,
          },
        };
      }
      result += arg;
    }
    return { ok: true, value: result };
  },
};

export const containsDefinition: FunctionDefinition = {
  name: FunctionName.Contains,
  mode: FunctionMode.Eager,
  arity: { kind: ArityKind.Exact, count: 2 },
  evaluate: (args) => {
    const haystack = valueAt(args, 0);
    const needle = valueAt(args, 1);
    if (typeof haystack === 'string') {
      if (typeof needle !== 'string') return typeMismatch(FunctionName.Contains, needle, 'string');
      return { ok: true, value: haystack.includes(needle) };
    }
    if (!Array.isArray(haystack)) {
      return {
        ok: false,
        error: {
          code: ErrorCode.EvalTypeMismatch,
          message: `CONTAINS expected array as first argument, got ${typeof haystack}`,
        },
      };
    }
    return {
      ok: true,
      value: haystack.some((item) => typeof item === typeof needle && item === needle),
    };
  },
};

export const sumIfDefinition: FunctionDefinition = {
  name: FunctionName.SumIf,
  mode: FunctionMode.Lazy,
  arity: { kind: ArityKind.Range, min: 2, max: 3 },
  evaluate: (args, ctx) => {
    const source = ctx.evaluate(nodeAt(args, 0));
    if (!source.ok) return source;
    if (!Array.isArray(source.value))
      return typeMismatch(FunctionName.SumIf, source.value, 'array');
    let total = 0;
    for (const item of source.value) {
      const scope = { ...ctx.scope, $item: { kind: 'value' as const, value: item } };
      const predicate = ctx.evaluateIn(nodeAt(args, 1), scope);
      if (!predicate.ok) return predicate;
      if (typeof predicate.value !== 'boolean')
        return typeMismatch(FunctionName.SumIf, predicate.value, 'boolean');
      if (predicate.value !== true) continue;
      const selected =
        args.length === 3
          ? ctx.evaluateIn(nodeAt(args, 2), scope)
          : ({ ok: true, value: item } as EvalResult<EngineValue>);
      if (!selected.ok) return selected;
      if (typeof selected.value !== 'number')
        return typeMismatch(FunctionName.SumIf, selected.value, 'number');
      total += selected.value;
    }
    return numericResult(total);
  },
};

export const countIfDefinition: FunctionDefinition = {
  name: FunctionName.CountIf,
  mode: FunctionMode.Lazy,
  arity: { kind: ArityKind.Exact, count: 2 },
  evaluate: (args, ctx) => {
    const source = ctx.evaluate(nodeAt(args, 0));
    if (!source.ok) return source;
    if (!Array.isArray(source.value))
      return typeMismatch(FunctionName.CountIf, source.value, 'array');
    let count = 0;
    for (const item of source.value) {
      const scope = { ...ctx.scope, $item: { kind: 'value' as const, value: item } };
      const predicate = ctx.evaluateIn(nodeAt(args, 1), scope);
      if (!predicate.ok) return predicate;
      if (typeof predicate.value !== 'boolean')
        return typeMismatch(FunctionName.CountIf, predicate.value, 'boolean');
      if (predicate.value === true) count++;
    }
    return numericResult(count);
  },
};

export const anyDefinition: FunctionDefinition = {
  name: FunctionName.Any,
  mode: FunctionMode.Lazy,
  arity: { kind: ArityKind.Exact, count: 2 },
  evaluate: (args, ctx) => {
    const source = ctx.evaluate(nodeAt(args, 0));
    if (!source.ok) return source;
    if (!Array.isArray(source.value)) return typeMismatch(FunctionName.Any, source.value, 'array');
    for (const item of source.value) {
      const scope = { ...ctx.scope, $item: { kind: 'value' as const, value: item } };
      const predicate = ctx.evaluateIn(nodeAt(args, 1), scope);
      if (!predicate.ok) return predicate;
      if (typeof predicate.value !== 'boolean')
        return typeMismatch(FunctionName.Any, predicate.value, 'boolean');
      if (predicate.value === true) return { ok: true, value: true };
    }
    return { ok: true, value: false };
  },
};

export const allDefinition: FunctionDefinition = {
  name: FunctionName.All,
  mode: FunctionMode.Lazy,
  arity: { kind: ArityKind.Exact, count: 2 },
  evaluate: (args, ctx) => {
    const source = ctx.evaluate(nodeAt(args, 0));
    if (!source.ok) return source;
    if (!Array.isArray(source.value)) return typeMismatch(FunctionName.All, source.value, 'array');
    for (const item of source.value) {
      const scope = { ...ctx.scope, $item: { kind: 'value' as const, value: item } };
      const predicate = ctx.evaluateIn(nodeAt(args, 1), scope);
      if (!predicate.ok) return predicate;
      if (typeof predicate.value !== 'boolean')
        return typeMismatch(FunctionName.All, predicate.value, 'boolean');
      if (predicate.value !== true) return { ok: true, value: false };
    }
    return { ok: true, value: true };
  },
};

export const lenDefinition: FunctionDefinition = {
  name: FunctionName.Len,
  mode: FunctionMode.Eager,
  arity: { kind: ArityKind.Exact, count: 1 },
  evaluate: (args) => {
    const value = valueAt(args, 0);
    if (typeof value === 'string' || Array.isArray(value)) return numericResult(value.length);
    return {
      ok: false,
      error: { code: ErrorCode.EvalTypeMismatch, message: 'LEN expected a string or array' },
    };
  },
};

export const trimDefinition: FunctionDefinition = {
  name: FunctionName.Trim,
  mode: FunctionMode.Eager,
  arity: { kind: ArityKind.Exact, count: 1 },
  evaluate: (args) => {
    const value = valueAt(args, 0);
    if (typeof value !== 'string') return typeMismatch(FunctionName.Trim, value, 'string');
    return { ok: true, value: value.trim() };
  },
};

export const matchDefinition: FunctionDefinition = {
  name: FunctionName.Match,
  mode: FunctionMode.Eager,
  arity: { kind: ArityKind.Exact, count: 2 },
  evaluate: (args) => {
    const value = valueAt(args, 0);
    const pattern = valueAt(args, 1);
    if (typeof value !== 'string' || typeof pattern !== 'string') {
      return {
        ok: false,
        error: { code: ErrorCode.EvalTypeMismatch, message: 'MATCH expected two strings' },
      };
    }
    if (pattern.length > 200 || /\([^)]*[+*][^)]*\)[+*]/.test(pattern)) {
      return {
        ok: false,
        error: { code: ErrorCode.EvalInvalidArgument, message: 'MATCH received an unsafe pattern' },
      };
    }
    try {
      return { ok: true, value: new RegExp(pattern).test(value) };
    } catch {
      return {
        ok: false,
        error: {
          code: ErrorCode.EvalInvalidArgument,
          message: 'MATCH received an invalid pattern',
        },
      };
    }
  },
};

function isValidIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function createStringTransformDefinition(
  name: FunctionName,
  transform: (value: string) => string,
): FunctionDefinition {
  return {
    name,
    mode: FunctionMode.Eager,
    arity: { kind: ArityKind.Exact, count: 1 },
    evaluate: (args) => {
      const value = valueAt(args, 0);
      if (typeof value !== 'string') return typeMismatch(name, value, 'string');
      return { ok: true, value: transform(value) };
    },
  };
}

export const textDefinition: FunctionDefinition = {
  name: FunctionName.Text,
  mode: FunctionMode.Eager,
  arity: { kind: ArityKind.Exact, count: 1 },
  evaluate: (args) => {
    const value = valueAt(args, 0);
    if (typeof value === 'string') return { ok: true, value };
    if (typeof value === 'boolean') return { ok: true, value: String(value) };
    if (typeof value === 'number') {
      if (!Number.isFinite(value)) {
        return typeMismatch(FunctionName.Text, value, 'finite number, boolean, or string');
      }
      return { ok: true, value: Object.is(value, -0) ? '0' : String(value) };
    }
    return typeMismatch(FunctionName.Text, value, 'number, boolean, or string');
  },
};

export const upperDefinition: FunctionDefinition = createStringTransformDefinition(
  FunctionName.Upper,
  (value) => value.toUpperCase(),
);

export const lowerDefinition: FunctionDefinition = createStringTransformDefinition(
  FunctionName.Lower,
  (value) => value.toLowerCase(),
);

export const dateDiffDefinition: FunctionDefinition = {
  name: FunctionName.DateDiff,
  mode: FunctionMode.Eager,
  arity: { kind: ArityKind.Exact, count: 2 },
  evaluate: (args) => {
    const left = valueAt(args, 0);
    const right = valueAt(args, 1);
    if (typeof left !== 'string' || typeof right !== 'string') {
      return {
        ok: false,
        error: { code: ErrorCode.EvalTypeMismatch, message: 'DATE_DIFF expected two strings' },
      };
    }
    if (!isValidIsoDate(left) || !isValidIsoDate(right)) {
      return {
        ok: false,
        error: {
          code: ErrorCode.EvalInvalidArgument,
          message: 'DATE_DIFF received an invalid date',
        },
      };
    }
    const leftTime = Date.parse(`${left}T00:00:00Z`);
    const rightTime = Date.parse(`${right}T00:00:00Z`);
    return numericResult((leftTime - rightTime) / DateConstant.MsPerDay);
  },
};

export const dateAddDefinition: FunctionDefinition = {
  name: FunctionName.DateAdd,
  mode: FunctionMode.Eager,
  arity: { kind: ArityKind.Exact, count: 2 },
  evaluate: (args) => {
    const dateStr = valueAt(args, 0);
    const days = valueAt(args, 1);
    if (typeof dateStr !== 'string') {
      return typeMismatch(FunctionName.DateAdd, dateStr, 'string');
    }
    if (typeof days !== 'number') {
      return typeMismatch(FunctionName.DateAdd, days, 'number');
    }
    if (!isValidIsoDate(dateStr)) {
      return {
        ok: false,
        error: {
          code: ErrorCode.EvalInvalidArgument,
          message: `${FunctionName.DateAdd} received an invalid date`,
        },
      };
    }
    if (!Number.isSafeInteger(days)) {
      return {
        ok: false,
        error: {
          code: ErrorCode.EvalInvalidArgument,
          message: `${FunctionName.DateAdd} expected an integer day offset`,
        },
      };
    }
    const targetMs = Date.parse(`${dateStr}T00:00:00Z`) + days * DateConstant.MsPerDay;
    const shifted = new Date(targetMs);
    const year = shifted.getUTCFullYear();
    if (Number.isNaN(year) || year < 0 || year > 9999) {
      return {
        ok: false,
        error: {
          code: ErrorCode.EvalInvalidArgument,
          message: `${FunctionName.DateAdd} resulting date is out of supported YYYY-MM-DD range`,
        },
      };
    }
    return { ok: true, value: formatUtcIsoDate(targetMs) };
  },
};

export const todayDefinition: FunctionDefinition = {
  name: FunctionName.Today,
  mode: FunctionMode.Eager,
  arity: { kind: ArityKind.Exact, count: 0 },
  pure: false,
  evaluate: (_args, runtime) => {
    const nowMs = runtime ? runtime.clock() : Date.now();
    if (!Number.isFinite(nowMs) || Number.isNaN(new Date(nowMs).getTime())) {
      return {
        ok: false,
        error: {
          code: ErrorCode.EvalInvalidArgument,
          message: 'TODAY received an invalid timestamp from clock',
        },
      };
    }
    const formatted = runtime ? runtime.formatDate(nowMs) : formatUtcIsoDate(nowMs);
    return { ok: true, value: formatted };
  },
};

export const allBuiltins: readonly FunctionDefinition[] = [
  absDefinition,
  minDefinition,
  maxDefinition,
  roundDefinition,
  sumDefinition,
  countDefinition,
  avgDefinition,
  ifDefinition,
  coalesceDefinition,
  isNullDefinition,
  sqrtDefinition,
  powerDefinition,
  modDefinition,
  ceilDefinition,
  floorDefinition,
  concatDefinition,
  containsDefinition,
  sumIfDefinition,
  countIfDefinition,
  anyDefinition,
  allDefinition,
  lenDefinition,
  trimDefinition,
  matchDefinition,
  textDefinition,
  upperDefinition,
  lowerDefinition,
  dateDiffDefinition,
  dateAddDefinition,
  todayDefinition,
];

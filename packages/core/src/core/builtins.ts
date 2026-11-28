import { ErrorCode } from '../constants';
import { EvalResult, EngineValue, FunctionDefinition } from './model';

export const absDefinition: FunctionDefinition = {
  name: 'ABS',
  arity: 1,
  evaluate: (args: EngineValue[]): EvalResult<EngineValue> => {
    const x = args[0];
    if (typeof x !== 'number') {
      return {
        ok: false,
        error: {
          code: ErrorCode.EvalTypeMismatch,
          message: `ABS expected number, got ${typeof x}`,
        },
      };
    }
    return { ok: true, value: Math.abs(x) };
  },
};

export const minDefinition: FunctionDefinition = {
  name: 'MIN',
  arity: 'variadic',
  evaluate: (args: EngineValue[]): EvalResult<EngineValue> => {
    if (args.length === 0) {
      return {
        ok: false,
        error: {
          code: ErrorCode.EvalInvalidArguments,
          message: 'MIN expects at least 1 argument',
        },
      };
    }
    let min = Infinity;
    for (const arg of args) {
      if (typeof arg !== 'number') {
        return {
          ok: false,
          error: {
            code: ErrorCode.EvalTypeMismatch,
            message: `MIN expected number, got ${typeof arg}`,
          },
        };
      }
      if (arg < min) min = arg;
    }
    return { ok: true, value: min };
  },
};

export const maxDefinition: FunctionDefinition = {
  name: 'MAX',
  arity: 'variadic',
  evaluate: (args: EngineValue[]): EvalResult<EngineValue> => {
    if (args.length === 0) {
      return {
        ok: false,
        error: {
          code: ErrorCode.EvalInvalidArguments,
          message: 'MAX expects at least 1 argument',
        },
      };
    }
    let max = -Infinity;
    for (const arg of args) {
      if (typeof arg !== 'number') {
        return {
          ok: false,
          error: {
            code: ErrorCode.EvalTypeMismatch,
            message: `MAX expected number, got ${typeof arg}`,
          },
        };
      }
      if (arg > max) max = arg;
    }
    return { ok: true, value: max };
  },
};

export const roundDefinition: FunctionDefinition = {
  name: 'ROUND',
  arity: 'variadic',
  evaluate: (args: EngineValue[]): EvalResult<EngineValue> => {
    if (args.length === 0 || args.length > 2) {
      return {
        ok: false,
        error: {
          code: ErrorCode.EvalInvalidArguments,
          message: `ROUND expects 1-2 arguments, got ${args.length}`,
        },
      };
    }
    const x = args[0];
    const digits = args.length === 2 ? args[1] : 0;
    if (typeof x !== 'number' || typeof digits !== 'number') {
      return {
        ok: false,
        error: {
          code: ErrorCode.EvalTypeMismatch,
          message: `ROUND expected numbers, got ${typeof x}, ${typeof digits}`,
        },
      };
    }
    const factor = Math.pow(10, digits);
    return { ok: true, value: Math.round(x * factor) / factor };
  },
};

export const sumDefinition: FunctionDefinition = {
  name: 'SUM',
  arity: 'variadic',
  evaluate: (args: EngineValue[]): EvalResult<EngineValue> => {
    if (args.length === 0) {
      return {
        ok: false,
        error: {
          code: ErrorCode.EvalInvalidArguments,
          message: 'SUM expects at least 1 argument',
        },
      };
    }

    let total = 0;
    for (const arg of args) {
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

    return { ok: true, value: total };
  },
};

export const countDefinition: FunctionDefinition = {
  name: 'COUNT',
  arity: 'variadic',
  evaluate: (args: EngineValue[]): EvalResult<EngineValue> => {
    if (args.length === 0) {
      return {
        ok: false,
        error: {
          code: ErrorCode.EvalInvalidArguments,
          message: 'COUNT expects at least 1 argument',
        },
      };
    }

    let count = 0;
    for (const arg of args) {
      if (Array.isArray(arg)) {
        count += arg.length;
        continue;
      }
      count += 1;
    }

    return { ok: true, value: count };
  },
};

export const avgDefinition: FunctionDefinition = {
  name: 'AVG',
  arity: 'variadic',
  evaluate: (args: EngineValue[]): EvalResult<EngineValue> => {
    if (args.length === 0) {
      return {
        ok: false,
        error: {
          code: ErrorCode.EvalInvalidArguments,
          message: 'AVG expects at least 1 argument',
        },
      };
    }

    let total = 0;
    let count = 0;
    for (const arg of args) {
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

    if (count === 0) {
      return {
        ok: false,
        error: {
          code: ErrorCode.EvalInvalidArguments,
          message: 'AVG cannot compute average of empty set',
        },
      };
    }

    return { ok: true, value: total / count };
  },
};

export const ifDefinition: FunctionDefinition = {
  name: 'IF',
  arity: 3,
  evaluate: (args: EngineValue[]): EvalResult<EngineValue> => {
    const condition = args[0]!;
    const trueValue = args[1]!;
    const falseValue = args[2]!;
    if (typeof condition !== 'boolean') {
      return {
        ok: false,
        error: {
          code: ErrorCode.EvalTypeMismatch,
          message: `IF expected boolean condition, got ${typeof condition}`,
        },
      };
    }
    return { ok: true, value: condition ? trueValue : falseValue };
  },
};

export const sqrtDefinition: FunctionDefinition = {
  name: 'SQRT',
  arity: 1,
  evaluate: (args: EngineValue[]): EvalResult<EngineValue> => {
    const x = args[0];
    if (typeof x !== 'number') {
      return {
        ok: false,
        error: {
          code: ErrorCode.EvalTypeMismatch,
          message: `SQRT expected number, got ${typeof x}`,
        },
      };
    }
    if (x < 0) {
      return {
        ok: false,
        error: {
          code: ErrorCode.EvalInvalidArguments,
          message: 'SQRT cannot compute square root of negative number',
        },
      };
    }
    return { ok: true, value: Math.sqrt(x) };
  },
};

export const powerDefinition: FunctionDefinition = {
  name: 'POWER',
  arity: 2,
  evaluate: (args: EngineValue[]): EvalResult<EngineValue> => {
    const [base, exp] = args;
    if (typeof base !== 'number' || typeof exp !== 'number') {
      return {
        ok: false,
        error: {
          code: ErrorCode.EvalTypeMismatch,
          message: `POWER expected two numbers, got ${typeof base} and ${typeof exp}`,
        },
      };
    }
    return { ok: true, value: Math.pow(base, exp) };
  },
};

export const modDefinition: FunctionDefinition = {
  name: 'MOD',
  arity: 2,
  evaluate: (args: EngineValue[]): EvalResult<EngineValue> => {
    const [a, b] = args;
    if (typeof a !== 'number' || typeof b !== 'number') {
      return {
        ok: false,
        error: {
          code: ErrorCode.EvalTypeMismatch,
          message: `MOD expected two numbers, got ${typeof a} and ${typeof b}`,
        },
      };
    }
    if (b === 0) {
      return {
        ok: false,
        error: {
          code: ErrorCode.EvalDivisionByZero,
          message: 'Modulo by zero',
        },
      };
    }
    return { ok: true, value: a % b };
  },
};

export const ceilDefinition: FunctionDefinition = {
  name: 'CEIL',
  arity: 1,
  evaluate: (args: EngineValue[]): EvalResult<EngineValue> => {
    const x = args[0];
    if (typeof x !== 'number') {
      return {
        ok: false,
        error: {
          code: ErrorCode.EvalTypeMismatch,
          message: `CEIL expected number, got ${typeof x}`,
        },
      };
    }
    return { ok: true, value: Math.ceil(x) };
  },
};

export const floorDefinition: FunctionDefinition = {
  name: 'FLOOR',
  arity: 1,
  evaluate: (args: EngineValue[]): EvalResult<EngineValue> => {
    const x = args[0];
    if (typeof x !== 'number') {
      return {
        ok: false,
        error: {
          code: ErrorCode.EvalTypeMismatch,
          message: `FLOOR expected number, got ${typeof x}`,
        },
      };
    }
    return { ok: true, value: Math.floor(x) };
  },
};

export const concatDefinition: FunctionDefinition = {
  name: 'CONCAT',
  arity: 'variadic',
  evaluate: (args: EngineValue[]): EvalResult<EngineValue> => {
    if (args.length === 0) {
      return {
        ok: false,
        error: {
          code: ErrorCode.EvalInvalidArguments,
          message: 'CONCAT expects at least 1 argument',
        },
      };
    }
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
  name: 'CONTAINS',
  arity: 2,
  evaluate: (args: EngineValue[]): EvalResult<EngineValue> => {
    const [haystack, needle] = args;
    if (!Array.isArray(haystack)) {
      return {
        ok: false,
        error: {
          code: ErrorCode.EvalTypeMismatch,
          message: `CONTAINS expected array as first argument, got ${typeof haystack}`,
        },
      };
    }
    for (const item of haystack) {
      if (typeof item === typeof needle && item === needle) {
        return { ok: true, value: true };
      }
    }
    return { ok: true, value: false };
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
  sqrtDefinition,
  powerDefinition,
  modDefinition,
  ceilDefinition,
  floorDefinition,
  concatDefinition,
  containsDefinition,
];

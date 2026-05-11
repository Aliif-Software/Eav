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
  arity: 2,
  evaluate: (args: EngineValue[]): EvalResult<EngineValue> => {
    const [a, b] = args;
    if (typeof a !== 'number' || typeof b !== 'number') {
      return {
        ok: false,
        error: {
          code: ErrorCode.EvalTypeMismatch,
          message: 'MIN expects two numbers',
        },
      };
    }
    return { ok: true, value: Math.min(a, b) };
  },
};

export const maxDefinition: FunctionDefinition = {
  name: 'MAX',
  arity: 2,
  evaluate: (args: EngineValue[]): EvalResult<EngineValue> => {
    const [a, b] = args;
    if (typeof a !== 'number' || typeof b !== 'number') {
      return {
        ok: false,
        error: {
          code: ErrorCode.EvalTypeMismatch,
          message: 'MAX expects two numbers',
        },
      };
    }
    return { ok: true, value: Math.max(a, b) };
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

export const allBuiltins: readonly FunctionDefinition[] = [
  absDefinition,
  minDefinition,
  maxDefinition,
  roundDefinition,
  sumDefinition,
  countDefinition,
  avgDefinition,
  ifDefinition,
];

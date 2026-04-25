import { AstNodeType, ErrorCode } from '../constants';
import { EvalResult, EngineValue, ValueNode } from '../core/model';
import { IFunctionRegistry } from '../core/registry';
import {
  ASTNode,
  LiteralNode,
  IdentifierNode,
  BinaryExpressionNode,
  MemberExpressionNode,
  IndexExpressionNode,
  WildcardExpressionNode,
  CallExpressionNode,
  ConditionalExpressionNode,
} from './ast';

export interface IEvaluator {
  evaluate(ast: ASTNode, context: Readonly<Record<string, ValueNode>>): EvalResult<EngineValue>;
}

export class Evaluator implements IEvaluator {
  constructor(private functionRegistry: IFunctionRegistry) {}

  evaluate(ast: ASTNode, context: Readonly<Record<string, ValueNode>>): EvalResult<EngineValue> {
    return this.evaluateNode(ast, context);
  }

  private evaluateNode(
    node: ASTNode,
    context: Readonly<Record<string, ValueNode>>,
  ): EvalResult<EngineValue> {
    switch (node.type) {
      case AstNodeType.Literal:
        return this.evaluateLiteral(node);

      case AstNodeType.Identifier:
        return this.evaluateIdentifier(node, context);

      case AstNodeType.BinaryExpression:
        return this.evaluateBinaryExpression(node, context);

      case AstNodeType.MemberExpression:
        return this.evaluateMemberExpression(node, context);

      case AstNodeType.IndexExpression:
        return this.evaluateIndexExpression(node, context);

      case AstNodeType.WildcardExpression:
        return this.evaluateWildcardExpression(node, context);

      case AstNodeType.CallExpression:
        return this.evaluateCallExpression(node, context);

      case AstNodeType.ConditionalExpression:
        return this.evaluateConditionalExpression(node, context);

      default:
        return {
          ok: false,
          error: {
            code: ErrorCode.EvalInvalidArguments,
            message: `Unknown AST node type`,
          },
        };
    }
  }

  private evaluateLiteral(node: LiteralNode): EvalResult<EngineValue> {
    return { ok: true, value: node.value };
  }

  private evaluateIdentifier(
    node: IdentifierNode,
    context: Readonly<Record<string, ValueNode>>,
  ): EvalResult<EngineValue> {
    const valueNode = context[node.name];

    if (valueNode === undefined) {
      return {
        ok: false,
        error: {
          code: ErrorCode.EvalUndefinedRuntimeValue,
          message: `Identifier "${node.name}" is not defined`,
          path: node.name,
        },
      };
    }

    if (valueNode.kind === 'error') {
      return {
        ok: false,
        error: valueNode.error,
      };
    }

    return { ok: true, value: valueNode.value };
  }

  private evaluateBinaryExpression(
    node: BinaryExpressionNode,
    context: Readonly<Record<string, ValueNode>>,
  ): EvalResult<EngineValue> {
    const leftResult = this.evaluateNode(node.left, context);
    if (!leftResult.ok) return leftResult;

    const rightResult = this.evaluateNode(node.right, context);
    if (!rightResult.ok) return rightResult;

    const left = leftResult.value;
    const right = rightResult.value;

    // Strict type checking - no implicit coercion
    switch (node.operator) {
      case '+':
        if (typeof left !== 'number' || typeof right !== 'number') {
          return this.typeMismatchError('+', left, right);
        }
        return { ok: true, value: left + right };

      case '-':
        if (typeof left !== 'number' || typeof right !== 'number') {
          return this.typeMismatchError('-', left, right);
        }
        return { ok: true, value: left - right };

      case '*':
        if (typeof left !== 'number' || typeof right !== 'number') {
          return this.typeMismatchError('*', left, right);
        }
        return { ok: true, value: left * right };

      case '/':
        if (typeof left !== 'number' || typeof right !== 'number') {
          return this.typeMismatchError('/', left, right);
        }
        if (right === 0) {
          return {
            ok: false,
            error: {
              code: ErrorCode.EvalDivisionByZero,
              message: 'Division by zero',
            },
          };
        }
        return { ok: true, value: left / right };

      case '>':
        if (typeof left !== 'number' || typeof right !== 'number') {
          return this.typeMismatchError('>', left, right);
        }
        return { ok: true, value: left > right };

      case '<':
        if (typeof left !== 'number' || typeof right !== 'number') {
          return this.typeMismatchError('<', left, right);
        }
        return { ok: true, value: left < right };

      case '>=':
        if (typeof left !== 'number' || typeof right !== 'number') {
          return this.typeMismatchError('>=', left, right);
        }
        return { ok: true, value: left >= right };

      case '<=':
        if (typeof left !== 'number' || typeof right !== 'number') {
          return this.typeMismatchError('<=', left, right);
        }
        return { ok: true, value: left <= right };

      case '==':
        // Strict equality - no type coercion
        if (typeof left !== typeof right) {
          return {
            ok: false,
            error: {
              code: ErrorCode.EvalTypeMismatch,
              message: `Cannot compare ${typeof left} with ${typeof right} using ==`,
            },
          };
        }
        return { ok: true, value: left === right };

      case '!=':
        // Strict inequality - no type coercion
        if (typeof left !== typeof right) {
          return {
            ok: false,
            error: {
              code: ErrorCode.EvalTypeMismatch,
              message: `Cannot compare ${typeof left} with ${typeof right} using !=`,
            },
          };
        }
        return { ok: true, value: left !== right };

      default:
        return {
          ok: false,
          error: {
            code: ErrorCode.EvalInvalidArguments,
            message: `Unknown operator: ${node.operator}`,
          },
        };
    }
  }

  private evaluateMemberExpression(
    node: MemberExpressionNode,
    context: Readonly<Record<string, ValueNode>>,
  ): EvalResult<EngineValue> {
    // Special case: wildcard with member access, e.g., Items[*].Total
    if (node.object.type === 'WildcardExpression') {
      const wildcardPath = this.getPathFromNode(node.object);
      const fullWildcardPath = `${wildcardPath}.${node.property}`;
      return this.evaluateWildcardPath(fullWildcardPath, context);
    }

    const objectResult = this.evaluateNode(node.object, context);
    if (!objectResult.ok) return objectResult;

    const obj = objectResult.value;

    // For now, member expressions on non-objects return error
    // In full implementation, this would handle nested structures
    if (obj === null || typeof obj !== 'object' || Array.isArray(obj)) {
      return {
        ok: false,
        error: {
          code: ErrorCode.EvalNullAccess,
          message: `Cannot access property "${node.property}" on ${typeof obj}`,
        },
      };
    }

    // Object should be a record (from blackboard)
    const record = obj as Record<string, EngineValue>;
    const value = record[node.property];

    if (value === undefined) {
      return {
        ok: false,
        error: {
          code: ErrorCode.EvalUndefinedRuntimeValue,
          message: `Property "${node.property}" is undefined`,
          path: node.property,
        },
      };
    }

    return { ok: true, value };
  }

  private evaluateWildcardPath(
    wildcardPath: string,
    context: Readonly<Record<string, ValueNode>>,
  ): EvalResult<EngineValue> {
    const regexPattern = wildcardPath.replace(/\./g, '\\.').replace(/\[\*\]/g, '\\[\\d+\\]');
    const regex = new RegExp(`^${regexPattern}$`);

    const values: EngineValue[] = [];
    for (const [path, valueNode] of Object.entries(context)) {
      if (regex.test(path)) {
        if (valueNode.kind === 'value') {
          values.push(valueNode.value);
        }
      }
    }

    return { ok: true, value: values };
  }

  private evaluateIndexExpression(
    node: IndexExpressionNode,
    context: Readonly<Record<string, ValueNode>>,
  ): EvalResult<EngineValue> {
    const objectResult = this.evaluateNode(node.object, context);
    if (!objectResult.ok) return objectResult;

    const obj = objectResult.value;

    if (!Array.isArray(obj)) {
      return {
        ok: false,
        error: {
          code: ErrorCode.EvalTypeMismatch,
          message: `Cannot index ${typeof obj} with [${node.index}]`,
        },
      };
    }

    if (node.index < 0 || node.index >= obj.length) {
      return {
        ok: false,
        error: {
          code: ErrorCode.EvalOutOfBounds,
          message: `Index ${node.index} is out of bounds for array of length ${obj.length}`,
          path: `[${node.index}]`,
        },
      };
    }

    const value = obj[node.index];
    if (value === undefined) {
      return {
        ok: false,
        error: {
          code: ErrorCode.EvalUndefinedRuntimeValue,
          message: `Value at index ${node.index} is undefined`,
          path: `[${node.index}]`,
        },
      };
    }
    return { ok: true, value };
  }

  private evaluateWildcardExpression(
    node: WildcardExpressionNode,
    context: Readonly<Record<string, ValueNode>>,
  ): EvalResult<EngineValue> {
    const wildcardPath = this.getPathFromNode(node);
    return this.evaluateWildcardPath(wildcardPath, context);
  }

  private getPathFromNode(node: ASTNode): string {
    switch (node.type) {
      case 'Identifier':
        return node.name;
      case 'MemberExpression':
        return `${this.getPathFromNode(node.object)}.${node.property}`;
      case 'IndexExpression':
        return `${this.getPathFromNode(node.object)}[${node.index}]`;
      case 'WildcardExpression':
        return `${this.getPathFromNode(node.object)}[*]`;
      default:
        return '';
    }
  }

  private evaluateCallExpression(
    node: CallExpressionNode,
    context: Readonly<Record<string, ValueNode>>,
  ): EvalResult<EngineValue> {
    const func = this.functionRegistry.get(node.callee);

    if (!func) {
      return {
        ok: false,
        error: {
          code: ErrorCode.EvalUnknownFunction,
          message: `Unknown function: ${node.callee}`,
          path: node.callee,
        },
      };
    }

    // Check arity
    if (func.arity !== 'variadic' && node.args.length !== func.arity) {
      return {
        ok: false,
        error: {
          code: ErrorCode.EvalInvalidArguments,
          message: `Function ${node.callee} expects ${func.arity} arguments, got ${node.args.length}`,
          path: node.callee,
        },
      };
    }

    // Evaluate arguments
    const argValues: EngineValue[] = [];
    for (const arg of node.args) {
      const result = this.evaluateNode(arg, context);
      if (!result.ok) return result;
      argValues.push(result.value);
    }

    // Call function
    return func.evaluate(argValues);
  }

  private evaluateConditionalExpression(
    node: ConditionalExpressionNode,
    context: Readonly<Record<string, ValueNode>>,
  ): EvalResult<EngineValue> {
    const testResult = this.evaluateNode(node.test, context);
    if (!testResult.ok) return testResult;

    const branch = testResult.value ? node.consequent : node.alternate;
    return this.evaluateNode(branch, context);
  }

  private typeMismatchError(
    operator: string,
    left: EngineValue,
    right: EngineValue,
  ): EvalResult<never> {
    return {
      ok: false,
      error: {
        code: ErrorCode.EvalTypeMismatch,
        message: `Operator ${operator} requires numbers, got ${typeof left} and ${typeof right}`,
      },
    };
  }
}

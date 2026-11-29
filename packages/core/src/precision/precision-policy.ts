import { ErrorCode } from '../constants';
import { PrecisionMode, EvalResult, EngineValue, ValueNode } from '../core/model';
import type { ASTNode } from '../parser/ast';

export interface IPrecisionPolicy {
  promotionEnabled: boolean;
  getResultPrecision(left: PrecisionMode, right: PrecisionMode): PrecisionMode | null;
  validateAssignment(target: PrecisionMode, value: PrecisionMode): boolean;
}

export interface IBaseEvaluator {
  evaluate(ast: ASTNode, context: Readonly<Record<string, ValueNode>>): EvalResult<EngineValue>;
}

export class PrecisionPolicy implements IPrecisionPolicy {
  private static readonly ORDER: PrecisionMode[] = ['STANDARD', 'DECIMAL', 'SCIENTIFIC'];

  constructor(public promotionEnabled: boolean = false) {}

  getResultPrecision(left: PrecisionMode, right: PrecisionMode): PrecisionMode | null {
    if (left === right) return left;
    if (!this.promotionEnabled) return null;
    const leftIndex = PrecisionPolicy.ORDER.indexOf(left);
    const rightIndex = PrecisionPolicy.ORDER.indexOf(right);
    return PrecisionPolicy.ORDER[Math.max(leftIndex, rightIndex)]!;
  }

  validateAssignment(target: PrecisionMode, value: PrecisionMode): boolean {
    if (target === value) return true;
    if (!this.promotionEnabled) return false;
    const targetIndex = PrecisionPolicy.ORDER.indexOf(target);
    const valueIndex = PrecisionPolicy.ORDER.indexOf(value);
    return valueIndex <= targetIndex;
  }

  getDefaultPrecision(): PrecisionMode {
    return 'STANDARD';
  }
}

export class PrecisionEvaluator {
  constructor(
    private baseEvaluator: IBaseEvaluator,
    private precisionPolicy: IPrecisionPolicy,
    private getFieldPrecision: (path: string) => PrecisionMode | undefined,
  ) {}

  evaluateWithPrecision(
    ast: ASTNode,
    context: Readonly<Record<string, ValueNode>>,
    leftPath?: string,
    rightPath?: string,
    evaluator: IBaseEvaluator = this.baseEvaluator,
  ): EvalResult<EngineValue> {
    if (leftPath && rightPath) {
      const leftPrecision = this.getFieldPrecision(leftPath) || 'STANDARD';
      const rightPrecision = this.getFieldPrecision(rightPath) || 'STANDARD';

      if (leftPrecision !== rightPrecision) {
        const resultPrecision = this.precisionPolicy.getResultPrecision(
          leftPrecision,
          rightPrecision,
        );
        if (resultPrecision === null) {
          return {
            ok: false,
            error: {
              code: ErrorCode.EvalTypeMismatch,
              message: `Cannot mix precision modes ${leftPrecision} and ${rightPrecision}`,
            },
          };
        }
      }
    }

    return evaluator.evaluate(ast, context);
  }
}

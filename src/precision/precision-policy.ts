import { PrecisionMode, EvalResult, EngineValue, ValueNode } from '../core/model';

export interface IPrecisionPolicy {
  promotionEnabled: boolean;
  getResultPrecision(left: PrecisionMode, right: PrecisionMode): PrecisionMode | null;
  validateAssignment(target: PrecisionMode, value: PrecisionMode): boolean;
}

export class PrecisionPolicy implements IPrecisionPolicy {
  // Fixed promotion order: STANDARD < DECIMAL < SCIENTIFIC
  private static readonly ORDER: PrecisionMode[] = ['STANDARD', 'DECIMAL', 'SCIENTIFIC'];
  
  constructor(public promotionEnabled: boolean = false) {}

  getResultPrecision(left: PrecisionMode, right: PrecisionMode): PrecisionMode | null {
    if (left === right) {
      return left;
    }

    if (!this.promotionEnabled) {
      return null; // Mixed modes not allowed
    }

    // Return the higher precision according to promotion order
    const leftIndex = PrecisionPolicy.ORDER.indexOf(left);
    const rightIndex = PrecisionPolicy.ORDER.indexOf(right);
    const resultIndex = Math.max(leftIndex, rightIndex);
    
    // Both left and right are valid PrecisionModes, so resultIndex is always valid
    return PrecisionPolicy.ORDER[resultIndex]!;
  }

  validateAssignment(target: PrecisionMode, value: PrecisionMode): boolean {
    if (target === value) {
      return true;
    }

    if (this.promotionEnabled) {
      // With promotion, value precision can be <= target
      const targetIndex = PrecisionPolicy.ORDER.indexOf(target);
      const valueIndex = PrecisionPolicy.ORDER.indexOf(value);
      return valueIndex <= targetIndex;
    }

    return false;
  }

  // Get default precision for literals
  getDefaultPrecision(): PrecisionMode {
    return 'STANDARD';
  }
}

// Precision-aware evaluator wrapper
export class PrecisionEvaluator {
  constructor(
    private baseEvaluator: {
      evaluate(ast: any, context: Readonly<Record<string, ValueNode>>): EvalResult<EngineValue>;
    },
    private precisionPolicy: IPrecisionPolicy,
    private getFieldPrecision: (path: string) => PrecisionMode | undefined
  ) {}

  evaluateWithPrecision(
    ast: any,
    context: Readonly<Record<string, ValueNode>>,
    leftPath?: string,
    rightPath?: string
  ): EvalResult<EngineValue> {
    // Check precision compatibility if paths are provided
    if (leftPath && rightPath) {
      const leftPrecision = this.getFieldPrecision(leftPath) || 'STANDARD';
      const rightPrecision = this.getFieldPrecision(rightPath) || 'STANDARD';

      if (leftPrecision !== rightPrecision) {
        const resultPrecision = this.precisionPolicy.getResultPrecision(
          leftPrecision,
          rightPrecision
        );

        if (resultPrecision === null) {
          return {
            ok: false,
            error: {
              code: 'EVAL_TYPE_MISMATCH',
              message: `Cannot mix precision modes ${leftPrecision} and ${rightPrecision}`
            }
          };
        }
      }
    }

    // Perform evaluation
    return this.baseEvaluator.evaluate(ast, context);
  }

  validateFinalAssignment(targetPath: string, resultPrecision: PrecisionMode): EvalResult<void> {
    const targetPrecision = this.getFieldPrecision(targetPath);
    
    if (!targetPrecision) {
      return { ok: true, value: undefined };
    }

    const valid = this.precisionPolicy.validateAssignment(targetPrecision, resultPrecision);
    
    if (!valid) {
      return {
        ok: false,
        error: {
          code: 'EVAL_TYPE_MISMATCH',
          message: `Cannot assign ${resultPrecision} precision value to ${targetPrecision} field`,
          path: targetPath
        }
      };
    }

    return { ok: true, value: undefined };
  }
}

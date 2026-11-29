import { CommandType } from '../constants';
import { ActionCommand, EngineValue } from '../core/model';
import { EavEngineWithValidation, ValidationResult } from './engine-with-validation';

export interface AsyncValidationRequest {
  path: string;
  value: EngineValue;
  signal: AbortSignal;
}

export interface AsyncValidationResponse {
  path: string;
  valid: boolean;
  message?: string;
}

export type AsyncValidator = (request: AsyncValidationRequest) => Promise<AsyncValidationResponse>;

interface PendingValidation {
  abortController: AbortController;
  requestId: number;
  timer: ReturnType<typeof setTimeout>;
  resolve: (result: ValidationResult) => void;
  reject: (error: unknown) => void;
  promise: Promise<ValidationResult>;
}

export class AsyncValidationService {
  private engine: EavEngineWithValidation;
  private asyncValidators: Map<string, AsyncValidator[]> = new Map();
  private pendingValidations: Map<string, PendingValidation> = new Map();
  private resolvedResults: Map<string, ValidationResult> = new Map();
  private latestRequestByPath: Map<string, number> = new Map();
  private unsubEngine: (() => void) | null = null;
  private debounceMs: number;
  private requestCounter = 0;

  constructor(engine: EavEngineWithValidation, options: { debounceMs?: number } = {}) {
    this.engine = engine;
    this.debounceMs = options.debounceMs ?? 300;
    this.unsubEngine = engine.subscribe((changeSet) => {
      for (const path of Object.keys(changeSet.changes)) {
        this.cancelPendingValidation(path);
      }
      for (const path of changeSet.deletedPaths) {
        this.cancelPendingValidation(path);
      }
    });
  }

  registerAsyncValidator(path: string, validator: AsyncValidator): void {
    const existing = this.asyncValidators.get(path) || [];
    existing.push(validator);
    this.asyncValidators.set(path, existing);
  }

  async validateAsync(path: string, value: EngineValue): Promise<ValidationResult> {
    // Cancel any pending validation for this path (clears timer + aborts)
    this.cancelPendingValidation(path);
    this.resolvedResults.delete(path);

    // Create new abort controller
    const abortController = new AbortController();
    const requestId = ++this.requestCounter;
    this.latestRequestByPath.set(path, requestId);

    const pendingState: {
      timer?: ReturnType<typeof setTimeout>;
      resolve?: (result: ValidationResult) => void;
      reject?: (error: unknown) => void;
    } = {};

    const promise = new Promise<ValidationResult>((resolve, reject) => {
      pendingState.resolve = resolve;
      pendingState.reject = reject;
      pendingState.timer = setTimeout(() => {
        this.runValidation(path, value, abortController, requestId)
          .then((result) => {
            if (this.latestRequestByPath.get(path) === requestId) {
              this.resolvedResults.set(path, result);
            }
            resolve(result);
          })
          .catch((error) => {
            if (this.isCancellationError(error)) {
              resolve(this.createNeutralResult(path));
            } else {
              const message = error instanceof Error ? error.message : String(error);
              const result: ValidationResult = {
                path,
                valid: false,
                errors: [{ message: `Async validation error: ${message}`, rule: 'async' }],
                warnings: [],
              };
              if (this.latestRequestByPath.get(path) === requestId) {
                this.resolvedResults.set(path, result);
              }
              resolve(result);
            }
          });
      }, this.debounceMs);
    });

    const timer = pendingState.timer;
    const resolve = pendingState.resolve;
    const reject = pendingState.reject;
    if (timer === undefined || resolve === undefined || reject === undefined) {
      throw new Error('Async validation promise was not initialized');
    }

    this.pendingValidations.set(path, {
      abortController,
      requestId,
      timer,
      resolve,
      reject,
      promise,
    });
    return promise;
  }

  async waitForPending(): Promise<ValidationResult[]> {
    const pending = [...this.pendingValidations.values()].map((entry) => entry.promise);
    await Promise.all(pending);
    return this.getResolvedResults();
  }

  getResolvedResults(): ValidationResult[] {
    return [...this.resolvedResults.values()];
  }

  private async runValidation(
    path: string,
    value: EngineValue,
    abortController: AbortController,
    requestId: number,
  ): Promise<ValidationResult> {
    try {
      // Check if still valid (not superseded by newer validation)
      const pending = this.pendingValidations.get(path);
      if (!pending || pending.requestId !== requestId) {
        return this.createNeutralResult(path);
      }

      // Check abort signal
      if (abortController.signal.aborted) {
        return this.createNeutralResult(path);
      }

      // Run async validators
      const validators = this.asyncValidators.get(path) || [];
      const errors: Array<{ message: string; rule: string }> = [];
      const warnings: Array<{ message: string; rule: string }> = [];

      for (const validator of validators) {
        if (!this.isCurrentRequest(path, requestId) || abortController.signal.aborted) {
          return this.createNeutralResult(path);
        }

        try {
          const result = await validator({
            path,
            value,
            signal: abortController.signal,
          });

          if (!this.isCurrentRequest(path, requestId) || abortController.signal.aborted) {
            return this.createNeutralResult(path);
          }

          if (!result.valid) {
            errors.push({
              message: result.message ?? 'Async validation failed',
              rule: 'async',
            });
          }
        } catch (error) {
          if (this.isCancellationError(error) || abortController.signal.aborted) {
            return this.createNeutralResult(path);
          }
          errors.push({
            message: `Async validation error: ${error}`,
            rule: 'async',
          });
        }
      }

      if (!this.isCurrentRequest(path, requestId) || abortController.signal.aborted) {
        return this.createNeutralResult(path);
      }

      // Run synchronous engine validation against the same candidate value
      const syncResult = this.engine.validateFieldValue(path, value);

      return {
        path,
        valid: errors.length === 0 && syncResult.valid,
        errors: [...syncResult.errors, ...errors],
        warnings: [...syncResult.warnings, ...warnings],
      };
    } finally {
      // Clean up if this is still the current pending validation
      const current = this.pendingValidations.get(path);
      if (current && current.requestId === requestId) {
        this.pendingValidations.delete(path);
      }
    }
  }

  cancelPendingValidation(path: string): void {
    this.resolvedResults.delete(path);
    this.latestRequestByPath.delete(path);
    const pending = this.pendingValidations.get(path);
    if (pending) {
      // Clear the debounce timer so validation never fires
      clearTimeout(pending.timer);
      pending.abortController.abort();
      // Resolve the pending promise with neutral result
      pending.resolve(this.createNeutralResult(path));
      this.pendingValidations.delete(path);
    }
  }

  cancelAllPending(): void {
    for (const [path, pending] of this.pendingValidations) {
      clearTimeout(pending.timer);
      pending.abortController.abort();
      pending.resolve(this.createNeutralResult(path));
      this.latestRequestByPath.delete(path);
    }
    this.pendingValidations.clear();
  }

  createRaceSafeDispatch(
    originalDispatch: (command: ActionCommand) => ReturnType<EavEngineWithValidation['dispatch']>,
  ): (command: ActionCommand) => Promise<ReturnType<EavEngineWithValidation['dispatch']>> {
    return async (command: ActionCommand) => {
      // Cancel any async validation for this path before dispatch
      if (command.type === CommandType.SetValue) {
        this.cancelPendingValidation(command.path);
      }

      return originalDispatch(command);
    };
  }

  private createNeutralResult(path: string): ValidationResult {
    return {
      path,
      valid: true,
      errors: [],
      warnings: [],
    };
  }

  private isCancellationError(error: unknown): boolean {
    if (!(error instanceof Error)) {
      return false;
    }
    return (
      error.message === 'Validation superseded' ||
      error.message === 'Validation aborted' ||
      error.name === 'AbortError'
    );
  }

  private isCurrentRequest(path: string, requestId: number): boolean {
    const current = this.pendingValidations.get(path);
    return Boolean(current && current.requestId === requestId);
  }

  destroy(): void {
    this.cancelAllPending();
    this.resolvedResults.clear();
    this.latestRequestByPath.clear();
    this.asyncValidators.clear();
    this.unsubEngine?.();
    this.unsubEngine = null;
  }
}

// Example async validators
export const createRemoteValidator = (
  apiUrl: string,
  options: { timeoutMs?: number } = {},
): AsyncValidator => {
  const timeoutMs = options.timeoutMs ?? 5000;

  return async ({ path, value, signal }) => {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetch(apiUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path, value }),
        signal: AbortSignal.any ? AbortSignal.any([signal, controller.signal]) : signal,
      });

      clearTimeout(timeoutId);

      if (!response.ok) {
        return { path, valid: false, message: 'Remote validation failed' };
      }

      const result = await response.json();
      return {
        path,
        valid: result.valid,
        message: result.message,
      };
    } catch (error) {
      clearTimeout(timeoutId);

      if (error instanceof Error && error.name === 'AbortError') {
        throw new Error('Validation aborted');
      }

      return { path, valid: false, message: `Network error: ${error}` };
    }
  };
};

export const createUniqueValidator = (
  existingValues: Set<EngineValue>,
  options: { caseSensitive?: boolean } = {},
): AsyncValidator => {
  return async ({ path, value }) => {
    const checkValue = options.caseSensitive ? value : String(value).toLowerCase();
    const exists = Array.from(existingValues).some((v) => {
      const compareV = options.caseSensitive ? v : String(v).toLowerCase();
      return compareV === checkValue;
    });

    if (exists) {
      return { path, valid: false, message: 'Value must be unique' };
    }

    return { path, valid: true };
  };
};

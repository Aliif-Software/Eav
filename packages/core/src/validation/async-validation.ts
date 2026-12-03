import { EngineLimit, ValidationRuleName } from '../constants';
import type { EavEngine } from '../core/engine';
import { ChangeSet, EngineValue } from '../core/model';
import type { EavValidation, ValidationResult } from './eav-validation';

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
  epoch: number;
  timer: ReturnType<typeof setTimeout>;
  resolve: (result: ValidationResult) => void;
  reject: (error: unknown) => void;
  promise: Promise<ValidationResult>;
}

interface ValidationRunOutcome {
  readonly combined: ValidationResult;
  readonly asyncOnly: ValidationResult;
}

export class AsyncValidationService {
  private validation: EavValidation;
  private engine: EavEngine;
  private asyncValidators: Map<string, AsyncValidator[]> = new Map();
  private pendingValidations: Map<string, PendingValidation> = new Map();
  private resolvedResults: Map<string, ValidationResult> = new Map();
  private epochByPath: Map<string, number> = new Map();
  private lastInvalidatedChangeSet: ChangeSet | null = null;
  private unsubEngine: (() => void) | null = null;
  private unsubCompile: (() => void) | null = null;
  private debounceMs: number;
  private destroyed = false;

  constructor(validation: EavValidation, options: { debounceMs?: number } = {}) {
    this.validation = validation;
    this.engine = validation.engine;
    this.debounceMs = options.debounceMs ?? EngineLimit.AsyncValidationDebounceMs;
    this.validation.setAsyncValidationSource(this);
    this.unsubEngine = this.engine.subscribe((changeSet) => {
      this.invalidateForChangeSet(changeSet);
    });
    this.unsubCompile = this.engine.subscribeToCompiles(() => this.cancelAllPending());
  }

  registerAsyncValidator(path: string, validator: AsyncValidator): void {
    const existing = this.asyncValidators.get(path) || [];
    existing.push(validator);
    this.asyncValidators.set(path, existing);
  }

  /** Monotonic per-path epoch used to discard superseded or stale async completions (I4). */
  getPathEpoch(path: string): number {
    return this.epochByPath.get(path) ?? 0;
  }

  invalidateForChangeSet(changeSet: ChangeSet): void {
    if (this.lastInvalidatedChangeSet === changeSet) return;
    this.lastInvalidatedChangeSet = changeSet;
    for (const path of Object.keys(changeSet.changes)) {
      this.cancelPendingValidation(path);
    }
    for (const path of changeSet.deletedPaths) {
      this.cancelPendingValidation(path);
    }
    for (const path of Object.keys(changeSet.errors)) {
      this.cancelPendingValidation(path);
    }
    for (const [path, visible] of Object.entries(changeSet.visibilityChanges)) {
      if (!visible) {
        this.cancelPendingValidation(path);
      }
    }
  }

  async validateAsync(path: string, value: EngineValue): Promise<ValidationResult> {
    if (this.destroyed) {
      return this.createNeutralResult(path);
    }

    // Cancel any pending validation for this path (clears timer + aborts + bumps epoch)
    this.cancelPendingValidation(path);

    const abortController = new AbortController();
    const epoch = this.bumpEpoch(path);

    const pendingState: {
      timer?: ReturnType<typeof setTimeout>;
      resolve?: (result: ValidationResult) => void;
      reject?: (error: unknown) => void;
    } = {};

    const promise = new Promise<ValidationResult>((resolve, reject) => {
      pendingState.resolve = resolve;
      pendingState.reject = reject;
      pendingState.timer = setTimeout(() => {
        this.runValidation(path, value, abortController, epoch)
          .then((outcome) => {
            if (!outcome || !this.isCurrentEpoch(path, epoch) || abortController.signal.aborted) {
              resolve(this.createNeutralResult(path));
              return;
            }
            this.resolvedResults.set(path, outcome.asyncOnly);
            // I5: notify validation consumers only; never emit a state ChangeSet or touch history.
            this.validation.notifyValidationListeners();
            resolve(outcome.combined);
          })
          .catch((error) => {
            if (this.isCancellationError(error) || abortController.signal.aborted) {
              resolve(this.createNeutralResult(path));
              return;
            }
            const message = error instanceof Error ? error.message : String(error);
            const result: ValidationResult = {
              path,
              valid: false,
              errors: [
                { message: `Async validation error: ${message}`, rule: ValidationRuleName.Async },
              ],
              warnings: [],
            };
            if (this.isCurrentEpoch(path, epoch)) {
              this.resolvedResults.set(path, result);
              this.validation.notifyValidationListeners();
            }
            resolve(result);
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
      epoch,
      timer,
      resolve,
      reject,
      promise,
    });
    return promise;
  }

  async waitForPending(): Promise<ValidationResult[]> {
    while (this.pendingValidations.size > 0) {
      const pending = [...this.pendingValidations.values()].map((entry) => entry.promise);
      await Promise.all(pending);
    }
    return this.getResolvedResults();
  }

  getResolvedResults(): ValidationResult[] {
    return [...this.resolvedResults.values()];
  }

  private async runValidation(
    path: string,
    value: EngineValue,
    abortController: AbortController,
    epoch: number,
  ): Promise<ValidationRunOutcome | null> {
    try {
      if (!this.isCurrentRequest(path, epoch) || abortController.signal.aborted) {
        return null;
      }

      const validators = this.asyncValidators.get(path) || [];
      const errors: Array<{ message: string; rule: string }> = [];
      const warnings: Array<{ message: string; rule: string }> = [];

      for (const validator of validators) {
        if (!this.isCurrentRequest(path, epoch) || abortController.signal.aborted) {
          return null;
        }

        try {
          const result = await validator({
            path,
            value,
            signal: abortController.signal,
          });

          if (!this.isCurrentRequest(path, epoch) || abortController.signal.aborted) {
            return null;
          }

          if (!result.valid) {
            errors.push({
              message: result.message ?? 'Async validation failed',
              rule: ValidationRuleName.Async,
            });
          }
        } catch (error) {
          if (this.isCancellationError(error) || abortController.signal.aborted) {
            return null;
          }
          errors.push({
            message: `Async validation error: ${error}`,
            rule: ValidationRuleName.Async,
          });
        }
      }

      if (!this.isCurrentRequest(path, epoch) || abortController.signal.aborted) {
        return null;
      }

      const syncResult = this.validation.validateFieldValue(path, value);
      const asyncOnly: ValidationResult = {
        path,
        valid: errors.length === 0,
        errors,
        warnings,
      };
      const combined: ValidationResult = {
        path,
        valid: errors.length === 0 && syncResult.valid,
        errors: [...syncResult.errors, ...errors],
        warnings: [...syncResult.warnings, ...warnings],
      };
      return { combined, asyncOnly };
    } finally {
      const current = this.pendingValidations.get(path);
      if (current && current.epoch === epoch) {
        this.pendingValidations.delete(path);
      }
    }
  }

  cancelPendingValidation(path: string): void {
    this.resolvedResults.delete(path);
    this.bumpEpoch(path);
    const pending = this.pendingValidations.get(path);
    if (pending) {
      clearTimeout(pending.timer);
      pending.abortController.abort();
      this.pendingValidations.delete(path);
      pending.resolve(this.createNeutralResult(path));
    }
  }

  cancelAllPending(): void {
    const paths = new Set<string>([
      ...this.pendingValidations.keys(),
      ...this.resolvedResults.keys(),
      ...this.epochByPath.keys(),
    ]);
    for (const path of paths) {
      this.bumpEpoch(path);
    }
    this.resolvedResults.clear();
    const pendingEntries = Array.from(this.pendingValidations.entries());
    this.pendingValidations.clear();
    for (const [path, pending] of pendingEntries) {
      clearTimeout(pending.timer);
      pending.abortController.abort();
      pending.resolve(this.createNeutralResult(path));
    }
  }

  private bumpEpoch(path: string): number {
    const next = (this.epochByPath.get(path) ?? 0) + 1;
    this.epochByPath.set(path, next);
    return next;
  }

  private isCurrentEpoch(path: string, epoch: number): boolean {
    return !this.destroyed && this.epochByPath.get(path) === epoch;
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

  private isCurrentRequest(path: string, epoch: number): boolean {
    const current = this.pendingValidations.get(path);
    return Boolean(
      !this.destroyed && current && current.epoch === epoch && this.epochByPath.get(path) === epoch,
    );
  }

  destroy(): void {
    this.destroyed = true;
    this.cancelAllPending();
    this.resolvedResults.clear();
    this.asyncValidators.clear();
    this.unsubEngine?.();
    this.unsubEngine = null;
    this.unsubCompile?.();
    this.unsubCompile = null;
    this.validation.clearAsyncValidationSource(this);
  }
}

// Example async validators
export const createRemoteValidator = (
  apiUrl: string,
  options: { timeoutMs?: number } = {},
): AsyncValidator => {
  const timeoutMs = options.timeoutMs ?? EngineLimit.AsyncValidationTimeoutMs;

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

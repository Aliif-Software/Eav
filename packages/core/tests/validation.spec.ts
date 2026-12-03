import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

import { CommandOrigin, CommandType, ValidationRuleName } from '../src/constants';
import { EavSchema, HiddenValueBehavior, PrecisionMode, SetValueCommand } from '../src/core/model';
import { AsyncValidationService, createUniqueValidator } from '../src/validation/async-validation';
import { EavEngineWithValidation } from '../src/validation/engine-with-validation';

describe('EavEngineWithValidation', () => {
  let engine: EavEngineWithValidation;

  beforeEach(() => {
    engine = new EavEngineWithValidation();
  });

  afterEach(() => {
    engine.destroy();
  });

  describe('validation rules', () => {
    it('should validate field with simple rule', () => {
      const schema: EavSchema = {
        Price: {
          value: 100,
          validations: [
            {
              rule: 'Price > 0',
              message: 'Price must be positive',
              severity: 'error',
            },
          ],
        },
      };

      engine.compile(schema);
      const result = engine.validateField('Price');

      expect(result.valid).toBe(true);
      expect(result.errors).toHaveLength(0);
    });

    it('should support value alias in validation rules', () => {
      const schema: EavSchema = {
        quantity: {
          value: 0,
          validations: [{ rule: 'value > 0', message: 'Quantity must be greater than 0' }],
        },
      };

      engine.compile(schema);
      expect(engine.validateField('quantity').valid).toBe(false);

      engine.dispatch({
        type: CommandType.SetValue,
        path: 'quantity',
        payload: 1,
        origin: CommandOrigin.User,
      });
      expect(engine.validateField('quantity').valid).toBe(true);
    });

    it('should support email validation rule', () => {
      const schema: EavSchema = {
        email: {
          value: 'not-an-email',
          validations: [{ rule: 'email', message: 'Invalid email' }],
        },
      };

      engine.compile(schema);
      expect(engine.validateField('email').valid).toBe(false);

      engine.dispatch({
        type: CommandType.SetValue,
        path: 'email',
        payload: 'a@b.co',
        origin: CommandOrigin.User,
      });
      expect(engine.validateField('email').valid).toBe(true);
    });

    it('should support pluggable custom validators via registerValidator', () => {
      engine.registerValidator('iban', (value) => {
        return typeof value === 'string' && /^DE\d{4}$/.test(value);
      });

      engine.compile({
        account: {
          value: 'INVALID',
          validations: [{ rule: 'iban', message: 'Invalid IBAN' }],
        },
      });

      expect(engine.hasValidator('iban')).toBe(true);
      expect(engine.validateField('account').valid).toBe(false);
      expect(engine.validateField('account').errors[0]?.message).toBe('Invalid IBAN');

      engine.dispatch({
        type: CommandType.SetValue,
        path: 'account',
        payload: 'DE1234',
        origin: CommandOrigin.User,
      });
      expect(engine.validateField('account').valid).toBe(true);
    });

    it('should fail validation when rule evaluates to false', () => {
      const schema: EavSchema = {
        Price: {
          value: -10,
          validations: [
            {
              rule: 'Price > 0',
              message: 'Price must be positive',
              severity: 'error',
            },
          ],
        },
      };

      engine.compile(schema);
      const result = engine.validateField('Price');

      expect(result.valid).toBe(false);
      expect(result.errors).toHaveLength(1);
      expect(result.errors[0]!.message).toBe('Price must be positive');
    });

    it('should support multiple validation rules', () => {
      const schema: EavSchema = {
        Price: {
          value: 150,
          validations: [
            {
              rule: 'Price > 0',
              message: 'Price must be positive',
              severity: 'error',
            },
            {
              rule: 'Price < 100',
              message: 'Price must be under 100',
              severity: 'error',
            },
          ],
        },
      };

      engine.compile(schema);
      const result = engine.validateField('Price');

      expect(result.valid).toBe(false);
      expect(result.errors).toHaveLength(1);
      expect(result.errors[0]!.message).toBe('Price must be under 100');
    });

    it('should support warning severity', () => {
      const schema: EavSchema = {
        Price: {
          value: 100,
          validations: [
            {
              rule: 'Price < 50',
              message: 'Price is high',
              severity: 'warning',
            },
          ],
        },
      };

      engine.compile(schema);
      const result = engine.validateField('Price');

      expect(result.valid).toBe(true);
      expect(result.warnings).toHaveLength(1);
      expect(result.warnings[0]!.message).toBe('Price is high');
    });

    it('should emit validation results on dispatch', () => {
      const schema: EavSchema = {
        Price: {
          value: 100,
          validations: [
            {
              rule: 'Price > 0',
              message: 'Price must be positive',
              severity: 'error',
            },
          ],
        },
      };

      engine.compile(schema);

      const validationListener = vi.fn();
      engine.subscribeToValidations(validationListener);

      engine.dispatch({
        path: 'Price',
        type: CommandType.SetValue,
        payload: 50,
      } as SetValueCommand);

      expect(validationListener).toHaveBeenCalled();
      const firstCall = validationListener.mock.calls[0];
      expect(firstCall).toBeDefined();
      const results = firstCall![0];
      expect(results).toBeInstanceOf(Array);
    });
  });

  describe('cross-field validation', () => {
    it('should validate using other field values', () => {
      const schema: EavSchema = {
        Price: { value: 100 },
        Discount: {
          value: 20,
          validations: [
            {
              rule: 'Discount < Price',
              message: 'Discount must be less than price',
              severity: 'error',
            },
          ],
        },
      };

      engine.compile(schema);
      const result = engine.validateField('Discount');

      expect(result.valid).toBe(true);
    });

    it('should fail when cross-field rule is violated', () => {
      const schema: EavSchema = {
        Price: { value: 100 },
        Discount: {
          value: 150,
          validations: [
            {
              rule: 'Discount < Price',
              message: 'Discount must be less than price',
              severity: 'error',
            },
          ],
        },
      };

      engine.compile(schema);
      const result = engine.validateField('Discount');

      expect(result.valid).toBe(false);
      expect(result.errors[0]!.message).toBe('Discount must be less than price');
    });

    it('should update validation rules after PATCH_METADATA', () => {
      const schema: EavSchema = {
        Price: {
          value: 10,
          validations: [
            {
              rule: 'Price > 0',
              message: 'Price must be positive',
              severity: 'error',
            },
          ],
        },
      };

      engine.compile(schema);
      expect(engine.validateField('Price').valid).toBe(true);

      engine.dispatch({
        path: 'Price',
        type: CommandType.PatchMetadata,
        payload: {
          validations: [
            {
              rule: 'Price < 5',
              message: 'Price must be under 5',
              severity: 'error',
            },
          ],
        },
      });

      const result = engine.validateField('Price');
      expect(result.valid).toBe(false);
      expect(result.errors[0]!.message).toBe('Price must be under 5');
    });

    it('should rollback validation rules on failed batch', () => {
      const schema: EavSchema = {
        Price: {
          value: 10,
          validations: [
            {
              rule: 'Price > 0',
              message: 'Price must be positive',
              severity: 'error',
            },
          ],
        },
      };

      engine.compile(schema);
      expect(engine.validateField('Price').valid).toBe(true);

      expect(() => {
        engine.batch((dispatch) => {
          dispatch({
            path: 'Price',
            type: CommandType.PatchMetadata,
            payload: {
              validations: [
                {
                  rule: 'Price < 5',
                  message: 'Price must be under 5',
                  severity: 'error',
                },
              ],
            },
          });
          throw new Error('rollback');
        });
      }).toThrow('rollback');

      const afterRollback = engine.validateField('Price');
      expect(afterRollback.valid).toBe(true);
      expect(afterRollback.errors).toHaveLength(0);
    });

    it('should fail closed when rule evaluates against empty string, null, or invalid syntax', () => {
      const schema: EavSchema = {
        Amount: {
          value: '',
          validations: [{ rule: 'value > 0', message: 'Amount must be positive' }],
        },
        NullAmount: {
          value: null,
          validations: [{ rule: 'NullAmount > 0', message: 'NullAmount must be positive' }],
        },
        BrokenRule: {
          value: 10,
          validations: [{ rule: 'value >>> 0', message: 'Broken validation syntax' }],
        },
      };

      engine.compile(schema);
      expect(engine.validateField('Amount').valid).toBe(false);
      expect(engine.validateField('NullAmount').valid).toBe(false);
      expect(engine.validateField('BrokenRule').valid).toBe(false);
    });

    it('should resolve collection item sibling short names and clean up rules on removeItem', () => {
      const schema: EavSchema = {
        items: {
          collection: {
            itemSchema: {
              unitPrice: { value: 100 },
              discount: {
                value: 10,
                validations: [
                  {
                    rule: 'discount <= unitPrice',
                    message: 'Discount cannot exceed unit price',
                  },
                ],
              },
            },
          },
        },
      };

      engine.compile(schema);
      engine.appendItem('items', { unitPrice: 100, discount: 20 });
      engine.appendItem('items', { unitPrice: 50, discount: 80 });

      expect(engine.validateField('items[0].discount').valid).toBe(true);
      expect(engine.validateField('items[1].discount').valid).toBe(false);
      expect(engine.validateFieldValue('items[0].discount', 120).valid).toBe(false);

      engine.removeItem('items', 1);
      const allResults = engine.validateAll();
      expect(allResults.map((r) => r.path)).toEqual(['items[0].discount']);
      expect(allResults.every((r) => r.valid)).toBe(true);
    });

    it('should pass optional guarded validations using short-circuit || and null equality', () => {
      const schema: EavSchema = {
        minLimit: { value: 10 },
        optionalAmount: {
          value: null,
          validations: [
            {
              rule: 'IS_NULL(value) || value >= minLimit',
              message: 'Amount must be at least minLimit',
            },
            {
              rule: 'value == null || value <= 100',
              message: 'Amount cannot exceed 100',
            },
          ],
        },
        flag: { value: false },
        guarded: { rule: 'flag && !IS_NULL(optionalAmount) && optionalAmount >= minLimit' },
      };

      engine.compile(schema);
      expect(engine.validateField('optionalAmount').valid).toBe(true);
      expect(engine.getBlackboard().get('guarded')).toEqual({ kind: 'value', value: false });

      engine.dispatch({
        type: CommandType.SetValue,
        path: 'optionalAmount',
        payload: 5,
        origin: CommandOrigin.User,
      });
      expect(engine.validateField('optionalAmount').valid).toBe(false);

      // Right-hand side dependencies of short-circuit && remain tracked in the DAG
      engine.dispatch({
        type: CommandType.SetValue,
        path: 'flag',
        payload: true,
        origin: CommandOrigin.User,
      });
      expect(engine.getBlackboard().get('guarded')).toEqual({ kind: 'value', value: false });

      engine.dispatch({
        type: CommandType.SetValue,
        path: 'optionalAmount',
        payload: 25,
        origin: CommandOrigin.User,
      });
      expect(engine.validateField('optionalAmount').valid).toBe(true);
      expect(engine.getBlackboard().get('guarded')).toEqual({ kind: 'value', value: true });
    });

    it('should evaluate decimal-precision validation expressions without IEEE-754 drift', () => {
      engine.compile({
        amount: {
          value: 0.3,
          precision: PrecisionMode.Decimal,
          validations: [
            {
              rule: 'value >= 0.1 + 0.2',
              message: 'Amount must be at least 0.30',
            },
          ],
        },
      });

      expect(engine.validateField('amount').valid).toBe(true);
      expect(engine.validateFieldValue('amount', 0.29).valid).toBe(false);
    });

    it('should support validatePaths and validateSubtree scoped validation', () => {
      engine.compile({
        showExtra: { value: false },
        'user.name': {
          value: '',
          validations: [{ rule: ValidationRuleName.Required, message: 'Name required' }],
        },
        'user.extra': {
          value: '',
          visibility: { rule: 'showExtra == true', onHide: HiddenValueBehavior.Preserve },
          validations: [{ rule: ValidationRuleName.Required, message: 'Extra required' }],
        },
        'userProfile.bio': {
          value: '',
          validations: [{ rule: ValidationRuleName.Required, message: 'Bio required' }],
        },
        items: {
          collection: {
            itemSchema: {
              qty: {
                value: 0,
                validations: [{ rule: 'value > 0', message: 'Qty must be positive' }],
              },
            },
          },
        },
      });
      engine.appendItem('items', { qty: 0 });

      const byPaths = engine.validatePaths(['user.name', 'user.name', 'user.extra']);
      expect(byPaths.map((r) => r.path)).toEqual(['user.name', 'user.extra']);
      expect(byPaths[0]?.valid).toBe(false);
      expect(byPaths[1]?.valid).toBe(true); // hidden

      const userSubtree = engine.validateSubtree('user');
      expect(userSubtree.map((r) => r.path)).toEqual(['user.name', 'user.extra']);
      expect(userSubtree.map((r) => r.path)).not.toContain('userProfile.bio');

      const itemsSubtree = engine.validateSubtree('items');
      expect(itemsSubtree.map((r) => r.path)).toEqual(['items[0].qty']);
      expect(itemsSubtree[0]?.valid).toBe(false);
    });
  });
});

describe('AsyncValidationService', () => {
  let engine: EavEngineWithValidation;
  let asyncService: AsyncValidationService;

  beforeEach(() => {
    engine = new EavEngineWithValidation();
    asyncService = new AsyncValidationService(engine, { debounceMs: 10 });
  });

  afterEach(() => {
    asyncService.destroy();
    engine.destroy();
  });

  describe('basic async validation', () => {
    it('should validate after debounce period', async () => {
      let callCount = 0;
      const validator = async () => {
        callCount++;
        return { path: 'test', valid: true };
      };

      asyncService.registerAsyncValidator('Price', validator);

      // Start validation
      const promise = asyncService.validateAsync('Price', 1);

      // Wait for debounce + validation
      await new Promise((r) => setTimeout(r, 50));

      const result = await promise;
      expect(result.valid).toBe(true);
      expect(callCount).toBe(1);
    });

    it('should debounce and validate latest value', async () => {
      const validatedValues: number[] = [];

      const validator = async ({ value }: { value: number }) => {
        validatedValues.push(value);
        return { path: 'test', valid: true };
      };

      asyncService.registerAsyncValidator('Price', validator as any);

      // Rapid fire validations
      asyncService.validateAsync('Price', 1);
      asyncService.validateAsync('Price', 2);
      const finalResult = await asyncService.validateAsync('Price', 3);

      // Wait for debounce
      await new Promise((r) => setTimeout(r, 50));

      // Final result should be valid
      expect(finalResult.valid).toBe(true);

      // Due to debounce and superseding, we may not get all 3 validations
      // But we should definitely get the last one
      expect(validatedValues).toContain(3);
    });

    it('should return neutral result for superseded request', async () => {
      const validator = async ({ value }: { value: number }) => {
        await new Promise((r) => setTimeout(r, value === 1 ? 80 : 10));
        return {
          path: 'Price',
          valid: value !== 1,
          message: value === 1 ? 'stale error' : undefined,
        };
      };

      asyncService.registerAsyncValidator('Price', validator as any);

      const first = asyncService.validateAsync('Price', 1);
      const second = asyncService.validateAsync('Price', 2);

      const [firstResult, secondResult] = await Promise.all([first, second]);

      expect(firstResult.path).toBe('Price');
      expect(firstResult.valid).toBe(true);
      expect(firstResult.errors).toHaveLength(0);
      expect(secondResult.valid).toBe(true);
    });

    it('should evaluate sync rules against candidate async value', async () => {
      engine.compile({
        Price: {
          value: 10,
          validations: [
            {
              rule: 'Price > 0',
              message: 'Price must be positive',
              severity: 'error',
            },
          ],
        },
      });

      const validator = async () => ({ path: 'Price', valid: true });
      asyncService.registerAsyncValidator('Price', validator);

      const result = await asyncService.validateAsync('Price', -1);
      expect(result.valid).toBe(false);
      expect(result.errors[0]!.message).toBe('Price must be positive');
    });

    it('should treat async invalid response without message as error', async () => {
      const validator = async () => ({ path: 'Price', valid: false });
      asyncService.registerAsyncValidator('Price', validator);

      const result = await asyncService.validateAsync('Price', 123);
      expect(result.valid).toBe(false);
      expect(result.errors[0]!.message).toBe('Async validation failed');
    });
  });

  describe('cancellation', () => {
    it('should cancel pending validation', async () => {
      const validator = async ({ signal }: { signal: AbortSignal }) => {
        await new Promise((r) => setTimeout(r, 50));

        if (signal.aborted) {
          throw new Error('Validation aborted');
        }

        return { path: 'test', valid: true };
      };

      asyncService.registerAsyncValidator('Price', validator as any);

      const validationPromise = asyncService.validateAsync('Price', 100);

      // Cancel immediately
      asyncService.cancelPendingValidation('Price');

      // Cancelled validations return neutral result (no unhandled rejection)
      const result = await validationPromise;
      expect(result.path).toBe('Price');
      expect(result.valid).toBe(true);
    });
  });

  describe('unique validator', () => {
    it('should validate uniqueness', async () => {
      const existingValues = new Set(['existing1', 'existing2']);
      const validator = createUniqueValidator(existingValues);

      asyncService.registerAsyncValidator('Username', validator);

      const result1 = await asyncService.validateAsync('Username', 'newvalue');
      expect(result1.valid).toBe(true);

      const result2 = await asyncService.validateAsync('Username', 'existing1');
      expect(result2.valid).toBe(false);
      expect(result2.errors[0]!.message).toBe('Value must be unique');
    });
  });

  describe('automatic race safety on dispatch', () => {
    it('should automatically cancel in-flight validation on direct dispatch', async () => {
      engine.compile({
        Price: { value: 100 },
      });

      let validationStarted = false;
      const validator = async () => {
        validationStarted = true;
        await new Promise((r) => setTimeout(r, 100));
        return { path: 'test', valid: true };
      };

      asyncService.registerAsyncValidator('Price', validator);

      // Start validation
      asyncService.validateAsync('Price', 100);

      // Wait for validation to start
      await new Promise((r) => setTimeout(r, 20));
      expect(validationStarted).toBe(true);

      // Direct engine.dispatch automatically invalidates and cancels the in-flight check
      engine.dispatch({
        path: 'Price',
        type: CommandType.SetValue,
        payload: 50,
      } as SetValueCommand);

      expect(asyncService['pendingValidations'].has('Price')).toBe(false);
    });
  });
});

describe('validation and hidden fields', () => {
  it('skips hidden fields during validation', () => {
    const engine = new EavEngineWithValidation();
    engine.compile({
      flag: { value: false },
      hiddenRequired: {
        value: '',
        visibility: { onHide: HiddenValueBehavior.Omit, rule: 'flag' },
        validations: [{ rule: ValidationRuleName.Required, message: 'required' }],
      },
    });

    expect(engine.isFieldVisible('hiddenRequired')).toBe(false);
    const results = engine.validateAll();
    expect(results.find((result) => result.path === 'hiddenRequired')?.valid).toBe(true);
    engine.destroy();
  });

  it('does not duplicate errors when submitting during an in-flight check', async () => {
    const engine = new EavEngineWithValidation();
    const service = new AsyncValidationService(engine, { debounceMs: 1 });
    engine.compile({ name: { value: 'bad' } });
    service.registerAsyncValidator('name', async () => ({
      path: 'name',
      valid: false,
      message: 'Taken',
    }));
    engine.setAsyncValidationSource(service);

    const pending = service.validateAsync('name', 'bad');
    const summary = await engine.getValidationSummary();
    expect(summary.errorsByPath['name']).toEqual(['Taken']);
    await pending;

    service.destroy();
    engine.destroy();
  });

  it('ignores a late stale async response after a newer failure', async () => {
    const engine = new EavEngineWithValidation();
    const service = new AsyncValidationService(engine, { debounceMs: 1 });
    engine.compile({ name: { value: 'slow' } });
    service.registerAsyncValidator('name', async ({ value }) => {
      if (value === 'slow') {
        await new Promise((resolve) => setTimeout(resolve, 20));
        return { path: 'name', valid: true };
      }
      return { path: 'name', valid: false, message: 'Taken' };
    });
    engine.setAsyncValidationSource(service);

    const first = service.validateAsync('name', 'slow');
    const second = service.validateAsync('name', 'fast');
    await Promise.all([first, second]);
    const summary = await engine.getValidationSummary();
    expect(summary.errorsByPath['name']).toContain('Taken');

    service.destroy();
    engine.destroy();
  });

  it('cancels an in-flight async check when the path is edited', async () => {
    const engine = new EavEngineWithValidation();
    const service = new AsyncValidationService(engine, { debounceMs: 1 });
    engine.compile({ name: { value: 'taken' } });
    service.registerAsyncValidator('name', async ({ value }) => {
      if (value === 'taken') {
        await new Promise((resolve) => setTimeout(resolve, 20));
        return { path: 'name', valid: false, message: 'Taken' };
      }
      return { path: 'name', valid: true };
    });
    engine.setAsyncValidationSource(service);

    const pending = service.validateAsync('name', 'taken');
    engine.dispatch({
      type: CommandType.SetValue,
      path: 'name',
      payload: 'available',
      origin: CommandOrigin.User,
    });
    const summary = await engine.getValidationSummary();
    expect(summary.errorsByPath['name']).toBeUndefined();
    await pending;

    service.destroy();
    engine.destroy();
  });

  it('includes resolved async failures in synchronous validation results', async () => {
    const engine = new EavEngineWithValidation();
    const service = new AsyncValidationService(engine, { debounceMs: 1 });
    engine.compile({ name: { value: 'bad' } });
    service.registerAsyncValidator('name', async () => ({
      path: 'name',
      valid: false,
      message: 'Taken',
    }));
    engine.setAsyncValidationSource(service);

    const hasFailure = () =>
      engine.getValidationResults().some((result) => result.path === 'name' && !result.valid);
    expect(hasFailure()).toBe(false);

    await service.validateAsync('name', 'bad');
    expect(hasFailure()).toBe(true);

    service.destroy();
    engine.destroy();
  });

  it('keeps resolved async failures in the submit summary', async () => {
    const engine = new EavEngineWithValidation();
    const service = new AsyncValidationService(engine, { debounceMs: 1 });
    engine.compile({ name: { value: 'bad' } });
    service.registerAsyncValidator('name', async () => ({
      path: 'name',
      valid: false,
      message: 'Taken',
    }));
    engine.setAsyncValidationSource(service);

    await service.validateAsync('name', 'bad');
    const summary = await engine.getValidationSummary();
    expect(summary.valid).toBe(false);
    expect(summary.errorsByPath['name']).toContain('Taken');

    service.destroy();
    engine.destroy();
  });

  it('aligns required and requiredTrue with explicit semantics', () => {
    const engine = new EavEngineWithValidation();
    engine.compile({
      zero: { value: 0, validations: [{ rule: ValidationRuleName.Required, message: 'required' }] },
      falsy: {
        value: false,
        validations: [{ rule: ValidationRuleName.Required, message: 'required' }],
      },
      consent: {
        value: false,
        validations: [{ rule: ValidationRuleName.RequiredTrue, message: 'must agree' }],
      },
    });

    expect(engine.validateField('zero').valid).toBe(true);
    expect(engine.validateField('falsy').valid).toBe(true);
    expect(engine.validateField('consent').valid).toBe(false);
    engine.dispatch({
      type: CommandType.SetValue,
      path: 'consent',
      payload: true,
      origin: CommandOrigin.User,
    });
    expect(engine.validateField('consent').valid).toBe(true);
    engine.destroy();
  });
});

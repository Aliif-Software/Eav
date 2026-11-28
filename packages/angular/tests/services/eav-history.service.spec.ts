import '@angular/compiler';
import { describe, expect, it } from 'vitest';

import { EavHistoryService } from '../../src/services/eav-history.service';
import { createFormScope } from '../helpers/form-scope';

describe('EavHistoryService', () => {
  it('attaches to the form engine and undoes edits', () => {
    const scope = createFormScope();
    scope.engineService.compile({ a: { value: 1 } });

    const history = scope.injector.get(EavHistoryService);
    history.attach();
    scope.engineService.setValue('a', 2);

    expect(history.canUndo()).toBe(true);
    expect(history.undo()).toBe(true);
    expect(scope.engineService.getValue('a')).toBe(1);

    scope.destroy();
  });
});

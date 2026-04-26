import { TestBed } from '@angular/core/testing';
import { expect, describe, it, beforeEach } from 'vitest';
import { EavEngineService } from './eav-engine.service';
import { EavSchema } from '@eav/core';

describe('EavEngineService', () => {
  let service: EavEngineService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(EavEngineService);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
    expect(service.isCompiled()).toBe(false);
  });

  it('should compile a schema', () => {
    const schema: EavSchema = {
      fields: {
        firstName: { type: 'string', value: 'John' }
      }
    };
    service.compile(schema);
    expect(service.isCompiled()).toBe(true);
    expect(service.getValue('firstName')).toBe('John');
  });

  it('should dispatch updates and notify state changes', async () => {
    const schema: EavSchema = {
      fields: {
        age: { type: 'number', value: 30 }
      }
    };
    service.compile(schema);
    
    let notified = false;
    const sub = service.state$.subscribe(() => {
      notified = true;
    });

    service.setValue('age', 31);
    
    expect(service.getValue('age')).toBe(31);
    expect(notified).toBe(true);
    
    sub.unsubscribe();
  });
});

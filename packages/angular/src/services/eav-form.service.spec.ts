import { TestBed } from '@angular/core/testing';
import { expect, describe, it, beforeEach } from 'vitest';
import { EavFormService } from './eav-form.service';
import { EavEngineService } from './eav-engine.service';
import { NgEavSchema } from '../schema-transform';

describe('EavFormService', () => {
  let service: EavFormService;
  let engineService: EavEngineService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [EavFormService, EavEngineService]
    });
    service = TestBed.inject(EavFormService);
    engineService = TestBed.inject(EavEngineService);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  it('should create a form group based on ui schema', () => {
    const schema: NgEavSchema = {
      fields: {
        firstName: { type: 'text', ui: { label: 'First Name' }, value: 'Alice' },
        lastName: { type: 'text', value: 'Smith' }
      }
    };

    const form = service.createForm(schema);
    expect(form).toBeTruthy();
    expect(form.get('firstName')).toBeTruthy();
    expect(form.get('lastName')).toBeTruthy();
    expect(form.get('firstName')?.value).toBe('Alice');
  });

  it('should map eav validations to angular validators', () => {
    const schema: NgEavSchema = {
      fields: {
        emailField: { 
          type: 'email', 
          validations: [{ rule: 'required', message: 'Required' }, { rule: 'email', message: 'Invalid' }] 
        }
      }
    };

    const form = service.createForm(schema);
    const control = form.get('emailField');
    
    expect(control).toBeTruthy();
    expect(control?.invalid).toBe(true); // Should be invalid because it's required and empty
    
    control?.setValue('test@test.com');
    expect(control?.valid).toBe(true); // Should be valid email
  });
});

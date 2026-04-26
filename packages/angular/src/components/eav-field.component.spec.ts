import { ComponentFixture, TestBed } from '@angular/core/testing';
import { expect, describe, it, beforeEach, vi } from 'vitest';
import { EavFieldComponent } from './eav-field.component';
import { EavEngineService } from '../services/eav-engine.service';
import { EavFormService } from '../services/eav-form.service';
import { NgEavField } from '../schema-transform';
import { ReactiveFormsModule, FormGroup, FormControl } from '@angular/forms';

describe('EavFieldComponent', () => {
  let component: EavFieldComponent;
  let fixture: ComponentFixture<EavFieldComponent>;
  let formService: EavFormService;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [EavFieldComponent, ReactiveFormsModule],
      providers: [EavEngineService, EavFormService]
    }).compileComponents();

    formService = TestBed.inject(EavFormService);
    
    // Mock getControlName and getForm to return a mock form
    const mockForm = new FormGroup({
      testField: new FormControl('Initial Value')
    });
    
    vi.spyOn(formService, 'getControlName').mockReturnValue('testField');
    vi.spyOn(formService, 'getForm').mockReturnValue(mockForm);

    fixture = TestBed.createComponent(EavFieldComponent);
    component = fixture.componentInstance;
    
    component.fieldName = 'testField';
    component.field = {
      type: 'text',
      ui: { label: 'Test Label' }
    } as NgEavField;
  });

  it('should create and bind to form control', async () => {
    fixture.detectChanges();
    await fixture.whenStable();

    expect(component).toBeTruthy();
    
    const inputEl = fixture.nativeElement.querySelector('input');
    expect(inputEl).toBeTruthy();
    expect(inputEl.value).toBe('Initial Value');
  });

  it('should render correct field type based on schema', async () => {
    component.field.type = 'number';
    fixture.detectChanges();
    await fixture.whenStable();

    const inputEl = fixture.nativeElement.querySelector('input');
    expect(inputEl.type).toBe('number');
  });

  it('should display label from ui schema', async () => {
    fixture.detectChanges();
    await fixture.whenStable();

    const labelEl = fixture.nativeElement.querySelector('.label-text');
    expect(labelEl.textContent).toContain('Test Label');
  });
});

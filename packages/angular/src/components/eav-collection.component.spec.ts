import { ComponentFixture, TestBed } from '@angular/core/testing';
import { expect, describe, it, beforeEach, vi } from 'vitest';
import { EavCollectionComponent } from './eav-collection.component';
import { EavEngineService } from '../services/eav-engine.service';
import { EavFormService } from '../services/eav-form.service';
import { NgEavField } from '../schema-transform';
import { ReactiveFormsModule, FormGroup, FormControl } from '@angular/forms';
import { BehaviorSubject } from 'rxjs';

describe('EavCollectionComponent', () => {
  let component: EavCollectionComponent;
  let fixture: ComponentFixture<EavCollectionComponent>;
  let engineService: any;
  let formService: any;

  beforeEach(async () => {
    engineService = {
      state$: new BehaviorSubject({}),
      getState: () => ({}),
      appendItem: vi.fn(),
      removeItem: vi.fn(),
    };

    formService = {
      getForm: () => new FormGroup({}),
      getControlName: () => 'testControl',
      getUiSchema: () => ({ fields: {} }),
      createForm: vi.fn(),
    };

    await TestBed.configureTestingModule({
      imports: [EavCollectionComponent, ReactiveFormsModule],
      providers: [
        { provide: EavEngineService, useValue: engineService },
        { provide: EavFormService, useValue: formService }
      ]
    }).compileComponents();

    fixture = TestBed.createComponent(EavCollectionComponent);
    component = fixture.componentInstance;
    
    component.collectionPath = 'items';
    component.field = {
      type: 'collection',
      collection: {
        itemSchema: {
          fields: {
            name: { type: 'text', value: '' }
          }
        }
      }
    } as unknown as NgEavField;
  });

  it('should create', async () => {
    fixture.detectChanges();
    await fixture.whenStable();
    expect(component).toBeTruthy();
  });

  it('should compute items from engine state', async () => {
    engineService.state$.next({
      'items[0].name': { kind: 'value', value: 'First' },
      'items[2].name': { kind: 'value', value: 'Second' }
    });
    
    fixture.detectChanges();
    await fixture.whenStable();

    const items = component.items();
    expect(items.length).toBe(2);
    expect(items[0].engineIndex).toBe(0);
    expect(items[1].engineIndex).toBe(2);
  });
});

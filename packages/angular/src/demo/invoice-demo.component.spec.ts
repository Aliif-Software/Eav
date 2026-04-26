import { ComponentFixture, TestBed } from '@angular/core/testing';
import { expect, describe, it, beforeEach, vi } from 'vitest';
import { InvoiceDemoComponent } from './invoice-demo.component';
import { EavEngineService } from '../services/eav-engine.service';
import { EavFormService } from '../services/eav-form.service';
import { BehaviorSubject } from 'rxjs';

describe('InvoiceDemoComponent', () => {
  let component: InvoiceDemoComponent;
  let fixture: ComponentFixture<InvoiceDemoComponent>;
  let engineService: any;

  beforeEach(async () => {
    engineService = {
      state$: new BehaviorSubject({}),
      getValue: vi.fn(),
      removeItem: vi.fn(),
      getSchema: vi.fn().mockReturnValue({}),
      getBlackboard: vi.fn(),
      isCompiled: vi.fn().mockReturnValue(true)
    };

    await TestBed.configureTestingModule({
      imports: [InvoiceDemoComponent],
      providers: [
        { provide: EavEngineService, useValue: engineService },
        EavFormService
      ]
    }).compileComponents();

    fixture = TestBed.createComponent(InvoiceDemoComponent);
    component = fixture.componentInstance;
  });

  it('should create', async () => {
    fixture.detectChanges();
    await fixture.whenStable();
    expect(component).toBeTruthy();
  });

  it('should compute derived values from engine state', async () => {
    engineService.getValue.mockImplementation((path: string) => {
      const vals: Record<string, number> = {
        subtotal: 100,
        discountRate: 0.1,
        total: 90
      };
      return vals[path];
    });

    engineService.state$.next({});
    fixture.detectChanges();
    await fixture.whenStable();

    expect(component.subtotal()).toBe(100);
    expect(component.discountRate()).toBe(0.1);
    expect(component.total()).toBe(90);
  });
});

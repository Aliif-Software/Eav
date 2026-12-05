import {
  EavEngineService,
  EavFormComponent,
  EavFormService,
  EavHistoryService,
  EavNodeComponent,
  provideEavEngineOptions,
  provideEavForm,
} from '@aliifsoftware/eav-angular/runtime';
import {
  CommandOrigin,
  CommandType,
  PrecisionMode,
  ResetMode,
  ResetScope,
  type ValidationSummary,
} from '@aliifsoftware/eav-core';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  afterNextRender,
  computed,
  inject,
  signal,
} from '@angular/core';

import { EngineStatePanelComponent } from './engine-state-panel.component';
import { InvoiceHistoryTableComponent } from './invoice-history-table.component';
import { InvoiceSummaryPanelComponent } from './invoice-summary-panel.component';
import type { FinalizedInvoice, InvoiceSummary } from './invoice.models';
import { invoiceSchema } from './invoice.schema';

@Component({
  selector: 'eav-invoice-demo',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [
    ...provideEavForm(),
    provideEavEngineOptions({ defaultPrecision: PrecisionMode.Decimal }),
  ],
  imports: [
    EavFormComponent,
    EavNodeComponent,
    EngineStatePanelComponent,
    InvoiceHistoryTableComponent,
    InvoiceSummaryPanelComponent,
  ],
  template: `
    <eav-form
      [schema]="schema"
      (submitted)="onValidSubmit()"
      (invalidSubmit)="onInvalidSubmit($event)"
    >
      <div class="mb-8 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 class="text-2xl font-semibold text-foreground tracking-tight">Invoice</h1>
          <p class="text-sm text-muted mt-1">
            @if (isFinalized()) {
              Invoice finalized. Create a new one below.
            } @else {
              Complete the form to generate an invoice.
            }
          </p>
        </div>
        @if (!isFinalized()) {
          <div class="flex items-center gap-2">
            <button
              type="button"
              data-cy="undo-btn"
              [disabled]="!history.canUndo()"
              (click)="history.undo()"
              class="h-8 px-3 text-xs font-medium border border-line rounded-md bg-surface text-foreground disabled:opacity-40 transition-colors"
            >
              Undo
            </button>
            <button
              type="button"
              data-cy="redo-btn"
              [disabled]="!history.canRedo()"
              (click)="history.redo()"
              class="h-8 px-3 text-xs font-medium border border-line rounded-md bg-surface text-foreground disabled:opacity-40 transition-colors"
            >
              Redo
            </button>
          </div>
        }
      </div>

      <div class="grid grid-cols-1 xl:grid-cols-3 gap-8">
        <div class="xl:col-span-2 space-y-8">
          @if (!isFinalized()) {
            <section>
              <h2 class="text-sm font-semibold text-foreground mb-4">Customer</h2>
              <div class="grid grid-cols-1 sm:grid-cols-3 gap-4">
                @for (path of customerPaths; track path) {
                  <eav-node [path]="path" />
                }
              </div>
            </section>
            <div class="max-w-xs">
              <eav-node path="discountRate" />
            </div>
            <eav-node path="items" />
          }

          <eav-invoice-history-table
            class="block"
            [invoices]="finalizedInvoices()"
            [paginated]="paginatedHistory()"
            [isFinalized]="isFinalized()"
            [page]="historyCurrentPage()"
            [pageSize]="historyPageSize"
            [totalPages]="historyTotalPages()"
            [endIndex]="historyEndIndex()"
            (previous)="prevHistoryPage()"
            (next)="nextHistoryPage()"
            (newInvoice)="reset()"
          />
        </div>

        <aside class="xl:col-span-1">
          <div class="xl:sticky xl:top-20 space-y-8">
            <eav-invoice-summary-panel
              class="block"
              [summary]="summary()"
              [showDiscount]="showDiscount()"
              [isFinalized]="isFinalized()"
              [validationError]="validationError()"
            />
            <eav-engine-state-panel class="block" [rows]="engineRows()" />
          </div>
        </aside>
      </div>
    </eav-form>
  `,
})
export class InvoiceDemoComponent {
  readonly schema = invoiceSchema;
  readonly customerPaths = ['customerName', 'customerEmail', 'invoiceDate'] as const;

  protected readonly engineService = inject(EavEngineService);
  protected readonly history = inject(EavHistoryService);
  private readonly formService = inject(EavFormService);
  readonly engineState = this.engineService.state;

  private readonly sampleItems = [
    { description: 'Consulting Services', quantity: 40, unitPrice: 150 },
    { description: 'UI/UX Design', quantity: 25, unitPrice: 120 },
    { description: 'Frontend Development', quantity: 80, unitPrice: 95 },
    { description: 'Backend API Development', quantity: 60, unitPrice: 110 },
    { description: 'Database Architecture', quantity: 20, unitPrice: 130 },
    { description: 'DevOps Setup', quantity: 15, unitPrice: 140 },
    { description: 'QA & Testing', quantity: 30, unitPrice: 85 },
    { description: 'Project Management', quantity: 35, unitPrice: 100 },
    { description: 'Technical Documentation', quantity: 12, unitPrice: 75 },
    { description: 'Deployment & Launch', quantity: 8, unitPrice: 160 },
  ];

  private readonly destroyRef = inject(DestroyRef);
  private destroyed = false;
  private readinessCheckSeq = 0;

  constructor() {
    const unsubState = this.engineService.onStateChange(() => {
      if (this.validationError() === null) return;
      const seq = ++this.readinessCheckSeq;
      void this.engineService.getValidationSummary()?.then((summary) => {
        if (!this.destroyed && seq === this.readinessCheckSeq && summary.ready) {
          this.validationError.set(null);
        }
      });
    });
    this.destroyRef.onDestroy(() => {
      this.destroyed = true;
      unsubState();
    });
    afterNextRender(() => {
      this.addSampleItems();
      this.history.clear();
    });
  }

  private addSampleItems(): void {
    this.engineService.batch((dispatch) => {
      for (const item of this.sampleItems) {
        dispatch({
          type: CommandType.AppendItem,
          path: 'items',
          payload: item,
          origin: CommandOrigin.System,
        });
      }
    });
  }

  readonly customerName = this.engineService.selectString('customerName');
  readonly invoiceDate = this.engineService.selectString('invoiceDate');
  readonly itemCount = this.engineService.selectNumber('itemCount');
  readonly subtotal = this.engineService.selectNumber('subtotal');
  readonly discountRate = this.engineService.selectNumber('discountRate');
  readonly discountAmount = this.engineService.selectNumber('discountAmount');
  readonly taxableAmount = this.engineService.selectNumber('taxableAmount');
  readonly taxAmount = this.engineService.selectNumber('taxAmount');
  readonly total = this.engineService.selectNumber('total');

  readonly isFinalized = signal(false);
  readonly finalizedInvoices = signal<FinalizedInvoice[]>([]);
  readonly validationError = signal<string | null>(null);

  readonly historyPageSize = 10;
  readonly historyCurrentPage = signal(0);
  readonly paginatedHistory = computed(() => {
    const start = this.historyCurrentPage() * this.historyPageSize;
    return this.finalizedInvoices().slice(start, start + this.historyPageSize);
  });
  readonly historyTotalPages = computed(() =>
    Math.ceil(this.finalizedInvoices().length / this.historyPageSize),
  );
  readonly historyEndIndex = computed(() =>
    Math.min(
      (this.historyCurrentPage() + 1) * this.historyPageSize,
      this.finalizedInvoices().length,
    ),
  );
  private nextInvoiceId = 1;

  readonly snapshot = signal<InvoiceSummary | null>(null);

  private captureSummary(): InvoiceSummary {
    return {
      customerName: this.customerName(),
      invoiceDate: this.invoiceDate(),
      itemCount: this.itemCount(),
      subtotal: this.subtotal(),
      discountRate: this.discountRate(),
      discountAmount: this.discountAmount(),
      taxableAmount: this.taxableAmount(),
      taxAmount: this.taxAmount(),
      total: this.total(),
    };
  }

  readonly summary = computed<InvoiceSummary>(() => this.snapshot() ?? this.captureSummary());

  readonly discountVisible = computed(() => {
    this.engineService.version();
    return this.formService.isFieldVisibleSafe('discountRate');
  });
  readonly showDiscount = computed(() =>
    this.isFinalized() ? (this.snapshot()?.discountAmount ?? 0) > 0 : this.discountVisible(),
  );

  readonly engineRows = computed(() => {
    const captured = this.isFinalized() ? this.snapshot() : null;
    if (captured) {
      return Object.entries(captured).map(([key, value]) => ({ key, value }));
    }
    return Object.keys(this.engineState()).map((key) => ({
      key,
      value: this.engineService.getValue(key) ?? '-',
    }));
  });

  onValidSubmit(): void {
    this.readinessCheckSeq += 1;
    this.validationError.set(null);

    const captured = this.captureSummary();
    const invoice: FinalizedInvoice = {
      id: this.nextInvoiceId++,
      ...captured,
      finalizedAt: new Date(),
    };

    this.finalizedInvoices.update((list) => [invoice, ...list]);
    this.snapshot.set(captured);
    this.isFinalized.set(true);

    this.engineService.clearCollection('items');
  }

  onInvalidSubmit(summary: ValidationSummary): void {
    this.readinessCheckSeq += 1;
    this.formService.markAllTouched();
    const firstValidationError = Object.values(summary.errorsByPath)[0]?.[0];
    if (firstValidationError) {
      this.validationError.set(firstValidationError);
      return;
    }
    const firstEvaluationEntry = Object.entries(summary.evaluationErrors)[0];
    if (firstEvaluationEntry) {
      const [fieldPath, evalError] = firstEvaluationEntry;
      this.validationError.set(
        `Calculation error on ${fieldPath}: ${evalError.message} (${evalError.code})`,
      );
      return;
    }
    this.validationError.set('Please fix the highlighted errors before finalizing.');
  }

  reset(): void {
    this.readinessCheckSeq += 1;
    this.isFinalized.set(false);
    this.snapshot.set(null);
    this.validationError.set(null);
    this.historyCurrentPage.set(0);
    this.engineService.batch((dispatch) => {
      for (const path of [
        'customerName',
        'customerEmail',
        'invoiceDate',
        'discountRate',
        'taxRate',
      ]) {
        dispatch({
          type: CommandType.Reset,
          path,
          payload: { scope: ResetScope.Path, mode: ResetMode.ToSchemaDefault },
          origin: CommandOrigin.System,
        });
      }
      for (const item of this.sampleItems) {
        dispatch({
          type: CommandType.AppendItem,
          path: 'items',
          payload: item,
          origin: CommandOrigin.System,
        });
      }
    });
    this.history.clear();
  }

  prevHistoryPage(): void {
    this.historyCurrentPage.update((page) => Math.max(0, page - 1));
  }

  nextHistoryPage(): void {
    this.historyCurrentPage.update((page) => Math.min(this.historyTotalPages() - 1, page + 1));
  }
}

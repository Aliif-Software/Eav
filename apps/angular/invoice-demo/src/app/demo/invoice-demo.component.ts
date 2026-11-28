import { DatePipe, DecimalPipe, KeyValuePipe, PercentPipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  OnDestroy,
  afterNextRender,
  computed,
  inject,
  signal,
} from '@angular/core';
import {
  EavEngineService,
  EavFormComponent,
  EavFormService,
  EavNodeComponent,
  EavVisibilityDirective,
  provideEavForm,
} from '@eav/angular/runtime';
import { EngineHistory } from '@eav/core';

import { invoiceSchema } from './invoice.schema';

interface FinalizedInvoice {
  id: number;
  customerName: string;
  invoiceDate: string;
  itemCount: number;
  subtotal: number;
  discountRate: number;
  discountAmount: number;
  taxableAmount: number;
  taxAmount: number;
  total: number;
  finalizedAt: Date;
}

type InvoiceSummary = Omit<FinalizedInvoice, 'id' | 'finalizedAt'>;

@Component({
  selector: 'eav-invoice-demo',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: provideEavForm(),
  imports: [
    DecimalPipe,
    PercentPipe,
    KeyValuePipe,
    DatePipe,
    EavFormComponent,
    EavNodeComponent,
    EavVisibilityDirective,
  ],
  template: `
    <eav-form [schema]="schema">
      <!-- Header -->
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
              [disabled]="!canUndo()"
              (click)="undo()"
              class="h-8 px-3 text-xs font-medium border border-line rounded-md bg-surface text-foreground disabled:opacity-40 transition-colors"
            >
              Undo
            </button>
            <button
              type="button"
              [disabled]="!canRedo()"
              (click)="redo()"
              class="h-8 px-3 text-xs font-medium border border-line rounded-md bg-surface text-foreground disabled:opacity-40 transition-colors"
            >
              Redo
            </button>
          </div>
        }
      </div>

      <div class="grid grid-cols-1 xl:grid-cols-3 gap-8">
        <!-- Main content rendered generically via <eav-node> -->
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

            <!-- Conditionally visible field rendered automatically by <eav-node> when subtotal > 1000 -->
            <div class="max-w-xs">
              <eav-node path="discountRate" />
            </div>

            <!-- Dynamic collection rendered automatically by <eav-node> -->
            <eav-node path="items" />
          }

          <!-- Finalized Invoices -->
          @if (finalizedInvoices().length > 0) {
            <section>
              <div class="flex items-center justify-between mb-4">
                <h2 class="text-sm font-semibold text-foreground">Finalized Invoices</h2>
                @if (isFinalized()) {
                  <button
                    type="button"
                    (click)="reset()"
                    class="h-8 px-3 text-xs font-semibold text-white bg-brand hover:bg-brand-hover rounded-md transition-colors"
                  >
                    + New Invoice
                  </button>
                }
              </div>
              <div class="bg-surface border border-line rounded-lg overflow-hidden">
                <table data-cy="history-table" class="w-full text-sm">
                  <thead class="bg-page border-b border-line">
                    <tr>
                      <th class="px-4 py-2.5 text-left text-xs font-semibold text-muted">
                        Customer
                      </th>
                      <th class="px-4 py-2.5 text-left text-xs font-semibold text-muted">Date</th>
                      <th class="px-4 py-2.5 text-right text-xs font-semibold text-muted">Items</th>
                      <th class="px-4 py-2.5 text-right text-xs font-semibold text-muted">
                        Subtotal
                      </th>
                      <th class="px-4 py-2.5 text-right text-xs font-semibold text-muted">Total</th>
                      <th class="px-4 py-2.5 text-right text-xs font-semibold text-muted">
                        Finalized
                      </th>
                    </tr>
                  </thead>
                  <tbody class="divide-y divide-line">
                    @for (invoice of paginatedHistory(); track invoice.id) {
                      <tr class="hover:bg-page transition-colors">
                        <td class="px-4 py-3 font-medium text-foreground">
                          {{ invoice.customerName }}
                        </td>
                        <td class="px-4 py-3 text-muted">{{ invoice.invoiceDate }}</td>
                        <td class="px-4 py-3 text-right font-mono text-foreground">
                          {{ invoice.itemCount }}
                        </td>
                        <td class="px-4 py-3 text-right font-mono text-foreground">
                          {{ invoice.subtotal | number: '1.2-2' }}
                        </td>
                        <td class="px-4 py-3 text-right font-mono font-medium text-foreground">
                          {{ invoice.total | number: '1.2-2' }}
                        </td>
                        <td class="px-4 py-3 text-right text-xs text-muted">
                          {{ invoice.finalizedAt | date: 'short' }}
                        </td>
                      </tr>
                    }
                  </tbody>
                </table>
                @if (historyTotalPages() > 1) {
                  <div
                    class="flex items-center justify-between px-4 py-3 border-t border-line bg-page"
                  >
                    <span class="text-xs text-muted">
                      {{ historyCurrentPage() * historyPageSize + 1 }}–{{ historyEndIndex() }} of
                      {{ finalizedInvoices().length }}
                    </span>
                    <div class="flex items-center gap-1">
                      <button
                        type="button"
                        (click)="prevHistoryPage()"
                        [disabled]="historyCurrentPage() === 0"
                        class="h-7 px-2 text-xs font-medium rounded-md transition-colors"
                        [class.text-muted]="historyCurrentPage() === 0"
                        [class.hover:text-foreground]="historyCurrentPage() > 0"
                        [class.cursor-not-allowed]="historyCurrentPage() === 0"
                      >
                        Prev
                      </button>
                      <span class="text-xs text-muted px-1"
                        >{{ historyCurrentPage() + 1 }} / {{ historyTotalPages() }}</span
                      >
                      <button
                        type="button"
                        (click)="nextHistoryPage()"
                        [disabled]="historyCurrentPage() >= historyTotalPages() - 1"
                        class="h-7 px-2 text-xs font-medium rounded-md transition-colors"
                        [class.text-muted]="historyCurrentPage() >= historyTotalPages() - 1"
                        [class.hover:text-foreground]="
                          historyCurrentPage() < historyTotalPages() - 1
                        "
                        [class.cursor-not-allowed]="historyCurrentPage() >= historyTotalPages() - 1"
                      >
                        Next
                      </button>
                    </div>
                  </div>
                }
              </div>
            </section>
          }
        </div>

        <!-- Sidebar -->
        <aside class="xl:col-span-1">
          <div class="xl:sticky xl:top-20 space-y-6">
            <div>
              <h2 class="text-sm font-semibold text-foreground mb-4">Summary</h2>
              <p class="text-sm font-medium text-dim mb-1.5">
                Review calculated totals before finalizing.
              </p>
              <div class="bg-surface border border-line rounded-lg p-5 space-y-3">
                @if (isFinalized()) {
                  <div class="flex justify-between text-sm">
                    <span class="text-dim">Subtotal</span>
                    <span class="font-mono font-medium text-foreground">{{
                      snapshot()?.subtotal | number: '1.2-2'
                    }}</span>
                  </div>
                  @if (snapshot()?.discountRate && (snapshot()?.discountRate ?? 0) > 0) {
                    <div class="flex justify-between text-sm">
                      <span class="text-dim"
                        >Discount ({{ snapshot()?.discountRate | percent: '1.0-0' }})</span
                      >
                      <span class="font-mono font-medium text-ok"
                        >-{{ snapshot()?.discountAmount | number: '1.2-2' }}</span
                      >
                    </div>
                  }
                  <div class="flex justify-between text-sm">
                    <span class="text-dim">Taxable</span>
                    <span class="font-mono font-medium text-foreground">{{
                      snapshot()?.taxableAmount | number: '1.2-2'
                    }}</span>
                  </div>
                  <div class="flex justify-between text-sm">
                    <span class="text-dim">Tax</span>
                    <span class="font-mono font-medium text-foreground">{{
                      snapshot()?.taxAmount | number: '1.2-2'
                    }}</span>
                  </div>
                  <div class="h-px bg-line"></div>
                  <div class="flex justify-between items-baseline">
                    <span class="text-sm font-medium text-foreground">Total</span>
                    <span class="text-2xl font-semibold font-mono text-foreground">{{
                      snapshot()?.total | number: '1.2-2'
                    }}</span>
                  </div>
                  <div class="bg-ok/10 border border-ok/20 rounded-md p-3 text-sm text-ok">
                    <p class="font-semibold">Invoice finalized.</p>
                  </div>
                } @else {
                  <div class="flex justify-between text-sm">
                    <span class="text-dim">Subtotal</span>
                    <span class="font-mono font-medium text-foreground">{{
                      subtotal() | number: '1.2-2'
                    }}</span>
                  </div>
                  <div [eavVisibility]="'discountRate'">
                    <div class="flex justify-between text-sm">
                      <span class="text-dim"
                        >Discount ({{ discountRate() | percent: '1.0-0' }})</span
                      >
                      <span class="font-mono font-medium text-ok"
                        >-{{ discountAmount() | number: '1.2-2' }}</span
                      >
                    </div>
                  </div>
                  <div class="flex justify-between text-sm">
                    <span class="text-dim">Taxable</span>
                    <span class="font-mono font-medium text-foreground">{{
                      taxableAmount() | number: '1.2-2'
                    }}</span>
                  </div>
                  <div class="flex justify-between text-sm">
                    <span class="text-dim">Tax</span>
                    <span class="font-mono font-medium text-foreground">{{
                      taxAmount() | number: '1.2-2'
                    }}</span>
                  </div>
                  <div class="h-px bg-line"></div>
                  <div class="flex justify-between items-baseline">
                    <span class="text-sm font-medium text-foreground">Total</span>
                    <span class="text-2xl font-semibold font-mono text-foreground">{{
                      total() | number: '1.2-2'
                    }}</span>
                  </div>
                  @if (validationError()) {
                    <div
                      class="bg-danger/10 border border-danger/20 rounded-md p-3 text-sm text-danger"
                    >
                      <p class="font-medium">{{ validationError() }}</p>
                    </div>
                  }
                  <button
                    type="button"
                    (click)="finalize()"
                    class="w-full h-10 text-sm font-semibold text-white bg-brand hover:bg-brand-hover rounded-md transition-colors"
                  >
                    Finalize Invoice
                  </button>
                }
              </div>
            </div>

            <!-- Engine State -->
            <details class="group" open>
              <summary
                class="flex items-center justify-between cursor-pointer text-xs font-medium text-muted hover:text-dim transition-colors select-none"
              >
                <span>Engine State</span>
                <span class="group-open:rotate-180 transition-transform">▼</span>
              </summary>
              <div
                class="mt-3 bg-surface border border-line rounded-lg overflow-hidden max-h-56 overflow-y-auto"
              >
                <table class="w-full text-[11px] font-mono">
                  <thead class="bg-page border-b border-line">
                    <tr>
                      <th class="pl-3 pr-6 py-1.5 text-left text-muted font-medium">Key</th>
                      <th class="px-3 py-1.5 text-left text-muted font-medium">Value</th>
                    </tr>
                  </thead>
                  <tbody class="divide-y divide-line">
                    @for (item of engineState() | keyvalue; track item.key) {
                      <tr class="hover:bg-page transition-colors">
                        <td class="pl-3 pr-6 py-1.5 text-muted whitespace-nowrap">
                          {{ item.key }}
                        </td>
                        <td class="px-3 py-1.5 text-dim">
                          {{ engineService.getValue(item.key) ?? '-' }}
                        </td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            </details>
          </div>
        </aside>
      </div>
    </eav-form>
  `,
})
export class InvoiceDemoComponent implements OnDestroy {
  readonly schema = invoiceSchema;
  readonly customerPaths = ['customerName', 'customerEmail', 'invoiceDate'] as const;

  protected readonly engineService = inject(EavEngineService);
  private readonly formService = inject(EavFormService);
  readonly engineState = this.engineService.state;

  private history: EngineHistory | null = null;
  private unsubState: (() => void) | null = null;
  readonly canUndo = signal(false);
  readonly canRedo = signal(false);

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

  constructor() {
    afterNextRender(() => {
      const engine = this.engineService.getEngine();
      if (!engine) return;
      this.history = new EngineHistory(engine);
      this.history.attach();
      this.unsubState = this.engineService.onStateChange(() =>
        queueMicrotask(() => this.syncHistory()),
      );
      if (typeof window === 'undefined' || !(window as unknown as { Cypress?: unknown }).Cypress) {
        this.addSampleItems();
      }
      this.history.clear();
      this.syncHistory();
    });
  }

  private syncHistory(): void {
    this.canUndo.set(this.history?.canUndo() ?? false);
    this.canRedo.set(this.history?.canRedo() ?? false);
  }

  undo(): void {
    this.history?.undo();
    this.syncHistory();
  }

  redo(): void {
    this.history?.redo();
    this.syncHistory();
  }

  ngOnDestroy(): void {
    this.unsubState?.();
    this.unsubState = null;
    this.history?.detach();
    this.history = null;
  }

  private addSampleItems(): void {
    for (const item of this.sampleItems) {
      this.engineService.appendItem('items', item);
    }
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
  private readonly finalizeAttempted = signal(false);

  /** Pure computed validation banner — automatically clears as soon as form becomes valid. */
  readonly validationError = computed<string | null>(() =>
    this.finalizeAttempted() && this.formService.invalid()
      ? 'Please fix the highlighted errors before finalizing.'
      : null,
  );

  readonly historyPageSize = 10;
  readonly historyCurrentPage = signal(0);
  readonly paginatedHistory = computed(() => {
    const all = this.finalizedInvoices();
    const start = this.historyCurrentPage() * this.historyPageSize;
    return all.slice(start, start + this.historyPageSize);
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

  finalize(): void {
    this.finalizeAttempted.set(true);
    if (this.formService.invalid()) {
      this.formService.markAllTouched();
      return;
    }

    const captured = this.captureSummary();
    const invoice: FinalizedInvoice = {
      id: this.nextInvoiceId++,
      ...captured,
      finalizedAt: new Date(),
    };

    this.finalizedInvoices.update((list) => [invoice, ...list]);
    this.snapshot.set(captured);
    this.isFinalized.set(true);
    this.finalizeAttempted.set(false);

    this.engineService.clearCollection('items');
  }

  reset(): void {
    this.isFinalized.set(false);
    this.snapshot.set(null);
    this.finalizeAttempted.set(false);
    this.historyCurrentPage.set(0);
    this.addSampleItems();
  }

  prevHistoryPage(): void {
    this.historyCurrentPage.update((p) => Math.max(0, p - 1));
  }

  nextHistoryPage(): void {
    this.historyCurrentPage.update((p) => Math.min(this.historyTotalPages() - 1, p + 1));
  }
}

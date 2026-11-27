import { DecimalPipe, PercentPipe, KeyValuePipe, DatePipe } from '@angular/common';
import {
  Component,
  ChangeDetectionStrategy,
  computed,
  inject,
  afterNextRender,
  effect,
  signal,
  viewChild,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ReactiveFormsModule, FormGroup } from '@angular/forms';

import { EavCollectionComponent } from '../components/eav-collection.component';
import { EavFieldComponent } from '../components/eav-field.component';
import { EavFormComponent } from '../components/eav-form.component';
import { EavVisibilityDirective } from '../directives/eav-visibility.directive';
import { EavEngineService } from '../services/eav-engine.service';
import { provideEavForm } from '../services/eav-form.service';
import { invoiceSchema } from './invoice.schema';

interface FinalizedInvoice {
  id: number;
  customerName: string;
  invoiceDate: string;
  itemCount: number;
  subtotal: number;
  discountAmount: number;
  taxAmount: number;
  total: number;
  finalizedAt: Date;
}

@Component({
  selector: 'eav-invoice-demo',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  // Host provides engine + form so projected eav-field / visibility share one instance
  providers: provideEavForm(),
  imports: [
    ReactiveFormsModule,
    DecimalPipe,
    PercentPipe,
    KeyValuePipe,
    DatePipe,
    EavFormComponent,
    EavFieldComponent,
    EavCollectionComponent,
    EavVisibilityDirective,
  ],
  template: `
    <eav-form #eavFormRef [schema]="schema">
      <!-- Header -->
      <div class="mb-8">
        <h1 class="text-2xl font-semibold text-foreground tracking-tight">Invoice</h1>
        <p class="text-sm text-muted mt-1">
          @if (isFinalized()) {
            Invoice finalized. Create a new one below.
          } @else {
            Complete the form to generate an invoice.
          }
        </p>
      </div>

      <div class="grid grid-cols-1 xl:grid-cols-3 gap-8">
        <!-- Main content -->
        <div class="xl:col-span-2 space-y-8">
          @if (!isFinalized()) {
            <!-- Customer -->
            <section>
              <h2 class="text-sm font-semibold text-foreground mb-4">Customer</h2>
              <div class="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <eav-field fieldName="customerName" [field]="schema.fields['customerName']" />
                <eav-field fieldName="customerEmail" [field]="schema.fields['customerEmail']" />
                <eav-field fieldName="invoiceDate" [field]="schema.fields['invoiceDate']" />
              </div>
            </section>

            <!-- Line Items -->
            <section>
              <eav-collection [field]="schema.fields['items']" collectionPath="items">
                <h2 slot="title" class="text-sm font-semibold text-foreground">Line Items</h2>
              </eav-collection>
            </section>
          }

          <!-- Finalized Invoices (shows in both states when there are any) -->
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
            <!-- Summary -->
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
                        <td class="px-3 py-1.5 text-dim">{{ getNodeValue(item.value) }}</td>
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
export class InvoiceDemoComponent {
  readonly schema = invoiceSchema;

  private readonly engineService = inject(EavEngineService);
  readonly engineState = toSignal(this.engineService.state$, { initialValue: {} });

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
      // Skip sample data in E2E tests so specs start from a clean slate.
      if (typeof window !== 'undefined' && (window as unknown as { Cypress?: unknown }).Cypress) {
        return;
      }
      for (const item of this.sampleItems) {
        this.engineService.appendItem('items', item);
      }
    });

    // Reactive validation error cleanup: clear error when form becomes valid again.
    effect((onCleanup) => {
      const form = this.eavForm().form();
      if (!form) return;

      const valueSub = form.valueChanges.subscribe(() => {
        if (this.validationError() && form.valid) {
          this.validationError.set(null);
        }
      });

      // Engine structural changes (e.g. deleting an item) remove controls with
      // emitEvent:false, so valueChanges never fires. Listen to state$ and defer
      // the validity check until after EavFormService.syncFromEngine finishes.
      const stateSub = this.engineService.state$.subscribe(() => {
        Promise.resolve().then(() => {
          if (this.validationError() && form.valid) {
            this.validationError.set(null);
          }
        });
      });

      onCleanup(() => {
        valueSub.unsubscribe();
        stateSub.unsubscribe();
      });
    });
  }

  private numericFromState(key: string): number {
    const node = (this.engineState() as Record<string, unknown>)[key] as
      | { kind: string; value: unknown }
      | undefined;
    return node?.kind === 'value' ? (node.value as number) : 0;
  }

  private stringFromState(key: string): string {
    const node = (this.engineState() as Record<string, unknown>)[key] as
      | { kind: string; value: unknown }
      | undefined;
    return node?.kind === 'value' ? String(node.value) : '';
  }

  readonly subtotal = computed(() => this.numericFromState('subtotal'));
  readonly discountRate = computed(() => this.numericFromState('discountRate'));
  readonly discountAmount = computed(() => this.numericFromState('discountAmount'));
  readonly taxableAmount = computed(() => this.numericFromState('taxableAmount'));
  readonly taxAmount = computed(() => this.numericFromState('taxAmount'));
  readonly total = computed(() => this.numericFromState('total'));

  readonly isFinalized = signal(false);
  readonly finalizedInvoices = signal<FinalizedInvoice[]>([]);
  readonly validationError = signal<string | null>(null);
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

  private readonly eavForm = viewChild.required<EavFormComponent>('eavFormRef');

  // Snapshot of the invoice at finalization time (since clearing items zeros out computed totals).
  readonly snapshot = signal<{
    customerName: string;
    invoiceDate: string;
    itemCount: number;
    subtotal: number;
    discountRate: number;
    discountAmount: number;
    taxableAmount: number;
    taxAmount: number;
    total: number;
  } | null>(null);

  finalize(): void {
    this.validationError.set(null);
    const form = this.eavForm().form();
    if (form && form.invalid) {
      this.markAllTouched(form);
      this.validationError.set('Please fix the highlighted errors before finalizing.');
      return;
    }

    const captured = {
      customerName: this.stringFromState('customerName'),
      invoiceDate: this.stringFromState('invoiceDate'),
      itemCount: this.numericFromState('itemCount'),
      subtotal: this.subtotal(),
      discountRate: this.discountRate(),
      discountAmount: this.discountAmount(),
      taxableAmount: this.taxableAmount(),
      taxAmount: this.taxAmount(),
      total: this.total(),
    };

    const invoice: FinalizedInvoice = {
      id: this.nextInvoiceId++,
      ...captured,
      finalizedAt: new Date(),
    };

    this.finalizedInvoices.update((list) => [invoice, ...list]);
    this.snapshot.set(captured);
    this.isFinalized.set(true);

    // Clear current items so the form is read-only.
    this.clearAllItems();
  }

  private markAllTouched(form: FormGroup): void {
    Object.values(form.controls).forEach((control) => {
      control.markAsTouched();
      if (control instanceof FormGroup) {
        this.markAllTouched(control);
      }
    });
  }

  reset(): void {
    this.isFinalized.set(false);
    this.snapshot.set(null);
    this.validationError.set(null);
    this.historyCurrentPage.set(0);

    for (const item of this.sampleItems) {
      this.engineService.appendItem('items', item);
    }
  }

  prevHistoryPage(): void {
    this.historyCurrentPage.update((p) => Math.max(0, p - 1));
  }

  nextHistoryPage(): void {
    this.historyCurrentPage.update((p) => Math.min(this.historyTotalPages() - 1, p + 1));
  }

  private clearAllItems(): void {
    const indices = Object.keys(this.engineState())
      .filter((key) => key.startsWith('items['))
      .map((key) => {
        const match = key.match(/items\[(\d+)\]/);
        return match ? parseInt(match[1]!, 10) : -1;
      })
      .filter((idx) => idx >= 0);

    const uniqueIndices = Array.from(new Set(indices)).sort((a, b) => b - a);
    for (const index of uniqueIndices) {
      this.engineService.removeItem('items', index);
    }
  }

  getNodeValue(node: unknown): string {
    const n = node as { kind?: string; value?: unknown };
    if (n?.kind === 'value') return String(n.value);
    if (n?.kind === 'error') return 'ERROR';
    return '-';
  }
}

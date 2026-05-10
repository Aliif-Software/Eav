import { DecimalPipe, PercentPipe, KeyValuePipe } from '@angular/common';
import { Component, ChangeDetectionStrategy, computed, inject, afterNextRender } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ReactiveFormsModule } from '@angular/forms';

import { EavCollectionComponent } from '../components/eav-collection.component';
import { EavFieldComponent } from '../components/eav-field.component';
import { EavFormComponent } from '../components/eav-form.component';
import { EavVisibilityDirective } from '../directives/eav-visibility.directive';
import { EavEngineService } from '../services/eav-engine.service';
import { invoiceSchema } from './invoice.schema';

@Component({
  selector: 'eav-invoice-demo',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    DecimalPipe,
    PercentPipe,
    KeyValuePipe,
    EavFormComponent,
    EavFieldComponent,
    EavCollectionComponent,
    EavVisibilityDirective,
  ],
  template: `
    <eav-form [schema]="schema">
      <!-- Full-width header -->
      <div class="mb-8">
        <h1 class="text-2xl font-semibold text-foreground tracking-tight">Invoice</h1>
        <p class="text-sm text-muted mt-1">Complete the form below to generate an invoice.</p>
      </div>

      <div class="grid grid-cols-1 xl:grid-cols-3 gap-8">
        <!-- Main Form -->
        <div class="xl:col-span-2 space-y-8">
          <!-- Customer -->
          <div>
            <h2 class="text-sm font-semibold text-foreground">Customer</h2>
            <div class="h-px bg-line mt-3 mb-4"></div>
            <div class="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <eav-field fieldName="customerName" [field]="schema.fields['customerName']" />
              <eav-field fieldName="customerEmail" [field]="schema.fields['customerEmail']" />
              <eav-field fieldName="invoiceDate" [field]="schema.fields['invoiceDate']" />
            </div>
          </div>

          <!-- Line Items -->
          <div class="pt-6">
            <h2 class="text-sm font-semibold text-foreground">Line Items</h2>
            <div class="h-px bg-line mt-3 mb-4"></div>
            <eav-collection [field]="schema.fields['items']" collectionPath="items" />
          </div>
        </div>

        <!-- Summary -->
        <div class="xl:col-span-1">
          <div class="xl:sticky xl:top-20 space-y-6">
            <div>
              <h2 class="text-sm font-semibold text-foreground">Summary</h2>
              <div class="h-px bg-line mt-3 mb-4"></div>
              <p class="text-sm text-muted mb-1.5">Review calculated totals before finalizing.</p>
              <div class="bg-surface border border-line rounded-lg p-5 space-y-4">
                <div class="flex justify-between text-sm">
                  <span class="text-dim">Subtotal</span>
                  <span class="font-mono font-medium text-foreground">{{ subtotal() | number: '1.2-2' }}</span>
                </div>

                <div [eavVisibility]="'discountRate'">
                  <div class="flex justify-between text-sm">
                    <span class="text-dim">Discount ({{ discountRate() | percent: '1.0-0' }})</span>
                    <span class="font-mono font-medium text-ok">-{{ discountAmount() | number: '1.2-2' }}</span>
                  </div>
                </div>

                <div class="flex justify-between text-sm">
                  <span class="text-dim">Taxable</span>
                  <span class="font-mono font-medium text-foreground">{{ taxableAmount() | number: '1.2-2' }}</span>
                </div>

                <div class="flex justify-between text-sm">
                  <span class="text-dim">Tax</span>
                  <span class="font-mono font-medium text-foreground">{{ taxAmount() | number: '1.2-2' }}</span>
                </div>

                <div class="h-px bg-line"></div>

                <div class="flex justify-between items-baseline">
                  <span class="text-sm font-medium text-foreground">Total</span>
                  <span class="text-2xl font-semibold font-mono text-foreground">{{ total() | number: '1.2-2' }}</span>
                </div>

                <button type="submit" class="w-full h-10 text-sm font-semibold text-white bg-brand hover:bg-brand-hover rounded-md transition-colors">
                  Finalize Invoice
                </button>


              </div>
            </div>

            <!-- Engine state -->
            <details class="group" open>
              <summary class="flex items-center justify-between cursor-pointer text-xs font-medium text-muted hover:text-dim transition-colors select-none">
                <span>Engine State</span>
                <span class="group-open:rotate-180 transition-transform">▼</span>
              </summary>
              <div class="mt-3 bg-surface border border-line rounded-lg overflow-hidden max-h-56 overflow-y-auto">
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
                        <td class="pl-3 pr-6 py-1.5 text-muted whitespace-nowrap">{{ item.key }}</td>
                        <td class="px-3 py-1.5 text-dim">{{ getNodeValue(item.value) }}</td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            </details>
          </div>
        </div>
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
      for (const item of this.sampleItems) {
        this.engineService.appendItem('items', item);
      }
    });
  }

  private numericFromState(key: string): number {
    const node = (this.engineState() as Record<string, unknown>)[key] as
      | { kind: string; value: unknown }
      | undefined;
    return node?.kind === 'value' ? (node.value as number) : 0;
  }

  readonly subtotal = computed(() => this.numericFromState('subtotal'));
  readonly discountRate = computed(() => this.numericFromState('discountRate'));
  readonly discountAmount = computed(() => this.numericFromState('discountAmount'));
  readonly taxableAmount = computed(() => this.numericFromState('taxableAmount'));
  readonly taxAmount = computed(() => this.numericFromState('taxAmount'));
  readonly total = computed(() => this.numericFromState('total'));

  getNodeValue(node: unknown): string {
    const n = node as { kind?: string; value?: unknown };
    if (n?.kind === 'value') return String(n.value);
    if (n?.kind === 'error') return 'ERROR';
    return '-';
  }


}

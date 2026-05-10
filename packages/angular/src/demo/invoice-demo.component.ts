import { DecimalPipe, PercentPipe, KeyValuePipe } from '@angular/common';
import { Component, ChangeDetectionStrategy, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ReactiveFormsModule } from '@angular/forms';

import { EavCollectionComponent } from '../components/eav-collection.component';
import { EavFieldComponent } from '../components/eav-field.component';
import { EavFormComponent } from '../components/eav-form.component';
import { ARRAY_INDEX_REGEX } from '../constants';
import { EavVisibilityDirective } from '../directives/eav-visibility.directive';
import { EavEngineService } from '../services/eav-engine.service';
import { invoiceSchema } from './invoice.schema';

/**
 * Demo component showcasing the complete invoice form with all EAV features. This demonstrates how
 * to compose EAV components for a real-world use case.
 */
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
    <div class="max-w-6xl mx-auto p-4 md:p-6 animate-in fade-in duration-700">
      <div class="flex flex-col md:flex-row justify-between items-start md:items-center mb-6 gap-4">
        <div>
          <h1 class="text-2xl font-black tracking-tight text-base-content">
            Invoice <span class="text-primary">#DEMO-2026</span>
          </h1>
          <p
            class="text-xs text-base-content/50 mt-1 flex items-center gap-1.5 uppercase font-bold tracking-wider"
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              width="14"
              height="14"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              class="h-3.5 w-3.5"
            >
              <path
                stroke-linecap="round"
                stroke-linejoin="round"
                stroke-width="2"
                d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
              />
            </svg>
            Interactive EAV Engine
          </p>
        </div>
        <div class="flex gap-2">
          <button
            (click)="showBlackboard = !showBlackboard"
            class="btn btn-ghost btn-xs opacity-50 hover:opacity-100"
          >
            {{ showBlackboard ? 'Hide' : 'Show' }} Blackboard
          </button>
          <div class="stats shadow-sm bg-base-100 border border-base-200">
            <div class="stat py-1.5 px-3">
              <div class="stat-title text-[10px] uppercase font-black opacity-40">
                System Status
              </div>
              <div class="stat-value text-success text-xs flex items-center gap-1.5 font-bold">
                <span class="relative flex h-1.5 w-1.5">
                  <span
                    class="animate-ping absolute inline-flex h-full w-full rounded-full bg-success opacity-75"
                  ></span>
                  <span class="relative inline-flex rounded-full h-1.5 w-1.5 bg-success"></span>
                </span>
                SYNCED
              </div>
            </div>
          </div>
        </div>
      </div>

      @if (showBlackboard) {
        <div
          class="mb-6 card bg-base-300 shadow-inner border border-base-content/10 overflow-hidden animate-in zoom-in duration-200"
        >
          <div
            class="px-4 py-2 bg-base-content/5 border-b border-base-content/5 flex justify-between items-center"
          >
            <span class="text-[10px] font-black uppercase tracking-widest opacity-50"
              >Engine Blackboard (Internal State)</span
            >
            <span class="badge badge-ghost badge-xs"
              >{{ (engineState() | keyvalue).length }} nodes</span
            >
          </div>
          <div
            class="p-4 grid grid-cols-2 md:grid-cols-4 gap-2 max-h-60 overflow-y-auto font-mono text-[10px]"
          >
            @for (item of engineState() | keyvalue; track item.key) {
              <div class="flex flex-col p-2 bg-base-100 rounded border border-base-content/5">
                <span class="opacity-40 truncate" [title]="item.key">{{ item.key }}</span>
                <span class="font-bold text-primary truncate" [title]="getNodeValue(item.value)">{{
                  getNodeValue(item.value)
                }}</span>
              </div>
            }
          </div>
        </div>
      }

      <eav-form [schema]="schema" class="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div class="lg:col-span-2 space-y-6">
          <!-- Customer Information -->
          <section class="card bg-base-100 shadow-sm border border-base-200 overflow-hidden">
            <div class="bg-base-200/50 px-5 py-3 border-b border-base-200">
              <h2
                class="text-xs uppercase font-black opacity-60 flex items-center gap-2 tracking-widest"
              >
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  width="14"
                  height="14"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  class="h-3.5 w-3.5 text-primary"
                >
                  <path
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    stroke-width="2"
                    d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z"
                  />
                </svg>
                Customer Details
              </h2>
            </div>
            <div class="card-body p-5">
              <div class="grid grid-cols-1 md:grid-cols-2 gap-5">
                <eav-field fieldName="customerName" [field]="schema.fields['customerName']" />
                <eav-field fieldName="customerEmail" [field]="schema.fields['customerEmail']" />
              </div>
            </div>
          </section>

          <!-- Line Items -->
          <section>
            <eav-collection [field]="schema.fields['items']" collectionPath="items" />
          </section>
        </div>

        <!-- Sidebar Summary -->
        <div class="space-y-6">
          <section
            class="card bg-base-100 shadow-xl border border-base-200 sticky top-6 overflow-hidden"
          >
            <div class="card-body p-0">
              <div class="p-5 bg-base-200 border-b border-base-300">
                <h2 class="text-sm font-black flex items-center gap-2 uppercase tracking-tight">
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    width="16"
                    height="16"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                    class="h-4 w-4 text-primary"
                  >
                    <path
                      stroke-linecap="round"
                      stroke-linejoin="round"
                      stroke-width="2"
                      d="M9 7h6m0 10v-3m-3 3h.01M9 17h.01M9 14h.01M12 14h.01M15 11h.01M12 11h.01M9 11h.01M7 21h10a2 2 0 002-2V5a2 2 0 00-2-2H7a2 2 0 00-2 2v14a2 2 0 002 2z"
                    />
                  </svg>
                  Order Summary
                </h2>
              </div>

              <div class="p-5 space-y-4">
                <div class="flex justify-between items-center text-xs">
                  <span class="opacity-50 font-bold uppercase tracking-wider">Subtotal</span>
                  <span class="font-mono font-bold text-sm">{{
                    subtotal() | number: '1.2-2'
                  }}</span>
                </div>

                <div
                  [eavVisibility]="'discountRate'"
                  class="animate-in slide-in-from-right-2 duration-300"
                >
                  <div
                    class="flex justify-between items-center text-xs text-success bg-success/5 p-3 rounded border border-success/10"
                  >
                    <div class="flex flex-col">
                      <span class="font-black uppercase text-[10px]">Loyalty Discount</span>
                      <span class="opacity-70"
                        >{{ discountRate() | percent: '1.0-0' }} Applied</span
                      >
                    </div>
                    <span class="font-mono font-black text-sm"
                      >-{{ discountAmount() | number: '1.2-2' }}</span
                    >
                  </div>
                </div>

                <div class="divider my-0 opacity-5"></div>

                <div class="flex justify-between items-center text-xs">
                  <span class="opacity-50 font-bold uppercase tracking-wider">Taxable</span>
                  <span class="font-mono font-bold text-sm">{{
                    taxableAmount() | number: '1.2-2'
                  }}</span>
                </div>

                <div class="flex justify-between items-center text-xs">
                  <span class="opacity-50 font-bold uppercase tracking-wider">Tax (8%)</span>
                  <span class="font-mono text-error font-bold text-sm">{{
                    taxAmount() | number: '1.2-2'
                  }}</span>
                </div>

                <div class="bg-primary/5 p-4 rounded-lg mt-4 border border-primary/10">
                  <div class="flex justify-between items-end">
                    <div>
                      <span class="text-[10px] uppercase font-black opacity-40 tracking-widest"
                        >Total Amount</span
                      >
                      <div class="text-3xl font-black text-primary tracking-tighter">
                        {{ total() | number: '1.2-2' }}
                      </div>
                    </div>
                    <div class="text-right">
                      <span class="text-[10px] font-black opacity-30 uppercase">USD</span>
                    </div>
                  </div>
                </div>

                <div class="space-y-2 pt-4">
                  <button type="submit" class="btn btn-primary btn-sm btn-block shadow-sm">
                    Finalize Invoice
                  </button>
                  <button
                    (click)="clearItems()"
                    type="button"
                    class="btn btn-ghost btn-xs btn-block opacity-40 hover:opacity-100"
                  >
                    Clear All Items
                  </button>
                </div>
              </div>
            </div>
          </section>
        </div>
      </eav-form>
    </div>
  `,
})
export class InvoiceDemoComponent {
  readonly schema = invoiceSchema;
  showBlackboard = false;

  private readonly engineService = inject(EavEngineService);

  readonly engineState = toSignal(this.engineService.state$, { initialValue: {} });

  /** Helper to read a numeric value-node from the engine state snapshot (issue 10). */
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

  /**
   * Clear all items from every collection defined in the engine schema. Discovers collection paths
   * dynamically — no hardcoding (issue 4).
   */
  clearItems(): void {
    const engineSchema = this.engineService.getSchema();

    // Find all top-level collection field paths
    const collectionPaths = Object.entries(engineSchema)
      .filter(([, field]) => field.collection)
      .map(([path]) => path);

    for (const collectionPath of collectionPaths) {
      const prefix = `${collectionPath}[`;
      const indices = new Set<number>();

      Object.keys(engineSchema).forEach((path) => {
        if (path.startsWith(prefix)) {
          const match = path.match(ARRAY_INDEX_REGEX);
          if (match?.[1]) indices.add(parseInt(match[1], 10));
        }
      });

      // Remove in reverse order to avoid index-shift issues
      Array.from(indices)
        .sort((a, b) => b - a)
        .forEach((idx) => this.engineService.removeItem(collectionPath, idx));
    }
  }
}

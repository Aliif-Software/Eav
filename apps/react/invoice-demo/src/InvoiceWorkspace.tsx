import { EngineHistory } from '@aliifsoftware/eav-core';
import { EavCollection, EavField, type UseEavEngineResult } from '@aliifsoftware/eav-react';
import { useEffect, useRef, useState } from 'react';

import { EngineStatePanel } from './components/EngineStatePanel';
import { InvoiceHistoryTable } from './components/InvoiceHistoryTable';
import { InvoiceSummaryPanel } from './components/InvoiceSummaryPanel';
import { LineItemsTable } from './components/LineItemsTable';
import { type FinalizedInvoice, sampleItems, type InvoiceSummary } from './invoice.models';

export function InvoiceWorkspace({ eav }: { eav: UseEavEngineResult }) {
  const historyRef = useRef<EngineHistory | null>(null);
  const seededRef = useRef(false);
  const nextIdRef = useRef(1);

  const [isFinalized, setIsFinalized] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [finalizedInvoices, setFinalizedInvoices] = useState<FinalizedInvoice[]>([]);
  const [snapshot, setSnapshot] = useState<FinalizedInvoice | null>(null);

  if (!historyRef.current && eav.compiled) {
    const history = new EngineHistory(eav.engine);
    history.attach();
    historyRef.current = history;
  }

  useEffect(() => {
    if (!seededRef.current && eav.compiled) {
      seededRef.current = true;
      for (const item of sampleItems) {
        eav.appendItem('items', item);
      }
      historyRef.current?.clear();
    }
  }, [eav]);

  const values: InvoiceSummary = {
    customerName: String(eav.getValue('customerName') ?? ''),
    invoiceDate: String(eav.getValue('invoiceDate') ?? ''),
    itemCount: Number(eav.getValue('itemCount') ?? 0),
    subtotal: Number(eav.getValue('subtotal') ?? 0),
    discountRate: Number(eav.getValue('discountRate') ?? 0),
    discountAmount: Number(eav.getValue('discountAmount') ?? 0),
    taxableAmount: Number(eav.getValue('taxableAmount') ?? 0),
    taxAmount: Number(eav.getValue('taxAmount') ?? 0),
    total: Number(eav.getValue('total') ?? 0),
  };
  const summary = isFinalized && snapshot ? snapshot : values;
  const displayedEngineState: Record<string, unknown> =
    isFinalized && snapshot
      ? Object.fromEntries(
          Object.entries(snapshot).map(([key, value]) => [key, { kind: 'value', value }]),
        )
      : eav.snapshot;
  const discountVisible = eav.visibility['discountRate'] !== false;
  const showDiscount = isFinalized ? summary.discountAmount > 0 : discountVisible;

  const clearAllItems = () => {
    const indices = Object.keys(eav.snapshot)
      .filter((key) => key.startsWith('items['))
      .map((key) => {
        const match = key.match(/items\[(\d+)\]/);
        return match ? parseInt(match[1]!, 10) : -1;
      })
      .filter((idx) => idx >= 0);

    for (const index of Array.from(new Set(indices)).sort((a, b) => b - a)) {
      eav.removeItem('items', index);
    }
  };

  const finalize = () => {
    const invalid = eav.validations.filter((v) => !v.valid);
    if (invalid.length > 0) {
      setValidationError(
        invalid[0]?.errors[0]?.message ?? 'Please fix the highlighted errors before finalizing.',
      );
      return;
    }
    setValidationError(null);

    const record: FinalizedInvoice = {
      id: nextIdRef.current++,
      ...values,
      finalizedAt: new Date().toLocaleTimeString(),
    };
    setFinalizedInvoices((prev) => [record, ...prev]);
    setSnapshot(record);
    setIsFinalized(true);
    clearAllItems();
  };

  const resetInvoice = () => {
    setIsFinalized(false);
    setSnapshot(null);
    setValidationError(null);
    for (const item of sampleItems) {
      eav.appendItem('items', item);
    }
    historyRef.current?.clear();
  };

  return (
    <div>
      <div className="mb-8 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-foreground tracking-tight">Invoice</h1>
          <p className="text-sm text-muted mt-1">
            {isFinalized
              ? 'Invoice finalized. Create a new one below.'
              : 'Complete the form to generate an invoice (shared AuthoringSchema v' +
                (eav.schemaVersion ?? '2.0') +
                ').'}
          </p>
        </div>
        {!isFinalized ? (
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={!historyRef.current?.canUndo()}
              onClick={() => historyRef.current?.undo()}
              className="h-8 px-3 text-xs font-medium border border-line rounded-md bg-surface text-foreground disabled:opacity-40"
            >
              Undo
            </button>
            <button
              type="button"
              disabled={!historyRef.current?.canRedo()}
              onClick={() => historyRef.current?.redo()}
              className="h-8 px-3 text-xs font-medium border border-line rounded-md bg-surface text-foreground disabled:opacity-40"
            >
              Redo
            </button>
          </div>
        ) : null}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-8">
        <div className="xl:col-span-2 space-y-8">
          {!isFinalized ? (
            <>
              <section className="bg-surface border border-line rounded-lg p-5">
                <h2 className="text-sm font-semibold text-foreground mb-4">Customer</h2>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <EavField path="customerName" />
                  <EavField path="customerEmail" />
                  <EavField path="invoiceDate" />
                </div>
              </section>

              {discountVisible ? (
                <section className="bg-surface border border-line rounded-lg p-5">
                  <h2 className="text-sm font-semibold text-foreground mb-3">
                    Volume Discount Unlocked (Subtotal &gt; $1,000)
                  </h2>
                  <div className="max-w-xs">
                    <EavField path="discountRate" step="0.05" />
                  </div>
                </section>
              ) : null}

              <EavCollection path="items">
                {(api) => <LineItemsTable {...api} getValue={eav.getValue} />}
              </EavCollection>
            </>
          ) : null}

          <InvoiceHistoryTable
            invoices={finalizedInvoices}
            isFinalized={isFinalized}
            onNewInvoice={resetInvoice}
          />
        </div>

        <aside className="xl:col-span-1">
          <div className="xl:sticky xl:top-20 space-y-8">
            <InvoiceSummaryPanel
              summary={summary}
              showDiscount={showDiscount}
              isFinalized={isFinalized}
              validationError={validationError}
              onFinalize={finalize}
            />
            <EngineStatePanel state={displayedEngineState} version={eav.schemaVersion} />
          </div>
        </aside>
      </div>
    </div>
  );
}

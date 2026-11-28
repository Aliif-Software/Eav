import { EngineHistory, type EngineValue } from '@eav/core';
import { EavCollection, EavField, EavForm, type UseEavEngineResult } from '@eav/react';
import { useEffect, useRef, useState } from 'react';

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
  finalizedAt: string;
}

const sampleItems: Array<Record<string, EngineValue>> = [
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

function fmtMoney(n: unknown): string {
  const num = typeof n === 'number' && Number.isFinite(n) ? n : 0;
  return num.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function getNodeValue(node: unknown): string {
  const n = node as { kind?: string; value?: unknown };
  if (n?.kind === 'value') return String(n.value);
  if (n?.kind === 'error') return 'ERROR';
  return '-';
}

export function App() {
  const [isDark, setIsDark] = useState(() =>
    typeof document !== 'undefined' ? document.documentElement.classList.contains('dark') : false,
  );

  const toggleDark = () => {
    const next = document.documentElement.classList.toggle('dark');
    setIsDark(next);
    try {
      localStorage.setItem('theme', next ? 'dark' : 'light');
    } catch {
      /* ignore storage failures */
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-page">
      {/* Header */}
      <header className="sticky top-0 z-50 bg-surface/80 backdrop-blur border-b border-line">
        <div className="mx-auto px-4 sm:px-6 lg:px-10 xl:px-16 h-14 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-brand flex items-center justify-center">
              <svg
                xmlns="http://www.w3.org/2000/svg"
                width="16"
                height="16"
                fill="none"
                viewBox="0 0 24 24"
                stroke="white"
                strokeWidth="2"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M9 7h6m0 10v-3m-3 3h.01M9 17h.01M9 14h.01M12 14h.01M15 11h.01M12 11h.01M9 11h.01M7 21h10a2 2 0 002-2V5a2 2 0 00-2-2H7a2 2 0 00-2 2v14a2 2 0 002 2z"
                />
              </svg>
            </div>
            <span className="text-sm font-semibold text-foreground">EAV React Invoice Demo</span>
          </div>
          <button
            type="button"
            onClick={toggleDark}
            className="p-2 rounded-md text-muted hover:text-foreground hover:bg-surface-hover transition-colors"
            title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
          >
            {isDark ? (
              <svg
                xmlns="http://www.w3.org/2000/svg"
                width="16"
                height="16"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth="2"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M12 3v1m0 16v1m9-9h-1M4 12H3m15.364 6.364l-.707-.707M6.343 6.343l-.707-.707m12.728 0l-.707.707M6.343 17.657l-.707.707M16 12a4 4 0 11-8 0 4 4 0 018 0z"
                />
              </svg>
            ) : (
              <svg
                xmlns="http://www.w3.org/2000/svg"
                width="16"
                height="16"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth="2"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M20.354 15.354A9 9 0 018.646 3.646 9.003 9.003 0 0012 21a9.003 9.003 0 008.354-5.646z"
                />
              </svg>
            )}
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 mx-auto w-full px-4 sm:px-6 lg:px-10 xl:px-16 py-8">
        <EavForm schema={invoiceSchema}>{(eav) => <InvoiceWorkspace eav={eav} />}</EavForm>
      </main>

      {/* Footer */}
      <footer className="border-t border-line bg-surface">
        <div className="mx-auto px-4 sm:px-6 lg:px-10 xl:px-16 h-12 flex items-center justify-between">
          <span className="text-xs text-muted">
            Built with EAV React &middot; {new Date().getFullYear()} &middot; MIT License
          </span>
          <span className="text-xs font-mono text-muted">v0.1.0</span>
        </div>
      </footer>
    </div>
  );
}

function InvoiceWorkspace({ eav }: { eav: UseEavEngineResult }) {
  const historyRef = useRef<EngineHistory | null>(null);
  const seededRef = useRef(false);
  const nextIdRef = useRef(1);

  const [isFinalized, setIsFinalized] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [finalizedInvoices, setFinalizedInvoices] = useState<FinalizedInvoice[]>([]);
  const [snapshot, setSnapshot] = useState<FinalizedInvoice | null>(null);

  if (!historyRef.current && eav.compiled) {
    const h = new EngineHistory(eav.engine);
    h.attach();
    historyRef.current = h;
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

  const subtotal = Number(eav.getValue('subtotal') ?? 0);
  const discountRate = Number(eav.getValue('discountRate') ?? 0);
  const discountAmount = Number(eav.getValue('discountAmount') ?? 0);
  const taxableAmount = Number(eav.getValue('taxableAmount') ?? 0);
  const taxAmount = Number(eav.getValue('taxAmount') ?? 0);
  const total = Number(eav.getValue('total') ?? 0);
  const discountVisible = eav.visibility['discountRate'] !== false;

  const clearAllItems = () => {
    const indices = Object.keys(eav.snapshot)
      .filter((key) => key.startsWith('items['))
      .map((key) => {
        const match = key.match(/items\[(\d+)\]/);
        return match ? parseInt(match[1]!, 10) : -1;
      })
      .filter((idx) => idx >= 0);

    const uniqueIndices = Array.from(new Set(indices)).sort((a, b) => b - a);
    for (const index of uniqueIndices) {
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
      customerName: String(eav.getValue('customerName') ?? ''),
      invoiceDate: String(eav.getValue('invoiceDate') ?? ''),
      itemCount: Number(eav.getValue('itemCount') ?? 0),
      subtotal,
      discountRate,
      discountAmount,
      taxableAmount,
      taxAmount,
      total,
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
      {/* Title + Undo/Redo toolbar */}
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
              {/* Customer */}
              <section className="bg-surface border border-line rounded-lg p-5">
                <h2 className="text-sm font-semibold text-foreground mb-4">Customer</h2>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <EavField path="customerName" />
                  <EavField path="customerEmail" />
                  <EavField path="invoiceDate" />
                </div>
              </section>

              {/* Discount Rate (conditionally visible when subtotal > 1000) */}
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

              {/* Line Items via headless EavCollection */}
              <section className="bg-surface border border-line rounded-lg p-5">
                <EavCollection path="items">
                  {({ indices, itemPath, append, remove, clear }) => (
                    <div>
                      <div className="flex items-center justify-between mb-4">
                        <h2 className="text-sm font-semibold text-foreground">
                          Line Items ({indices.length})
                        </h2>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              append({ description: 'New Service', quantity: 1, unitPrice: 100 })
                            }
                            className="h-8 px-3 text-xs font-semibold text-white bg-brand hover:bg-brand-hover rounded-md transition-colors"
                          >
                            + Add
                          </button>
                          {indices.length > 0 ? (
                            <button
                              type="button"
                              onClick={clear}
                              className="h-8 px-3 text-xs font-medium text-muted hover:text-danger transition-colors"
                            >
                              Clear all
                            </button>
                          ) : null}
                        </div>
                      </div>

                      {indices.length > 0 ? (
                        <div className="overflow-x-auto border border-line rounded-lg">
                          <table className="w-full text-sm">
                            <thead className="bg-page border-b border-line">
                              <tr>
                                <th className="px-3 py-2 text-left text-xs font-semibold text-muted">
                                  #
                                </th>
                                <th className="px-3 py-2 text-left text-xs font-semibold text-muted">
                                  Description
                                </th>
                                <th className="px-3 py-2 text-left text-xs font-semibold text-muted">
                                  Quantity
                                </th>
                                <th className="px-3 py-2 text-left text-xs font-semibold text-muted">
                                  Unit Price
                                </th>
                                <th className="px-3 py-2 text-left text-xs font-semibold text-muted">
                                  Line Total
                                </th>
                                <th className="w-10 px-3 py-2"></th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-line">
                              {indices.map((idx, rowNum) => (
                                <tr key={idx}>
                                  <td className="px-3 py-2 text-xs font-mono text-muted">
                                    {rowNum + 1}
                                  </td>
                                  <td className="px-3 py-2">
                                    <EavField
                                      path={itemPath(idx, 'description')}
                                      label=""
                                      showErrorsOnTouchOnly
                                    />
                                  </td>
                                  <td className="px-3 py-2">
                                    <EavField
                                      path={itemPath(idx, 'quantity')}
                                      type="number"
                                      label=""
                                      showErrorsOnTouchOnly
                                    />
                                  </td>
                                  <td className="px-3 py-2">
                                    <EavField
                                      path={itemPath(idx, 'unitPrice')}
                                      type="number"
                                      label=""
                                      showErrorsOnTouchOnly
                                    />
                                  </td>
                                  <td className="px-3 py-2 font-mono text-sm">
                                    ${fmtMoney(eav.getValue(itemPath(idx, 'lineTotal')))}
                                  </td>
                                  <td className="px-3 py-2 text-center">
                                    <button
                                      type="button"
                                      onClick={() => remove(idx)}
                                      className="p-1 text-muted hover:text-danger transition-colors"
                                      title="Remove item"
                                      aria-label="Remove item"
                                    >
                                      <svg
                                        xmlns="http://www.w3.org/2000/svg"
                                        width="14"
                                        height="14"
                                        fill="none"
                                        viewBox="0 0 24 24"
                                        stroke="currentColor"
                                        strokeWidth="2"
                                      >
                                        <path
                                          strokeLinecap="round"
                                          strokeLinejoin="round"
                                          d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"
                                        />
                                      </svg>
                                    </button>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      ) : (
                        <div className="border border-dashed border-line rounded-lg py-10 text-center">
                          <p className="text-sm text-muted">No items added yet</p>
                        </div>
                      )}
                    </div>
                  )}
                </EavCollection>
              </section>
            </>
          ) : null}

          {/* Finalized Invoices History */}
          {finalizedInvoices.length > 0 ? (
            <section>
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-sm font-semibold text-foreground">Finalized Invoices</h2>
                {isFinalized ? (
                  <button
                    type="button"
                    onClick={resetInvoice}
                    className="h-8 px-3 text-xs font-semibold text-white bg-brand hover:bg-brand-hover rounded-md transition-colors"
                  >
                    + New Invoice
                  </button>
                ) : null}
              </div>
              <div className="bg-surface border border-line rounded-lg overflow-hidden">
                <table className="w-full text-sm">
                  <thead className="bg-page border-b border-line">
                    <tr>
                      <th className="px-4 py-2.5 text-left text-xs font-semibold text-muted">
                        Customer
                      </th>
                      <th className="px-4 py-2.5 text-left text-xs font-semibold text-muted">
                        Date
                      </th>
                      <th className="px-4 py-2.5 text-right text-xs font-semibold text-muted">
                        Items
                      </th>
                      <th className="px-4 py-2.5 text-right text-xs font-semibold text-muted">
                        Subtotal
                      </th>
                      <th className="px-4 py-2.5 text-right text-xs font-semibold text-muted">
                        Total
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {finalizedInvoices.map((inv) => (
                      <tr key={inv.id}>
                        <td className="px-4 py-3 font-medium text-foreground">
                          {inv.customerName}
                        </td>
                        <td className="px-4 py-3 text-muted">{inv.invoiceDate}</td>
                        <td className="px-4 py-3 text-right font-mono">{inv.itemCount}</td>
                        <td className="px-4 py-3 text-right font-mono">
                          ${fmtMoney(inv.subtotal)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-medium">
                          ${fmtMoney(inv.total)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ) : null}
        </div>

        {/* Sidebar Summary + Engine State */}
        <aside className="xl:col-span-1">
          <div className="xl:sticky xl:top-20 space-y-6">
            <div>
              <h2 className="text-sm font-semibold text-foreground mb-4">Summary</h2>
              <div className="bg-surface border border-line rounded-lg p-5 space-y-3">
                <div className="flex justify-between text-sm">
                  <span className="text-dim">Subtotal</span>
                  <span className="font-mono font-medium text-foreground">
                    ${fmtMoney(isFinalized ? snapshot?.subtotal : subtotal)}
                  </span>
                </div>
                {(isFinalized ? (snapshot?.discountAmount ?? 0) > 0 : discountVisible) ? (
                  <div className="flex justify-between text-sm">
                    <span className="text-dim">
                      Discount (
                      {Math.round(
                        ((isFinalized ? snapshot?.discountRate : discountRate) ?? 0) * 100,
                      )}
                      %)
                    </span>
                    <span className="font-mono font-medium text-ok">
                      -${fmtMoney(isFinalized ? snapshot?.discountAmount : discountAmount)}
                    </span>
                  </div>
                ) : null}
                <div className="flex justify-between text-sm">
                  <span className="text-dim">Taxable</span>
                  <span className="font-mono font-medium text-foreground">
                    ${fmtMoney(isFinalized ? snapshot?.taxableAmount : taxableAmount)}
                  </span>
                </div>
                <div className="flex justify-between text-sm">
                  <span className="text-dim">Tax (8%)</span>
                  <span className="font-mono font-medium text-foreground">
                    ${fmtMoney(isFinalized ? snapshot?.taxAmount : taxAmount)}
                  </span>
                </div>
                <div className="h-px bg-line"></div>
                <div className="flex justify-between items-baseline">
                  <span className="text-sm font-medium text-foreground">Total</span>
                  <span className="text-2xl font-semibold font-mono text-foreground">
                    ${fmtMoney(isFinalized ? snapshot?.total : total)}
                  </span>
                </div>

                {validationError ? (
                  <div className="bg-danger-soft border border-danger/20 rounded-md p-3 text-sm text-danger">
                    <p className="font-medium">{validationError}</p>
                  </div>
                ) : null}

                {!isFinalized ? (
                  <button
                    type="button"
                    onClick={finalize}
                    className="w-full h-10 text-sm font-semibold text-white bg-brand hover:bg-brand-hover rounded-md transition-colors"
                  >
                    Finalize Invoice
                  </button>
                ) : (
                  <div className="bg-ok-soft border border-ok/20 rounded-md p-3 text-sm text-ok">
                    <p className="font-semibold">Invoice finalized.</p>
                  </div>
                )}
              </div>
            </div>

            {/* Live Blackboard Snapshot */}
            <details className="group" open>
              <summary className="flex items-center justify-between cursor-pointer text-xs font-medium text-muted hover:text-dim select-none">
                <span>Engine State (v{eav.schemaVersion ?? '1'})</span>
                <span>▼</span>
              </summary>
              <div className="mt-3 bg-surface border border-line rounded-lg overflow-hidden max-h-56 overflow-y-auto">
                <table className="w-full text-[11px] font-mono">
                  <thead className="bg-page border-b border-line">
                    <tr>
                      <th className="pl-3 pr-6 py-1.5 text-left text-muted font-medium">Key</th>
                      <th className="px-3 py-1.5 text-left text-muted font-medium">Value</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {Object.entries(eav.snapshot).map(([key, val]) => (
                      <tr key={key}>
                        <td className="pl-3 pr-6 py-1.5 text-muted whitespace-nowrap">{key}</td>
                        <td className="px-3 py-1.5 text-dim">{getNodeValue(val)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          </div>
        </aside>
      </div>
    </div>
  );
}

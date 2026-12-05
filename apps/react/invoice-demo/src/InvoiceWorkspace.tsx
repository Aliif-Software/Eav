import {
  CommandOrigin,
  CommandType,
  PrecisionMode,
  ResetMode,
  ResetScope,
} from '@aliifsoftware/eav-core';
import {
  EavField,
  EavForm,
  useEavHistory,
  type UseEavEngineOptions,
  type UseEavEngineResult,
} from '@aliifsoftware/eav-react';
import { useCallback, useEffect, useRef, useState } from 'react';

import { deriveValidationBannerError } from '../../../shared/invoice-validation';
import { EngineStatePanel } from './components/EngineStatePanel';
import { InvoiceHistoryTable } from './components/InvoiceHistoryTable';
import { InvoiceSummaryPanel } from './components/InvoiceSummaryPanel';
import { LineItemsTable } from './components/LineItemsTable';
import { type FinalizedInvoice, sampleItems, type InvoiceSummary } from './invoice.models';
import { invoiceSchema } from './invoice.schema';

const INVOICE_FORM_OPTIONS: UseEavEngineOptions = {
  engineOptions: { defaultPrecision: PrecisionMode.Decimal },
};

const EDITABLE_RESET_PATHS = [
  'customerName',
  'customerEmail',
  'invoiceDate',
  'discountRate',
  'taxRate',
] as const;

function readSummary(eav: UseEavEngineResult): InvoiceSummary {
  return {
    customerName: String(eav.getValue('customerName') ?? ''),
    invoiceDate: String(eav.getValue('invoiceDate') ?? ''),
    itemCount: Number(eav.getValue('itemCount') ?? 0),
    subtotal: Number(eav.getValue('subtotal') ?? 0),
    discountRate: Number(eav.getValue('discountRate') ?? 0),
    discountAmount: Number(eav.getValue('discountAmount') ?? 0),
    taxableAmount: Number(eav.getValue('taxableAmount') ?? 0),
    taxRate: Number(eav.getValue('taxRate') ?? 0),
    taxAmount: Number(eav.getValue('taxAmount') ?? 0),
    total: Number(eav.getValue('total') ?? 0),
  };
}

function clearEngineItems(eav: UseEavEngineResult): void {
  const descending = [...eav.engine.getCollectionRows('items')]
    .map((row) => row.index)
    .sort((a, b) => b - a);
  if (descending.length === 0) return;
  eav.batch((dispatch) => {
    for (const index of descending) {
      dispatch({
        type: CommandType.RemoveItem,
        path: 'items',
        index,
        origin: CommandOrigin.User,
      });
    }
  });
}

function InvoiceWorkspaceBody({
  eav,
  isFinalized,
  showValidationBanner,
  finalizedInvoices,
  snapshot,
  onResetInvoice,
}: {
  eav: UseEavEngineResult;
  isFinalized: boolean;
  showValidationBanner: boolean;
  finalizedInvoices: FinalizedInvoice[];
  snapshot: FinalizedInvoice | null;
  onResetInvoice: (eav: UseEavEngineResult, clearHistory: () => void) => void;
}) {
  const history = useEavHistory(eav.engine);
  const seededRef = useRef(false);

  const seedSampleItems = useCallback(() => {
    eav.batch((dispatch) => {
      for (const item of sampleItems) {
        dispatch({
          type: CommandType.AppendItem,
          path: 'items',
          payload: item,
          origin: CommandOrigin.System,
        });
      }
    });
    history.clear();
  }, [eav.batch, history.clear]);

  useEffect(() => {
    if (!seededRef.current && eav.compiled) {
      seededRef.current = true;
      seedSampleItems();
    }
  }, [eav.compiled, seedSampleItems]);

  const validationError = showValidationBanner
    ? deriveValidationBannerError({
        validations: eav.validations,
        state: eav.snapshot,
        isVisible: (path) => eav.visibility[path] !== false,
      })
    : null;

  const values = readSummary(eav);
  const summary = isFinalized && snapshot ? snapshot : values;
  const displayedEngineState: Record<string, unknown> =
    isFinalized && snapshot
      ? Object.fromEntries(
          Object.entries(snapshot).map(([key, value]) => [key, { kind: 'value', value }]),
        )
      : eav.snapshot;
  const discountVisible = eav.visibility['discountRate'] !== false;
  const showDiscount = isFinalized ? summary.discountAmount > 0 : discountVisible;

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
              disabled={!history.canUndo}
              onClick={() => history.undo()}
              className="h-8 px-3 text-xs font-medium border border-line rounded-md bg-surface text-foreground disabled:opacity-40"
            >
              Undo
            </button>
            <button
              type="button"
              disabled={!history.canRedo}
              onClick={() => history.redo()}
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

              <LineItemsTable engine={eav.engine} onClearAll={() => clearEngineItems(eav)} />
            </>
          ) : null}

          <InvoiceHistoryTable
            invoices={finalizedInvoices}
            isFinalized={isFinalized}
            onNewInvoice={() => onResetInvoice(eav, history.clear)}
          />
        </div>

        <aside className="xl:col-span-1">
          <div className="xl:sticky xl:top-20 space-y-8">
            <InvoiceSummaryPanel
              summary={summary}
              showDiscount={showDiscount}
              isFinalized={isFinalized}
              validationError={validationError}
            />
            <EngineStatePanel state={displayedEngineState} version={eav.schemaVersion} />
          </div>
        </aside>
      </div>
    </div>
  );
}

export function InvoiceWorkspace() {
  const nextIdRef = useRef(1);
  const [isFinalized, setIsFinalized] = useState(false);
  const [showValidationBanner, setShowValidationBanner] = useState(false);
  const [finalizedInvoices, setFinalizedInvoices] = useState<FinalizedInvoice[]>([]);
  const [snapshot, setSnapshot] = useState<FinalizedInvoice | null>(null);

  const handleValidSubmit = useCallback((api: UseEavEngineResult) => {
    setShowValidationBanner(false);
    const record: FinalizedInvoice = {
      id: nextIdRef.current++,
      ...readSummary(api),
      finalizedAt: new Date().toLocaleTimeString(),
    };
    setFinalizedInvoices((prev) => [record, ...prev]);
    setSnapshot(record);
    setIsFinalized(true);
    clearEngineItems(api);
  }, []);

  const handleInvalidSubmit = useCallback(() => {
    setShowValidationBanner(true);
  }, []);

  const resetInvoice = useCallback((api: UseEavEngineResult, clearHistory: () => void) => {
    setIsFinalized(false);
    setSnapshot(null);
    setShowValidationBanner(false);
    api.batch((dispatch) => {
      for (const path of EDITABLE_RESET_PATHS) {
        dispatch({
          type: CommandType.Reset,
          path,
          payload: { scope: ResetScope.Path, mode: ResetMode.ToSchemaDefault },
          origin: CommandOrigin.System,
        });
      }
      for (const item of sampleItems) {
        dispatch({
          type: CommandType.AppendItem,
          path: 'items',
          payload: item,
          origin: CommandOrigin.System,
        });
      }
    });
    clearHistory();
  }, []);

  return (
    <EavForm
      schema={invoiceSchema}
      options={INVOICE_FORM_OPTIONS}
      onValidSubmit={handleValidSubmit}
      onInvalidSubmit={handleInvalidSubmit}
    >
      {(eav) => (
        <InvoiceWorkspaceBody
          eav={eav}
          isFinalized={isFinalized}
          showValidationBanner={showValidationBanner}
          finalizedInvoices={finalizedInvoices}
          snapshot={snapshot}
          onResetInvoice={resetInvoice}
        />
      )}
    </EavForm>
  );
}

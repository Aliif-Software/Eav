import { EngineLimit, ErrorCode } from '@aliifsoftware/eav-core';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { InvoiceWorkspace } from '../src/InvoiceWorkspace';

afterEach(cleanup);

describe('InvoiceWorkspace integration', () => {
  it('seeds sample line items, adds and clears items, and updates decimal totals', () => {
    render(<InvoiceWorkspace />);

    expect(screen.getByText('Line Items (10)')).toBeTruthy();
    expect(screen.getByText('$39,020.40')).toBeTruthy();
    expect(screen.getByText(/Discount \(0%\)/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: '+ Add' }));
    expect(screen.getByText('Line Items (11)')).toBeTruthy();
    expect(screen.getByText('$39,128.40')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Clear all' }));
    expect(screen.getByText('Line Items (0)')).toBeTruthy();
    expect(screen.queryByText(/Discount \(/)).toBeNull();
  });

  it('blocks invalid finalize submission and clears the banner once fixed', async () => {
    render(<InvoiceWorkspace />);

    const customerNameInput = screen.getByLabelText(/Customer Name/i);
    fireEvent.change(customerNameInput, { target: { value: '   ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Finalize Invoice' }));

    await waitFor(() => {
      expect(screen.getAllByText('Customer name must be non-empty text').length).toBeGreaterThan(1);
    });
    expect(screen.queryByText('Invoice finalized.')).toBeNull();

    fireEvent.change(customerNameInput, { target: { value: 'Ada Lovelace' } });
    await waitFor(() => {
      expect(screen.queryByText('Customer name must be non-empty text')).toBeNull();
    });
  });

  it('finalizes a valid invoice, records history, and resets in one batch', async () => {
    render(<InvoiceWorkspace />);

    fireEvent.click(screen.getByRole('button', { name: 'Finalize Invoice' }));

    await waitFor(() => {
      expect(screen.getByText('Invoice finalized.')).toBeTruthy();
    });
    expect(screen.getByText('Finalized Invoices')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: '+ New Invoice' }));
    await waitFor(() => {
      expect(screen.getByText('Line Items (10)')).toBeTruthy();
    });
    expect(screen.getByRole('button', { name: 'Finalize Invoice' })).toBeTruthy();
  });

  it('transitions Undo and Redo button states across edits', () => {
    render(<InvoiceWorkspace />);

    const undoButton = screen.getByRole('button', { name: 'Undo' }) as HTMLButtonElement;
    const redoButton = screen.getByRole('button', { name: 'Redo' }) as HTMLButtonElement;
    expect(undoButton.disabled).toBe(true);
    expect(redoButton.disabled).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: '+ Add' }));
    expect(screen.getByText('Line Items (11)')).toBeTruthy();
    expect(undoButton.disabled).toBe(false);
    expect(redoButton.disabled).toBe(true);

    fireEvent.click(undoButton);
    expect(screen.getByText('Line Items (10)')).toBeTruthy();
    expect(undoButton.disabled).toBe(true);
    expect(redoButton.disabled).toBe(false);

    fireEvent.click(redoButton);
    expect(screen.getByText('Line Items (11)')).toBeTruthy();
    expect(undoButton.disabled).toBe(false);
    expect(redoButton.disabled).toBe(true);
  });

  it('blocks finalize submission when a decimal overflow calculation error occurs', async () => {
    const { container } = render(<InvoiceWorkspace />);

    const firstRowNumberInputs = container.querySelectorAll(
      'tbody tr:first-child input[type="number"]',
    );
    const unitPriceInput = firstRowNumberInputs[1];
    expect(unitPriceInput).toBeDefined();
    if (!unitPriceInput) return;

    fireEvent.change(unitPriceInput, {
      target: { value: String(EngineLimit.MaxDecimalMagnitude) },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Finalize Invoice' }));

    await waitFor(() => {
      expect(screen.getByText(new RegExp(ErrorCode.EvalNumericOverflow))).toBeTruthy();
    });
    expect(screen.queryByText('Invoice finalized.')).toBeNull();
  });
});

import { HiddenValueBehavior, PrecisionMode, type AuthoringSchema } from '@aliifsoftware/eav-core';

export const DEFAULT_INVOICE_DATE = '2026-01-01';

/**
 * Portable invoice authoring schema shared across the Angular demo, React demo, and Cloudflare
 * Workers Hono edge API so client and server execute identical AST and DAG rules.
 */
export function createInvoiceSchema(invoiceDate: string = DEFAULT_INVOICE_DATE): AuthoringSchema {
  return {
    version: '2.0',
    fields: {
      customerName: {
        type: 'text',
        value: 'Acme Corporation',
        validations: [{ rule: 'required', message: 'Customer name is required' }],
        ui: {
          label: 'Customer Name',
          placeholder: 'Enter customer name',
        },
      },
      customerEmail: {
        type: 'email',
        value: 'billing@acme.com',
        validations: [
          { rule: 'required', message: 'Email is required' },
          { rule: 'email', message: 'Invalid email address' },
        ],
        ui: {
          label: 'Email',
          placeholder: 'customer@example.com',
        },
      },
      invoiceDate: {
        type: 'date',
        value: invoiceDate,
        validations: [
          {
            rule: 'MATCH(value, "^\\\\d{4}-\\\\d{2}-\\\\d{2}$")',
            message: 'Invoice date must use YYYY-MM-DD format',
          },
        ],
        ui: {
          label: 'Invoice Date',
        },
      },
      items: {
        type: 'collection',
        collection: {
          itemSchema: {
            version: '2.0',
            fields: {
              description: {
                type: 'text',
                value: '',
                validations: [{ rule: 'required', message: 'Description is required' }],
                ui: { label: 'Description', placeholder: 'Item description' },
              },
              quantity: {
                type: 'number',
                value: 1,
                validations: [{ rule: 'value > 0', message: 'Quantity must be greater than 0' }],
                ui: { label: 'Quantity' },
              },
              unitPrice: {
                type: 'number',
                value: 0,
                precision: PrecisionMode.Decimal,
                validations: [{ rule: 'value >= 0', message: 'Price cannot be negative' }],
                ui: { label: 'Unit Price' },
              },
              lineTotal: {
                type: 'computed',
                rule: 'quantity * unitPrice',
                precision: PrecisionMode.Decimal,
                ui: { label: 'Line Total' },
              },
            },
          },
        },
        ui: {
          label: 'Line Items',
        },
      },
      itemCount: {
        type: 'computed',
        rule: 'COUNT(items[*].description)',
        validations: [{ rule: 'value >= 1', message: 'At least one line item is required' }],
        ui: { label: 'Number of Items' },
      },
      subtotal: {
        type: 'computed',
        rule: 'SUM(items[*].lineTotal)',
        precision: PrecisionMode.Decimal,
        ui: { label: 'Subtotal' },
      },
      discountRate: {
        type: 'number',
        value: 0,
        precision: PrecisionMode.Decimal,
        visibility: { onHide: HiddenValueBehavior.Preserve, rule: 'subtotal > 1000' },
        validations: [
          { rule: 'value >= 0', message: 'Discount rate cannot be negative' },
          { rule: 'value <= 0.5', message: 'Maximum discount is 50%' },
        ],
        ui: {
          label: 'Discount Rate',
          hint: 'Only available for orders over $1000',
        },
      },
      discountAmount: {
        type: 'computed',
        rule: 'IF(subtotal > 1000, subtotal * discountRate, 0)',
        precision: PrecisionMode.Decimal,
        ui: { label: 'Discount Amount' },
      },
      taxableAmount: {
        type: 'computed',
        rule: 'subtotal - discountAmount',
        precision: PrecisionMode.Decimal,
        ui: { label: 'Taxable Amount' },
      },
      taxRate: {
        type: 'number',
        value: 0.08,
        precision: PrecisionMode.Decimal,
        validations: [
          { rule: 'value >= 0', message: 'Tax rate cannot be negative' },
          { rule: 'value <= 1', message: 'Tax rate cannot exceed 100%' },
        ],
        ui: { label: 'Tax Rate' },
      },
      taxAmount: {
        type: 'computed',
        rule: 'taxableAmount * taxRate',
        precision: PrecisionMode.Decimal,
        ui: { label: 'Tax Amount' },
      },
      total: {
        type: 'computed',
        rule: 'taxableAmount + taxAmount',
        precision: PrecisionMode.Decimal,
        ui: { label: 'Total' },
      },
    },
  };
}

export const invoiceSchema: AuthoringSchema = createInvoiceSchema();

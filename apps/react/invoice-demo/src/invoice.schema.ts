import type { AuthoringSchema } from '@aliifsoftware/eav-core';
import { HiddenValueBehavior } from '@aliifsoftware/eav-core';

/**
 * Portable authoring schema shared across Angular and React invoice demos:
 *
 * - Dynamic collections (line items)
 * - Computed fields (line totals, subtotals, tax, total)
 * - Conditional visibility (discount field only shows when subtotal > 1000)
 * - Built-in functions (SUM, COUNT, IF)
 * - Engine-backed validation rules
 */
export const invoiceSchema: AuthoringSchema = {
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
      value: new Date().toISOString().split('T')[0] ?? '',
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
              validations: [{ rule: 'value >= 0', message: 'Price cannot be negative' }],
              ui: { label: 'Unit Price' },
            },
            lineTotal: {
              type: 'computed',
              rule: 'quantity * unitPrice',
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
      ui: { label: 'Number of Items' },
    },
    subtotal: {
      type: 'computed',
      rule: 'SUM(items[*].lineTotal)',
      ui: { label: 'Subtotal' },
    },
    discountRate: {
      type: 'number',
      value: 0,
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
      ui: { label: 'Discount Amount' },
    },
    taxableAmount: {
      type: 'computed',
      rule: 'subtotal - discountAmount',
      ui: { label: 'Taxable Amount' },
    },
    taxRate: {
      type: 'number',
      value: 0.08,
      ui: { label: 'Tax Rate' },
    },
    taxAmount: {
      type: 'computed',
      rule: 'taxableAmount * taxRate',
      ui: { label: 'Tax Amount' },
    },
    total: {
      type: 'computed',
      rule: 'taxableAmount + taxAmount',
      ui: { label: 'Total' },
    },
  },
};

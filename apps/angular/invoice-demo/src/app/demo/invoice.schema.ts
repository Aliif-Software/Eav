import type { NgEavSchema } from '@aliifsoftware/eav-angular';

import { DEFAULT_INVOICE_DATE, createInvoiceSchema } from '../../../../../shared/invoice-schema';

export const invoiceSchema: NgEavSchema = createInvoiceSchema(
  new Date().toISOString().split('T')[0] ?? DEFAULT_INVOICE_DATE,
);

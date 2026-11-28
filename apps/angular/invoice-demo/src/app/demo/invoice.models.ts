export interface FinalizedInvoice {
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
  finalizedAt: Date;
}

export type InvoiceSummary = Omit<FinalizedInvoice, 'id' | 'finalizedAt'>;

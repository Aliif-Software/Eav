import { DecimalPipe, PercentPipe } from '@angular/common';
import { Component } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';

import { EavCollectionComponent } from '../components/eav-collection.component';
import { EavFieldComponent } from '../components/eav-field.component';
import { EavFormComponent } from '../components/eav-form.component';
import { EavVisibilityDirective } from '../directives/eav-visibility.directive';
import { invoiceSchema } from './invoice.schema';

/**
 * Demo component showcasing the complete invoice form with all EAV features. This demonstrates how
 * to compose EAV components for a real-world use case.
 */
@Component({
  selector: 'eav-invoice-demo',
  standalone: true,
  imports: [
    ReactiveFormsModule,
    DecimalPipe,
    PercentPipe,
    EavFormComponent,
    EavFieldComponent,
    EavCollectionComponent,
    EavVisibilityDirective,
  ],
  template: `
    <div class="max-w-4xl mx-auto p-6">
      <h1 class="text-3xl font-bold mb-6">Invoice Form Demo</h1>
      <p class="text-base-content/70 mb-6">
        This demo showcases all EAV capabilities: dynamic collections, computed fields, conditional
        visibility, and real-time validation.
      </p>

      <eav-form [schema]="schema" class="space-y-6">
        <!-- Customer Information -->
        <div class="card bg-base-100 shadow-xl">
          <div class="card-body">
            <h2 class="card-title text-xl mb-4">Customer Information</h2>
            <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
              <eav-field
                fieldName="customerName"
                [field]="schema.fields['customerName']"
                [form]="form"
              />
              <eav-field
                fieldName="customerEmail"
                [field]="schema.fields['customerEmail']"
                [form]="form"
              />
            </div>
          </div>
        </div>

        <!-- Line Items (Dynamic Collection) -->
        <div class="card bg-base-100 shadow-xl">
          <div class="card-body">
            <h2 class="card-title text-xl mb-4">Line Items</h2>
            <eav-collection [field]="schema.fields['items']" collectionPath="items" [form]="form" />
          </div>
        </div>

        <!-- Summary -->
        <div class="card bg-base-100 shadow-xl">
          <div class="card-body">
            <h2 class="card-title text-xl mb-4">Summary</h2>

            <div class="space-y-3">
              <div class="flex justify-between items-center py-2 border-b border-base-300">
                <span class="text-base-content/70">Subtotal:</span>
                <span class="font-mono text-lg">{{ subtotal | number: '1.2-2' }}</span>
              </div>

              <!-- Conditional discount section -->
              <div [eavVisibility]="'discountRate'" class="space-y-3 py-2 border-b border-base-300">
                <div class="flex justify-between items-center">
                  <span class="text-base-content/70">Discount Rate:</span>
                  <span class="font-mono">{{ discountRate | percent: '1.0-0' }}</span>
                </div>
                <div class="flex justify-between items-center text-success">
                  <span>Discount Amount:</span>
                  <span class="font-mono">-{{ discountAmount | number: '1.2-2' }}</span>
                </div>
              </div>

              <div class="flex justify-between items-center py-2 border-b border-base-300">
                <span class="text-base-content/70">Taxable Amount:</span>
                <span class="font-mono">{{ taxableAmount | number: '1.2-2' }}</span>
              </div>

              <div class="flex justify-between items-center py-2 border-b border-base-300">
                <span class="text-base-content/70">Tax (8%):</span>
                <span class="font-mono">{{ taxAmount | number: '1.2-2' }}</span>
              </div>

              <div class="flex justify-between items-center py-3">
                <span class="text-xl font-bold">Total:</span>
                <span class="text-2xl font-bold text-primary">{{ total | number: '1.2-2' }}</span>
              </div>
            </div>
          </div>
        </div>
      </eav-form>
    </div>
  `,
})
export class InvoiceDemoComponent {
  schema = invoiceSchema;

  // Demo values - in real usage these would come from the engine state
  subtotal = 1250.0;
  discountRate = 0.1;
  discountAmount = 125.0;
  taxableAmount = 1125.0;
  taxAmount = 90.0;
  total = 1215.0;

  // Placeholder form for type compatibility
  form = {} as any;
}

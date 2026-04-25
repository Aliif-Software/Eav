import { Component, Input, OnInit, OnDestroy } from '@angular/core';
import { ReactiveFormsModule, FormGroup } from '@angular/forms';
import { Subject } from 'rxjs';
import { takeUntil } from 'rxjs/operators';

import { NgEavField } from '../schema-transform';
import { EavEngineService } from '../services/eav-engine.service';
import { EavFormService } from '../services/eav-form.service';

/**
 * Component for rendering and managing dynamic collections (arrays) of items. Supports add/remove
 * operations synced with the EAV engine.
 */
@Component({
  selector: 'eav-collection',
  standalone: true,
  imports: [ReactiveFormsModule],
  template: `
    @if (field && collectionPath) {
      <div class="eav-collection">
        <!-- Collection Header -->
        <div class="flex justify-between items-center mb-2">
          @if (field.ui?.label) {
            <label class="label">
              <span class="label-text font-semibold">{{ field.ui.label }}</span>
            </label>
          }
          <button
            type="button"
            class="btn btn-sm btn-primary"
            (click)="addItem()"
            [disabled]="!canAdd"
          >
            + Add {{ itemLabel }}
          </button>
        </div>

        <!-- Items List -->
        <div class="space-y-3">
          @for (item of items; track $index) {
            <div class="card bg-base-200 p-4 relative">
              <!-- Remove button -->
              <button
                type="button"
                class="btn btn-xs btn-ghost btn-circle absolute top-2 right-2"
                (click)="removeItem($index)"
                title="Remove item"
              >
                ✕
              </button>

              <!-- Item Index Badge -->
              <div class="badge badge-sm mb-2">{{ itemLabel }} #{{ $index + 1 }}</div>

              <!-- Item Fields -->
              <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
                @for (itemFieldKey of itemFieldKeys; track itemFieldKey) {
                  <div class="form-control">
                    @if (getItemField(itemFieldKey)?.ui?.label) {
                      <label class="label">
                        <span class="label-text text-sm">{{
                          getItemField(itemFieldKey)!.ui!.label
                        }}</span>
                      </label>
                    }
                    <input
                      [type]="getInputType(getItemField(itemFieldKey))"
                      class="input input-sm input-bordered w-full"
                      [value]="getItemValue($index, itemFieldKey)"
                      (input)="updateItemValue($index, itemFieldKey, $event)"
                    />
                  </div>
                }
              </div>
            </div>
          }
        </div>

        <!-- Empty State -->
        @if (items.length === 0) {
          <div class="text-center py-4 text-base-content/60">
            No {{ itemLabel }}s yet. Click "Add {{ itemLabel }}" to create one.
          </div>
        }
      </div>
    }
  `,
  styles: [
    `
      .eav-collection {
        border: 1px dashed hsl(var(--bc) / 0.2);
        border-radius: 0.5rem;
        padding: 1rem;
      }
    `,
  ],
})
export class EavCollectionComponent implements OnInit, OnDestroy {
  @Input() field!: NgEavField;
  @Input() collectionPath!: string;
  @Input() form?: FormGroup;

  items: Array<Record<string, unknown>> = [];
  canAdd = true;
  itemLabel = 'Item';
  itemFieldKeys: string[] = [];

  private destroy$ = new Subject<void>();

  constructor(
    private engineService: EavEngineService,
    private formService: EavFormService,
  ) {}

  ngOnInit(): void {
    if (!this.collectionPath) {
      throw new Error('EavCollectionComponent requires a collectionPath input');
    }

    this.itemLabel = this.field.ui?.label || 'Item';

    // Extract item schema fields
    if (this.field.collection?.itemSchema) {
      const itemSchema = this.field.collection.itemSchema;
      if (typeof itemSchema === 'object' && 'fields' in itemSchema) {
        this.itemFieldKeys = Object.keys(itemSchema.fields || {});
      }
    }

    // Subscribe to engine state to update items
    this.engineService.state$.pipe(takeUntil(this.destroy$)).subscribe(() => {
      this.refreshItems();
    });

    this.refreshItems();
  }

  refreshItems(): void {
    // Count items by looking at engine state for paths matching collectionPath[N].*
    const state = this.engineService.getState();
    const prefix = `${this.collectionPath}[`;
    const indices = new Set<number>();

    for (const path of Object.keys(state)) {
      if (path.startsWith(prefix)) {
        // After prefix "Items[", remainder is like "0].Price"
        const remainder = path.slice(prefix.length);
        const match = remainder.match(/^(\d+)/);
        if (match && match[1]) {
          indices.add(parseInt(match[1], 10));
        }
      }
    }

    // Build items array, filtering out gaps
    const sortedIndices = Array.from(indices).sort((a, b) => a - b);
    this.items = sortedIndices.map(() => ({}));
  }

  addItem(): void {
    // Create default values from item schema
    const defaults: Record<string, unknown> = {};
    if (this.field.collection?.itemSchema) {
      const itemSchema = this.field.collection.itemSchema;
      if (typeof itemSchema === 'object' && 'fields' in itemSchema) {
        const fields = itemSchema.fields as Record<string, NgEavField>;
        for (const [key, fieldDef] of Object.entries(fields)) {
          defaults[key] = fieldDef.value ?? '';
        }
      }
    }

    this.engineService.appendItem(this.collectionPath, defaults as Record<string, any>);
  }

  removeItem(index: number): void {
    this.engineService.removeItem(this.collectionPath, index);
  }

  getItemField(key: string): NgEavField | undefined {
    if (!this.field.collection?.itemSchema) return undefined;
    const itemSchema = this.field.collection.itemSchema;
    if (typeof itemSchema === 'object' && 'fields' in itemSchema) {
      return (itemSchema.fields as Record<string, NgEavField>)[key];
    }
    return undefined;
  }

  getItemValue(itemIndex: number, fieldKey: string): unknown {
    const path = `${this.collectionPath}[${itemIndex}].${fieldKey}`;
    return this.engineService.getValue(path);
  }

  updateItemValue(itemIndex: number, fieldKey: string, event: Event): void {
    const input = event.target as HTMLInputElement;
    const path = `${this.collectionPath}[${itemIndex}].${fieldKey}`;
    const field = this.getItemField(fieldKey);
    let value: unknown = input.value;

    if (field?.type === 'number') {
      value = input.value === '' ? 0 : Number(input.value);
    }

    this.engineService.setValue(path, value);
  }

  getInputType(field: NgEavField | undefined): string {
    if (!field) return 'text';
    switch (field.type) {
      case 'number':
        return 'number';
      case 'email':
        return 'email';
      default:
        return 'text';
    }
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }
}

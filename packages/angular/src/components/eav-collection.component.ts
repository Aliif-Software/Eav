import { Component, Input, OnInit, ChangeDetectionStrategy, computed, inject } from '@angular/core';
import { ReactiveFormsModule, FormGroup } from '@angular/forms';
import { toSignal } from '@angular/core/rxjs-interop';

import { NgEavField } from '../schema-transform';
import { EavEngineService } from '../services/eav-engine.service';
import { EavFormService } from '../services/eav-form.service';
import { EavFieldComponent } from './eav-field.component';
import { ARRAY_INDEX_REGEX } from '../constants';

interface CollectionItem {
  engineIndex: number;
}

/**
 * Component for rendering and managing dynamic collections (arrays) of items. Supports add/remove
 * operations synced with the EAV engine.
 */
@Component({
  selector: 'eav-collection',
  standalone: true,
  imports: [ReactiveFormsModule, EavFieldComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (field && collectionPath) {
      <div
        class="eav-collection overflow-hidden border border-base-300 rounded-lg bg-base-100 shadow-sm"
      >
        <!-- Collection Header -->
        <div class="flex justify-between items-center p-3 bg-base-200/50 border-b border-base-300">
          <div class="flex items-center gap-2">
            <div class="p-1.5 bg-primary/10 text-primary rounded">
              <svg
                xmlns="http://www.w3.org/2000/svg"
                width="16"
                height="16"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                class="h-4 w-4"
              >
                <path
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  stroke-width="2"
                  d="M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10"
                />
              </svg>
            </div>
            @if (field.ui?.label) {
              <span class="text-xs font-black uppercase tracking-widest opacity-60">{{
                field.ui.label
              }}</span>
            }
          </div>
          <button
            type="button"
            class="btn btn-xs btn-primary gap-1 px-3"
            (click)="addItem()"
            [disabled]="!canAdd"
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              width="12"
              height="12"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              class="h-3 w-3"
            >
              <path
                stroke-linecap="round"
                stroke-linejoin="round"
                stroke-width="2"
                d="M12 4v16m8-8H4"
              />
            </svg>
            Add Item
          </button>
        </div>

        <!-- Items Table -->
        <div class="overflow-x-auto">
          <table class="table table-sm table-zebra w-full">
            <thead>
              <tr class="bg-base-200/30">
                <th class="w-12 text-center text-[10px] opacity-40">#</th>
                @for (itemFieldKey of itemFieldKeys; track itemFieldKey) {
                  <th class="text-[10px] uppercase tracking-wider opacity-50">
                    {{ getItemField(itemFieldKey)?.ui?.label || itemFieldKey }}
                  </th>
                }
                <th class="w-12 text-center text-[10px] opacity-40"></th>
              </tr>
            </thead>
            <tbody>
              @for (item of items(); track item.engineIndex) {
                <tr class="hover group transition-colors">
                  <td class="text-center font-mono text-[10px] opacity-30">{{ $index + 1 }}</td>
                  @for (itemFieldKey of itemFieldKeys; track itemFieldKey) {
                    <td class="py-1">
                      <eav-field
                        [fieldName]="getItemFieldPath(item.engineIndex, itemFieldKey)"
                        [field]="getItemField(itemFieldKey)!"
                        [hideLabel]="true"
                      />
                    </td>
                  }
                  <td class="text-center p-0">
                    <button
                      type="button"
                      class="btn btn-xs btn-ghost btn-circle text-error/40 hover:text-error hover:bg-error/10 opacity-0 group-hover:opacity-100 transition-all"
                      (click)="removeItem(item.engineIndex)"
                      title="Remove item"
                    >
                      <svg
                        xmlns="http://www.w3.org/2000/svg"
                        width="14"
                        height="14"
                        fill="none"
                        viewBox="0 0 24 24"
                        stroke="currentColor"
                        class="h-3.5 w-3.5"
                      >
                        <path
                          stroke-linecap="round"
                          stroke-linejoin="round"
                          stroke-width="2"
                          d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"
                        />
                      </svg>
                    </button>
                  </td>
                </tr>
              }
              @if (items().length === 0) {
                <tr>
                  <td [attr.colspan]="itemFieldKeys.length + 2" class="text-center py-10">
                    <div class="flex flex-col items-center gap-1 opacity-20">
                      <svg
                        xmlns="http://www.w3.org/2000/svg"
                        width="32"
                        height="32"
                        fill="none"
                        viewBox="0 0 24 24"
                        stroke="currentColor"
                        class="h-8 w-8"
                      >
                        <path
                          stroke-linecap="round"
                          stroke-linejoin="round"
                          stroke-width="2"
                          d="M20 13V6a2 2 0 00-2-2H6a2 2 0 00-2 2v7m16 0v5a2 2 0 01-2 2H6a2 2 0 01-2-2v-5m16 0h-2.586a1 1 0 00-.707.293l-2.414 2.414a1 1 0 01-.707.293h-3.172a1 1 0 01-.707-.293l-2.414-2.414A1 1 0 006.586 13H4"
                        />
                      </svg>
                      <span class="text-xs font-bold uppercase tracking-tighter">No Items</span>
                      <button
                        class="btn btn-link btn-xs no-underline font-normal p-0 h-auto"
                        (click)="addItem()"
                      >
                        Click to add row
                      </button>
                    </div>
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      </div>
    }
  `,
  styles: [
    `
      :host ::ng-deep .form-control .label {
        display: none;
      }
      :host ::ng-deep .input {
        border-radius: 0.25rem;
        height: 1.75rem;
        font-size: 0.75rem;
      }
    `,
  ],
})
export class EavCollectionComponent implements OnInit {
  @Input() field!: NgEavField;
  @Input() collectionPath!: string;
  @Input() form?: FormGroup;

  canAdd = true;
  itemLabel = 'Item';
  itemFieldKeys: string[] = [];

  private engineService = inject(EavEngineService);
  private formService = inject(EavFormService);

  engineState = toSignal(this.engineService.state$, { initialValue: {} });

  items = computed(() => {
    const state = this.engineState();
    const prefix = this.collectionPath;
    const indices = new Set<number>();

    if (prefix) {
      Object.keys(state).forEach((path) => {
        if (path.startsWith(prefix)) {
          const remainder = path.slice(prefix.length);
          const match = remainder.match(ARRAY_INDEX_REGEX);
          if (match && match[1]) indices.add(parseInt(match[1], 10));
        }
      });
    }

    return Array.from(indices)
      .sort((a, b) => a - b)
      .map((idx) => ({ engineIndex: idx }));
  });



  ngOnInit(): void {
    if (!this.collectionPath)
      throw new Error('EavCollectionComponent requires a collectionPath input');

    this.itemLabel = this.field.ui?.label || 'Item';

    if (this.field.collection?.itemSchema && typeof this.field.collection.itemSchema === 'object') {
      this.itemFieldKeys = Object.keys(this.field.collection.itemSchema.fields || {});
    }
  }

  addItem(): void {
    const defaults: Record<string, any> = {};
    if (this.field.collection?.itemSchema && typeof this.field.collection.itemSchema === 'object') {
      const fields = this.field.collection.itemSchema.fields;
      Object.entries(fields).forEach(([key, f]) => (defaults[key] = f.value ?? ''));
    }

    this.engineService.appendItem(this.collectionPath, defaults);

    const uiSchema = this.formService.getUiSchema();
    if (uiSchema) this.formService.createForm(uiSchema);
  }

  removeItem(index: number): void {
    this.engineService.removeItem(this.collectionPath, index);
    const uiSchema = this.formService.getUiSchema();
    if (uiSchema) this.formService.createForm(uiSchema);
  }

  getItemField(key: string): NgEavField | undefined {
    if (this.field.collection?.itemSchema && typeof this.field.collection.itemSchema === 'object') {
      return this.field.collection.itemSchema.fields[key];
    }
    return undefined;
  }

  getItemFieldPath(index: number, key: string): string {
    return `${this.collectionPath}[${index}].${key}`;
  }
}

import { Component, ChangeDetectionStrategy, computed, inject, input } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ReactiveFormsModule, FormGroup } from '@angular/forms';

import { ARRAY_INDEX_REGEX } from '../constants';
import { NgEavField, NgEavSchema } from '../schema-transform';
import { EavEngineService } from '../services/eav-engine.service';
import { EavFormService } from '../services/eav-form.service';
import { EavFieldComponent } from './eav-field.component';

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
    @if (field() && collectionPath()) {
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
            @if (field().ui?.label) {
              <span class="text-xs font-black uppercase tracking-widest opacity-60">{{
                field().ui!.label
              }}</span>
            }
          </div>
          <button
            type="button"
            data-cy="add-item-btn"
            class="btn btn-xs btn-primary gap-1 px-3"
            (click)="addItem()"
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
                @for (key of itemFieldKeys(); track key) {
                  <th class="text-[10px] uppercase tracking-wider opacity-50">
                    {{ getItemField(key)?.ui?.label || key }}
                  </th>
                }
                <th class="w-12 text-center text-[10px] opacity-40"></th>
              </tr>
            </thead>
            <tbody>
              @for (item of items(); track item.engineIndex) {
                <tr class="hover group transition-colors">
                  <td class="text-center font-mono text-[10px] opacity-30">{{ $index + 1 }}</td>
                  @for (key of itemFieldKeys(); track key) {
                    <!-- Use arbitrary Tailwind variants to size inputs without ::ng-deep (issue 7) -->
                    <td class="py-1 [&_.input]:h-7 [&_.input]:text-xs [&_.input]:rounded">
                      <eav-field
                        [fieldName]="getItemFieldPath(item.engineIndex, key)"
                        [field]="getItemField(key)!"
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
                  <td [attr.colspan]="itemFieldKeys().length + 2" class="text-center py-10">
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
})
export class EavCollectionComponent {
  // Signal-based inputs — no ngOnInit needed (issues 5 & 6)
  readonly field = input.required<NgEavField>();
  readonly collectionPath = input.required<string>();
  readonly form = input<FormGroup | undefined>(undefined);

  private readonly engineService = inject(EavEngineService);
  private readonly formService = inject(EavFormService);

  private readonly engineState = toSignal(this.engineService.state$, { initialValue: {} });

  /** Derive item indices reactively from the engine state snapshot. */
  readonly items = computed<CollectionItem[]>(() => {
    const state = this.engineState();
    const prefix = this.collectionPath();
    const indices = new Set<number>();

    Object.keys(state).forEach((path) => {
      if (path.startsWith(`${prefix}[`)) {
        const match = path.match(ARRAY_INDEX_REGEX);
        if (match?.[1]) indices.add(parseInt(match[1], 10));
      }
    });

    return Array.from(indices)
      .sort((a, b) => a - b)
      .map((idx) => ({ engineIndex: idx }));
  });

  /** Derive item field keys directly from the field schema signal. */
  readonly itemFieldKeys = computed<string[]>(() => {
    const schema = this.field().collection?.itemSchema;
    if (schema && typeof schema === 'object') {
      return Object.keys((schema as NgEavSchema).fields ?? {});
    }
    return [];
  });

  /** Add an item — the form service's state$ subscription handles the new controls. (issue 9) */
  addItem(): void {
    const schema = this.field().collection?.itemSchema;
    const defaults: Record<string, unknown> = {};
    if (schema && typeof schema === 'object') {
      Object.entries((schema as NgEavSchema).fields).forEach(([key, f]) => {
        defaults[key] = f.value ?? '';
      });
    }
    this.engineService.appendItem(this.collectionPath(), defaults);
  }

  /** Remove an item — the form service's state$ subscription removes stale controls. (issue 9) */
  removeItem(index: number): void {
    this.engineService.removeItem(this.collectionPath(), index);
  }

  getItemField(key: string): NgEavField | undefined {
    const schema = this.field().collection?.itemSchema;
    if (schema && typeof schema === 'object') {
      return (schema as NgEavSchema).fields[key];
    }
    return undefined;
  }

  getItemFieldPath(index: number, key: string): string {
    return `${this.collectionPath()}[${index}].${key}`;
  }
}

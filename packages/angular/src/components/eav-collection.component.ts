import { Component, ChangeDetectionStrategy, computed, inject, input, signal } from '@angular/core';
import type { EngineValue } from '@eav/core';

import { ARRAY_INDEX_REGEX, EavFieldType } from '../constants';
import { NgEavField, NgEavSchema } from '../schema-transform';
import { EavEngineService } from '../services/eav-engine.service';
import { EavFormService, EavSignalForm } from '../services/eav-form.service';
import { EavFieldComponent } from './eav-field.component';

interface CollectionItem {
  engineIndex: number;
}

@Component({
  selector: 'eav-collection',
  standalone: true,
  imports: [EavFieldComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (field() && collectionPath()) {
      <div>
        <div class="flex items-center justify-between mb-4">
          <ng-content select="[slot='title']"></ng-content>
          <div class="flex items-center gap-2">
            <button
              type="button"
              data-cy="add-item-btn"
              (click)="addItem()"
              class="h-8 px-3 text-xs font-semibold text-white bg-brand hover:bg-brand-hover rounded-md transition-colors"
            >
              + Add
            </button>
            @if (items().length > 0) {
              <button
                type="button"
                (click)="clearAll()"
                class="h-8 px-3 text-xs font-medium text-muted hover:text-danger transition-colors"
              >
                Clear all
              </button>
            }
          </div>
        </div>

        @if (items().length > 0) {
          <div class="overflow-x-auto border border-line rounded-lg max-h-[480px] overflow-y-auto">
            <table class="w-full text-sm">
              <thead class="sticky top-0 z-10">
                <tr class="border-b border-line bg-page">
                  <th class="w-10 px-3 py-2.5 text-left text-xs font-semibold text-muted"></th>
                  @for (key of itemFieldKeys(); track key) {
                    <th class="px-3 py-2.5 text-left text-xs font-semibold text-muted">
                      {{ getItemField(key)?.ui?.label || key }}
                    </th>
                  }
                  <th class="w-10 px-3 py-2.5"></th>
                </tr>
              </thead>
              <tbody>
                @for (item of paginatedItems(); track item.engineIndex) {
                  <tr
                    class="border-b border-page last:border-0 hover:bg-surface-hover transition-colors"
                  >
                    <td class="px-3 py-2.5 text-xs text-muted font-mono">
                      {{ currentPage() * pageSize + $index + 1 }}
                    </td>
                    @for (key of itemFieldKeys(); track key) {
                      <td class="px-3 py-2 align-middle min-w-[140px]">
                        <eav-field
                          [fieldName]="getItemFieldPath(item.engineIndex, key)"
                          [field]="getItemField(key)!"
                          [hideLabel]="true"
                        />
                      </td>
                    }
                    <td class="px-3 py-2.5 text-center align-middle">
                      <button
                        type="button"
                        (click)="removeItem(item.engineIndex)"
                        class="text-muted hover:text-danger transition-colors"
                        title="Remove"
                      >
                        <svg
                          xmlns="http://www.w3.org/2000/svg"
                          width="14"
                          height="14"
                          fill="none"
                          viewBox="0 0 24 24"
                          stroke="currentColor"
                          stroke-width="2"
                        >
                          <path
                            stroke-linecap="round"
                            stroke-linejoin="round"
                            d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"
                          />
                        </svg>
                      </button>
                    </td>
                  </tr>
                }
              </tbody>
              <tfoot>
                <tr class="border-t border-line bg-page">
                  <td [attr.colspan]="itemFieldKeys().length + 2" class="px-3 py-2">
                    <div class="flex items-center justify-between">
                      <span class="text-xs text-muted">
                        {{ startIndex() + 1 }}–{{ endIndex() }} of {{ items().length }} row{{
                          items().length === 1 ? '' : 's'
                        }}
                      </span>
                      @if (totalPages() > 1) {
                        <div class="flex items-center gap-1">
                          <button
                            type="button"
                            (click)="prevPage()"
                            [disabled]="currentPage() === 0"
                            class="h-7 px-2 text-xs font-medium rounded-md transition-colors"
                            [class.text-muted]="currentPage() === 0"
                            [class.hover:text-foreground]="currentPage() > 0"
                            [class.cursor-not-allowed]="currentPage() === 0"
                          >
                            Prev
                          </button>
                          <span class="text-xs text-muted px-1"
                            >{{ currentPage() + 1 }} / {{ totalPages() }}</span
                          >
                          <button
                            type="button"
                            (click)="nextPage()"
                            [disabled]="currentPage() >= totalPages() - 1"
                            class="h-7 px-2 text-xs font-medium rounded-md transition-colors"
                            [class.text-muted]="currentPage() >= totalPages() - 1"
                            [class.hover:text-foreground]="currentPage() < totalPages() - 1"
                            [class.cursor-not-allowed]="currentPage() >= totalPages() - 1"
                          >
                            Next
                          </button>
                        </div>
                      }
                    </div>
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        } @else {
          <div class="border border-dashed border-line rounded-lg py-12 text-center">
            <p class="text-sm text-muted">No items added yet</p>
            <button
              (click)="addItem()"
              class="mt-2 text-sm font-medium text-brand hover:text-brand-hover transition-colors"
            >
              Add your first item
            </button>
          </div>
        }
      </div>
    }
  `,
})
export class EavCollectionComponent {
  readonly field = input.required<NgEavField>();
  readonly collectionPath = input.required<string>();
  readonly form = input<EavSignalForm | undefined>(undefined);

  private readonly engineService = inject(EavEngineService);
  private readonly formService = inject(EavFormService);

  readonly pageSize = 5;
  readonly currentPage = signal(0);

  readonly items = computed<CollectionItem[]>(() => {
    const state = this.engineService.state();
    const prefix = this.collectionPath();
    const indices = new Set<number>();

    Object.keys(state).forEach((path) => {
      if (path.startsWith(`${prefix}[`)) {
        const match = path.match(ARRAY_INDEX_REGEX);
        if (match?.[1]) indices.add(parseInt(match[1], 10));
      }
    });

    return Array.from(indices)
      .sort((a, b) => b - a)
      .map((idx) => ({ engineIndex: idx }));
  });

  readonly totalPages = computed(() => Math.ceil(this.items().length / this.pageSize));

  readonly startIndex = computed(() => this.currentPage() * this.pageSize);
  readonly endIndex = computed(() =>
    Math.min(this.startIndex() + this.pageSize, this.items().length),
  );

  readonly paginatedItems = computed<CollectionItem[]>(() => {
    const all = this.items();
    const start = this.startIndex();
    const end = this.endIndex();
    return all.slice(start, end);
  });

  readonly itemFieldKeys = computed<string[]>(() => {
    const schema = this.resolveItemSchema();
    if (schema) {
      return Object.keys(schema.fields ?? {});
    }
    return [];
  });

  private resolveItemSchema(): NgEavSchema | undefined {
    const direct = this.field().collection?.itemSchema;
    if (direct && typeof direct === 'object') {
      return direct;
    }

    const uiSchema = this.formService.getUiSchema();
    if (!uiSchema) return undefined;

    const normalizedPath = this.collectionPath().replace(/\[\d+\]/g, '');
    const parts = normalizedPath.split('.');
    let current: NgEavField | undefined;
    let currentFields: Record<string, NgEavField> | undefined = uiSchema.fields;

    for (const part of parts) {
      if (!currentFields) return undefined;
      current = currentFields[part];
      if (!current) return undefined;
      if (current.collection?.itemSchema && typeof current.collection.itemSchema === 'object') {
        currentFields = current.collection.itemSchema.fields;
      } else {
        currentFields = current.fields;
      }
    }

    const resolved = current?.collection?.itemSchema;
    return resolved && typeof resolved === 'object' ? resolved : undefined;
  }

  addItem(): void {
    const schema = this.resolveItemSchema();
    const defaults: Record<string, EngineValue> = {};
    if (schema) {
      Object.entries(schema.fields).forEach(([key, f]) => {
        if (!f.rule) {
          defaults[key] = (
            f.value !== undefined
              ? f.value
              : f.type === EavFieldType.Number
                ? null
                : f.type === EavFieldType.Checkbox
                  ? false
                  : ''
          ) as EngineValue;
        }
      });
    }
    this.engineService.appendItem(this.collectionPath(), defaults);
  }

  removeItem(index: number): void {
    this.engineService.removeItem(this.collectionPath(), index);
    this.clampCurrentPage();
  }

  clearAll(): void {
    const indices = this.items()
      .map((item) => item.engineIndex)
      .sort((a, b) => b - a);
    for (const index of indices) {
      this.engineService.removeItem(this.collectionPath(), index);
    }
    this.clampCurrentPage();
  }

  private clampCurrentPage(): void {
    const maxPage = Math.max(0, this.totalPages() - 1);
    if (this.currentPage() > maxPage) {
      this.currentPage.set(maxPage);
    }
  }

  prevPage(): void {
    this.currentPage.update((p) => Math.max(0, p - 1));
  }

  nextPage(): void {
    this.currentPage.update((p) => Math.min(this.totalPages() - 1, p + 1));
  }

  getItemField(key: string): NgEavField | undefined {
    const schema = this.resolveItemSchema();
    if (schema) {
      return schema.fields[key];
    }
    return undefined;
  }

  getItemFieldPath(index: number, key: string): string {
    return `${this.collectionPath()}[${index}].${key}`;
  }
}

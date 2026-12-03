import type { EngineValue } from '@aliifsoftware/eav-core';
import { Component, ChangeDetectionStrategy, computed, inject, input, signal } from '@angular/core';

import { EavFieldType } from '../constants';
import { NgEavField, NgEavSchema } from '../schema-transform';
import { EavEngineService } from '../services/eav-engine.service';
import { EavFormService, EavSignalForm } from '../services/eav-form.service';
import { EavFieldComponent } from './eav-field.component';

interface CollectionItem {
  engineIndex: number;
  key: string;
}

@Component({
  selector: 'eav-collection',
  standalone: true,
  imports: [EavFieldComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (resolvedField()) {
      <div>
        <div class="flex items-center justify-between mb-4">
          <ng-content select="[slot='title']"></ng-content>
          <div class="flex items-center gap-2">
            <button
              type="button"
              data-cy="add-item-btn"
              (click)="addItem()"
              class="h-8 px-3 text-xs font-semibold text-on-brand bg-brand hover:bg-brand-hover rounded-md transition-colors"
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
                @for (item of paginatedItems(); track item.key) {
                  <tr
                    class="border-b border-page last:border-0 hover:bg-surface-hover transition-colors"
                  >
                    <td class="px-3 py-2.5 text-xs text-muted font-mono">
                      {{ currentPage() * pageSize + $index + 1 }}
                    </td>
                    @for (key of itemFieldKeys(); track key) {
                      <td class="px-3 py-2 align-middle min-w-[140px]">
                        <eav-field
                          [fieldName]="getRowFieldPath(item.key, key)"
                          [hideLabel]="true"
                        />
                      </td>
                    }
                    <td class="px-3 py-2.5 text-center align-middle">
                      <button
                        type="button"
                        (click)="removeByKey(item.key)"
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
  readonly field = input<NgEavField | undefined>(undefined);
  readonly collectionPath = input.required<string>();
  readonly form = input<EavSignalForm | undefined>(undefined);

  private readonly engineService = inject(EavEngineService);
  private readonly formService = inject(EavFormService);

  readonly pageSize = 5;
  readonly currentPage = signal(0);

  /** Explicit input wins; otherwise resolve the collection from the authoring schema. */
  readonly resolvedField = computed(
    () => this.field() ?? this.formService.resolveField(this.collectionPath()),
  );

  readonly items = computed<CollectionItem[]>(() => {
    const path = this.collectionPath();
    this.engineService.version();
    const rows = this.engineService.getEngine()?.getCollectionRows(path);
    if (rows) {
      return rows.map((row) => ({ engineIndex: row.index, key: row.key }));
    }
    return this.engineService
      .collectionIndices(path)
      .slice()
      .sort((a, b) => a - b)
      .map((engineIndex) => ({
        engineIndex,
        key: this.engineService.rowKeyAt(path, engineIndex) ?? `${path}#${engineIndex}`,
      }));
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
    const direct = this.resolvedField()?.collection?.itemSchema;
    if (direct && typeof direct === 'object') return direct;
    const resolved = this.formService.resolveField(this.collectionPath())?.collection?.itemSchema;
    return resolved && typeof resolved === 'object' ? resolved : undefined;
  }

  addItem(): void {
    const schema = this.resolveItemSchema();
    const defaults: Record<string, EngineValue> = {};
    if (schema) {
      for (const [key, field] of Object.entries(schema.fields)) {
        if (field.rule) continue;
        defaults[key] = this.defaultItemValue(field);
      }
    }
    this.engineService.appendItem(this.collectionPath(), defaults);
  }

  private defaultItemValue(field: NgEavField): EngineValue {
    if (field.value !== undefined) return field.value as EngineValue;
    if (field.type === EavFieldType.Number) return null;
    if (field.type === EavFieldType.Checkbox) return false;
    return '';
  }

  removeItem(index: number): void {
    this.engineService.removeItem(this.collectionPath(), index);
    this.clampCurrentPage();
  }

  removeByKey(rowKey: string): void {
    this.engineService.removeByKey(this.collectionPath(), rowKey);
    this.clampCurrentPage();
  }

  clearAll(): void {
    this.engineService.clearCollection(this.collectionPath());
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

  /** Field path for a stable row key. Returns '' once the row key has been deleted. */
  getRowFieldPath(rowKey: string, key: string): string {
    return this.engineService.fieldPathForRowKey(this.collectionPath(), rowKey, key);
  }
}

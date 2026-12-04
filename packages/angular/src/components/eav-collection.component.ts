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
  styles: [
    `
      .eav-collection-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        margin-bottom: 1rem;
      }
      .eav-collection-actions {
        display: flex;
        align-items: center;
        gap: 0.5rem;
      }
      .eav-btn-add {
        height: 2rem;
        padding: 0 0.75rem;
        font-size: 0.75rem;
        font-weight: 600;
        color: var(--eav-color-on-brand, AccentColorText);
        background-color: var(--eav-color-brand, AccentColor);
        border: 0;
        border-radius: 0.375rem;
        cursor: pointer;
        transition: background-color 150ms;
      }
      .eav-btn-add:hover {
        background-color: var(--eav-color-brand-hover, AccentColor);
      }
      .eav-btn-clear {
        height: 2rem;
        padding: 0 0.75rem;
        font-size: 0.75rem;
        font-weight: 500;
        color: var(--eav-color-muted, GrayText);
        background: transparent;
        border: 0;
        cursor: pointer;
        transition: color 150ms;
      }
      .eav-btn-clear:hover {
        color: var(--eav-color-danger, currentColor);
      }
      .eav-collection-table-wrap {
        overflow-x: auto;
        overflow-y: auto;
        max-height: 480px;
        border: 1px solid var(--eav-color-line, ButtonBorder);
        border-radius: 0.5rem;
      }
      .eav-collection-table {
        width: 100%;
        border-collapse: collapse;
        font-size: 0.875rem;
      }
      .eav-collection-thead {
        position: sticky;
        top: 0;
        z-index: 10;
      }
      .eav-collection-head-row {
        border-bottom: 1px solid var(--eav-color-line, ButtonBorder);
        background-color: var(--eav-color-page, ButtonFace);
      }
      .eav-collection-th {
        padding: 0.625rem 0.75rem;
        text-align: left;
        font-size: 0.75rem;
        font-weight: 600;
        color: var(--eav-color-muted, GrayText);
      }
      .eav-collection-th-narrow {
        width: 2.5rem;
        padding: 0.625rem 0.75rem;
        text-align: left;
        font-size: 0.75rem;
        font-weight: 600;
        color: var(--eav-color-muted, GrayText);
      }
      .eav-collection-row {
        border-bottom: 1px solid var(--eav-color-page, ButtonFace);
        transition: background-color 150ms;
      }
      .eav-collection-row:last-child {
        border-bottom: 0;
      }
      .eav-collection-row:hover {
        background-color: var(--eav-color-surface-hover, ButtonFace);
      }
      .eav-collection-index {
        padding: 0.625rem 0.75rem;
        font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
        font-size: 0.75rem;
        color: var(--eav-color-muted, GrayText);
      }
      .eav-collection-cell {
        padding: 0.5rem 0.75rem;
        vertical-align: middle;
        min-width: 140px;
      }
      .eav-collection-remove-cell {
        padding: 0.625rem 0.75rem;
        text-align: center;
        vertical-align: middle;
      }
      .eav-collection-remove {
        color: var(--eav-color-muted, GrayText);
        background: transparent;
        border: 0;
        cursor: pointer;
        transition: color 150ms;
      }
      .eav-collection-remove:hover {
        color: var(--eav-color-danger, currentColor);
      }
      .eav-collection-tfoot-row {
        border-top: 1px solid var(--eav-color-line, ButtonBorder);
        background-color: var(--eav-color-page, ButtonFace);
      }
      .eav-collection-tfoot-cell {
        padding: 0.5rem 0.75rem;
      }
      .eav-collection-pagination {
        display: flex;
        align-items: center;
        justify-content: space-between;
      }
      .eav-collection-page-info {
        font-size: 0.75rem;
        color: var(--eav-color-muted, GrayText);
      }
      .eav-collection-pager {
        display: flex;
        align-items: center;
        gap: 0.25rem;
      }
      .eav-collection-page-label {
        font-size: 0.75rem;
        color: var(--eav-color-muted, GrayText);
        padding: 0 0.25rem;
      }
      .eav-page-btn {
        height: 1.75rem;
        padding: 0 0.5rem;
        font-size: 0.75rem;
        font-weight: 500;
        color: var(--eav-color-foreground, CanvasText);
        background: transparent;
        border: 0;
        border-radius: 0.375rem;
        cursor: pointer;
        transition: color 150ms;
      }
      .eav-page-btn:disabled {
        color: var(--eav-color-muted, GrayText);
        cursor: not-allowed;
      }
      .eav-collection-empty {
        border: 1px dashed var(--eav-color-line, ButtonBorder);
        border-radius: 0.5rem;
        padding: 3rem 1rem;
        text-align: center;
      }
      .eav-collection-empty-text {
        margin: 0;
        font-size: 0.875rem;
        color: var(--eav-color-muted, GrayText);
      }
      .eav-btn-add-first {
        margin-top: 0.5rem;
        font-size: 0.875rem;
        font-weight: 500;
        color: var(--eav-color-brand, AccentColor);
        background: transparent;
        border: 0;
        cursor: pointer;
        transition: color 150ms;
      }
      .eav-btn-add-first:hover {
        color: var(--eav-color-brand-hover, AccentColor);
      }
    `,
  ],
  template: `
    @if (resolvedField()) {
      <div>
        <div class="eav-collection-header">
          <ng-content select="[slot='title']"></ng-content>
          <div class="eav-collection-actions">
            <button
              type="button"
              data-eav-action="add-item"
              (click)="addItem()"
              class="eav-btn-add"
            >
              + Add
            </button>
            @if (items().length > 0) {
              <button
                type="button"
                data-eav-action="clear-items"
                (click)="clearAll()"
                class="eav-btn-clear"
              >
                Clear all
              </button>
            }
          </div>
        </div>

        @if (items().length > 0) {
          <div class="eav-collection-table-wrap">
            <table class="eav-collection-table">
              <thead class="eav-collection-thead">
                <tr class="eav-collection-head-row">
                  <th class="eav-collection-th-narrow"></th>
                  @for (key of itemFieldKeys(); track key) {
                    <th class="eav-collection-th">
                      {{ getItemField(key)?.ui?.label || key }}
                    </th>
                  }
                  <th class="eav-collection-th-narrow"></th>
                </tr>
              </thead>
              <tbody>
                @for (item of paginatedItems(); track item.key) {
                  <tr class="eav-collection-row">
                    <td class="eav-collection-index">
                      {{ currentPage() * pageSize + $index + 1 }}
                    </td>
                    @for (key of itemFieldKeys(); track key) {
                      <td class="eav-collection-cell">
                        <eav-field
                          [fieldName]="getRowFieldPath(item.key, key)"
                          [hideLabel]="true"
                        />
                      </td>
                    }
                    <td class="eav-collection-remove-cell">
                      <button
                        type="button"
                        data-eav-action="remove-item"
                        (click)="removeByKey(item.key)"
                        class="eav-collection-remove"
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
                <tr class="eav-collection-tfoot-row">
                  <td [attr.colspan]="itemFieldKeys().length + 2" class="eav-collection-tfoot-cell">
                    <div class="eav-collection-pagination">
                      <span class="eav-collection-page-info">
                        {{ startIndex() + 1 }}–{{ endIndex() }} of {{ items().length }} row{{
                          items().length === 1 ? '' : 's'
                        }}
                      </span>
                      @if (totalPages() > 1) {
                        <div class="eav-collection-pager">
                          <button
                            type="button"
                            data-eav-action="prev-page"
                            (click)="prevPage()"
                            [disabled]="currentPage() === 0"
                            class="eav-page-btn"
                          >
                            Prev
                          </button>
                          <span class="eav-collection-page-label"
                            >{{ currentPage() + 1 }} / {{ totalPages() }}</span
                          >
                          <button
                            type="button"
                            data-eav-action="next-page"
                            (click)="nextPage()"
                            [disabled]="currentPage() >= totalPages() - 1"
                            class="eav-page-btn"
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
          <div class="eav-collection-empty">
            <p class="eav-collection-empty-text">No items added yet</p>
            <button
              type="button"
              data-eav-action="add-first-item"
              (click)="addItem()"
              class="eav-btn-add-first"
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
  private readonly requestedPage = signal(0);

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

  /** Clamped current page derived reactively so undo/redo or importState never leaves an empty page. */
  readonly currentPage = computed(() => {
    const maxPage = Math.max(0, this.totalPages() - 1);
    return Math.max(0, Math.min(this.requestedPage(), maxPage));
  });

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
        if (field.rule || field.type === EavFieldType.Collection || field.collection) continue;
        const defaultValue = this.defaultItemValue(field);
        if (defaultValue !== undefined) {
          defaults[key] = defaultValue;
        }
      }
    }
    this.engineService.appendItem(this.collectionPath(), defaults);
  }

  private defaultItemValue(field: NgEavField): EngineValue | undefined {
    if (field.type === EavFieldType.Collection || field.collection) return undefined;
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
    if (this.requestedPage() > maxPage) {
      this.requestedPage.set(maxPage);
    }
  }

  prevPage(): void {
    this.requestedPage.set(Math.max(0, this.currentPage() - 1));
  }

  nextPage(): void {
    this.requestedPage.set(Math.min(Math.max(0, this.totalPages() - 1), this.currentPage() + 1));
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

import {
  ChangeDetectionStrategy,
  Component,
  computed,
  forwardRef,
  inject,
  input,
} from '@angular/core';

import { EavFieldType } from '../constants';
import { NgEavField } from '../schema-transform';
import { EavEngineService } from '../services/eav-engine.service';
import { EavFormService } from '../services/eav-form.service';
import { EavCollectionComponent } from './eav-collection.component';
import { EavFieldComponent } from './eav-field.component';

export interface EavChildNodeEntry {
  key: string;
  path: string;
  field: NgEavField;
}

/**
 * Recursive schema node renderer (`<eav-node>`).
 *
 * Automatically inspects a schema node's `type`, `level`, and `visibility` rule to render:
 *
 * - Nested `object` groups with level-appropriate headers and responsive grids
 * - Dynamic `collection` tables via `<eav-collection>`
 * - Leaf controls and computed displays via `<eav-field>`
 */
@Component({
  selector: 'eav-node',
  standalone: true,
  imports: [EavFieldComponent, EavCollectionComponent, forwardRef(() => EavNodeComponent)],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    `
      .eav-node-root {
        display: flex;
        flex-direction: column;
        gap: 1rem;
      }
      .eav-node-nested {
        display: flex;
        flex-direction: column;
        gap: 0.75rem;
        padding: 1rem;
        border-radius: 0.5rem;
        border: 1px solid var(--eav-color-line, ButtonBorder);
        background-color: color-mix(in srgb, var(--eav-color-surface, Canvas) 50%, transparent);
      }
      .eav-node-title {
        font-size: 0.875rem;
        font-weight: 600;
        color: var(--eav-color-foreground, CanvasText);
        margin: 0 0 1rem;
      }
      .eav-node-subtitle {
        font-size: 0.75rem;
        font-weight: 600;
        text-transform: uppercase;
        letter-spacing: 0.05em;
        color: var(--eav-color-muted, GrayText);
        margin: 0 0 0.75rem;
      }
      .eav-node-grid {
        display: grid;
        grid-template-columns: repeat(1, minmax(0, 1fr));
        gap: 1rem;
      }
      @media (min-width: 640px) {
        .eav-node-grid {
          grid-template-columns: repeat(2, minmax(0, 1fr));
        }
      }
      @media (min-width: 1024px) {
        .eav-node-grid {
          grid-template-columns: repeat(3, minmax(0, 1fr));
        }
      }
      .eav-collection-title {
        font-size: 0.875rem;
        font-weight: 600;
        color: var(--eav-color-foreground, CanvasText);
        margin: 0;
      }
    `,
  ],
  template: `
    @if (resolvedField(); as f) {
      @if (isVisible()) {
        @if (isObjectGroup()) {
          <section [class]="groupContainerClass()" [attr.data-level]="level()">
            @if (f.ui?.label && !hideLabel()) {
              @if (level() === 0) {
                <h2 class="eav-node-title">{{ f.ui?.label }}</h2>
              } @else {
                <h3 class="eav-node-subtitle">
                  {{ f.ui?.label }}
                </h3>
              }
            }
            <div class="eav-node-grid">
              @for (child of childEntries(); track child.path) {
                <eav-node [path]="child.path" [field]="child.field" [level]="level() + 1" />
              }
            </div>
          </section>
        } @else if (isCollection()) {
          <section [attr.data-level]="level()">
            <eav-collection [collectionPath]="path()">
              <h2 slot="title" class="eav-collection-title">
                {{ f.ui?.label || path() }}
              </h2>
            </eav-collection>
          </section>
        } @else {
          <eav-field [fieldName]="path()" [hideLabel]="hideLabel()" [level]="level()" />
        }
      }
    }
  `,
})
export class EavNodeComponent {
  readonly path = input.required<string>();
  readonly field = input<NgEavField | undefined>(undefined);
  readonly level = input(0);
  readonly hideLabel = input(false);

  private readonly formService = inject(EavFormService);
  private readonly engineService = inject(EavEngineService);

  readonly resolvedField = computed<NgEavField | undefined>(
    () => this.field() ?? this.formService.resolveField(this.path()),
  );

  readonly isVisible = computed<boolean>(() => {
    this.engineService.version();
    return this.formService.isFieldVisibleSafe(this.path());
  });

  readonly isObjectGroup = computed<boolean>(() => {
    const f = this.resolvedField();
    return Boolean(f && (f.type === EavFieldType.Object || f.fields));
  });

  readonly isCollection = computed<boolean>(() => {
    const f = this.resolvedField();
    return Boolean(f && (f.type === EavFieldType.Collection || f.collection));
  });

  readonly childEntries = computed<EavChildNodeEntry[]>(() => {
    const f = this.resolvedField();
    if (!f?.fields) return [];
    const prefix = this.path();
    return Object.entries(f.fields).map(([key, childField]) => ({
      key,
      path: prefix ? `${prefix}.${key}` : key,
      field: childField,
    }));
  });

  readonly groupContainerClass = computed(() =>
    this.level() === 0 ? 'eav-node-root' : 'eav-node-nested',
  );
}

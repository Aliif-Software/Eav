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
  template: `
    @if (resolvedField(); as f) {
      @if (isVisible()) {
        @if (isObjectGroup()) {
          <section [class]="groupContainerClass()" [attr.data-level]="level()">
            @if (f.ui?.label && !hideLabel()) {
              @if (level() === 0) {
                <h2 class="text-sm font-semibold text-foreground mb-4">{{ f.ui!.label }}</h2>
              } @else {
                <h3 class="text-xs font-semibold uppercase tracking-wide text-muted mb-3">
                  {{ f.ui!.label }}
                </h3>
              }
            }
            <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              @for (child of childEntries(); track child.path) {
                <eav-node [path]="child.path" [field]="child.field" [level]="level() + 1" />
              }
            </div>
          </section>
        } @else if (isCollection()) {
          <section [attr.data-level]="level()">
            <eav-collection [field]="f" [collectionPath]="path()">
              <h2 slot="title" class="text-sm font-semibold text-foreground">
                {{ f.ui?.label || path() }}
              </h2>
            </eav-collection>
          </section>
        } @else {
          <eav-field [fieldName]="path()" [field]="f" [hideLabel]="hideLabel()" [level]="level()" />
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
    this.level() === 0 ? 'space-y-4' : 'p-4 rounded-lg border border-line bg-surface/50 space-y-3',
  );
}

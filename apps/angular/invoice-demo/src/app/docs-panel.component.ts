import { ChangeDetectionStrategy, Component, computed, signal } from '@angular/core';

import { docsSections, sectionId } from '../../../../shared/docs-content';

@Component({
  selector: 'app-docs-panel',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="w-full space-y-8 pb-12">
      <div>
        <h1 class="text-2xl font-semibold text-foreground tracking-tight">Documentation</h1>
        <p class="text-sm text-muted mt-1">Reference for the EAV packages used in this demo.</p>
      </div>

      <nav class="flex items-center gap-2 border-b border-line">
        @for (tab of tabs; track tab) {
          <button
            type="button"
            [attr.data-cy]="'docs-tab-' + tab"
            class="nav-link"
            [class.active]="framework() === tab"
            (click)="framework.set(tab)"
          >
            {{ tab === 'angular' ? 'Angular' : 'React' }}
          </button>
        }
      </nav>

      <div class="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_200px]">
        <div class="space-y-8">
          @for (section of sections(); track section.title) {
            <section
              [attr.id]="sectionId(section.title)"
              class="scroll-mt-20 space-y-3 border-b border-line pb-6"
            >
              <h2 class="text-base font-semibold text-foreground">{{ section.title }}</h2>
              @for (paragraph of section.paragraphs; track paragraph) {
                <p class="max-w-3xl text-sm text-dim leading-relaxed">{{ paragraph }}</p>
              }
              @if (section.bullets) {
                <ul class="list-disc space-y-1 pl-5 text-sm text-dim">
                  @for (item of section.bullets; track item) {
                    <li>{{ item }}</li>
                  }
                </ul>
              }
              @if (section.code) {
                <pre
                  class="overflow-x-auto rounded-md bg-surface border border-line p-4 text-xs leading-relaxed text-foreground"
                ><code>{{ section.code }}</code></pre>
              }
            </section>
          }
        </div>

        <aside class="hidden lg:block">
          <div class="sticky top-20 border-l border-line pl-4">
            <p class="mb-3 text-xs font-semibold uppercase tracking-wide text-muted">Contents</p>
            <ul class="space-y-2">
              @for (section of sections(); track section.title) {
                <li>
                  <a
                    class="text-xs text-dim hover:text-brand"
                    [attr.href]="'#' + sectionId(section.title)"
                    (click)="scrollTo($event, section.title)"
                  >
                    {{ section.title }}
                  </a>
                </li>
              }
            </ul>
          </div>
        </aside>
      </div>
    </div>
  `,
})
export class DocsPanelComponent {
  readonly tabs = ['angular', 'react'] as const;
  readonly framework = signal<'angular' | 'react'>('angular');
  readonly sections = computed(() =>
    docsSections.filter((section) => !section.framework || section.framework === this.framework()),
  );
  readonly sectionId = sectionId;

  scrollTo(event: Event, title: string): void {
    event.preventDefault();
    const id = sectionId(title);
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    history.replaceState(null, '', `${location.pathname}#${id}`);
  }
}

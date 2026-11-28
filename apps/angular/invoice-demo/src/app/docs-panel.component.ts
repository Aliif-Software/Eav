import { ChangeDetectionStrategy, Component } from '@angular/core';

import { docsSections } from '../../../../shared/docs-content';

@Component({
  selector: 'app-docs-panel',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="w-full space-y-8 pb-12">
      <div>
        <h1 class="text-2xl font-semibold text-foreground tracking-tight">Documentation</h1>
        <p class="text-sm text-muted mt-1">A quick guide to the EAV packages used by this demo.</p>
      </div>

      @for (section of sections; track section.title) {
        <section class="space-y-3 border-b border-line pb-6">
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
  `,
})
export class DocsPanelComponent {
  readonly sections = docsSections;
}

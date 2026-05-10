import { Component } from '@angular/core';
import { InvoiceDemoComponent } from '@eav/angular/runtime';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [InvoiceDemoComponent],
  template: `
    <div class="min-h-screen bg-page">
      <header class="sticky top-0 z-50 bg-surface/80 backdrop-blur border-b border-line">
        <div class="mx-auto px-4 sm:px-6 lg:px-10 xl:px-16 h-14 flex items-center justify-between">
          <span class="text-sm font-semibold text-foreground">EAV Invoice Demo</span>
          <div class="flex items-center gap-4">
            <button
              (click)="toggleDark()"
              class="p-2 rounded-md text-muted hover:text-foreground hover:bg-surface-hover transition-colors"
              [title]="isDark() ? 'Switch to light mode' : 'Switch to dark mode'"
            >
              @if (isDark()) {
                <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
                  <path stroke-linecap="round" stroke-linejoin="round" d="M12 3v1m0 16v1m9-9h-1M4 12H3m15.364 6.364l-.707-.707M6.343 6.343l-.707-.707m12.728 0l-.707.707M6.343 17.657l-.707.707M16 12a4 4 0 11-8 0 4 4 0 018 0z" />
                </svg>
              } @else {
                <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
                  <path stroke-linecap="round" stroke-linejoin="round" d="M20.354 15.354A9 9 0 018.646 3.646 9.003 9.003 0 0012 21a9.003 9.003 0 008.354-5.646z" />
                </svg>
              }
            </button>
            <span class="text-xs text-muted">v0.0.1</span>
          </div>
        </div>
      </header>
      <main class="mx-auto px-4 sm:px-6 lg:px-10 xl:px-16 py-8">
        <eav-invoice-demo />
      </main>
    </div>
  `,
})
export class AppComponent {
  isDark(): boolean {
    return document.documentElement.classList.contains('dark');
  }

  toggleDark(): void {
    const html = document.documentElement;
    const next = html.classList.toggle('dark');
    try {
      localStorage.setItem('theme', next ? 'dark' : 'light');
    } catch (e) {}
  }
}

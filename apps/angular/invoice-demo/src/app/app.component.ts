import { Component } from '@angular/core';
import { InvoiceDemoComponent } from '@eav/angular/runtime';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [InvoiceDemoComponent],
  template: `
    <div class="min-h-screen bg-base-200">
      <header class="navbar bg-primary text-primary-content shadow-lg">
        <div class="navbar-start">
          <span class="text-xl font-bold px-4">EAV Engine - Angular Invoice Demo</span>
        </div>
        <div class="navbar-end px-4">
          <span class="text-sm opacity-80">v2.0</span>
        </div>
      </header>

      <main class="container mx-auto py-8">
        <eav-invoice-demo />
      </main>

      <footer class="footer footer-center p-4 bg-base-300 text-base-content mt-8">
        <div>
          <p>EAV Engine - Built with Angular + DaisyUI</p>
        </div>
      </footer>
    </div>
  `,
})
export class AppComponent {}

import { bootstrapApplication } from '@angular/platform-browser';
import { provideRouter, withInMemoryScrolling } from '@angular/router';

import { AppComponent } from './app/app.component';
import { InvoiceDemoComponent } from './app/demo/invoice-demo.component';

const loadDocsPanel = () => import('./app/docs-panel.component').then((m) => m.DocsPanelComponent);

const routes = [
  { path: '', component: InvoiceDemoComponent },
  { path: 'docs', loadComponent: loadDocsPanel },
  { path: 'docs/:page', loadComponent: loadDocsPanel },
  { path: '**', redirectTo: '' },
];

bootstrapApplication(AppComponent, {
  providers: [provideRouter(routes, withInMemoryScrolling({ scrollPositionRestoration: 'top' }))],
}).catch((err) => console.error(err));

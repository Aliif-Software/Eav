import { bootstrapApplication } from '@angular/platform-browser';
import { provideRouter, withInMemoryScrolling } from '@angular/router';

import { AppComponent } from './app/app.component';
import { InvoiceDemoComponent } from './app/demo/invoice-demo.component';
import { DocsPanelComponent } from './app/docs-panel.component';

const routes = [
  { path: '', component: InvoiceDemoComponent },
  { path: 'docs', component: DocsPanelComponent },
  { path: 'docs/:page', component: DocsPanelComponent },
  { path: '**', redirectTo: '' },
];

bootstrapApplication(AppComponent, {
  providers: [provideRouter(routes, withInMemoryScrolling({ scrollPositionRestoration: 'top' }))],
}).catch((err) => console.error(err));

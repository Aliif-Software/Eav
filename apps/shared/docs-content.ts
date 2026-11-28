export function sectionId(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

export interface DocsSection {
  title: string;
  framework?: 'angular' | 'react';
  paragraphs: string[];
  bullets?: string[];
  code?: string;
}

export const docsSections: DocsSection[] = [
  {
    title: 'Schema format',
    paragraphs: [
      'A schema is a map of paths to field definitions. A field can carry a value, a rule, validations, visibility, or a nested collection. Authoring schemas add versioning and UI metadata; SchemaTransform produces the core schema.',
    ],
    code: `const schema = {
  version: '1.0',
  fields: {
    price: { type: 'number', value: 100, ui: { label: 'Price' } },
    qty: {
      type: 'number',
      value: 2,
      validations: [{ rule: 'value > 0', message: 'Quantity must be positive' }],
    },
    total: { type: 'computed', rule: 'price * qty' },
    items: {
      type: 'collection',
      collection: { itemSchema: { description: { type: 'text', value: '' } } },
    },
  },
};`,
  },
  {
    title: 'Engine basics',
    paragraphs: [
      'compile() builds the dependency graph and initializes values. Mutations go through setValue() or batch(); getValue() reads a node only when its kind is "value". Subscribers receive a ChangeSet per transaction.',
    ],
    bullets: [
      'compile(schema, options?) — build the graph; options can stamp schemaVersion.',
      'setValue(path, value) / batch(fn) — dispatch one or many SET_VALUE commands.',
      'subscribe(listener) — observe change sets; returns an unsubscribe function.',
      'getBlackboard().snapshot() — inspect raw value and error nodes.',
    ],
    code: `import { EavEngine } from '@aliifsoftware/eav-core';

const engine = new EavEngine();
engine.compile({ price: { value: 100 }, qty: { value: 2 }, total: { rule: 'price * qty' } });
engine.setValue('qty', 3);
engine.getValue('total'); // 300`,
  },
  {
    title: 'Validation and history',
    paragraphs: [
      'Rules are evaluated against the blackboard. validateAll() returns every result; validateField(path) checks one field. EngineHistory snapshots exported state for undo/redo.',
    ],
    bullets: [
      'Built-in rules: required, email, comparisons, arithmetic, and named functions.',
      'explain(path) reports value, rule, dependencies, dependents, visibility, and validations.',
      'exportState() / importState(state) round-trip values with schemaVersion.',
    ],
    code: `import { EngineHistory } from '@aliifsoftware/eav-core';

const history = new EngineHistory(engine);
history.attach();
engine.setValue('qty', 5);
history.undo(); // restores qty to 3
history.redo(); // reapplies 5`,
  },
  {
    title: 'More information',
    paragraphs: [
      'The repository contains the full API reference, known limitations, release process, and migration helpers.',
    ],
    bullets: [
      'API.md — public API for the core engine and adapters.',
      'docs/LIMITATIONS.md — constraints and unsupported cases.',
      'docs/RELEASING.md — versioning, tags, and dist-tags.',
    ],
  },

  {
    title: 'Install',
    framework: 'angular',
    paragraphs: ['Install the engine and the Angular package from the next dist-tag:'],
    code: `# npm
npm install @aliifsoftware/eav-core@next @aliifsoftware/eav-angular@next

# pnpm
pnpm add @aliifsoftware/eav-core@next @aliifsoftware/eav-angular@next

# yarn
yarn add @aliifsoftware/eav-core@next @aliifsoftware/eav-angular@next`,
  },
  {
    title: 'Form setup',
    framework: 'angular',
    paragraphs: [
      'provideEavForm() creates a form-scoped EavEngineService and EavFormService. Put it on the component that owns the form. EavFormComponent compiles the schema and hosts the Signal Form; EavNodeComponent renders a path recursively.',
    ],
    code: `import { Component } from '@angular/core';
import {
  EavFormComponent,
  EavNodeComponent,
  provideEavForm,
} from '@aliifsoftware/eav-angular/runtime';

@Component({
  standalone: true,
  imports: [EavFormComponent, EavNodeComponent],
  providers: provideEavForm(),
  template: \`
    <eav-form [schema]="schema">
      <eav-node path="customerName" />
      <eav-node path="items" />
    </eav-form>
  \`,
})
export class OrderFormComponent {
  schema = invoiceSchema;
}`,
  },
  {
    title: 'Fields and collections',
    framework: 'angular',
    paragraphs: [
      'eav-field renders one control. When [field] is omitted it resolves the field from the schema by fieldName. eav-collection takes a collectionPath and supplies add, remove, clear, and paginated rows.',
    ],
    bullets: [
      'eav-node handles object groups, collections, leaf controls, and computed displays from a path.',
      'Built-in renderers cover text, number, email, date, textarea, select, checkbox, radio, and computed.',
      'provideEavFieldRenderers() overrides a renderer by field type or ui.component name.',
      'EavVisibilityDirective can hide projected content with a visibility rule.',
    ],
    code: `<eav-field fieldName="customerEmail" />
<eav-node path="discountRate" />
<eav-collection collectionPath="items" />`,
  },
  {
    title: 'Engine state in components',
    framework: 'angular',
    paragraphs: [
      'EavEngineService exposes signal selectors so components never read blackboard nodes directly. onStateChange() registers an imperative callback and returns an unsubscribe function.',
    ],
    code: `readonly subtotal = this.engineService.selectNumber('subtotal');
readonly customer = this.engineService.selectString('customerName');
readonly items = computed(() => this.engineService.collectionIndices('items'));

constructor() {
  this.unsub = this.engineService.onStateChange(() => this.syncUi());
}`,
  },
  {
    title: 'Validation in forms',
    framework: 'angular',
    paragraphs: [
      'EavFormService translates authoring validations into Signal Form errors. required and email rules map to built-in errors; other rules call validateFieldValue().',
    ],
    bullets: [
      'metadata(REQUIRED) drives the asterisk in field shells.',
      'Warning-severity rules do not invalidate a field.',
      'isFieldVisibleSafe() treats engine visibility failures as visible.',
    ],
  },

  {
    title: 'Install',
    framework: 'react',
    paragraphs: ['Install the engine and the React package from the next dist-tag:'],
    code: `# npm
npm install @aliifsoftware/eav-core@next @aliifsoftware/eav-react@next

# pnpm
pnpm add @aliifsoftware/eav-core@next @aliifsoftware/eav-react@next

# yarn
yarn add @aliifsoftware/eav-core@next @aliifsoftware/eav-react@next`,
  },
  {
    title: 'Form setup',
    framework: 'react',
    paragraphs: [
      'EavForm compiles the schema, creates one engine, and passes it to children through context. Use the render-prop form to read engine state beside your layout.',
    ],
    code: `import { EavForm } from '@aliifsoftware/eav-react';

<EavForm schema={invoiceSchema}>
  {(eav) => (
    <form onSubmit={eav.validations.every((v) => v.valid) ? save : undefined}>
      <EavField path="customerName" />
      <button type="submit">Save</button>
    </form>
  )}
</EavForm>`,
  },
  {
    title: 'Fields and collections',
    framework: 'react',
    paragraphs: [
      'EavField is a controlled input bound to one path. It reads the authoring field for type, label, options, required state, and error text. EavCollection is headless: it gives you indices and helpers without imposing markup.',
    ],
    bullets: [
      'EavField accepts type, label, options, rows, renderer, and showErrorsOnTouchOnly.',
      'EavCollection exposes indices, itemPath(index, key), append, remove, and clear.',
      'Custom renderers receive path, field, engine, uiField, label, type, and options.',
    ],
    code: `<EavCollection path="items">
  {({ indices, itemPath, append, remove }) => (
    <>
      <button onClick={() => append({ description: 'New item' })}>Add</button>
      {indices.map((i) => (
        <div key={i}>
          <EavField path={itemPath(i, 'description')} label="" />
          <button onClick={() => remove(i)}>Remove</button>
        </div>
      ))}
    </>
  )}
</EavCollection>`,
  },
  {
    title: 'Hooks',
    framework: 'react',
    paragraphs: [
      'useEavEngine owns an engine instance and exposes mutations plus snapshots. useEavField binds a path. useEngineVersion subscribes to the external version store for fine-grained updates.',
    ],
    code: `const engine = useEavEngine(invoiceSchema);
engine.setValue('qty', 3);

const field = useEavField(engine, 'customerName');
field.value; field.error; field.setValue('Acme');`,
  },
  {
    title: 'Validation',
    framework: 'react',
    paragraphs: [
      'engine.validations contains every ValidationResult. A result is valid when errors is empty. Field errors appear under the input; showErrorsOnTouchOnly defers them until edit or blur.',
    ],
    bullets: [
      'finalize in the demo checks validations before recording an invoice.',
      'visibility is a map of path to boolean from engine.visibility.',
      'subscribeEngine() and getEngineSnapshot() power fine-grained subscriptions.',
    ],
  },
];

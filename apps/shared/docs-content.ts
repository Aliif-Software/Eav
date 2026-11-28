export interface DocsSection {
  title: string;
  paragraphs: string[];
  bullets?: string[];
  code?: string;
}

export const docsSections: DocsSection[] = [
  {
    title: 'Packages',
    paragraphs: [
      'EAV is a deterministic rule and expression engine for schema-driven forms. The core is framework-agnostic; the Angular and React packages are thin adapters.',
    ],
    bullets: [
      '@aliifsoftware/eav-core — engine, parser, dependency graph, validation, history, migrations.',
      '@aliifsoftware/eav-angular — Angular 22 Signal Forms adapter, components, and field registry.',
      '@aliifsoftware/eav-react — React hooks, form context, and headless field/collection primitives.',
    ],
  },
  {
    title: 'Install',
    paragraphs: [
      'Preview releases are published under the next dist-tag. Use the command for your package manager:',
    ],
    code: `# npm
npm install @aliifsoftware/eav-core@next
npm install @aliifsoftware/eav-angular@next
npm install @aliifsoftware/eav-react@next

# pnpm
pnpm add @aliifsoftware/eav-core@next
pnpm add @aliifsoftware/eav-angular@next
pnpm add @aliifsoftware/eav-react@next

# yarn
yarn add @aliifsoftware/eav-core@next
yarn add @aliifsoftware/eav-angular@next
yarn add @aliifsoftware/eav-react@next`,
  },
  {
    title: 'Schema basics',
    paragraphs: [
      'A schema maps paths to field definitions. A field can hold a value, a rule, validations, visibility, or a nested collection. The authoring schema adds versioning and UI metadata; SchemaTransform converts it to the core schema.',
    ],
    code: `const schema = {
  version: '1.0',
  fields: {
    price: { type: 'number', value: 100, ui: { label: 'Price' } },
    qty: { type: 'number', value: 2, validations: [{ rule: 'value > 0', message: 'Required' }] },
    total: { type: 'computed', rule: 'price * qty' },
    items: {
      type: 'collection',
      collection: { itemSchema: { description: { type: 'text', value: '' } } },
    },
  },
};`,
  },
  {
    title: 'Core engine',
    paragraphs: [
      'Compile a schema, dispatch changes, and read computed values. Subscriptions receive a ChangeSet for every transaction.',
    ],
    bullets: [
      'compile(schema) builds the dependency graph and initializes values.',
      'setValue(path, value) / batch(fn) mutate the blackboard.',
      'subscribe(listener) observes change sets; getValue(path) reads a value.',
      'validateAll(), explain(path), exportState(), and importState() support diagnostics and persistence.',
    ],
    code: `import { EavEngine } from '@aliifsoftware/eav-core';

const engine = new EavEngine();
engine.compile({ price: { value: 100 }, qty: { value: 2 }, total: { rule: 'price * qty' } });
engine.setValue('qty', 3);
console.log(engine.getValue('total')); // 300`,
  },
  {
    title: 'Validation and history',
    paragraphs: [
      'Built-in rules include required, email, comparisons, and arithmetic. EngineHistory snapshots state for undo/redo.',
    ],
    code: `import { EngineHistory } from '@aliifsoftware/eav-core';

const history = new EngineHistory(engine);
history.attach();
engine.setValue('qty', 5);
history.undo(); // back to 3
history.redo(); // 5 again`,
  },
  {
    title: 'Angular adapter',
    paragraphs: [
      'Provide form-scoped services on the host component, then render the schema with eav-form and eav-node.',
    ],
    bullets: [
      'provideEavForm() supplies EavEngineService and EavFormService for one form instance.',
      'eav-form hosts the form; eav-node recursively renders objects, collections, and fields.',
      'eav-field resolves the field from the schema when [field] is omitted.',
      'provideEavFieldRenderers() overrides built-in controls by type or component name.',
    ],
    code: `import { EavFormComponent, EavNodeComponent, provideEavForm } from '@aliifsoftware/eav-angular/runtime';

@Component({
  imports: [EavFormComponent, EavNodeComponent],
  providers: provideEavForm(),
  template: \`
    <eav-form [schema]="schema">
      <eav-node path="customerName" />
      <eav-node path="items" />
    </eav-form>
  \`,
})
export class MyFormComponent { schema = invoiceSchema; }`,
  },
  {
    title: 'Angular signal selectors',
    paragraphs: [
      'EavEngineService exposes reactive selectors and collection helpers so components do not inspect blackboard nodes.',
    ],
    code: `readonly subtotal = this.engineService.selectNumber('subtotal');
readonly customer = this.engineService.selectString('customerName');
readonly items = computed(() => this.engineService.collectionIndices('items'));
this.engineService.clearCollection('items');`,
  },
  {
    title: 'React adapter',
    paragraphs: [
      'EavForm creates the engine and provides it through context. EavField and EavCollection are headless primitives you can style freely.',
    ],
    bullets: [
      'useEavEngine / useEavField expose engine state to hooks.',
      'EavForm accepts a render prop or children and provides the engine to descendants.',
      'EavCollection supplies indices, itemPath, append, remove, and clear.',
      'Field renderers can be overridden with the renderers map on EavForm.',
    ],
    code: `import { EavCollection, EavField, EavForm } from '@aliifsoftware/eav-react';

<EavForm schema={invoiceSchema}>
  {(eav) => (
    <>
      <EavField path="customerName" />
      <EavCollection path="items">
        {({ indices, itemPath }) =>
          indices.map((i) => <EavField key={i} path={itemPath(i, 'description')} />)
        }
      </EavCollection>
    </>
  )}
</EavForm>`,
  },
  {
    title: 'More information',
    paragraphs: [
      'The repository contains the full API reference, known limitations, and release notes under docs/. Both demo apps use the same authoring schema.',
    ],
    bullets: [
      'API.md — complete public API for all three packages.',
      'docs/LIMITATIONS.md — framework and engine constraints.',
      'docs/RELEASING.md — versioning and tag-based releases.',
    ],
  },
];

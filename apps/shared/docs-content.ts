export function sectionId(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

export const GITHUB_URL = 'https://github.com/Aliif-Software/Eav';
export const NPM_URL = 'https://www.npmjs.com/package';

export interface DocsLink {
  label: string;
  href: string;
  description?: string;
}

export interface DocsTable {
  columns: string[];
  rows: string[][];
}

export interface DocsSection {
  title: string;
  paragraphs?: string[];
  bullets?: string[];
  code?: string;
  table?: DocsTable;
  links?: DocsLink[];
}

export type DocsGroup = 'Guide' | 'Core' | 'Adapters' | 'Reference';

export interface DocsPage {
  slug: string;
  title: string;
  summary: string;
  group: DocsGroup;
  sections: DocsSection[];
}

export const docsGroups: DocsGroup[] = ['Guide', 'Core', 'Adapters', 'Reference'];

const npm = (pkg: string) => `${NPM_URL}/@aliifsoftware/${pkg}`;
const repo = (path: string) => `${GITHUB_URL}/blob/main/${path}`;

export const docsPages: DocsPage[] = [
  {
    slug: 'overview',
    title: 'Overview',
    summary: 'A deterministic rule and expression engine for schema-driven forms.',
    group: 'Guide',
    sections: [
      {
        title: 'What EAV is',
        paragraphs: [
          'EAV describes a form as data: field paths map to values, rules, validations, visibility conditions, and collections. The engine compiles that description into a dependency graph and recalculates affected fields in a single transaction whenever something changes.',
          'Business logic lives in the schema instead of being duplicated across components. The Angular and React packages only bind controls to paths and display the state the engine produces.',
        ],
        bullets: [
          'Deterministic evaluation: the same schema and values always produce the same result.',
          'Rules are sandboxed expressions evaluated against the blackboard, not arbitrary JavaScript.',
          'Every mutation returns a ChangeSet that can be logged, persisted, or replayed.',
          'Authoring schemas carry a version and UI metadata, so stored state can be migrated.',
        ],
      },
      {
        title: 'How a form is built',
        bullets: [
          'Author a schema: each path declares a value, rule, validations, visibility, or collection.',
          'Compile it: the engine validates expressions, resolves dependencies, and seeds initial values.',
          'Render it: the adapter binds inputs to paths and reads errors and visibility from the engine.',
          'Mutate it: setValue() or batch() dispatch commands; dependents recompute once per transaction.',
          'Persist it: exportState() and importState() round-trip values together with the schema version.',
        ],
        code: `import { EavEngine } from '@aliifsoftware/eav-core';

const engine = new EavEngine();

engine.compile({
  price: { value: 100 },
  qty: { value: 2 },
  total: { rule: 'price * qty' },
});

engine.setValue('qty', 3);
engine.getValue('total'); // 300`,
      },
      {
        title: 'Packages',
        paragraphs: ['Install the core engine and exactly one adapter for your UI framework.'],
        links: [
          {
            label: '@aliifsoftware/eav-core',
            href: npm('eav-core'),
            description: 'Engine, parser, dependency graph, validation, history, and migrations.',
          },
          {
            label: '@aliifsoftware/eav-angular',
            href: npm('eav-angular'),
            description: 'Angular 22 Signal Forms adapter, components, services, and field registry.',
          },
          {
            label: '@aliifsoftware/eav-react',
            href: npm('eav-react'),
            description: 'React hooks, form context, and headless field and collection primitives.',
          },
        ],
      },
      {
        title: 'Where to go next',
        links: [
          { label: 'Getting started', href: '/docs/getting-started', description: 'Install and compile your first schema.' },
          { label: 'Core engine', href: '/docs/core', description: 'Schema format, rules, validation, collections, and history.' },
          { label: 'Angular adapter', href: '/docs/angular', description: 'Signal Forms setup and components.' },
          { label: 'React adapter', href: '/docs/react', description: 'Hooks, context, and headless primitives.' },
        ],
      },
    ],
  },
  {
    slug: 'getting-started',
    title: 'Getting started',
    summary: 'Install the packages and compile your first schema.',
    group: 'Guide',
    sections: [
      {
        title: 'Requirements',
        bullets: [
          'Node.js 20.19 or newer (24 recommended).',
          'pnpm 11 or newer for the workspace. npm and yarn work for consuming the published packages.',
          'Angular 22.3+ for the Angular adapter, React 19+ for the React adapter.',
        ],
      },
      {
        title: 'Install the core',
        paragraphs: [
          'Preview releases are published under the next dist-tag. Install the engine first; the adapters depend on it.',
        ],
        code: `# pnpm
pnpm add @aliifsoftware/eav-core@next

# npm
npm install @aliifsoftware/eav-core@next

# yarn
yarn add @aliifsoftware/eav-core@next`,
      },
      {
        title: 'Add an adapter',
        paragraphs: [
          'Pick the adapter that matches your UI framework. Each adapter page starts with its own install command and a complete setup example.',
        ],
        links: [
          { label: 'Angular adapter', href: '/docs/angular', description: 'Signal Forms services, eav-form, eav-node, and collections.' },
          { label: 'React adapter', href: '/docs/react', description: 'EavForm, EavField, EavCollection, and hooks.' },
        ],
      },
      {
        title: 'Define a schema',
        paragraphs: [
          'A plain core schema is a map of paths to field definitions. Values seed the blackboard, rules derive other paths, and validations attach messages.',
        ],
        code: `const schema = {
  price: { value: 100 },
  qty: { value: 2 },
  total: { rule: 'price * qty' },
  note: {
    value: '',
    validations: [{ rule: 'required', message: 'Add a note' }],
  },
};`,
      },
      {
        title: 'Compile and mutate',
        paragraphs: [
          'compile() resolves dependencies and evaluates the initial state. Use setValue() for one change or batch() to group several changes into one ChangeSet.',
        ],
        code: `import { EavEngineWithValidation } from '@aliifsoftware/eav-core';

const engine = new EavEngineWithValidation();
engine.compile(schema);

engine.batch((dispatch) => {
  dispatch({ type: 'SET_VALUE', path: 'price', value: 120 });
  dispatch({ type: 'SET_VALUE', path: 'qty', value: 4 });
});

engine.getValue('total'); // 480
engine.validateAll(); // one result per validation rule`,
      },
      {
        title: 'Run the demos',
        paragraphs: ['The repository contains an invoice demo for each adapter. Both read the same authoring schema.'],
        code: `pnpm install
pnpm run demo:angular # http://localhost:4200
pnpm run demo:react   # http://localhost:4201`,
      },
    ],
  },
  {
    slug: 'core',
    title: 'Core engine',
    summary: 'Schema compilation, values, rules, validation, collections, history, and migrations.',
    group: 'Core',
    sections: [
      {
        title: 'Schema format',
        paragraphs: [
          'An authoring schema adds a version and UI metadata to the flat core schema. SchemaTransform converts it into a core schema, a UI schema, and a bidirectional path map. EavEngine.compile() accepts either form directly.',
        ],
        code: `const authoring = {
  version: '1.0',
  fields: {
    customerName: {
      type: 'text',
      value: '',
      ui: { label: 'Customer' },
      validations: [{ rule: 'required', message: 'Customer is required' }],
    },
    price: { type: 'number', value: 100, ui: { label: 'Price' } },
    qty: { type: 'number', value: 2, ui: { label: 'Quantity' } },
    total: { type: 'computed', rule: 'price * qty' },
    items: {
      type: 'collection',
      collection: { itemSchema: { description: { type: 'text', value: '' } } },
    },
  },
};`,
      },
      {
        title: 'Compiling',
        paragraphs: [
          'Compilation validates every expression, detects cycles, and builds the dependency graph. Register custom functions and validators before compiling; they are resolved by name.',
        ],
        bullets: [
          'compile(schema, options?): build the graph; options can stamp schemaVersion.',
          'isCompiled(): guard code that assumes a schema is present.',
          'lintSchema(schema): static checks for empty rules, syntax errors, and unknown dependencies.',
          'getSchema() and getSchemaVersion(): inspect what was compiled.',
        ],
        code: `import { ArityKind, EavEngine, lintSchema } from '@aliifsoftware/eav-core';

const engine = new EavEngine();
engine.registerFunction('DOUBLE', { kind: ArityKind.Exact, count: 1 }, ([value]) => Number(value) * 2);
engine.compile(schema, { schemaVersion: '1.0' });

lintSchema(schema); // { ok: boolean, issues: [...] }`,
      },
      {
        title: 'Values and transactions',
        paragraphs: [
          'Mutations go through commands. setValue() is shorthand for a SET_VALUE command; batch() groups commands so subscribers receive one ChangeSet. getValue() returns a value only for paths whose node kind is "value".',
        ],
        bullets: [
          'dispatch(command): send a single ActionCommand and receive a ChangeSet.',
          'execute(commands): run several commands in one transaction.',
          'subscribe(listener): observe ChangeSets; returns an unsubscribe function.',
          'getBlackboard().snapshot(): inspect raw value and error nodes.',
          'explain(path): report value, rule, dependencies, dependents, visibility, and validations.',
        ],
        code: `const unsubscribe = engine.subscribe((changeSet) => {
  console.log(changeSet.changes, changeSet.errors);
});

engine.setValue('qty', 5);
engine.getValue('total');

unsubscribe();`,
      },
      {
        title: 'Rules and functions',
        paragraphs: [
          'Rules are expressions over paths. They support arithmetic, comparisons, boolean operators, string literals, and a fixed set of built-in functions. Custom functions must be registered before compile().',
        ],
        table: {
          columns: ['Function', 'Arity', 'Purpose'],
          rows: [
            ['ABS', '1', 'Absolute value'],
            ['MIN / MAX', '1+', 'Minimum or maximum; supports collection wildcards'],
            ['ROUND', '1–2', 'Round to a number of decimal places'],
            ['SUM / COUNT / AVG', '1+', 'Aggregate arguments or a collection wildcard'],
            ['IF', '3', 'IF(condition, whenTrue, whenFalse)'],
            ['SQRT / POWER / MOD / CEIL / FLOOR', '1–2', 'Standard math operations'],
            ['CONCAT / CONTAINS', '1+ / 2', 'String concatenation and membership checks'],
          ],
        },
        code: `const schema = {
  items: {
    type: 'collection',
    collection: { itemSchema: { amount: { type: 'number', value: 0 } } },
  },
  subtotal: { rule: 'SUM(items[*].amount)' },
  shipping: { rule: 'IF(subtotal > 500, 0, 25)' },
  total: { rule: 'subtotal + shipping' },
};`,
      },
      {
        title: 'Validation',
        paragraphs: [
          'EavEngineWithValidation evaluates validation rules and exposes the results. Built-in rules cover required and email; any other expression can reference value to validate the field itself. Custom named validators are registered before compilation.',
        ],
        bullets: [
          'validateAll(): every ValidationResult in one pass.',
          'validateField(path) and validateFieldValue(path, value): check one field.',
          'getValidationState(path): last result for a path.',
          'subscribeToValidations(listener): react to validation changes.',
          'AsyncValidationService: debounced async validators with AbortController cancellation.',
        ],
        code: `import { EavEngineWithValidation } from '@aliifsoftware/eav-core';

const engine = new EavEngineWithValidation();
engine.registerValidator('iban', (value) => /^[A-Z]{2}\\d{2}/.test(String(value)));
engine.compile({
  iban: {
    value: '',
    validations: [
      { rule: 'required', message: 'IBAN is required' },
      { rule: 'iban', message: 'Enter a valid IBAN' },
      { rule: 'value.length > 8', message: 'IBAN is too short' },
    ],
  },
});

engine.validateAll();`,
      },
      {
        title: 'Collections',
        paragraphs: [
          'A collection node owns an item schema. appendItem() and removeItem() create or delete indexed paths and keep the graph consistent. Rules can aggregate items with wildcards.',
        ],
        code: `engine.appendItem('items', { description: 'Consulting', amount: 400 });
engine.appendItem('items', { description: 'Design', amount: 250 });

engine.getValue('items[0].description');
engine.removeItem('items', 1);`,
      },
      {
        title: 'History',
        paragraphs: [
          'EngineHistory snapshots exported state and restores it for undo and redo. Attach it once; every transaction is recorded until you clear the stack.',
        ],
        code: `import { EngineHistory } from '@aliifsoftware/eav-core';

const history = new EngineHistory(engine);
history.attach();

engine.setValue('qty', 5);
history.undo(); // restores the previous value
history.redo(); // reapplies the change
history.clear();`,
      },
      {
        title: 'Migrations',
        paragraphs: [
          'Persisted state includes its schema version. applyMigrations() walks a migration list and returns migrated state; renamePath(), ensureDefault(), and other helpers build the migration functions.',
        ],
        code: `import { applyMigrations, ensureDefault, renamePath } from '@aliifsoftware/eav-core';

const result = applyMigrations(
  exportedState,
  [
    { from: '1.0', to: '2.0', migrate: (state) => renamePath(state, 'oldPrice', 'price') },
    { from: '2.0', to: '2.1', migrate: (state) => ensureDefault(state, 'currency', 'USD') },
  ],
  '2.1',
  targetSchema,
);

engine.importState(result.state);`,
      },
      {
        title: 'Error codes',
        table: {
          columns: ['Code', 'Meaning'],
          rows: [
            ['COMPILE_INVALID_SYNTAX', 'An expression could not be parsed'],
            ['COMPILE_CYCLE_DETECTED', 'Rules form a circular dependency'],
            ['COMPILE_UNDEFINED_IDENTIFIER', 'A rule references an unknown path'],
            ['EVAL_UNDEFINED_RUNTIME_VALUE', 'A referenced path has no value at evaluation time'],
            ['EVAL_TYPE_MISMATCH', 'An operand or argument has the wrong type'],
            ['EVAL_DIVISION_BY_ZERO', 'Division or modulo by zero'],
            ['EVAL_UNKNOWN_FUNCTION', 'The function name is not registered'],
            ['EVAL_INVALID_ARGUMENTS', 'Wrong argument count or value'],
          ],
        },
      },
    ],
  },
  {
    slug: 'angular',
    title: 'Angular adapter',
    summary: 'Signal Forms services, form host, nodes, collections, and custom renderers.',
    group: 'Adapters',
    sections: [
      {
        title: 'Install',
        paragraphs: ['Install the engine and the Angular adapter from the next dist-tag.'],
        code: `# pnpm
pnpm add @aliifsoftware/eav-core@next @aliifsoftware/eav-angular@next

# npm
npm install @aliifsoftware/eav-core@next @aliifsoftware/eav-angular@next

# yarn
yarn add @aliifsoftware/eav-core@next @aliifsoftware/eav-angular@next`,
      },
      {
        title: 'Provide the form',
        paragraphs: [
          'provideEavForm() registers a form-scoped EavEngineService, EavFormService, and field registry. Put it in the providers of the component that declares <eav-form> so each form gets its own engine.',
        ],
        code: `import { Component } from '@angular/core';
import { provideEavForm } from '@aliifsoftware/eav-angular/runtime';

@Component({
  standalone: true,
  providers: provideEavForm(),
  template: '<eav-form [schema]="schema" />',
})
export class OrderFormComponent {
  schema = orderSchema;
}`,
      },
      {
        title: 'Form host and nodes',
        paragraphs: [
          'eav-form compiles the schema, hosts the Signal Form, and emits formReady, valueChange, statusChange, and submitted. eav-node renders a path recursively: object groups, collections, leaf controls, or computed displays. With no projected layout, eav-form renders the full schema tree automatically.',
        ],
        bullets: [
          'eav-node handles nesting by level and respects engine visibility rules.',
          'eav-field renders one control and resolves the field from the schema by fieldName.',
          'eav-field-shell supplies labels, required indicators, hints, and error messages.',
          'eav-collection renders a paginated table with add, remove, and clear actions.',
          '[eavVisibility] hides projected content using a visibility rule.',
        ],
        code: `<eav-form [schema]="schema">
  <eav-node path="customerName" />
  <eav-node path="items" />
</eav-form>

<eav-field fieldName="customerEmail" />
<eav-collection collectionPath="items" />`,
      },
      {
        title: 'Engine state in components',
        paragraphs: [
          'EavEngineService exposes signal selectors, so components never read blackboard nodes directly. onStateChange() registers an imperative callback and returns an unsubscribe function.',
        ],
        code: `readonly subtotal = this.engine.selectNumber('subtotal');
readonly customer = this.engine.selectString('customerName');
readonly items = computed(() => this.engine.collectionIndices('items'));

constructor() {
  this.unsub = this.engine.onStateChange(() => this.syncUi());
}`,
      },
      {
        title: 'Validation',
        paragraphs: [
          'EavFormService bridges engine validations into Signal Forms errors. required and email map to built-in errors; other rules call validateFieldValue(). Marking the form touched reveals errors without discarding the engine result.',
        ],
        bullets: [
          'metadata(REQUIRED) drives the asterisk in field shells.',
          'Warning-severity rules do not invalidate a field.',
          'isFieldVisibleSafe() treats engine visibility failures as visible.',
          'setReadonly() and setDisabled() switch the whole form state.',
        ],
      },
      {
        title: 'Custom renderers',
        paragraphs: [
          'provideEavFieldRenderers() maps a field type or a ui.component name to a component. The registry resolves the renderer before falling back to the built-in control.',
        ],
        code: `@Component({
  providers: [
    ...provideEavForm(),
    ...provideEavFieldRenderers({ currency: CurrencyFieldComponent }),
  ],
  template: '<eav-form [schema]="schema" />',
})
export class OrderFormComponent {}`,
      },
      {
        title: 'Entry points',
        bullets: [
          '@aliifsoftware/eav-angular: schema transform types and SchemaTransform re-exports.',
          '@aliifsoftware/eav-angular/runtime: services, components, directives, provideEavForm(), and provideEavFieldRenderers().',
          '@aliifsoftware/eav-angular/schema-transform: the transform entry point on its own.',
        ],
      },
    ],
  },
  {
    slug: 'react',
    title: 'React adapter',
    summary: 'Hooks, form context, and headless field and collection primitives.',
    group: 'Adapters',
    sections: [
      {
        title: 'Install',
        paragraphs: ['Install the engine and the React adapter from the next dist-tag.'],
        code: `# pnpm
pnpm add @aliifsoftware/eav-core@next @aliifsoftware/eav-react@next

# npm
npm install @aliifsoftware/eav-core@next @aliifsoftware/eav-react@next

# yarn
yarn add @aliifsoftware/eav-core@next @aliifsoftware/eav-react@next`,
      },
      {
        title: 'Form setup',
        paragraphs: [
          'EavForm compiles the schema, creates one engine, and shares it through context. It renders the form element and calls onValidSubmit only after validation succeeds. Use onInvalidSubmit to inspect field errors.',
        ],
        code: `import { EavField, EavForm } from '@aliifsoftware/eav-react';

<EavForm
  schema={invoiceSchema}
  onValidSubmit={(eav) => save(eav.exportState())}
  onInvalidSubmit={(_eav, summary) => console.log(summary.errorsByPath)}
>
  <EavField path="customerName" />
  <button type="submit">Save</button>
</EavForm>`,
      },
      {
        title: 'Fields',
        paragraphs: [
          'EavField is a controlled input bound to one path. It reads the authoring field for type, label, options, required state, and error text, and accepts overrides for the common cases.',
        ],
        bullets: [
          'Props: path, type, label, options, rows, renderer, and showErrorsOnTouchOnly.',
          'Errors render under the input; showErrorsOnTouchOnly defers them until edit or blur.',
          'A custom renderer receives path, field, engine, uiField, label, type, and options.',
        ],
        code: `<EavField path="customerName" />
<EavField path="invoiceDate" type="date" />
<EavField path="notes" rows={4} />`,
      },
      {
        title: 'Collections',
        paragraphs: [
          'EavCollection is headless. It supplies indices and helpers without imposing markup, so you can render a table, cards, or any other layout.',
        ],
        code: `<EavCollection path="items">
  {({ indices, itemPath, append, remove }) => (
    <>
      <button onClick={() => append({ description: 'New item' })}>Add</button>
      {indices.map((index) => (
        <div key={index}>
          <EavField path={itemPath(index, 'description')} label="" />
          <button onClick={() => remove(index)}>Remove</button>
        </div>
      ))}
    </>
  )}
</EavCollection>`,
      },
      {
        title: 'Hooks',
        paragraphs: [
          'useEavEngine owns an engine instance and exposes mutations, snapshots, validations, and visibility. useEavField binds a single path. useEngineVersion and subscribeEngine() support fine-grained subscriptions outside React state.',
        ],
        code: `const engine = useEavEngine(invoiceSchema);

engine.setValue('qty', 3);
engine.getValue('total');
engine.validations;

const field = useEavField(engine, 'customerName');
field.value;
field.error;
field.setValue('Acme');`,
      },
      {
        title: 'Validation',
        paragraphs: [
          'engine.validations contains every ValidationResult; a result is valid when errors is empty. The demo checks all results before finalizing an invoice.',
        ],
        bullets: [
          'visibility is a map of path to boolean from engine.visibility.',
          'subscribeEngine() and getEngineSnapshot() power external subscriptions.',
          'Custom validators are registered with engine.registerValidator() before compile.',
        ],
      },
      {
        title: 'Exports',
        bullets: [
          'Hooks: useEavEngine, useEavField, useEngineVersion, subscribeEngine, getEngineSnapshot.',
          'Components: EavForm, EavField, EavCollection, EavFormContext, useEavFormContext.',
          'Types: UseEavEngineResult, UseEavFieldResult, EavFieldProps, EavCollectionProps, renderer types.',
        ],
      },
    ],
  },
  {
    slug: 'api',
    title: 'API reference',
    summary: 'The classes, functions, and entry points you will use most.',
    group: 'Reference',
    sections: [
      {
        title: 'Core classes',
        table: {
          columns: ['Export', 'Responsibility'],
          rows: [
            ['EavEngine', 'Compile schemas, dispatch commands, read values, and inspect the graph'],
            ['EavEngineWithValidation', 'Engine plus synchronous validation and named validators'],
            ['SchemaTransform', 'Convert an authoring schema into core and UI schemas'],
            ['EngineHistory', 'Undo and redo over exported state snapshots'],
            ['AsyncValidationService', 'Debounced async validators with cancellation'],
            ['lintSchema', 'Static schema analysis with a list of issues'],
            ['applyMigrations / renamePath / ensureDefault', 'State migration helpers'],
          ],
        },
      },
      {
        title: 'Angular entry points',
        table: {
          columns: ['Entry point', 'Contents'],
          rows: [
            ['@aliifsoftware/eav-angular', 'Schema transform types and re-exports'],
            ['@aliifsoftware/eav-angular/runtime', 'Services, components, directives, providers'],
            ['@aliifsoftware/eav-angular/schema-transform', 'SchemaTransform on its own'],
          ],
        },
        bullets: [
          'Services: EavEngineService, EavFormService, EavFieldRegistryService.',
          'Components: EavFormComponent, EavNodeComponent, EavFieldComponent, EavFieldShellComponent, EavCollectionComponent.',
          'Providers: provideEavForm(), provideEavFieldRenderers().',
        ],
      },
      {
        title: 'React exports',
        bullets: [
          'useEavEngine, useEavField, useEngineVersion, subscribeEngine, getEngineSnapshot.',
          'EavForm, EavField, EavCollection, EavFormContext, useEavFormContext.',
          'UseEavEngineResult, UseEavFieldResult, EavFieldProps, EavCollectionProps, EavCustomFieldRendererProps.',
        ],
      },
      {
        title: 'Built-in functions',
        table: {
          columns: ['Function', 'Arity', 'Purpose'],
          rows: [
            ['ABS', '1', 'Absolute value'],
            ['MIN / MAX', '1+', 'Minimum or maximum, including collection wildcards'],
            ['ROUND', '1–2', 'Round to a number of decimal places'],
            ['SUM / COUNT / AVG', '1+', 'Aggregate arguments or a collection wildcard'],
            ['IF', '3', 'Conditional branch'],
            ['SQRT / POWER / MOD / CEIL / FLOOR', '1–2', 'Math operations'],
            ['CONCAT / CONTAINS', '1+ / 2', 'String operations'],
          ],
        },
      },
      {
        title: 'Error codes',
        table: {
          columns: ['Code', 'Meaning'],
          rows: [
            ['COMPILE_INVALID_SYNTAX', 'Expression syntax error during compilation'],
            ['COMPILE_CYCLE_DETECTED', 'Circular dependency between rules'],
            ['COMPILE_UNDEFINED_IDENTIFIER', 'Rule references an unknown field path'],
            ['EVAL_UNDEFINED_RUNTIME_VALUE', 'Referenced path has no value at evaluation time'],
            ['EVAL_TYPE_MISMATCH', 'Operand or argument type mismatch'],
            ['EVAL_DIVISION_BY_ZERO', 'Division or modulo by zero'],
            ['EVAL_UNKNOWN_FUNCTION', 'Function not found in the registry'],
            ['EVAL_INVALID_ARGUMENTS', 'Invalid argument count or value'],
          ],
        },
      },
      {
        title: 'Full reference',
        paragraphs: [
          'The repository API document is the source of truth for every signature and type. It is updated with each release.',
        ],
        links: [
          {
            label: 'API.md on GitHub',
            href: repo('API.md'),
            description: 'Complete signatures, types, and error codes.',
          },
          {
            label: 'Changelog',
            href: repo('CHANGELOG.md'),
            description: 'Changes in each published version.',
          },
        ],
      },
    ],
  },
  {
    slug: 'resources',
    title: 'Resources',
    summary: 'Repository documents, release notes, and support.',
    group: 'Reference',
    sections: [
      {
        title: 'Documentation',
        links: [
          { label: 'README', href: `${GITHUB_URL}#readme`, description: 'Project overview, quick start, and workspace scripts.' },
          { label: 'API reference', href: repo('API.md'), description: 'Every public signature and type.' },
          { label: 'Known limitations', href: repo('docs/LIMITATIONS.md'), description: 'Constraints and unsupported cases.' },
          { label: 'Changelog', href: repo('CHANGELOG.md'), description: 'Released changes by version.' },
          { label: 'Release guide', href: repo('docs/RELEASING.md'), description: 'Versioning, tags, and dist-tags.' },
          { label: 'Style guide', href: repo('STYLE_GUIDE.md'), description: 'Repository conventions and formatting rules.' },
        ],
      },
      {
        title: 'Project',
        links: [
          { label: 'Source code', href: GITHUB_URL, description: 'The full monorepo on GitHub.' },
          { label: 'Issues', href: `${GITHUB_URL}/issues`, description: 'Report a bug or request a feature.' },
          { label: 'License', href: repo('LICENSE'), description: 'MIT license text.' },
        ],
      },
      {
        title: 'Support',
        paragraphs: [
          'For usage questions, open an issue with a minimal schema and the result you expected. For defects, include the package version, the rule that failed, and the exported state if possible.',
        ],
      },
    ],
  },
];

import {
  ArityKind,
  AsyncValidationService,
  EngineHistory,
  HiddenValueBehavior,
  type EavTextResolver,
} from '@aliifsoftware/eav-core';
// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { memo, Profiler, useEffect, useMemo, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { EavCollection, EavField, EavForm, EavNode } from '../src/ui';
import { EavInputField } from '../src/ui/eav-input-field';
import { EavSelectField } from '../src/ui/eav-select-field';
import { EavTextareaField } from '../src/ui/eav-textarea-field';
import { useEavEngine } from '../src/use-eav-engine';

afterEach(cleanup);

describe('EavInputField', () => {
  it('commits null when a number input is cleared', () => {
    const onValueChange = vi.fn();
    const onRawDraftChange = vi.fn();

    render(
      <EavInputField
        id="qty"
        errorId="qty-error"
        type="number"
        required={false}
        hasError={false}
        error={undefined}
        value={5}
        onValueChange={onValueChange}
        rawDraft="5"
        onRawDraftChange={onRawDraftChange}
        onInteract={vi.fn()}
        rest={{}}
      />,
    );

    fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '' } });
    expect(onValueChange).toHaveBeenCalledWith(null);
    expect(onRawDraftChange).toHaveBeenCalledWith('');
  });

  it('uses exported eav design tokens in inline styles', () => {
    render(
      <EavInputField
        id="name"
        errorId="name-error"
        type="text"
        required={false}
        hasError={false}
        error={undefined}
        value="Ada"
        onValueChange={vi.fn()}
        rawDraft={null}
        onRawDraftChange={vi.fn()}
        onInteract={vi.fn()}
        rest={{}}
      />,
    );

    const input = screen.getByRole('textbox') as HTMLInputElement;
    expect(input.style.border).toContain('var(--eav-color-line)');
    expect(input.style.backgroundColor).toContain('var(--eav-color-surface)');
  });
});

describe('field blur tracking', () => {
  it('calls onInteract and onBlur for textarea', () => {
    const onInteract = vi.fn();
    const onBlur = vi.fn();

    render(
      <EavTextareaField
        id="notes"
        errorId="notes-error"
        required={false}
        hasError={false}
        error={undefined}
        value="text"
        onValueChange={vi.fn()}
        onInteract={onInteract}
        onBlur={onBlur}
      />,
    );

    fireEvent.blur(screen.getByRole('textbox'));
    expect(onInteract).toHaveBeenCalledTimes(1);
    expect(onBlur).toHaveBeenCalledTimes(1);
  });

  it('calls onInteract and onBlur for select', () => {
    const onInteract = vi.fn();
    const onBlur = vi.fn();

    render(
      <EavSelectField
        id="color"
        errorId="color-error"
        required={false}
        hasError={false}
        error={undefined}
        value="red"
        options={[
          { label: 'Red', value: 'red' },
          { label: 'Blue', value: 'blue' },
        ]}
        onValueChange={vi.fn()}
        onInteract={onInteract}
        onBlur={onBlur}
      />,
    );

    fireEvent.blur(screen.getByRole('combobox'));
    expect(onInteract).toHaveBeenCalledTimes(1);
    expect(onBlur).toHaveBeenCalledTimes(1);
  });
});

describe('EavForm submit gating', () => {
  it('calls onValidSubmit when the form is valid', async () => {
    const onValidSubmit = vi.fn();
    const onInvalidSubmit = vi.fn();

    const { container } = render(
      <EavForm
        schema={{ name: { value: 'Ada' } }}
        onValidSubmit={onValidSubmit}
        onInvalidSubmit={onInvalidSubmit}
      >
        <EavField path="name" label="Name" />
        <button type="submit">Save</button>
      </EavForm>,
    );

    fireEvent.submit(container.querySelector('form')!);
    await waitFor(() => expect(onValidSubmit).toHaveBeenCalledTimes(1));
    expect(onInvalidSubmit).not.toHaveBeenCalled();
  });

  it('calls onInvalidSubmit with an error summary when required fields are empty', async () => {
    const onValidSubmit = vi.fn();
    const onInvalidSubmit = vi.fn();

    const { container } = render(
      <EavForm
        schema={{
          name: {
            value: '',
            validations: [{ rule: 'required', message: 'Name is required' }],
          },
        }}
        onValidSubmit={onValidSubmit}
        onInvalidSubmit={onInvalidSubmit}
      >
        <EavField path="name" label="Name" />
        <button type="submit">Save</button>
      </EavForm>,
    );

    fireEvent.submit(container.querySelector('form')!);
    await waitFor(() => expect(onInvalidSubmit).toHaveBeenCalledTimes(1));
    expect(onValidSubmit).not.toHaveBeenCalled();
    expect(onInvalidSubmit.mock.calls[0]?.[1].errorsByPath.name).toContain('Name is required');
  });

  it('ignores a second submit while onValidSubmit is pending', async () => {
    let finishSubmit: (() => void) | undefined;
    const onValidSubmit = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          finishSubmit = resolve;
        }),
    );

    const { container } = render(
      <EavForm schema={{ name: { value: 'Ada' } }} onValidSubmit={onValidSubmit}>
        <EavField path="name" label="Name" />
        <button type="submit">Save</button>
      </EavForm>,
    );

    const form = container.querySelector('form');
    if (!form) throw new Error('Missing form element');
    fireEvent.submit(form);
    fireEvent.submit(form);
    await waitFor(() => expect(onValidSubmit).toHaveBeenCalledTimes(1));
    finishSubmit?.();
  });
});

describe('useEavEngine validation state', () => {
  it('surfaces resolved async failures through useEavEngine validations', async () => {
    function Harness() {
      const api = useEavEngine({ name: { value: 'bad' } });
      useEffect(() => {
        const service = new AsyncValidationService(api.validation, { debounceMs: 1 });
        api.validation.setAsyncValidationSource(service);
        service.registerAsyncValidator('name', async () => ({
          path: 'name',
          valid: false,
          message: 'Taken',
        }));
        void service.validateAsync('name', 'bad').then(() => api.setValue('name', 'bad'));
      }, []);
      const messages = api.validations
        .filter((result) => !result.valid)
        .flatMap((result) => result.errors.map((error) => error.message))
        .join(',');
      return <div data-testid="errors">{messages}</div>;
    }

    render(<Harness />);
    await waitFor(() => expect(screen.getByTestId('errors').textContent).toContain('Taken'));
  });
});

describe('EavNode', () => {
  it('renders nested object fields from the authoring schema', () => {
    render(
      <EavForm
        schema={{
          version: '1.0',
          fields: {
            group: {
              type: 'object',
              fields: {
                name: { type: 'text', value: 'Ada', ui: { label: 'Name' } },
              },
            },
          },
        }}
        onValidSubmit={() => {}}
      >
        <EavNode path="group" />
      </EavForm>,
    );

    expect(screen.getByLabelText('Name')).toBeTruthy();
  });

  it('renders fields for a collection declared with schemaRef', () => {
    render(
      <EavForm
        schema={{
          version: '1.0',
          fields: {
            lineItems: {
              type: 'collection',
              collection: { itemSchema: 'LineItem' },
            },
          },
        }}
        options={{
          schemaRegistry: {
            LineItem: {
              version: '1.0',
              fields: {
                amount: { type: 'number', value: 10, ui: { label: 'Amount' } },
              },
            },
          },
        }}
        onValidSubmit={() => {}}
      >
        <EavNode path="lineItems" />
      </EavForm>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(screen.getByLabelText('Amount')).toBeTruthy();
  });

  it('uses provided labels for collection buttons', () => {
    render(
      <EavForm
        schema={{
          version: '1.0',
          fields: {
            lineItems: {
              type: 'collection',
              collection: {
                itemSchema: {
                  version: '1.0',
                  fields: { amount: { type: 'number', value: 1 } },
                },
              },
            },
          },
        }}
        onValidSubmit={() => {}}
      >
        <EavNode path="lineItems" labels={{ add: 'Ekle', remove: 'Sil' }} />
      </EavForm>,
    );

    expect(screen.getByRole('button', { name: 'Ekle' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Ekle' }));
    expect(screen.getByRole('button', { name: 'Sil' })).toBeTruthy();
  });
});

describe('EavCollection transactional row identity and atomic clear', () => {
  it('exposes rows, resolveFieldPath, removeByKey, and executes clear() as one atomic transaction', () => {
    let emissions = 0;
    const holder: { history: EngineHistory | null } = { history: null };

    function CollectionHarness() {
      const eav = useEavEngine({
        items: { collection: { itemSchema: { name: { value: '' } } } },
      });

      useEffect(() => {
        const history = new EngineHistory(eav.engine);
        history.attach();
        holder.history = history;
        const unsub = eav.engine.subscribe(() => {
          emissions += 1;
        });
        return () => {
          unsub();
          history.detach();
        };
      }, [eav.engine]);

      return (
        <EavCollection engine={eav} path="items">
          {({ rows, indices, resolveFieldPath, append, removeByKey, clear }) => (
            <div>
              <button
                type="button"
                onClick={() => {
                  append({ name: 'Alpha' });
                  append({ name: 'Beta' });
                  append({ name: 'Gamma' });
                }}
              >
                seed
              </button>
              <button
                type="button"
                onClick={() => {
                  const first = rows[0];
                  if (first) removeByKey(first.key);
                }}
              >
                remove-first
              </button>
              <button type="button" onClick={clear}>
                clear-all
              </button>
              <button type="button" onClick={() => holder.history?.undo()}>
                undo
              </button>
              <span data-testid="summary">
                {rows
                  .map(
                    (row) =>
                      `${row.key}@${row.index}:${resolveFieldPath(row.key, 'name')}=${String(
                        eav.getValue(resolveFieldPath(row.key, 'name')),
                      )}`,
                  )
                  .join('|')}
              </span>
              <span data-testid="indices">{indices.join(',')}</span>
            </div>
          )}
        </EavCollection>
      );
    }

    render(<CollectionHarness />);

    fireEvent.click(screen.getByText('seed'));
    expect(screen.getByTestId('indices').textContent).toBe('0,1,2');
    const initialSummary = screen.getByTestId('summary').textContent ?? '';
    expect(initialSummary).toContain('items[0].name=Alpha');
    expect(initialSummary).toContain('items[1].name=Beta');
    expect(initialSummary).toContain('items[2].name=Gamma');

    // Removing index 0 via removeByKey preserves sparse indices 1 and 2
    fireEvent.click(screen.getByText('remove-first'));
    expect(screen.getByTestId('indices').textContent).toBe('1,2');
    const afterRemove = screen.getByTestId('summary').textContent ?? '';
    expect(afterRemove).not.toContain('Alpha');
    expect(afterRemove).toContain('items[1].name=Beta');
    expect(afterRemove).toContain('items[2].name=Gamma');

    // Atomic clear() emits exactly one ChangeSet and creates one history checkpoint
    const emissionsBeforeClear = emissions;
    const undoDepthBeforeClear = holder.history!.depth().undo;
    fireEvent.click(screen.getByText('clear-all'));
    expect(screen.getByTestId('indices').textContent).toBe('');
    expect(emissions).toBe(emissionsBeforeClear + 1);
    expect(holder.history!.depth().undo).toBe(undoDepthBeforeClear + 1);

    // Single undo restores both rows with exact keys and values
    fireEvent.click(screen.getByText('undo'));
    expect(screen.getByTestId('summary').textContent).toBe(afterRemove);
  });
});

describe('EavForm O(1) stable EavEngineContext isolation', () => {
  it('triggers zero extra renders in sibling EavField when an unrelated field changes', () => {
    let probeBRenders = 0;
    let fieldBCommits = 0;

    const ProbeA = memo(function ProbeA() {
      return <EavField path="a" label="Field A" />;
    });

    const ProbeB = memo(function ProbeB() {
      probeBRenders += 1;
      return (
        <Profiler
          id="field-b"
          onRender={() => {
            fieldBCommits += 1;
          }}
        >
          <EavField path="b" label="Field B" />
        </Profiler>
      );
    });

    render(
      <EavForm
        schema={{
          version: '1.0',
          fields: {
            a: { type: 'text', value: 'alpha', ui: { label: 'Field A' } },
            b: { type: 'text', value: 'beta', ui: { label: 'Field B' } },
          },
        }}
        onValidSubmit={() => {}}
      >
        <ProbeA />
        <ProbeB />
      </EavForm>,
    );

    expect(probeBRenders).toBe(1);
    expect(fieldBCommits).toBe(1);

    fireEvent.change(screen.getByLabelText('Field A'), { target: { value: 'alpha-updated' } });
    fireEvent.change(screen.getByLabelText('Field A'), { target: { value: 'alpha-again' } });

    expect((screen.getByLabelText('Field A') as HTMLInputElement).value).toBe('alpha-again');
    expect((screen.getByLabelText('Field B') as HTMLInputElement).value).toBe('beta');
    expect(probeBRenders).toBe(1);
    expect(fieldBCommits).toBe(1);
  });

  it('keeps EavNode visibility reactive through stable EavEngineContext', () => {
    render(
      <EavForm
        schema={{
          version: '1.0',
          fields: {
            showSecret: { type: 'checkbox', value: false, ui: { label: 'Show Secret' } },
            secret: {
              type: 'text',
              value: 'hidden-value',
              ui: { label: 'Secret' },
              visibility: {
                rule: 'showSecret == true',
                onHide: HiddenValueBehavior.Preserve,
              },
            },
          },
        }}
        onValidSubmit={() => {}}
      >
        <EavNode path="showSecret" />
        <EavNode path="secret" />
      </EavForm>,
    );

    expect(screen.queryByLabelText('Secret')).toBeNull();
    fireEvent.click(screen.getByLabelText('Show Secret'));
    expect(screen.getByLabelText('Secret')).toBeTruthy();
    fireEvent.click(screen.getByLabelText('Show Secret'));
    expect(screen.queryByLabelText('Secret')).toBeNull();
  });

  it('evaluates custom domain functions passed via EavForm options on initial render and edits', () => {
    render(
      <EavForm
        schema={{
          version: '1.0',
          fields: {
            wealth: { type: 'number', value: 1000, ui: { label: 'Wealth' } },
            due: { type: 'computed', rule: 'ZAKAT_DUE(wealth)', ui: { label: 'Due' } },
          },
        }}
        options={{
          functions: [
            {
              name: 'ZAKAT_DUE',
              arity: { kind: ArityKind.Exact, count: 1 },
              evaluate: ([val]) => Number(val) * 0.025,
            },
          ],
        }}
        onValidSubmit={() => {}}
      >
        <EavField path="wealth" />
        <EavField path="due" />
      </EavForm>,
    );

    expect(screen.getByText('25')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Wealth'), { target: { value: '2000' } });
    expect(screen.getByText('50')).toBeTruthy();
  });

  it('resolves localized labels, hints, errors, and option labels reactively via EavForm textResolver', () => {
    function LocalizedFormHarness() {
      const [locale, setLocale] = useState<'en' | 'ar'>('en');
      const textResolver = useMemo<EavTextResolver>(
        () => ({
          label(path, field) {
            if (locale === 'ar' && path === 'madhhab') return 'المذهب';
            if (locale === 'ar' && path === 'agreed') return 'موافق';
            return field.ui?.label;
          },
          hint(path, field) {
            if (locale === 'ar' && path === 'madhhab') return 'اختر المذهب';
            return field.ui?.hint;
          },
          error(messageOrCode) {
            if (locale === 'ar' && messageOrCode === 'err.required') return 'مطلوب';
            return messageOrCode;
          },
          option(value, fallback) {
            if (locale === 'ar' && value === 'hanafi') return 'حنفي';
            return fallback;
          },
        }),
        [locale],
      );

      return (
        <div>
          <button type="button" onClick={() => setLocale((l) => (l === 'en' ? 'ar' : 'en'))}>
            toggle-locale
          </button>
          <EavForm
            schema={{
              version: '1.0',
              fields: {
                madhhab: {
                  type: 'select',
                  value: '',
                  validations: [{ rule: 'required', message: 'err.required' }],
                  ui: {
                    label: 'School',
                    hint: 'Choose a school',
                    options: [
                      { label: 'Select...', value: '' },
                      { label: 'Hanafi', value: 'hanafi' },
                    ],
                  },
                },
                agreed: {
                  type: 'checkbox',
                  value: false,
                  ui: { label: 'Agreed', hint: 'Confirm terms' },
                },
              },
            }}
            textResolver={textResolver}
            onValidSubmit={() => {}}
          >
            <EavNode path="madhhab" />
            <EavField path="agreed" />
          </EavForm>
        </div>
      );
    }

    render(<LocalizedFormHarness />);

    expect(screen.getByLabelText(/School/)).toBeTruthy();
    expect(screen.getByText('Hanafi')).toBeTruthy();
    expect(screen.getByText('err.required')).toBeTruthy();
    expect(screen.getByLabelText('Agreed')).toBeTruthy();
    expect(screen.getByText('Confirm terms')).toBeTruthy();

    fireEvent.click(screen.getByText('toggle-locale'));

    expect(screen.getByLabelText(/المذهب/)).toBeTruthy();
    expect(screen.getByText('حنفي')).toBeTruthy();
    expect(screen.getByText('مطلوب')).toBeTruthy();
    expect(screen.getByLabelText('موافق')).toBeTruthy();

    // Selecting a valid value hides error and reveals the localized hint
    fireEvent.change(screen.getByLabelText(/المذهب/), { target: { value: 'hanafi' } });
    expect(screen.queryByText('مطلوب')).toBeNull();
    expect(screen.getByText('اختر المذهب')).toBeTruthy();
  });
});

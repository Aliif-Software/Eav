import { AsyncValidationService } from '@aliifsoftware/eav-core';
// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useEffect } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { EavField, EavForm, EavNode } from '../src/ui';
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
        const service = new AsyncValidationService(api.engine, { debounceMs: 1 });
        api.engine.setAsyncValidationSource(service);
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

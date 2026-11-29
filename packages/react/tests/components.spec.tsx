// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { EavField, EavForm, EavNode } from '../src/ui';
import { EavInputField } from '../src/ui/eav-input-field';
import { EavSelectField } from '../src/ui/eav-select-field';
import { EavTextareaField } from '../src/ui/eav-textarea-field';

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
});

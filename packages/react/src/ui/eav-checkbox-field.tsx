import type { FocusEventHandler, InputHTMLAttributes } from 'react';

import { RequiredMark, fieldStyle } from './eav-field-parts';

export interface EavCheckboxFieldProps {
  id: string;
  errorId: string;
  describedBy?: string | undefined;
  label: string;
  required: boolean;
  hasError: boolean;
  error: string | undefined;
  checked: boolean;
  onValueChange: (value: boolean) => void;
  onInteract: () => void;
  onBlur?: FocusEventHandler<HTMLInputElement> | undefined;
  rest: InputHTMLAttributes<HTMLInputElement>;
}

export function EavCheckboxField({
  id,
  errorId,
  describedBy,
  label,
  required,
  hasError,
  error,
  checked,
  onValueChange,
  onInteract,
  onBlur,
  rest,
}: EavCheckboxFieldProps) {
  return (
    <label
      htmlFor={id}
      style={{ ...fieldStyle, flexDirection: 'row', alignItems: 'center', gap: 8 }}
    >
      <input
        id={id}
        type="checkbox"
        checked={checked}
        onChange={(event) => {
          onInteract();
          onValueChange(event.target.checked);
        }}
        onBlur={(event) => {
          onInteract();
          onBlur?.(event);
        }}
        required={required}
        aria-required={required}
        aria-invalid={hasError}
        aria-describedby={describedBy}
        {...rest}
      />
      <span>
        {label}
        {required ? <RequiredMark /> : null}
      </span>
      {hasError && error ? (
        <span id={errorId} role="alert" style={{ color: 'var(--eav-color-danger)', fontSize: 12 }}>
          {error}
        </span>
      ) : null}
    </label>
  );
}

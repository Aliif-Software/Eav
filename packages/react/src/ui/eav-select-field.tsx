import type { EngineValue } from '@aliifsoftware/eav-core';
import type { FocusEventHandler } from 'react';

import { FieldError, FieldLabel, fieldStyle, inputStyle } from './eav-field-parts';
import type { EavSelectOption } from './eav-field.types';

export interface EavSelectFieldProps {
  id: string;
  errorId: string;
  describedBy?: string | undefined;
  label?: string | undefined;
  required: boolean;
  hasError: boolean;
  error: string | undefined;
  value: EngineValue | undefined;
  options?: EavSelectOption[] | undefined;
  disabled?: boolean | undefined;
  onValueChange: (value: EngineValue) => void;
  onInteract: () => void;
  onBlur?: FocusEventHandler<HTMLInputElement> | undefined;
}

export function EavSelectField({
  id,
  errorId,
  describedBy,
  label,
  required,
  hasError,
  error,
  value,
  options,
  disabled,
  onValueChange,
  onInteract,
  onBlur,
}: EavSelectFieldProps) {
  const displayValue = value === null || value === undefined ? '' : String(value);
  return (
    <label htmlFor={id} style={fieldStyle}>
      <FieldLabel label={label} required={required} />
      <select
        id={id}
        style={inputStyle}
        value={displayValue}
        onChange={(event) => {
          onInteract();
          const raw = event.target.value;
          const matched = (options ?? []).find((option) => String(option.value) === raw);
          onValueChange(matched ? matched.value : raw);
        }}
        onBlur={(event) => {
          onInteract();
          onBlur?.(event as unknown as Parameters<NonNullable<typeof onBlur>>[0]);
        }}
        aria-invalid={hasError}
        aria-describedby={describedBy}
        disabled={disabled}
        required={required}
        aria-required={required}
      >
        {(options ?? []).map((option) => (
          <option key={String(option.value)} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      {hasError && error ? <FieldError id={errorId} message={error} /> : null}
    </label>
  );
}

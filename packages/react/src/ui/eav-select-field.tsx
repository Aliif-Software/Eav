import type { EngineValue } from '@aliifsoftware/eav-core';
import type { FocusEventHandler } from 'react';

import { FieldError, FieldHint, FieldLabel, fieldStyle, inputStyle } from './eav-field-parts';
import type { EavSelectOption } from './eav-field.types';

export interface EavSelectFieldProps {
  id: string;
  errorId: string;
  hintId?: string | undefined;
  describedBy?: string | undefined;
  label?: string | undefined;
  hint?: string | undefined;
  required: boolean;
  hasError: boolean;
  error: string | undefined;
  value: EngineValue | undefined;
  options?: EavSelectOption[] | undefined;
  disabled?: boolean | undefined;
  onValueChange: (value: EngineValue) => void;
  onInteract: () => void;
  onBlur?: FocusEventHandler<HTMLElement> | undefined;
}

export function EavSelectField({
  id,
  errorId,
  hintId,
  describedBy,
  label,
  hint,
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
    <div style={fieldStyle}>
      {label ? (
        <label htmlFor={id}>
          <FieldLabel label={label} required={required} />
        </label>
      ) : null}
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
          onBlur?.(event);
        }}
        aria-invalid={hasError}
        aria-describedby={describedBy}
        disabled={disabled}
        required={required}
        aria-required={required}
      >
        {(options ?? []).map((option) => (
          <option
            key={`${typeof option.value}:${String(option.value)}`}
            value={String(option.value)}
          >
            {option.label}
          </option>
        ))}
      </select>
      {hasError && error ? (
        <FieldError id={errorId} message={error} />
      ) : hint && hintId ? (
        <FieldHint id={hintId} message={hint} />
      ) : null}
    </div>
  );
}

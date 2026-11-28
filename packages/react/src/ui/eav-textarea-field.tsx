import type { EngineValue } from '@aliifsoftware/eav-core';
import type { FocusEventHandler } from 'react';

import { FieldError, FieldLabel, fieldStyle, inputStyle } from './eav-field-parts';

export interface EavTextareaFieldProps {
  id: string;
  errorId: string;
  describedBy?: string | undefined;
  label?: string | undefined;
  required: boolean;
  hasError: boolean;
  error: string | undefined;
  value: EngineValue | undefined;
  rows?: number | undefined;
  disabled?: boolean | undefined;
  readOnly?: boolean | undefined;
  onValueChange: (value: EngineValue) => void;
  onInteract: () => void;
  onBlur?: FocusEventHandler<HTMLInputElement> | undefined;
}

export function EavTextareaField({
  id,
  errorId,
  describedBy,
  label,
  required,
  hasError,
  error,
  value,
  rows,
  disabled,
  readOnly,
  onValueChange,
  onInteract,
  onBlur,
}: EavTextareaFieldProps) {
  return (
    <label htmlFor={id} style={fieldStyle}>
      <FieldLabel label={label} required={required} />
      <textarea
        id={id}
        style={inputStyle}
        value={value === null || value === undefined ? '' : String(value)}
        onChange={(event) => {
          onInteract();
          onValueChange(event.target.value);
        }}
        onBlur={(event) => {
          onInteract();
          onBlur?.(event as unknown as Parameters<NonNullable<typeof onBlur>>[0]);
        }}
        aria-invalid={hasError}
        aria-describedby={describedBy}
        rows={rows}
        disabled={disabled}
        readOnly={readOnly}
        required={required}
        aria-required={required}
      />
      {hasError && error ? <FieldError id={errorId} message={error} /> : null}
    </label>
  );
}

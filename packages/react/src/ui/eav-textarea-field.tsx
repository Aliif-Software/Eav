import type { EngineValue } from '@aliifsoftware/eav-core';
import type { FocusEventHandler } from 'react';

import { FieldError, FieldHint, FieldLabel, fieldStyle, inputStyle } from './eav-field-parts';

export interface EavTextareaFieldProps {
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
  rows?: number | undefined;
  disabled?: boolean | undefined;
  readOnly?: boolean | undefined;
  onValueChange: (value: EngineValue) => void;
  onInteract: () => void;
  onBlur?: FocusEventHandler<HTMLElement> | undefined;
}

export function EavTextareaField({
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
  rows,
  disabled,
  readOnly,
  onValueChange,
  onInteract,
  onBlur,
}: EavTextareaFieldProps) {
  return (
    <div style={fieldStyle}>
      {label ? (
        <label htmlFor={id}>
          <FieldLabel label={label} required={required} />
        </label>
      ) : null}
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
          onBlur?.(event);
        }}
        aria-invalid={hasError}
        aria-describedby={describedBy}
        rows={rows}
        disabled={disabled}
        readOnly={readOnly}
        required={required}
        aria-required={required}
      />
      {hasError && error ? (
        <FieldError id={errorId} message={error} />
      ) : hint && hintId ? (
        <FieldHint id={hintId} message={hint} />
      ) : null}
    </div>
  );
}

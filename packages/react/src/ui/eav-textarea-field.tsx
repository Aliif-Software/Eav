import type { EngineValue } from '@aliifsoftware/eav-core';

import { FieldError, FieldLabel, fieldStyle, inputStyle } from './eav-field-parts';
import type { EavSelectOption } from './eav-field.types';

export interface EavTextareaFieldProps {
  id: string;
  errorId: string;
  describedBy?: string | undefined;
  label?: string | undefined;
  required: boolean;
  hasError: boolean;
  error: string | undefined;
  value: EngineValue | undefined;
  options?: EavSelectOption[] | undefined;
  rows?: number | undefined;
  disabled?: boolean | undefined;
  readOnly?: boolean | undefined;
  onValueChange: (value: EngineValue) => void;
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
  options,
  rows,
  disabled,
  readOnly,
  onValueChange,
}: EavTextareaFieldProps) {
  return (
    <label htmlFor={id} style={fieldStyle}>
      <FieldLabel label={label} required={required} />
      <textarea
        id={id}
        style={inputStyle}
        value={value === null || value === undefined ? '' : String(value)}
        onChange={(event) => {
          const raw = event.target.value;
          const matched = (options ?? []).find((opt) => String(opt.value) === raw);
          onValueChange(matched ? matched.value : raw);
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

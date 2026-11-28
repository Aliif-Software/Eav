import type { EngineValue } from '@aliifsoftware/eav-core';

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
          const raw = event.target.value;
          const matched = (options ?? []).find((opt) => String(opt.value) === raw);
          onValueChange(matched ? matched.value : raw);
        }}
        aria-invalid={hasError}
        aria-describedby={describedBy}
        disabled={disabled}
        required={required}
        aria-required={required}
      >
        {(options ?? []).map((opt) => (
          <option key={String(opt.value)} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>
      {hasError && error ? <FieldError id={errorId} message={error} /> : null}
    </label>
  );
}

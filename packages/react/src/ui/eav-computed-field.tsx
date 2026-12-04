import type { EngineValue } from '@aliifsoftware/eav-core';

import { FieldError, FieldHint, FieldLabel, fieldStyle, inputStyle } from './eav-field-parts';

export interface EavComputedFieldProps {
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
  path: string;
}

export function EavComputedField({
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
  path,
}: EavComputedFieldProps) {
  return (
    <div style={fieldStyle}>
      <FieldLabel label={label} required={required} />
      <output
        id={id}
        data-eav-computed={path}
        aria-invalid={hasError}
        aria-describedby={describedBy}
        style={{ ...inputStyle, backgroundColor: 'var(--eav-color-surface-hover, ButtonFace)' }}
      >
        {value === null || value === undefined ? '' : String(value)}
      </output>
      {hasError && error ? (
        <FieldError id={errorId} message={error} />
      ) : hint && hintId ? (
        <FieldHint id={hintId} message={hint} />
      ) : null}
    </div>
  );
}

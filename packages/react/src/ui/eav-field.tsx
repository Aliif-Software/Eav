import type { EngineValue } from '@eav/core';
import { useEffect, useState, type CSSProperties, type InputHTMLAttributes } from 'react';

import type { UseEavEngineResult } from '../use-eav-engine';
import { useEavField } from '../use-eav-field';

export type EavFieldType =
  | 'text'
  | 'number'
  | 'email'
  | 'checkbox'
  | 'date'
  | 'textarea'
  | 'select'
  | 'computed';

export interface EavSelectOption {
  label: string;
  value: string | number;
}

export interface EavFieldProps extends Omit<
  InputHTMLAttributes<HTMLInputElement>,
  'value' | 'onChange' | 'type'
> {
  engine: UseEavEngineResult;
  path: string;
  label?: string;
  type?: EavFieldType;
  options?: EavSelectOption[];
  rows?: number;
}

const fieldStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 4,
  marginBottom: 12,
};

const inputStyle: CSSProperties = {
  padding: '8px 10px',
  borderRadius: 6,
  border: '1px solid #d0d5dd',
  fontSize: 14,
};

const errorStyle: CSSProperties = {
  color: '#b42318',
  fontSize: 12,
  margin: 0,
};

/** Minimal controlled field bound to an EAV engine path. */
export function EavField({
  engine,
  path,
  label,
  type = 'text',
  options,
  rows,
  id,
  ...rest
}: EavFieldProps) {
  const field = useEavField(engine, path);
  const [rawDraft, setRawDraft] = useState<string | null>(null);

  useEffect(() => {
    if (type !== 'number' || rawDraft === null) return;
    if (typeof field.value === 'number') {
      if (rawDraft === '' || Number(rawDraft) !== field.value) {
        setRawDraft(null);
      }
    }
  }, [type, field.value, rawDraft]);

  if (!field.visible) return null;

  const sanitizedPath = path.replace(/[^a-zA-Z0-9_-]/g, '-');
  const inputId = id ?? `eav-field-${sanitizedPath}`;
  const errorId = `${inputId}-error`;
  const hasError = Boolean(field.error);
  const describedBy = hasError ? errorId : undefined;

  if (type === 'checkbox') {
    return (
      <label
        htmlFor={inputId}
        style={{ ...fieldStyle, flexDirection: 'row', alignItems: 'center', gap: 8 }}
      >
        <input
          id={inputId}
          type="checkbox"
          checked={Boolean(field.value)}
          onChange={(e) => field.setValue(e.target.checked)}
          aria-invalid={hasError}
          aria-describedby={describedBy}
          {...rest}
        />
        <span>{label ?? path}</span>
        {field.error ? (
          <span id={errorId} role="alert" style={errorStyle}>
            {field.error}
          </span>
        ) : null}
      </label>
    );
  }

  if (type === 'computed') {
    return (
      <div style={fieldStyle}>
        {label ? <span style={{ fontSize: 13, color: '#475467' }}>{label}</span> : null}
        <output
          id={inputId}
          data-eav-computed={path}
          aria-invalid={hasError}
          aria-describedby={describedBy}
          style={{ ...inputStyle, background: '#f8fafc', color: '#0f172a' }}
        >
          {field.value === null || field.value === undefined ? '' : String(field.value)}
        </output>
        {field.error ? (
          <p id={errorId} role="alert" style={errorStyle}>
            {field.error}
          </p>
        ) : null}
      </div>
    );
  }

  if (type === 'select') {
    return (
      <label htmlFor={inputId} style={fieldStyle}>
        {label ? <span style={{ fontSize: 13, color: '#475467' }}>{label}</span> : null}
        <select
          id={inputId}
          style={inputStyle}
          disabled={rest.disabled}
          value={field.value === null || field.value === undefined ? '' : String(field.value)}
          onChange={(e) => {
            const raw = e.target.value;
            const matched = options?.find((o) => String(o.value) === raw);
            field.setValue(matched !== undefined ? matched.value : raw);
          }}
          aria-invalid={hasError}
          aria-describedby={describedBy}
        >
          {(options ?? []).map((opt) => (
            <option key={String(opt.value)} value={String(opt.value)}>
              {opt.label}
            </option>
          ))}
        </select>
        {field.error ? (
          <p id={errorId} role="alert" style={errorStyle}>
            {field.error}
          </p>
        ) : null}
      </label>
    );
  }

  if (type === 'textarea') {
    return (
      <label htmlFor={inputId} style={fieldStyle}>
        {label ? <span style={{ fontSize: 13, color: '#475467' }}>{label}</span> : null}
        <textarea
          id={inputId}
          style={inputStyle}
          rows={rows}
          disabled={rest.disabled}
          placeholder={rest.placeholder}
          value={field.value === null || field.value === undefined ? '' : String(field.value)}
          onChange={(e) => field.setValue(e.target.value)}
          aria-invalid={hasError}
          aria-describedby={describedBy}
        />
        {field.error ? (
          <p id={errorId} role="alert" style={errorStyle}>
            {field.error}
          </p>
        ) : null}
      </label>
    );
  }

  const displayValue =
    type === 'number' && rawDraft !== null
      ? typeof field.value === 'number' && (rawDraft === '' || Number(rawDraft) !== field.value)
        ? String(field.value)
        : rawDraft
      : field.value === null || field.value === undefined
        ? ''
        : String(field.value);

  return (
    <label htmlFor={inputId} style={fieldStyle}>
      {label ? <span style={{ fontSize: 13, color: '#475467' }}>{label}</span> : null}
      <input
        id={inputId}
        style={inputStyle}
        type={type}
        value={displayValue}
        onChange={(e) => {
          const raw = e.target.value;
          if (type === 'number') {
            setRawDraft(raw);
            if (raw === '') {
              field.setValue('' as EngineValue);
              return;
            }
            const n = Number(raw);
            field.setValue(Number.isNaN(n) ? raw : n);
          } else {
            field.setValue(raw);
          }
        }}
        aria-invalid={hasError}
        aria-describedby={describedBy}
        {...rest}
      />
      {field.error ? (
        <p id={errorId} role="alert" style={errorStyle}>
          {field.error}
        </p>
      ) : null}
    </label>
  );
}

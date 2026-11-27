import type { EngineValue } from '@eav/core';
import { useState, type CSSProperties, type ComponentType, type InputHTMLAttributes } from 'react';

import type { UseEavEngineResult } from '../use-eav-engine';
import { useEavField } from '../use-eav-field';
import { useEavFormContext, type EavCustomFieldRendererProps } from './eav-form';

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
  /** Engine instance; optional when rendered inside `<EavForm>`. */
  engine?: UseEavEngineResult;
  path: string;
  label?: string;
  type?: EavFieldType | (string & {});
  options?: EavSelectOption[];
  rows?: number;
  /** Custom component override for this specific field. */
  renderer?: ComponentType<EavCustomFieldRendererProps>;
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

/**
 * Controlled field bound to an EAV engine path. Resolves engine and pluggable custom renderers from
 * `<EavForm>` context or explicit props.
 */
export function EavField({
  engine: engineProp,
  path,
  label: labelProp,
  type: typeProp,
  options: optionsProp,
  rows,
  renderer,
  id,
  ...rest
}: EavFieldProps) {
  const formCtx = useEavFormContext();
  const engine = engineProp ?? formCtx?.engine;
  if (!engine) {
    throw new Error(
      `EavField at "${path}" requires either an engine prop or an enclosing <EavForm>.`,
    );
  }

  const uiField = engine.resolveUiField(path);
  const type = typeProp ?? (uiField?.type as EavFieldType | undefined) ?? 'text';
  const label = labelProp ?? uiField?.ui?.label;
  const options = optionsProp ?? (uiField?.ui?.options as EavSelectOption[] | undefined);

  const field = useEavField(engine, path);
  const [rawDraft, setRawDraft] = useState<string | null>(null);

  if (!field.visible) return null;

  const CustomRenderer =
    renderer ??
    (uiField?.ui?.component ? formCtx?.renderers?.[uiField.ui.component] : undefined) ??
    formCtx?.renderers?.[type];

  if (CustomRenderer) {
    return (
      <CustomRenderer
        path={path}
        field={field}
        engine={engine}
        {...(uiField ? { uiField } : {})}
        {...(label !== undefined ? { label } : {})}
        type={type}
        {...(options ? { options } : {})}
        {...(rest.disabled !== undefined ? { disabled: rest.disabled } : {})}
        {...(rest.readOnly !== undefined ? { readOnly: rest.readOnly } : {})}
      />
    );
  }

  const safeId = path.replace(/[^a-zA-Z0-9_-]/g, '_');
  const inputId = id ?? `eav-field-${safeId}`;
  const errorId = `${inputId}-error`;
  const hasError = !!field.error;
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
        {hasError ? (
          <span id={errorId} role="alert" style={errorStyle}>
            {field.error}
          </span>
        ) : null}
      </label>
    );
  }

  if (type === 'computed') {
    const displayValue =
      field.value === null || field.value === undefined ? '' : String(field.value);
    return (
      <div style={fieldStyle}>
        {label ? <span style={{ fontSize: 13, color: '#475467' }}>{label}</span> : null}
        <output
          id={inputId}
          data-eav-computed={path}
          aria-invalid={hasError}
          aria-describedby={describedBy}
          style={{ ...inputStyle, backgroundColor: '#f9fafb' }}
        >
          {displayValue}
        </output>
        {hasError ? (
          <p id={errorId} role="alert" style={errorStyle}>
            {field.error}
          </p>
        ) : null}
      </div>
    );
  }

  if (type === 'textarea') {
    const displayValue =
      field.value === null || field.value === undefined ? '' : String(field.value);
    return (
      <label htmlFor={inputId} style={fieldStyle}>
        {label ? <span style={{ fontSize: 13, color: '#475467' }}>{label}</span> : null}
        <textarea
          id={inputId}
          style={inputStyle}
          value={displayValue}
          onChange={(e) => {
            const raw = e.target.value;
            const matched = (options ?? []).find((opt) => String(opt.value) === raw);
            field.setValue(matched ? matched.value : raw);
          }}
          aria-invalid={hasError}
          aria-describedby={describedBy}
          rows={rows}
          disabled={rest.disabled}
          readOnly={rest.readOnly}
          required={rest.required}
        />
        {hasError ? (
          <p id={errorId} role="alert" style={errorStyle}>
            {field.error}
          </p>
        ) : null}
      </label>
    );
  }

  if (type === 'select') {
    const displayValue =
      field.value === null || field.value === undefined ? '' : String(field.value);
    return (
      <label htmlFor={inputId} style={fieldStyle}>
        {label ? <span style={{ fontSize: 13, color: '#475467' }}>{label}</span> : null}
        <select
          id={inputId}
          style={inputStyle}
          value={displayValue}
          onChange={(e) => {
            const raw = e.target.value;
            const matched = (options ?? []).find((opt) => String(opt.value) === raw);
            field.setValue(matched ? matched.value : raw);
          }}
          aria-invalid={hasError}
          aria-describedby={describedBy}
          disabled={rest.disabled}
          required={rest.required}
        >
          {(options ?? []).map((opt) => (
            <option key={String(opt.value)} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
        {hasError ? (
          <p id={errorId} role="alert" style={errorStyle}>
            {field.error}
          </p>
        ) : null}
      </label>
    );
  }

  let displayValue: string;
  if (type === 'number' && rawDraft !== null) {
    if (
      rawDraft === '' &&
      (field.value === '' || field.value === null || field.value === undefined)
    ) {
      displayValue = '';
    } else if (
      rawDraft !== '' &&
      typeof field.value === 'number' &&
      Number(rawDraft) === field.value
    ) {
      displayValue = rawDraft;
    } else {
      displayValue = field.value === null || field.value === undefined ? '' : String(field.value);
    }
  } else {
    displayValue = field.value === null || field.value === undefined ? '' : String(field.value);
  }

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
            if (raw === '') {
              setRawDraft('');
              field.setValue('' as EngineValue);
              return;
            }
            const parsed = Number(raw);
            setRawDraft(raw);
            field.setValue(Number.isNaN(parsed) ? (raw as EngineValue) : parsed);
          } else {
            field.setValue(raw);
          }
        }}
        aria-invalid={hasError}
        aria-describedby={describedBy}
        {...rest}
      />
      {hasError ? (
        <p id={errorId} role="alert" style={errorStyle}>
          {field.error}
        </p>
      ) : null}
    </label>
  );
}

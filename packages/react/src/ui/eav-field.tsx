import { ValidationRuleName } from '@aliifsoftware/eav-core';
import { useState } from 'react';

import { useEavField } from '../use-eav-field';
import { EavCheckboxField } from './eav-checkbox-field';
import { EavComputedField } from './eav-computed-field';
import type { EavFieldProps, EavFieldType, EavSelectOption } from './eav-field.types';
import { useEavFormContext } from './eav-form';
import { EavInputField } from './eav-input-field';
import { EavSelectField } from './eav-select-field';
import { EavTextareaField } from './eav-textarea-field';

export type { EavFieldProps, EavFieldType, EavSelectOption } from './eav-field.types';

/**
 * Controlled field bound to an EAV engine path. Resolves engine, field type, required state and
 * pluggable renderers, then delegates to a focused input renderer.
 */
export function EavField({
  engine: engineProp,
  path,
  label: labelProp,
  type: typeProp,
  options: optionsProp,
  rows,
  showErrorsOnTouchOnly = false,
  renderer,
  id,
  onBlur,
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
  const isRequired =
    uiField?.validations?.some(
      (v) =>
        v.rule.trim() === ValidationRuleName.Required ||
        v.rule.trim() === ValidationRuleName.RequiredTrue,
    ) ?? false;

  const field = useEavField(engine, path);
  const [interacted, setInteracted] = useState(false);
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
  const shouldGateErrors = showErrorsOnTouchOnly && !interacted && !formCtx?.submitted;
  const hasError = !!field.error && !shouldGateErrors;
  const describedBy = hasError ? errorId : undefined;
  const onInteract = () => setInteracted(true);

  const common = {
    id: inputId,
    errorId,
    describedBy,
    label,
    required: rest.required ?? isRequired,
    hasError,
    error: field.error,
  };

  if (type === 'checkbox') {
    return (
      <EavCheckboxField
        {...common}
        label={label ?? path}
        checked={Boolean(field.value)}
        onValueChange={field.setValue}
        onInteract={onInteract}
        onBlur={onBlur}
        rest={rest}
      />
    );
  }

  if (type === 'computed') {
    return <EavComputedField {...common} value={field.value} path={path} />;
  }

  if (type === 'textarea') {
    return (
      <EavTextareaField
        {...common}
        value={field.value}
        rows={rows}
        disabled={rest.disabled}
        readOnly={rest.readOnly}
        onValueChange={field.setValue}
        onInteract={onInteract}
        onBlur={onBlur}
      />
    );
  }

  if (type === 'select') {
    return (
      <EavSelectField
        {...common}
        value={field.value}
        options={options}
        disabled={rest.disabled}
        onValueChange={field.setValue}
        onInteract={onInteract}
        onBlur={onBlur}
      />
    );
  }

  return (
    <EavInputField
      {...common}
      type={type}
      value={field.value}
      onValueChange={field.setValue}
      rawDraft={rawDraft}
      onRawDraftChange={setRawDraft}
      onInteract={onInteract}
      onBlur={onBlur}
      rest={rest}
    />
  );
}

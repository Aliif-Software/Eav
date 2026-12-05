import { ValidationRuleName } from '@aliifsoftware/eav-core';
import { useId, useState, type ComponentType } from 'react';

import { useEavEngineSubscription, type UseEavEngineResult } from '../use-eav-engine';
import { useEavField } from '../use-eav-field';
import { EavCheckboxField } from './eav-checkbox-field';
import { EavComputedField } from './eav-computed-field';
import type { EavFieldProps, EavFieldType, EavSelectOption } from './eav-field.types';
import {
  useEavEngineContext,
  useEavFormContext,
  useEavFormSubmitted,
  useEavTextResolver,
  type EavCustomFieldRendererProps,
} from './eav-form';
import { EavInputField } from './eav-input-field';
import { EavSelectField } from './eav-select-field';
import { EavTextareaField } from './eav-textarea-field';

export type { EavFieldProps, EavFieldType, EavSelectOption } from './eav-field.types';

interface EavCustomFieldBridgeProps extends Omit<EavCustomFieldRendererProps, 'engine'> {
  CustomRenderer: ComponentType<EavCustomFieldRendererProps>;
}

interface EavSubscribedCustomFieldProps extends EavCustomFieldBridgeProps {
  readonly lifecycle: UseEavEngineResult;
}

function EavSubscribedCustomField({
  CustomRenderer,
  lifecycle,
  ...props
}: EavSubscribedCustomFieldProps) {
  const subscribedEngine = useEavEngineSubscription(lifecycle);
  return <CustomRenderer {...props} engine={subscribedEngine} />;
}

/** Isolates whole-engine subscription strictly to custom renderers inside <EavForm>. */
function EavCustomFieldBridge({ CustomRenderer, ...props }: EavCustomFieldBridgeProps) {
  const formCtx = useEavFormContext();
  if (!formCtx) {
    throw new Error(
      `EavField custom renderer at "${props.path}" requires either an engine prop or an enclosing <EavForm>.`,
    );
  }
  return (
    <EavSubscribedCustomField
      {...props}
      CustomRenderer={CustomRenderer}
      lifecycle={formCtx.engine}
    />
  );
}

function normalizeUiOptions(
  options: Array<{ label: string; value: string | number | boolean }> | undefined,
): EavSelectOption[] | undefined {
  if (!options) return undefined;
  return options.map((option) => ({
    label: option.label,
    value: option.value,
  }));
}

/**
 * Controlled field bound to an EAV engine path. Resolves engine, field type, required state,
 * optional localized text, and pluggable renderers, then delegates to a focused input renderer.
 */
export function EavField({
  engine: engineProp,
  path,
  label: labelProp,
  hint: hintProp,
  type: typeProp,
  options: optionsProp,
  rows,
  textResolver: textResolverProp,
  showErrorsOnTouchOnly = false,
  renderer,
  id,
  onBlur,
  ...rest
}: EavFieldProps) {
  const engineCtx = useEavEngineContext();
  const contextTextResolver = useEavTextResolver();
  const submitted = useEavFormSubmitted();
  const textResolver = textResolverProp ?? contextTextResolver;
  const rawEngine = engineProp ? engineProp.engine : engineCtx?.engine;
  const validation = engineProp ? engineProp.validation : engineCtx?.validation;
  const resolveUiField = engineProp ? engineProp.resolveUiField : engineCtx?.resolveUiField;
  if (!rawEngine || !resolveUiField) {
    throw new Error(
      `EavField at "${path}" requires either an engine prop or an enclosing <EavForm>.`,
    );
  }

  const uiField = resolveUiField(path);
  const type = typeProp ?? (uiField?.type as EavFieldType | undefined) ?? 'text';
  const label =
    labelProp ??
    (uiField && textResolver?.label ? textResolver.label(path, uiField) : undefined) ??
    uiField?.ui?.label;
  const hint =
    hintProp ??
    (uiField && textResolver?.hint ? textResolver.hint(path, uiField) : undefined) ??
    uiField?.ui?.hint;
  const rawOptions = optionsProp ?? normalizeUiOptions(uiField?.ui?.options);
  const resolveOption = textResolver?.option;
  const options =
    rawOptions && resolveOption
      ? rawOptions.map((option) => ({
          ...option,
          label: resolveOption(option.value, option.label, path) ?? option.label,
        }))
      : rawOptions;
  const isRequired =
    uiField?.validations?.some(
      (v) =>
        v.rule.trim() === ValidationRuleName.Required ||
        v.rule.trim() === ValidationRuleName.RequiredTrue,
    ) ?? false;

  const field = useEavField(rawEngine, path, validation);
  const generatedId = useId();
  const [interacted, setInteracted] = useState(false);
  const [rawDraft, setRawDraft] = useState<string | null>(null);

  if (!field.visible) return null;

  const resolvedError =
    field.error && uiField && textResolver?.error
      ? (textResolver.error(field.error, path, uiField) ?? field.error)
      : field.error;

  const CustomRenderer =
    renderer ??
    (uiField?.ui?.component ? engineCtx?.renderers?.[uiField.ui.component] : undefined) ??
    engineCtx?.renderers?.[type];

  if (CustomRenderer) {
    const resolvedField =
      resolvedError === field.error ? field : { ...field, error: resolvedError };
    const customProps = {
      path,
      field: resolvedField,
      ...(uiField ? { uiField } : {}),
      ...(label !== undefined ? { label } : {}),
      ...(hint !== undefined ? { hint } : {}),
      type,
      ...(options ? { options } : {}),
      ...(rest.disabled !== undefined ? { disabled: rest.disabled } : {}),
      ...(rest.readOnly !== undefined ? { readOnly: rest.readOnly } : {}),
    };
    if (engineProp) {
      return <CustomRenderer {...customProps} engine={engineProp} />;
    }
    return <EavCustomFieldBridge {...customProps} CustomRenderer={CustomRenderer} />;
  }

  const safeId = path.replace(/[^a-zA-Z0-9_-]/g, '_');
  const inputId = id ?? `${generatedId}-eav-field-${safeId}`;
  const errorId = `${inputId}-error`;
  const hintId = `${inputId}-hint`;
  const shouldGateErrors = showErrorsOnTouchOnly && !interacted && !submitted;
  const hasError = !!resolvedError && !shouldGateErrors;
  const describedBy = hasError ? errorId : hint ? hintId : undefined;
  const onInteract = () => setInteracted(true);

  const common = {
    id: inputId,
    errorId,
    hintId,
    describedBy,
    label,
    hint,
    required: rest.required ?? isRequired,
    hasError,
    error: resolvedError,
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

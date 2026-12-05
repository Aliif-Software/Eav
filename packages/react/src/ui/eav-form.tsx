import type {
  AuthoringField,
  AuthoringSchema,
  EavEngine,
  EavSchema,
  EavTextResolver,
  EavValidation,
  ValidationSummary,
} from '@aliifsoftware/eav-core';
import {
  createContext,
  useContext,
  useMemo,
  useRef,
  useState,
  type ComponentType,
  type FormEvent,
  type ReactNode,
} from 'react';

import {
  useEavEngineLifecycle,
  useEavEngineSubscription,
  type UseEavEngineOptions,
  type UseEavEngineResult,
} from '../use-eav-engine';
import type { UseEavFieldResult } from '../use-eav-field';

export type { EavTextResolver } from '@aliifsoftware/eav-core';

export interface EavCustomFieldRendererProps {
  path: string;
  field: UseEavFieldResult;
  engine: UseEavEngineResult;
  uiField?: AuthoringField;
  label?: string;
  hint?: string;
  type: string;
  options?: Array<{ label: string; value: string | number | boolean }>;
  disabled?: boolean;
  readOnly?: boolean;
}

export type EavFieldRendererMap = Record<string, ComponentType<EavCustomFieldRendererProps>>;

export interface EavEngineContextValue {
  readonly engine: EavEngine;
  readonly validation: EavValidation;
  readonly resolveUiField: UseEavEngineResult['resolveUiField'];
  readonly renderers?: EavFieldRendererMap;
}

export const EavEngineContext = createContext<EavEngineContextValue | null>(null);

export function useEavEngineContext(): EavEngineContextValue | null {
  return useContext(EavEngineContext);
}

export const EavFormSubmitContext = createContext<boolean>(false);

export function useEavFormSubmitted(): boolean {
  return useContext(EavFormSubmitContext);
}

export const EavTextResolverContext = createContext<EavTextResolver | undefined>(undefined);

export function useEavTextResolver(): EavTextResolver | undefined {
  return useContext(EavTextResolverContext);
}

export interface EavFormContextValue {
  engine: UseEavEngineResult;
  renderers?: EavFieldRendererMap;
  submitted: boolean;
}

export const EavFormContext = createContext<EavFormContextValue | null>(null);

export function useEavFormContext(): EavFormContextValue | null {
  return useContext(EavFormContext);
}

export interface EavFormProps {
  schema: EavSchema | AuthoringSchema;
  options?: UseEavEngineOptions;
  renderers?: EavFieldRendererMap;
  /** Optional localized text resolver for labels, hints, validation errors, and option labels. */
  textResolver?: EavTextResolver;
  children: ((api: UseEavEngineResult) => ReactNode) | ReactNode;
  onValidSubmit: (api: UseEavEngineResult) => void | Promise<void>;
  onInvalidSubmit?: (api: UseEavEngineResult, summary: ValidationSummary) => void;
  className?: string;
}

function EavFormRenderProp({
  lifecycle,
  render,
}: {
  lifecycle: UseEavEngineResult;
  render: (api: UseEavEngineResult) => ReactNode;
}) {
  const subscribed = useEavEngineSubscription(lifecycle);
  return <>{render(subscribed)}</>;
}

/** Form shell that owns one useEavEngine instance and verifies validity before submitting. */
export function EavForm({
  schema,
  options,
  renderers,
  textResolver,
  children,
  onValidSubmit,
  onInvalidSubmit,
  className,
}: EavFormProps) {
  const api = useEavEngineLifecycle(schema, options);
  const [submitted, setSubmitted] = useState(false);
  const submittingRef = useRef(false);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (submittingRef.current) return;
    submittingRef.current = true;
    setSubmitted(true);
    try {
      const summary = await api.validation.getValidationSummary();
      if (summary.ready) {
        await onValidSubmit(api);
        return;
      }
      onInvalidSubmit?.(api, summary);
    } finally {
      submittingRef.current = false;
    }
  };

  const engineContextValue = useMemo<EavEngineContextValue>(
    () => ({
      engine: api.engine,
      validation: api.validation,
      resolveUiField: api.resolveUiField,
      ...(renderers ? { renderers } : {}),
    }),
    [api.engine, api.validation, api.resolveUiField, renderers],
  );
  const contextValue = useMemo<EavFormContextValue>(
    () => ({
      engine: api,
      submitted,
      ...(renderers ? { renderers } : {}),
    }),
    [api, submitted, renderers],
  );
  const renderedChildren =
    typeof children === 'function' ? (
      <EavFormRenderProp lifecycle={api} render={children} />
    ) : (
      children
    );

  return (
    <EavEngineContext.Provider value={engineContextValue}>
      <EavTextResolverContext.Provider value={textResolver}>
        <EavFormSubmitContext.Provider value={submitted}>
          <EavFormContext.Provider value={contextValue}>
            <form className={className} onSubmit={handleSubmit} noValidate>
              {renderedChildren}
            </form>
          </EavFormContext.Provider>
        </EavFormSubmitContext.Provider>
      </EavTextResolverContext.Provider>
    </EavEngineContext.Provider>
  );
}

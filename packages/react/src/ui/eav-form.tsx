import type {
  AuthoringField,
  AuthoringSchema,
  CompileOptions,
  EavSchema,
  SchemaTransformOptions,
  ValidationSummary,
} from '@aliifsoftware/eav-core';
import {
  createContext,
  useContext,
  useRef,
  useState,
  type ComponentType,
  type FormEvent,
  type ReactNode,
} from 'react';

import { useEavEngine, type UseEavEngineResult } from '../use-eav-engine';
import type { UseEavFieldResult } from '../use-eav-field';

export interface EavCustomFieldRendererProps {
  path: string;
  field: UseEavFieldResult;
  engine: UseEavEngineResult;
  uiField?: AuthoringField;
  label?: string;
  type: string;
  options?: Array<{ label: string; value: string | number }>;
  disabled?: boolean;
  readOnly?: boolean;
}

export type EavFieldRendererMap = Record<string, ComponentType<EavCustomFieldRendererProps>>;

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
  options?: CompileOptions & SchemaTransformOptions;
  renderers?: EavFieldRendererMap;
  children: ((api: UseEavEngineResult) => ReactNode) | ReactNode;
  onValidSubmit: (api: UseEavEngineResult) => void | Promise<void>;
  onInvalidSubmit?: (api: UseEavEngineResult, summary: ValidationSummary) => void;
  className?: string;
}

/** Form shell that owns one useEavEngine instance and verifies validity before submitting. */
export function EavForm({
  schema,
  options,
  renderers,
  children,
  onValidSubmit,
  onInvalidSubmit,
  className,
}: EavFormProps) {
  const api = useEavEngine(schema, options);
  const [submitted, setSubmitted] = useState(false);
  const submittingRef = useRef(false);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (submittingRef.current) return;
    submittingRef.current = true;
    setSubmitted(true);
    try {
      const summary = await api.engine.getValidationSummary();
      if (summary.valid) {
        await onValidSubmit(api);
        return;
      }
      onInvalidSubmit?.(api, summary);
    } finally {
      submittingRef.current = false;
    }
  };

  const contextValue: EavFormContextValue = {
    engine: api,
    submitted,
    ...(renderers ? { renderers } : {}),
  };
  const renderedChildren = typeof children === 'function' ? children(api) : children;

  return (
    <EavFormContext.Provider value={contextValue}>
      <form className={className} onSubmit={handleSubmit} noValidate>
        {renderedChildren}
      </form>
    </EavFormContext.Provider>
  );
}

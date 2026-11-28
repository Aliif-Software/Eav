import type {
  AuthoringField,
  AuthoringSchema,
  CompileOptions,
  EavSchema,
  SchemaTransformOptions,
} from '@aliifsoftware/eav-core';
import {
  createContext,
  useContext,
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
  /** Pluggable custom field renderers keyed by field type or `ui.component`. */
  renderers?: EavFieldRendererMap;
  children: ((api: UseEavEngineResult) => ReactNode) | ReactNode;
  onSubmit?: (api: UseEavEngineResult) => void;
  className?: string;
}

/**
 * Form shell that owns one `useEavEngine` instance, provides `EavFormContext` (engine + pluggable
 * renderers + submitted state), and supports both render-prop children and standard JSX children.
 */
export function EavForm({
  schema,
  options,
  renderers,
  children,
  onSubmit,
  className,
}: EavFormProps) {
  const api = useEavEngine(schema, options);
  const [submitted, setSubmitted] = useState(false);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    onSubmit?.(api);
  };

  const contextValue: EavFormContextValue = {
    engine: api,
    submitted,
    ...(renderers ? { renderers } : {}),
  };

  const ctxInternal = EavFormContext as unknown as { _currentValue?: EavFormContextValue | null };
  const prevValue = ctxInternal._currentValue ?? null;
  ctxInternal._currentValue = contextValue;
  const renderedChildren = typeof children === 'function' ? children(api) : children;
  ctxInternal._currentValue = prevValue;

  return (
    <EavFormContext.Provider value={contextValue}>
      <form className={className} onSubmit={handleSubmit} noValidate>
        {renderedChildren}
      </form>
    </EavFormContext.Provider>
  );
}

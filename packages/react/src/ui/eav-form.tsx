import type { EavSchema } from '@eav/core';
import type { FormEvent, ReactNode } from 'react';

import { useEavEngine, type UseEavEngineResult } from '../use-eav-engine';

export interface EavFormProps {
  schema: EavSchema;
  children: (api: UseEavEngineResult) => ReactNode;
  onSubmit?: (api: UseEavEngineResult) => void;
  className?: string;
}

/** Form shell that owns one `useEavEngine` instance and render-props it to children. */
export function EavForm({ schema, children, onSubmit, className }: EavFormProps) {
  const api = useEavEngine(schema);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    onSubmit?.(api);
  };

  return (
    <form className={className} onSubmit={handleSubmit} noValidate>
      {children(api)}
    </form>
  );
}

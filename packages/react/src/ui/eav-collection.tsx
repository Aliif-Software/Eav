import { listCollectionIndices, type EngineValue } from '@aliifsoftware/eav-core';
import type { ReactNode } from 'react';

import type { UseEavEngineResult } from '../use-eav-engine';
import { useEavFormContext } from './eav-form';

export interface EavCollectionRenderProps {
  /** Concrete item indices present in the collection (sorted ascending). */
  indices: number[];
  /** Build canonical item field path, e.g. `items[0].quantity`. */
  itemPath: (index: number, fieldKey: string) => string;
  /** Append a new row to the collection with optional initial overrides. */
  append: (overrides?: Record<string, EngineValue>) => void;
  /** Remove the row at `index`. */
  remove: (index: number) => void;
  /** Remove all rows in the collection. */
  clear: () => void;
}

export interface EavCollectionProps {
  /** Engine instance; optional when rendered inside `<EavForm>`. */
  engine?: UseEavEngineResult;
  /** Collection root path, e.g. `"items"`. */
  path: string;
  children: (api: EavCollectionRenderProps) => ReactNode;
}

/**
 * Headless collection orchestrator for `@aliifsoftware/eav-react`. Exposes active item indices and
 * `append` / `remove` / `clear` helpers without imposing table markup.
 */
export function EavCollection({ engine: engineProp, path, children }: EavCollectionProps) {
  const formCtx = useEavFormContext();
  const engine = engineProp ?? formCtx?.engine;
  if (!engine) {
    throw new Error(
      `EavCollection at "${path}" requires either an engine prop or an enclosing <EavForm>.`,
    );
  }

  // Subscribe to snapshot changes via engine.snapshot
  void engine.snapshot;
  const indices = engine.compiled ? listCollectionIndices(engine.engine.getSchema(), path) : [];

  const itemPath = (index: number, fieldKey: string) => `${path}[${index}].${fieldKey}`;
  const append = (overrides?: Record<string, EngineValue>) => {
    engine.appendItem(path, overrides);
  };
  const remove = (index: number) => {
    engine.removeItem(path, index);
  };
  const clear = () => {
    const descending = [...indices].sort((a, b) => b - a);
    for (const idx of descending) {
      engine.removeItem(path, idx);
    }
  };

  return <>{children({ indices, itemPath, append, remove, clear })}</>;
}

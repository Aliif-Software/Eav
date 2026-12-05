import { CommandOrigin, CommandType, type EngineValue } from '@aliifsoftware/eav-core';
import type { ReactNode } from 'react';

import { publishIfUnpublishedChange, type EavCollectionRow } from '../engine-version';
import { useEavCollection } from '../use-eav-collection';
import type { EavEngineSource } from '../use-eav-field';
import { useEavEngineContext } from './eav-form';

export interface EavCollectionRenderProps {
  /** Transactional collection rows with stable keys and concrete engine indices. */
  rows: readonly EavCollectionRow[];
  /** Concrete item indices present in the collection (sorted ascending). */
  indices: number[];
  /** Build canonical item field path from a stable row key, or '' if the row was deleted. */
  resolveFieldPath: (rowKey: string, fieldKey: string) => string;
  /** Build canonical item field path, e.g. `items[0].quantity`. */
  itemPath: (index: number, fieldKey: string) => string;
  /** Append a new row to the collection with optional initial overrides. */
  append: (overrides?: Record<string, EngineValue>) => void;
  /** Remove the row at `index`. */
  remove: (index: number) => void;
  /** Remove the row identified by its stable `rowKey`. */
  removeByKey: (rowKey: string) => void;
  /** Remove all rows in the collection in one atomic transaction. */
  clear: () => void;
}

export interface EavCollectionProps {
  /** Engine instance; optional when rendered inside `<EavForm>`. */
  engine?: EavEngineSource;
  /** Collection root path, e.g. `"items"`. */
  path: string;
  children: (api: EavCollectionRenderProps) => ReactNode;
}

/**
 * Headless collection orchestrator for `@aliifsoftware/eav-react`. Exposes core transactional rows,
 * sparse-index-safe path resolution, and atomic `append` / `remove` / `removeByKey` / `clear`
 * helpers without imposing table markup.
 */
export function EavCollection({ engine: engineProp, path, children }: EavCollectionProps) {
  const engineCtx = useEavEngineContext();
  const rawEngine = engineProp
    ? 'engine' in engineProp
      ? engineProp.engine
      : engineProp
    : engineCtx?.engine;
  if (!rawEngine) {
    throw new Error(
      `EavCollection at "${path}" requires either an engine prop or an enclosing <EavForm>.`,
    );
  }

  const validation = engineProp
    ? 'engine' in engineProp
      ? 'validation' in engineProp
        ? engineProp.validation
        : engineProp
      : undefined
    : engineCtx?.validation;
  const { rows, resolveFieldPath, append, removeAt, removeByKey } = useEavCollection(
    rawEngine,
    path,
  );
  const indices = rows.map((row) => row.index);
  const itemPath = (index: number, fieldKey: string) => `${path}[${index}].${fieldKey}`;
  const clear = () => {
    const descending = [...indices].sort((a, b) => b - a);
    if (descending.length === 0) return;
    const changeSet = rawEngine.batch((dispatch) => {
      for (const idx of descending) {
        dispatch({
          type: CommandType.RemoveItem,
          path,
          index: idx,
          origin: CommandOrigin.User,
        });
      }
    });
    publishIfUnpublishedChange(rawEngine, changeSet, validation);
  };

  return (
    <>
      {children({
        rows,
        indices,
        resolveFieldPath,
        itemPath,
        append,
        remove: removeAt,
        removeByKey,
        clear,
      })}
    </>
  );
}

import type { UseEavEngineResult } from '../use-eav-engine';
import { useEavField } from '../use-eav-field';
import { EavCollection } from './eav-collection';
import { EavField } from './eav-field';
import type { EavFieldType } from './eav-field.types';
import { useEavEngineContext } from './eav-form';

export interface EavNodeLabels {
  readonly add: string;
  readonly remove: string;
}

export interface EavNodeProps {
  path: string;
  engine?: UseEavEngineResult;
  labels?: EavNodeLabels;
}

const DEFAULT_NODE_LABELS: EavNodeLabels = { add: 'Add', remove: 'Remove' };

/**
 * Recursive schema renderer. Reads the resolved authoring schema from the engine and renders
 * objects, collections, and leaf fields without duplicating schema knowledge in the page.
 */
export function EavNode({ path, engine: engineProp, labels }: EavNodeProps) {
  const engineCtx = useEavEngineContext();
  const rawEngine = engineProp ? engineProp.engine : engineCtx?.engine;
  const resolveUiField = engineProp ? engineProp.resolveUiField : engineCtx?.resolveUiField;
  const nodeLabels = labels ?? DEFAULT_NODE_LABELS;
  if (!rawEngine || !resolveUiField) {
    throw new Error(`EavNode at "${path}" requires an engine prop or an enclosing <EavForm>.`);
  }

  const { visible } = useEavField(rawEngine, path);
  const field = resolveUiField(path);
  if (!field || !visible) return null;

  const engineProps = engineProp ? { engine: engineProp } : {};

  if (field.collection) {
    const itemSchema = field.collection.itemSchema;
    return (
      <EavCollection {...engineProps} path={path}>
        {({ rows, resolveFieldPath, append, removeByKey }) => (
          <>
            <button type="button" onClick={() => append()}>
              {nodeLabels.add}
            </button>
            {rows.map((row) => (
              <div key={row.key}>
                {itemSchema && typeof itemSchema === 'object'
                  ? Object.keys(itemSchema.fields).map((key) => (
                      <EavNode
                        key={key}
                        {...engineProps}
                        path={resolveFieldPath(row.key, key)}
                        labels={nodeLabels}
                      />
                    ))
                  : null}
                <button type="button" onClick={() => removeByKey(row.key)}>
                  {nodeLabels.remove}
                </button>
              </div>
            ))}
          </>
        )}
      </EavCollection>
    );
  }

  if (field.fields) {
    return (
      <>
        {Object.keys(field.fields).map((key) => (
          <EavNode key={key} {...engineProps} path={`${path}.${key}`} labels={nodeLabels} />
        ))}
      </>
    );
  }

  return <EavField {...engineProps} path={path} type={field.type as EavFieldType} />;
}

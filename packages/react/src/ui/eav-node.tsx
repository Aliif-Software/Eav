import type { AuthoringField } from '@aliifsoftware/eav-core';

import type { UseEavEngineResult } from '../use-eav-engine';
import { EavCollection } from './eav-collection';
import { EavField } from './eav-field';
import type { EavFieldType, EavSelectOption } from './eav-field.types';
import { useEavFormContext } from './eav-form';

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

function authoringOptions(field: AuthoringField): EavSelectOption[] | undefined {
  const options = field.ui?.options;
  if (!options) return undefined;
  return options.map((option) => ({
    label: option.label,
    value: typeof option.value === 'boolean' ? String(option.value) : option.value,
  }));
}

/**
 * Recursive schema renderer. Reads the resolved authoring schema from the engine and renders
 * objects, collections, and leaf fields without duplicating schema knowledge in the page.
 */
export function EavNode({ path, engine: engineProp, labels }: EavNodeProps) {
  const formContext = useEavFormContext();
  const engine = engineProp ?? formContext?.engine;
  const nodeLabels = labels ?? DEFAULT_NODE_LABELS;
  if (!engine) {
    throw new Error(`EavNode at "${path}" requires an engine prop or an enclosing <EavForm>.`);
  }

  const field = engine.resolveUiField(path);
  if (!field || engine.visibility[path] === false) return null;

  if (field.collection) {
    const itemSchema = field.collection.itemSchema;
    return (
      <EavCollection engine={engine} path={path}>
        {({ indices, itemPath, append, remove }) => (
          <>
            <button type="button" onClick={() => append()}>
              {nodeLabels.add}
            </button>
            {indices.map((index) => (
              <div key={index}>
                {itemSchema && typeof itemSchema === 'object'
                  ? Object.keys(itemSchema.fields).map((key) => (
                      <EavNode
                        key={key}
                        engine={engine}
                        path={itemPath(index, key)}
                        labels={nodeLabels}
                      />
                    ))
                  : null}
                <button type="button" onClick={() => remove(index)}>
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
          <EavNode key={key} engine={engine} path={`${path}.${key}`} labels={nodeLabels} />
        ))}
      </>
    );
  }

  const options = authoringOptions(field);
  return (
    <EavField
      engine={engine}
      path={path}
      type={field.type as EavFieldType}
      {...(field.ui?.label !== undefined ? { label: field.ui.label } : {})}
      {...(options !== undefined ? { options } : {})}
    />
  );
}

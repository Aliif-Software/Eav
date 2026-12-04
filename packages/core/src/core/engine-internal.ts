import type { ASTNode, ParseResult } from '../parser/ast';
import type {
  ChangeSet,
  EavField,
  EavSchema,
  EngineLogger,
  EngineValue,
  EvalResult,
  ValueNode,
} from './model';

/**
 * Internal symbol seam for composed core runtimes (such as `EavValidation`) to observe engine
 * lifecycle events and run read-only field expression queries without subclassing `EavEngine`. Not
 * exported from the public package entrypoint.
 */
export const ENGINE_INTERNAL_HOST: unique symbol = Symbol('eav.internalHost');

export interface EngineLifecycleObserver {
  onCompile?(schema: Readonly<EavSchema>): void;
  onFieldCompiled?(path: string, field: EavField): void;
  onFieldRemoved?(path: string): void;
  onSchemaRestored?(schema: Readonly<EavSchema>): void;
  onRollback?(): void;
  onBeforeImportState?(): void;
  onBeforeEmit?(changeSet: ChangeSet): void;
  onAfterSilentCommit?(changeSet: ChangeSet): void;
  onDestroy?(): void;
}

export interface EngineInternalHost {
  attachLifecycleObserver(observer: EngineLifecycleObserver): () => void;
  parseExpression(expression: string): ParseResult;
  evaluateFieldExpression(
    path: string,
    ast: ASTNode,
    rawDependencies: readonly string[],
    valueOverride?: EngineValue,
  ): EvalResult<EngineValue>;
  getRawBlackboardNode(path: string): ValueNode | undefined;
  getReadonlySchema(): Readonly<EavSchema>;
  getLogger(): EngineLogger;
}

export interface EngineWithInternalHost {
  readonly [ENGINE_INTERNAL_HOST]: EngineInternalHost;
}

export function getEngineInternalHost(engine: object): EngineInternalHost {
  const host = (engine as Partial<EngineWithInternalHost>)[ENGINE_INTERNAL_HOST];
  if (!host) {
    throw new Error('Expected an EavEngine instance with internal host support');
  }
  return host;
}

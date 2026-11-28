import type { EngineValue, EavField } from './value';

export type CommandOrigin = 'USER' | 'SYSTEM' | 'AI';

export interface BaseCommand {
  path: string;
  origin?: CommandOrigin;
}

export interface SetValueCommand extends BaseCommand {
  type: 'SET_VALUE';
  payload: EngineValue;
}

export interface DeleteCommand extends BaseCommand {
  type: 'DELETE';
}

export interface ResetCommand extends BaseCommand {
  type: 'RESET';
  payload?: {
    scope?: 'PATH' | 'SUBTREE';
    mode?: 'TO_SCHEMA_DEFAULT' | 'DELETE';
  };
}

export interface PatchMetadataCommand extends BaseCommand {
  type: 'PATCH_METADATA';
  payload: Partial<Pick<EavField, 'value' | 'rule' | 'precision' | 'validations' | 'visibility'>>;
}

export interface AppendItemCommand extends BaseCommand {
  type: 'APPEND_ITEM';
  payload?: Record<string, EngineValue>;
}

export interface RemoveItemCommand extends BaseCommand {
  type: 'REMOVE_ITEM';
  index: number;
}

export type ActionCommand =
  | SetValueCommand
  | DeleteCommand
  | ResetCommand
  | PatchMetadataCommand
  | AppendItemCommand
  | RemoveItemCommand;

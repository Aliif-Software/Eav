import {
  CommandType,
  type CommandOrigin,
  type FieldMetadataKey,
  type ResetMode,
  type ResetScope,
} from '../../constants';
import type { EngineValue, EavField } from './value';

export interface BaseCommand {
  path: string;
  origin?: CommandOrigin;
}

export interface SetValueCommand extends BaseCommand {
  type: typeof CommandType.SetValue;
  payload: EngineValue;
}

export interface DeleteCommand extends BaseCommand {
  type: typeof CommandType.Delete;
}

export interface ResetCommand extends BaseCommand {
  type: typeof CommandType.Reset;
  payload?: {
    scope?: ResetScope;
    mode?: ResetMode;
  };
}

export type PatchMetadataPayload = {
  [K in FieldMetadataKey]?: EavField[K] | undefined;
};

export interface PatchMetadataCommand extends BaseCommand {
  type: typeof CommandType.PatchMetadata;
  payload: PatchMetadataPayload;
}

export interface AppendItemCommand extends BaseCommand {
  type: typeof CommandType.AppendItem;
  payload?: Record<string, EngineValue>;
}

export interface RemoveItemCommand extends BaseCommand {
  type: typeof CommandType.RemoveItem;
  index: number;
}

export type ActionCommand =
  | SetValueCommand
  | DeleteCommand
  | ResetCommand
  | PatchMetadataCommand
  | AppendItemCommand
  | RemoveItemCommand;

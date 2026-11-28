import type { InputHTMLAttributes, ComponentType } from 'react';

import type { UseEavEngineResult } from '../use-eav-engine';
import type { EavCustomFieldRendererProps } from './eav-form';

export type EavFieldType =
  | 'text'
  | 'number'
  | 'email'
  | 'checkbox'
  | 'date'
  | 'textarea'
  | 'select'
  | 'computed';

export interface EavSelectOption {
  label: string;
  value: string | number;
}

export interface EavFieldProps extends Omit<
  InputHTMLAttributes<HTMLInputElement>,
  'value' | 'onChange' | 'type'
> {
  /** Engine instance; optional when rendered inside `<EavForm>`. */
  engine?: UseEavEngineResult;
  path: string;
  label?: string;
  type?: EavFieldType | (string & {});
  options?: EavSelectOption[];
  rows?: number;
  /**
   * When true, only display validation errors after the user edits/blurs the field or submits
   * `<EavForm>`. Defaults to `false` when `engine` is passed directly, or `true` inside `<EavForm>`
   * unless overridden.
   */
  showErrorsOnTouchOnly?: boolean;
  /** Custom component override for this specific field. */
  renderer?: ComponentType<EavCustomFieldRendererProps>;
}

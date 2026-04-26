export const ARRAY_PATH_PREFIX = 'items[';
export const ARRAY_INDEX_REGEX = /^\[(\d+)\]/;

export enum EavFieldType {
  Text = 'text',
  Number = 'number',
  Email = 'email',
  Computed = 'computed',
  Select = 'select',
  Textarea = 'textarea',
  Checkbox = 'checkbox',
  Radio = 'radio',
}

export enum EavValidationRule {
  Required = 'required',
  Email = 'email',
}

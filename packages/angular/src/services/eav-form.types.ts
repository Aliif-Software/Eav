import type { FieldTree } from '@angular/forms/signals';

export type EavFormValue = string | number | boolean | null;
export type EavFormModel = Record<string, EavFormValue>;
export type EavSignalForm = FieldTree<EavFormModel>;
export type EavSignalField = FieldTree<EavFormValue, string>;
export type EavFormStatus = 'VALID' | 'INVALID' | 'PENDING' | 'DISABLED';

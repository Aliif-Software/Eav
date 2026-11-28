import type { Type } from '@angular/core';

import { EavFieldType } from '../constants';
import { EavCheckboxControlComponent } from './eav-checkbox-control.component';
import { EavComputedControlComponent } from './eav-computed-control.component';
import { EavNumberControlComponent } from './eav-number-control.component';
import { EavRadioControlComponent } from './eav-radio-control.component';
import { EavSelectControlComponent } from './eav-select-control.component';
import { EavTextControlComponent } from './eav-text-control.component';
import { EavTextareaControlComponent } from './eav-textarea-control.component';

/** Built-in renderer components keyed by field type or custom renderer name. */
export const DEFAULT_EAV_FIELD_RENDERERS: Record<string, Type<unknown>> = {
  [EavFieldType.Text]: EavTextControlComponent,
  [EavFieldType.Email]: EavTextControlComponent,
  [EavFieldType.Date]: EavTextControlComponent,
  [EavFieldType.Number]: EavNumberControlComponent,
  [EavFieldType.Textarea]: EavTextareaControlComponent,
  [EavFieldType.Select]: EavSelectControlComponent,
  [EavFieldType.Checkbox]: EavCheckboxControlComponent,
  [EavFieldType.Radio]: EavRadioControlComponent,
  [EavFieldType.Computed]: EavComputedControlComponent,
};

import { Injectable, InjectionToken, Provider, Type } from '@angular/core';

import { DEFAULT_EAV_FIELD_RENDERERS } from '../components/eav-controls';
import { tryInjectOptional } from '../try-inject';

export type EavFieldRendererMap = Record<string, Type<unknown>>;

export const EAV_FIELD_RENDERERS = new InjectionToken<EavFieldRendererMap>('EAV_FIELD_RENDERERS');

/**
 * Pluggable registry for Angular field renderer components.
 *
 * Pre-seeded with the built-in strongly typed Signal Form controls (`text`, `email`, `date`,
 * `number`, `textarea`, `select`, `checkbox`, `radio`, `computed`). Custom renderers provided via
 * `provideEavFieldRenderers(...)` can override any built-in type or add new component keys.
 */
@Injectable({ providedIn: 'root' })
export class EavFieldRegistryService {
  private readonly renderers = new Map<string, Type<unknown>>(
    Object.entries(DEFAULT_EAV_FIELD_RENDERERS),
  );

  constructor() {
    const initial = tryInjectOptional(EAV_FIELD_RENDERERS);
    if (initial) {
      this.registerMany(initial);
    }
  }

  register(typeOrName: string, component: Type<unknown>): void {
    this.renderers.set(typeOrName, component);
  }

  registerMany(map: EavFieldRendererMap): void {
    for (const [key, component] of Object.entries(map)) {
      this.renderers.set(key, component);
    }
  }

  get(typeOrName: string | undefined): Type<unknown> | undefined {
    if (!typeOrName) return undefined;
    return this.renderers.get(typeOrName);
  }

  has(typeOrName: string): boolean {
    return this.renderers.has(typeOrName);
  }
}

/** Provide custom field renderer components for `<eav-field>` and `<eav-node>`. */
export function provideEavFieldRenderers(renderers: EavFieldRendererMap): Provider[] {
  return [
    { provide: EAV_FIELD_RENDERERS, useValue: renderers },
    {
      provide: EavFieldRegistryService,
      useFactory: () => new EavFieldRegistryService(),
    },
  ];
}

import { Injectable, InjectionToken, Provider, Type, inject } from '@angular/core';

export type EavFieldRendererMap = Record<string, Type<unknown>>;

export const EAV_FIELD_RENDERERS = new InjectionToken<EavFieldRendererMap>('EAV_FIELD_RENDERERS');

/**
 * Pluggable registry for custom Angular field renderer components. Lookup checks
 * `field.ui.component` first, then `field.type`.
 */
@Injectable({ providedIn: 'root' })
export class EavFieldRegistryService {
  private readonly renderers = new Map<string, Type<unknown>>();

  constructor() {
    const initial = inject(EAV_FIELD_RENDERERS, { optional: true });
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

/** Provide custom field renderer components for `<eav-field>`. */
export function provideEavFieldRenderers(renderers: EavFieldRendererMap): Provider[] {
  return [{ provide: EAV_FIELD_RENDERERS, useValue: renderers }, EavFieldRegistryService];
}

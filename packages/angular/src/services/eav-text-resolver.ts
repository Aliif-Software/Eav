import type { EavTextResolver } from '@aliifsoftware/eav-core';
import { InjectionToken, Provider, Type } from '@angular/core';

export type { EavTextResolver } from '@aliifsoftware/eav-core';

/** Optional DI token for overriding static UI copy with a custom or reactive i18n resolver. */
export const EAV_TEXT_RESOLVER = new InjectionToken<EavTextResolver>('EAV_TEXT_RESOLVER');

/**
 * Provide an `EavTextResolver` via a plain object (`useValue`) or an injectable service class
 * (`useExisting`, e.g. a `providedIn: 'root'` signal-backed i18n service).
 */
export function provideEavTextResolver(
  resolver: EavTextResolver | Type<EavTextResolver>,
): Provider {
  if (typeof resolver === 'function') {
    return {
      provide: EAV_TEXT_RESOLVER,
      useExisting: resolver,
    };
  }
  return {
    provide: EAV_TEXT_RESOLVER,
    useValue: resolver,
  };
}

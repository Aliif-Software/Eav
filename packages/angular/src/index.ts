// Angular Adapter - M8 (Post-v0.1)
// This module provides Angular integration types and will be fully implemented in M8
//
// M6 (Validation UX) is implemented in @eav/core validation runtime
// M8 will add:
// - Angular component wrappers with @angular/core
// - Change detection integration
// - Template directives
// - Service providers

export * from './schema-transform';

// Stub types for Angular integration (M8)
// These allow consumers to prepare their code before full Angular implementation

/** @deprecated Full implementation coming in M8. This is a stub type. */
export interface Type<T> extends Function {
  new (...args: any[]): T;
}

/** @deprecated Full implementation coming in M8. This is a stub type. */
export interface ComponentRef<T> {
  instance: T;
  destroy(): void;
}

/** @deprecated Full implementation coming in M8. This is a stub type. */
export interface AngularEngineContext {
  id: string;
  state: {
    (): { kind: 'value'; value: any } | { kind: 'error'; error: any };
    subscribe?: (fn: (value: any) => void) => () => void;
  };
  metadata: Record<string, unknown>;
  dispatch: (command: { path: string; type: string; payload?: any }) => void;
}

/** @deprecated Full implementation coming in M8. This is a stub type. */
export interface EavFieldComponent {
  ctx: AngularEngineContext;
}

/** @deprecated Full implementation coming in M8. This is a stub type. */
export interface ComponentRegistry {
  resolve(type: string): Type<EavFieldComponent>;
  register(type: string, component: Type<EavFieldComponent>): void;
}

/** @deprecated Full implementation coming in M8. This is a stub class. */
export class DefaultComponentRegistry implements ComponentRegistry {
  private components = new Map<string, Type<EavFieldComponent>>();

  register(type: string, component: Type<EavFieldComponent>): void {
    this.components.set(type, component);
  }

  resolve(type: string): Type<EavFieldComponent> {
    const component = this.components.get(type);
    if (!component) {
      throw new Error(`No component registered for type: ${type}`);
    }
    return component;
  }
}

// Note: Full Angular integration requires @angular/core peer dependency
// and will be implemented in milestone M8 after core engine v0.1 is stable

// Angular-specific types (would need @angular/core in actual implementation)

// Stub interfaces for Angular integration
// In a real implementation, these would import from '@angular/core'

export interface Type<T> extends Function {
  new (...args: any[]): T;
}

export interface ComponentRef<T> {
  instance: T;
  destroy(): void;
}

// EngineContext for Angular components
export interface AngularEngineContext {
  id: string;
  state: {
    (): { kind: 'value'; value: any } | { kind: 'error'; error: any };
    subscribe?: (fn: (value: any) => void) => () => void;
  };
  metadata: Record<string, unknown>;
  dispatch: (command: { path: string; type: string; payload?: any }) => void;
}

// Component interface for EAV fields
export interface EavFieldComponent {
  ctx: AngularEngineContext;
}

// Component registry interface
export interface ComponentRegistry {
  resolve(type: string): Type<EavFieldComponent>;
  register(type: string, component: Type<EavFieldComponent>): void;
}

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

// Export transform types
export * from './schema-transform';

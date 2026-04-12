import { IBlackboard, ValueNode } from './model';

export class InMemoryBlackboard implements IBlackboard {
  private readonly store = new Map<string, ValueNode>();

  get(path: string): ValueNode | undefined {
    return this.store.get(path);
  }

  set(path: string, node: ValueNode): void {
    this.store.set(path, node);
  }

  delete(path: string): void {
    this.store.delete(path);
  }

  snapshot(): Readonly<Record<string, ValueNode>> {
    return Object.freeze(Object.fromEntries(this.store.entries()));
  }
}


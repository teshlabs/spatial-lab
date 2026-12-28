// Earlier states of the open song. A run of changes from one gesture is one step.
const LIMIT = 100;

export class History<T> {
  private past: T[] = [];
  /** States undone, the next to redo last. A new change forgets them. */
  private future: T[] = [];
  private lastKey = '';
  private lastAt = 0;

  /**
   * Call before a change. Changes with the same non-empty `key`, each within `within` ms of the
   * last, are one step. `before` is only called when a new step begins.
   */
  record(key: string, now: number, before: () => T, within = 1000): void {
    const sameGesture = key !== '' && key === this.lastKey && now - this.lastAt < within;
    this.lastKey = key;
    this.lastAt = now;
    if (sameGesture) return;
    this.future = [];
    this.past.push(before());
    if (this.past.length > LIMIT) this.past.shift();
  }

  undo(): T | undefined {
    this.lastKey = '';
    return this.past.pop();
  }

  /** Keeps the state that was just undone from, for redo. */
  undone(state: T): void {
    this.future.push(state);
  }

  /** The state undone last; `current` becomes a step to undo again. */
  redo(current: T): T | undefined {
    const next = this.future.pop();
    if (next === undefined) return undefined;
    this.lastKey = '';
    this.past.push(current);
    return next;
  }

  get ahead(): number {
    return this.future.length;
  }

  /** Every state from the oldest to the last redoable, with `current` at index `size`. */
  all(current: T): T[] {
    return [...this.past, current, ...[...this.future].reverse()];
  }

  get size(): number {
    return this.past.length;
  }

  clear(): void {
    this.past = [];
    this.future = [];
    this.lastKey = '';
  }
}

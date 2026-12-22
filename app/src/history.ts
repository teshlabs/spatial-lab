// Earlier states of the open song. A run of changes from one gesture is one step.
const LIMIT = 100;

export class History<T> {
  private past: T[] = [];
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
    this.past.push(before());
    if (this.past.length > LIMIT) this.past.shift();
  }

  undo(): T | undefined {
    this.lastKey = '';
    return this.past.pop();
  }

  get size(): number {
    return this.past.length;
  }

  clear(): void {
    this.past = [];
    this.lastKey = '';
  }
}

// Files waiting to be written to the phone's Downloads, one at a time. A render saves itself when
// it ends while its button already reads Save, so a second press must find the first save and
// leave it alone, and two different files must never share one.

/** The app's side of saving; see `Bridge` in native/device.ts. */
export interface Store {
  saveOpen(name: string, type: string, bytes: number): string;
  saveWrite(handle: number, data: string): string;
  /** Writes so many bytes of the render `render`, which the app has on disk, from `at`. */
  saveRendered?(handle: number, render: string, at: number, bytes: number): string;
  saveClose(handle: number): string;
  saveCancel(handle: number): void;
}

export interface Save {
  id: number;
  /** As asked for; `savedAs` is the name the file got, which differs when that one was taken. */
  name: string;
  state: 'waiting' | 'saving' | 'saved' | 'failed' | 'cancelled';
  done: number;
  savedAs: string;
  address: string;
  reason: string;
}

interface Entry extends Save {
  file: Blob;
}

/**
 * A render the app's engine left on disk, and only there: a full song's ADM file is hundreds of
 * megabytes, more than the page can hold, so it is never read into it.
 */
export interface OnDisk {
  rendered: string;
  size: number;
  type: string;
}

export const onDisk = (rendered: string, size: number): File => ({ rendered, size, type: 'audio/wav' }) satisfies OnDisk as unknown as File;

/** As much of a render on disk as is copied between two looks at the screen. */
const STRIDE = 1 << 22;

/** A whole number of bytes of base64 at once. */
export const PIECE = 3 * (1 << 18);

export class SaveQueue {
  private readonly entries: Entry[] = [];
  private running: Promise<void> | null = null;
  private ids = 0;
  private readonly store: Store;
  private readonly read: (piece: Blob) => Promise<string>;
  private readonly changed: (saves: Save[]) => void;

  /** `changed` is told of every change, with the saves in the order they were asked for. */
  constructor(store: Store, read: (piece: Blob) => Promise<string>, changed: (saves: Save[]) => void) {
    this.store = store;
    this.read = read;
    this.changed = changed;
  }

  /** Queues a file, or does nothing and answers null when that file is already on its way. */
  add(file: Blob, name: string): number | null {
    const already = this.entries.some((e) => (e.state === 'waiting' || e.state === 'saving') && e.name === name && e.file.size === file.size);
    if (already) return null;
    this.entries.push({ id: ++this.ids, file, name, state: 'waiting', done: 0, savedAs: '', address: '', reason: '' });
    this.run();
    return this.ids;
  }

  cancel(id: number): void {
    const entry = this.entries.find((e) => e.id === id);
    if (!entry || (entry.state !== 'waiting' && entry.state !== 'saving')) return;
    entry.state = 'cancelled';
    this.tell();
  }

  /** Tries a failed or cancelled save again. */
  retry(id: number): void {
    const entry = this.entries.find((e) => e.id === id);
    if (!entry || (entry.state !== 'failed' && entry.state !== 'cancelled')) return;
    Object.assign(entry, { state: 'waiting', done: 0, reason: '' });
    this.run();
  }

  /** Forgets a save that is over, so that it is no longer shown. */
  dismiss(id: number): void {
    const at = this.entries.findIndex((e) => e.id === id && e.state !== 'waiting' && e.state !== 'saving');
    if (at >= 0) this.entries.splice(at, 1);
    this.tell();
  }

  /** Resolves when nothing is waiting or being written. */
  async idle(): Promise<void> {
    await this.running;
  }

  private tell(): void {
    this.changed(this.entries.map(({ file: _, ...save }) => save));
  }

  private run(): void {
    this.tell();
    this.running ??= this.drain().finally(() => (this.running = null));
  }

  private async drain(): Promise<void> {
    for (let entry; (entry = this.entries.find((e) => e.state === 'waiting')); ) await this.write(entry);
  }

  private async write(entry: Entry): Promise<void> {
    entry.state = 'saving';
    this.tell();
    let handle = 0;
    // Read afresh after every wait: a tap may have cancelled.
    const cancelled = () => (entry.state as Save['state']) === 'cancelled';
    try {
      const opened = answer(this.store.saveOpen(entry.name, entry.file.type, entry.file.size));
      handle = opened.handle!;
      const rendered = (entry.file as Partial<OnDisk>).rendered;
      const stride = rendered ? STRIDE : PIECE;
      for (let at = 0; at < entry.file.size; at += stride) {
        if (rendered) await new Promise((next) => setTimeout(next));
        const piece = rendered ? '' : await this.read(entry.file.slice(at, at + PIECE));
        if (cancelled()) return this.store.saveCancel(handle);
        answer(rendered ? this.store.saveRendered!(handle, rendered, at, Math.min(stride, entry.file.size - at)) : this.store.saveWrite(handle, piece));
        entry.done = Math.min(1, (at + stride) / entry.file.size);
        this.tell();
      }
      const saved = answer(this.store.saveClose(handle));
      Object.assign(entry, { state: 'saved', done: 1, savedAs: saved.name, address: saved.address });
    } catch (error) {
      if (handle) this.store.saveCancel(handle);
      if (cancelled()) return;
      entry.state = 'failed';
      entry.reason = (error as Error).message;
    } finally {
      this.tell();
    }
  }
}

function answer(json: string): { handle?: number; name?: string; address?: string } {
  const reply = JSON.parse(json) as { handle?: number; name?: string; address?: string; error?: string };
  if (reply.error) throw new Error(reply.error);
  return reply;
}

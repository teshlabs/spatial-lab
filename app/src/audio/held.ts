// The engine reports a level when it makes the sound, and the sound is heard the device's delay
// later: tens of milliseconds wired, a couple of hundred over Bluetooth. Readings wait that long.

export interface Peaks {
  ears: [number, number];
  truePeak: number;
}

const loudest = (a: Peaks, b: Peaks): Peaks => ({
  ears: [Math.max(a.ears[0], b.ears[0]), Math.max(a.ears[1], b.ears[1])],
  truePeak: Math.max(a.truePeak, b.truePeak),
});

export class Held {
  private queue: (Peaks & { at: number })[] = [];

  /** Takes the reading made at `now` and gives the one being heard, both in milliseconds. */
  read(reading: Peaks, now: number, delay: number): Peaks {
    this.queue.push({ ...reading, at: now });
    const due = now - delay;
    // The first in the queue has been shown already. Any passed over after it has not, and its
    // peak is shown with this reading, once.
    let skipped: Peaks | null = null;
    for (let first = true; this.queue.length > 1 && this.queue[1]!.at <= due; first = false) {
      const passed = this.queue.shift()!;
      if (!first) skipped = skipped ? loudest(skipped, passed) : passed;
    }
    const { ears, truePeak } = skipped ? loudest(skipped, this.queue[0]!) : this.queue[0]!;
    return { ears, truePeak };
  }

  clear(): void {
    this.queue = [];
  }
}

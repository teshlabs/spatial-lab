// The engine reports a level when it makes the sound, and the sound is heard the device's delay
// later: tens of milliseconds wired, a couple of hundred over Bluetooth. Readings wait that long.

export interface Peaks {
  ears: [number, number];
  truePeak: number;
}

export class Held {
  private queue: (Peaks & { at: number })[] = [];

  /** Takes the reading made at `now` and gives the one being heard, both in milliseconds. */
  read(reading: Peaks, now: number, delay: number): Peaks {
    this.queue.push({ ...reading, at: now });
    const due = now - delay;
    // A peak passed over is still a peak.
    while (this.queue.length > 1 && this.queue[1]!.at <= due) {
      const passed = this.queue.shift()!;
      const next = this.queue[0]!;
      next.truePeak = Math.max(next.truePeak, passed.truePeak);
      next.ears = [Math.max(next.ears[0], passed.ears[0]), Math.max(next.ears[1], passed.ears[1])];
    }
    const { ears, truePeak } = this.queue[0]!;
    return { ears, truePeak };
  }

  clear(): void {
    this.queue = [];
  }
}

// Plays the two versions round and round, in step, with one of them heard. Going from one to the
// other keeps the place, so only the difference between them changes.
import { RATE } from '../audio/engine.ts';
import { app } from '../state.svelte.ts';
import type { Passage } from './render.ts';

/** Seconds to cross from one version to the other: short, and without a click. */
const FADE = 0.015;

export class Looper {
  private readonly context: AudioContext;
  private readonly gains: GainNode[];
  private open = true;

  constructor(versions: [Passage['audio'], Passage['audio']]) {
    // A listener part way through a comparison counts as playing to the updater.
    app.holding++;
    this.context = new AudioContext({ sampleRate: RATE });
    const start = this.context.currentTime + 0.05;
    this.gains = versions.map((audio) => {
      const buffer = this.context.createBuffer(2, audio[0].length, RATE);
      audio.forEach((ear, i) => buffer.copyToChannel(ear, i));
      const gain = this.context.createGain();
      gain.gain.value = 0;
      gain.connect(this.context.destination);
      const source = this.context.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      source.connect(gain);
      source.start(start);
      return gain;
    });
  }

  /** Lets one version be heard, or neither. */
  hear(version: 0 | 1 | null): void {
    void this.context.resume();
    const now = this.context.currentTime;
    this.gains.forEach((gain, i) => {
      gain.gain.cancelScheduledValues(now);
      gain.gain.setValueAtTime(gain.gain.value, now);
      // Straight lines, because the two are nearly the same signal and add as such.
      gain.gain.linearRampToValueAtTime(i === version ? 1 : 0, now + FADE);
    });
  }

  close(): void {
    if (!this.open) return;
    this.open = false;
    app.holding--;
    void this.context.close();
  }
}

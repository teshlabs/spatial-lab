// Keeps a loudness measurement of the current mix, redone a moment after it stops changing.
import { followed } from '../follow.ts';
import { engineAssets } from '../audio/assets.ts';
import { render, songFrames, tracks, type Project } from '../project.ts';
import { trims } from './loudness.ts';
import type { MatchPace, MatchReply, MatchRequest } from './worker.ts';

const QUIET_MS = 1500;

export interface Matched {
  /** How much of the current mix has been measured, 0 to 1. */
  done: number;
  /** Trims in dB from the latest usable measurement. */
  space: number;
  stereo: number;
}

/** What is compared and exported: the whole mix, on both sides of the switch. */
export type Work = Omit<MatchRequest, 'wasm' | 'filters'>;

export function workFor(project: Project): Work {
  // Solo is for listening to one part; the comparison is always between whole mixes.
  const whole = { ...project, sounds: project.sounds.map((s) => ({ ...s, solo: false })) };
  return {
    projectId: project.id,
    tracks: tracks(project),
    length: songFrames(project),
    space: render(whole, 'space', 0, undefined, followed(whole)),
    stereo: render(whole, 'stereo', 0, undefined, followed(whole)),
  };
}

export class Matcher {
  private worker: Worker | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private key = '';
  /** Whether any mix of this song has been measured all the way through. */
  private complete = false;
  /** Set between a change and the check of whether it can be heard. */
  private unsettled = false;
  private playing = false;
  private latest: { done: number; space: number; stereo: number } | null = null;
  private result: Matched = { done: 0, space: 0, stereo: 0 };

  private readonly onChange: (m: Matched) => void;
  private readonly onError: (reason: string) => void;

  constructor(onChange: (m: Matched) => void, onError: (reason: string) => void) {
    this.onChange = onChange;
    this.onError = onError;
  }

  /**
   * Call after every change to the song. It costs next to nothing: the song is only read,
   * through `project`, once it has stopped changing.
   */
  update(project: () => Project): void {
    this.unsettled = true;
    clearTimeout(this.timer);
    if (this.result.done === 1) this.emit({ done: 0 });
    this.timer = setTimeout(() => void this.settle(project()), QUIET_MS);
  }

  /** Call as playback starts and stops: measuring holds back while the song plays. */
  pace(playing: boolean): void {
    if (playing === this.playing) return;
    this.playing = playing;
    this.worker?.postMessage({ playing } satisfies MatchPace);
  }

  stop(): void {
    clearTimeout(this.timer);
    this.halt();
    this.key = '';
    this.complete = this.unsettled = false;
    this.latest = null;
    this.result = { done: 0, space: 0, stereo: 0 };
  }

  private halt(): void {
    this.worker?.terminate();
    this.worker = null;
  }

  private emit(change: Partial<Matched>): void {
    this.result = { ...this.result, ...change };
    this.onChange(this.result);
  }

  private show(): void {
    if (!this.latest) return this.emit({ done: 0 });
    const { done, space, stereo } = this.latest;
    // Part of a song is a rough guide, used only until there is a full measurement.
    const usable = done === 1 || !this.complete;
    this.complete ||= done === 1;
    this.emit({ done, ...(usable ? trims(space, stereo) : {}) });
  }

  private async settle(project: Project): Promise<void> {
    const work = workFor(project);
    const key = JSON.stringify(work);
    this.unsettled = false;
    // A change that cannot be heard leaves the measurement as it was.
    if (key === this.key) return this.show();
    this.key = key;
    this.halt();
    this.latest = null;
    this.show();
    const { wasm, filters } = await engineAssets();
    if (key !== this.key) return;
    const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    this.worker = worker;
    worker.onerror = (e) => this.onError(`loudness was not measured: ${e.message}`);
    worker.onmessage = (event: MessageEvent<MatchReply>) => {
      const reply = event.data;
      if (reply.type === 'failed') return this.onError(`loudness was not measured: ${reply.reason}`);
      this.latest = reply;
      if (!this.unsettled) this.show();
      if (reply.done === 1) this.halt();
    };
    worker.postMessage({ playing: this.playing } satisfies MatchPace);
    worker.postMessage({ ...work, wasm, filters } satisfies MatchRequest);
  }
}

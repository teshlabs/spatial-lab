// What the painted faces share: reading and setting a control where a lane may be moving it,
// and asking the engine for what its meter shows.
import { onMount } from 'svelte';
import { EFFECTS, type Effect, type FxType } from '../../effects.ts';
import { app, player } from '../../state.svelte.ts';
import { hasCable, hasLane, shown, steer } from '../../steer.svelte.ts';

export const control = (fx: FxType, k: number) => EFFECTS[fx].controls[k]!;

/** Whether a lane or a cable is moving a control, which its knob shows with a ring. */
export const moved = (soundId: string, fx: FxType, k: number) =>
  hasLane(app.project!, soundId, `fx.${fx}.${k}`) || hasCable(app.project!, soundId, `fx.${fx}.${k}`);

/** The control as set, or where its lane has it at this moment. */
export function value(settings: Effect, soundId: string, k: number): number {
  const fx = settings.type;
  if (moved(soundId, fx, k)) return shown(app.project!, soundId, `fx.${fx}.${k}`, app.transport.frame);
  return settings.p[k] ?? control(fx, k).initial;
}

export const set = (soundId: string, index: number, fx: FxType, k: number, v: number) =>
  steer(soundId, `fx.${fx}.${k}`, v, `fx:${index}:${fx}:${k}`);

/**
 * Asks every frame for the meter of the sound's plugin and hands the numbers to `onread`, which
 * also gets the milliseconds since the last time.
 */
export function meter(index: () => number, fx: FxType, onread: (values: Float32Array, ms: number) => void): void {
  onMount(() => {
    let frame = 0;
    let closed = false;
    let buffer: Float32Array<ArrayBuffer> | null = new Float32Array(3);
    let last = performance.now();
    const got = (from: number, values: Float32Array, of: FxType) => {
      // An answer can arrive after the face has gone, and its settings with it.
      if (closed || of !== fx) return;
      buffer = values as Float32Array<ArrayBuffer>;
      if (from !== index()) return;
      const now = performance.now();
      onread(values, now - last);
      last = now;
    };
    const tick = () => {
      frame = requestAnimationFrame(tick);
      if (buffer && player.draw(index(), fx, buffer, got)) buffer = null;
    };
    frame = requestAnimationFrame(tick);
    return () => {
      closed = true;
      cancelAnimationFrame(frame);
    };
  });
}

/** A needle or lamp falls more slowly than it rises, so that the eye can follow it. */
export const settle = (now: number, to: number, ms: number) => (to > now ? to : to + (now - to) * Math.exp(-ms / 220));

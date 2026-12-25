// Works out every call that lanes, movements and cables will make over a song, with the frame
// each is due at, so that the native engine can make them on time. The values come from the same
// Automator the browser's audio thread runs.
import { Automator, type Moves } from '../automation.ts';
import { BLOCK, Engine, type SourceSettings } from '../audio/engine.ts';
import type { FilterSet } from '../audio/filters.ts';
import type { Effect } from '../effects.ts';
import type { SpaceRender } from '../project.ts';
import { Calls, OP, Writer, type Stamp } from './wire.ts';

export interface Automated {
  settings: readonly SourceSettings[];
  effects: readonly (readonly Effect[])[];
  spaces: readonly (SpaceRender | null)[];
  moves: readonly Moves[];
}

/** Ten minutes of timed calls at the most. */
const MOST = 10 * 60 * 48000;

/** Everything a timeline is made from. */
export interface BakeJob {
  state: Automated;
  channels: number[];
  length: number;
  tilt: number;
}

/**
 * What of the job a timeline depends on: only sounds with something that moves are ever set by
 * it, so a change to any other leaves it as it was.
 */
export function bakeKey({ state, channels, length, tilt }: BakeJob): string {
  const moved = state.moves.map((m) => [m.source, channels[m.source], state.settings[m.source], state.effects[m.source]]);
  const spaces = state.spaces.map((s) => (s && (s.lanes.length || s.wires?.length) ? s : null));
  return JSON.stringify([state.moves, moved, spaces, length, tilt]);
}

/** A timeline record for the whole song. */
export function bake(state: Automated, channels: readonly number[], length: number, filters: FilterSet, tilt = 0): Uint8Array<ArrayBuffer> {
  const calls = new Writer();
  const stamp: Stamp = { frame: 0, count: 0 };
  // Building the engine writes its filters, which are not part of the song.
  const engine = new Engine(new Calls(calls, stamp).exports(), filters);
  calls.length = 0;
  stamp.count = 0;
  if (state.moves.length || state.spaces.some((s) => s && (s.lanes.length || s.wires?.length))) {
    const automator = new Automator();
    automator.tilt[0] = tilt;
    automator.setSpaces(state.spaces, engine);
    state.effects.forEach((list, i) => automator.setEffects(i, list ?? []));
    automator.setSettings(state.settings);
    automator.setMoves(state.moves);
    for (let frame = 0; frame < Math.min(length, MOST); frame += BLOCK) {
      stamp.frame = frame;
      automator.apply(engine, channels, frame);
    }
  }
  const body = calls.take();
  const out = new Writer();
  out.record(OP.timeline, () => out.int(stamp.count).raw(body));
  return out.take();
}

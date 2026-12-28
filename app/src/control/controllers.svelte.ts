// MIDI and OSC controllers: what each of their controls has been set to move, and moving it.
import { edit, app, toggle } from '../state.svelte.ts';
import { hearMidi, hearOsc, unhearMidi, unhearOsc } from './listen.ts';
import { parseMidi, type Moved } from './midi.ts';
import { parseOsc } from './osc.ts';
import { MOVABLE, scaled, type Target } from './targets.ts';
import { tracking } from './tracking.svelte.ts';

const kept = JSON.parse(localStorage.getItem('controllers') ?? 'null') as Record<string, Target> | null;

export const controllers = $state({
  midi: false,
  osc: false,
  /** What the next control moved will be set to move. */
  learning: null as Target | null,
  map: (kept ?? {}) as Record<string, Target>,
  problem: '',
});

const last = new Map<string, number>();
const keep = () => localStorage.setItem('controllers', JSON.stringify(controllers.map));

export function describe(target: Target): string {
  if (target.kind === 'play') return 'Play and pause';
  if (target.kind === 'push') return 'Master loudness';
  const sound = app.project?.sounds.find((s) => s.id === target.id);
  return `${sound?.name ?? 'A sound of another song'}: ${MOVABLE[target.what].name}`;
}

export function forget(source: string): void {
  delete controllers.map[source];
  keep();
}

function moved(m: Moved) {
  const was = last.get(m.source) ?? 0;
  last.set(m.source, m.value);
  if (controllers.learning) {
    controllers.map[m.source] = controllers.learning;
    controllers.learning = null;
    keep();
    return;
  }
  const target = controllers.map[m.source];
  if (!target || !app.project) return;
  if (target.kind === 'play') {
    // A key acts as it goes down; a knob or an OSC button as it passes half way up.
    if (m.press || (m.value >= 0.5 && was < 0.5)) toggle();
    return;
  }
  // One knob turn is one step back in the history.
  const key = `controller:${m.source}`;
  if (target.kind === 'push') edit((p) => void (p.master.pushDb = Math.round(m.value * 240) / 10), key, 1000);
  else {
    edit((p) => {
      const sound = p.sounds.find((s) => s.id === target.id);
      if (!sound) return;
      const to = scaled(target.what, m.value);
      if (target.what === 'gain') sound.gainDb = to;
      else sound[target.what] = to;
    }, key, 1000);
  }
}

export async function useMidi(on: boolean): Promise<void> {
  controllers.problem = '';
  if (!on) {
    unhearMidi();
    controllers.midi = false;
    return;
  }
  controllers.problem = await hearMidi((bytes) => parseMidi(bytes).forEach(moved));
  controllers.midi = !controllers.problem;
}

export function useOsc(on: boolean): void {
  unhearOsc('controls');
  controllers.problem = on
    ? hearOsc('controls', tracking.port, (bytes) => {
        for (const { address, args } of parseOsc(bytes)) {
          const value = typeof args[0] === 'number' ? Math.min(1, Math.max(0, args[0])) : args[0] === false ? 0 : 1;
          moved({ source: `osc ${address}`, value, press: false });
        }
      })
    : '';
  controllers.osc = on && !controllers.problem;
}

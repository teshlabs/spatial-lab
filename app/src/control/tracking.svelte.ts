// Head tracking from an OSC tracker: the app listens on a port, and what is heard on headphones
// turns against the head, so that sounds and speakers stay put in the room.
import { bridge } from '../native/device.ts';
import { turnHead } from '../state.svelte.ts';
import { heading, type Flips } from './heading.ts';
import { orientationOf, parseOsc, type Orientation } from './osc.ts';

const still = (): Orientation => ({ yaw: 0, pitch: 0, roll: 0 });
const kept = JSON.parse(localStorage.getItem('tracking') ?? 'null') as { port: number; flips: Flips } | null;

export const tracking = $state({
  on: false,
  port: kept?.port ?? 8000,
  flips: kept?.flips ?? { yaw: false, pitch: false, roll: false },
  /** What is applied, in degrees. */
  at: still(),
  /** Whether anything has arrived since listening began. */
  arriving: false,
  problem: '',
});

let raw = still();
let centre = still();

/** Whether this is the Android app, which can listen on the network. */
export const canTrack = () => !!bridge()?.listenOsc;

function apply() {
  tracking.at = tracking.on ? heading(raw, centre, tracking.flips) : still();
  turnHead(tracking.at.yaw, tracking.at.pitch, tracking.at.roll);
}

function hear(event: Event) {
  const bytes = Uint8Array.from(atob((event as CustomEvent<string>).detail), (c) => c.charCodeAt(0));
  let next: Orientation | null = null;
  for (const message of parseOsc(bytes)) next = orientationOf(message, next ?? raw) ?? next;
  if (!next) return;
  raw = next;
  // The first word from a tracker is taken as facing the front.
  if (!tracking.arriving) centre = next;
  tracking.arriving = true;
  apply();
}

export function track(on: boolean): void {
  const native = bridge();
  removeEventListener('osc', hear);
  native?.stopOsc?.();
  tracking.problem = on ? (native?.listenOsc?.(tracking.port) ?? 'head tracking needs the Android app') : '';
  tracking.on = on && !tracking.problem;
  tracking.arriving = false;
  if (tracking.on) addEventListener('osc', hear);
  raw = still();
  centre = still();
  apply();
}

export function recentre(): void {
  centre = raw;
  apply();
}

export function setTracking(change: { port?: number; flips?: Flips }): void {
  Object.assign(tracking, change);
  localStorage.setItem('tracking', JSON.stringify({ port: tracking.port, flips: tracking.flips }));
  if (change.port !== undefined && tracking.on) track(true);
  else apply();
}

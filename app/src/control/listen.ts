// The network and MIDI ports, shared by whoever listens: opened for the first, closed after the last.
import { bridge } from '../native/device.ts';

const packet = (event: Event) => Uint8Array.from(atob((event as CustomEvent<string>).detail), (c) => c.charCodeAt(0));

const osc = new Map<string, (event: Event) => void>();

/** Hands `who` every OSC packet on the port; returns why not, or an empty string. */
export function hearOsc(who: string, port: number, to: (bytes: Uint8Array) => void): string {
  unhearOsc(who);
  const native = bridge();
  if (!native?.listenOsc) return 'OSC needs the Android app';
  // A port is opened once: whoever is already listening shares it.
  const problem = osc.size ? '' : (native.listenOsc(port) ?? '');
  if (problem) return problem;
  const hear = (event: Event) => to(packet(event));
  osc.set(who, hear);
  addEventListener('osc', hear);
  return '';
}

export function unhearOsc(who: string): void {
  const hear = osc.get(who);
  if (!hear) return;
  removeEventListener('osc', hear);
  osc.delete(who);
  if (!osc.size) bridge()?.stopOsc?.();
}

let midi: ((event: Event) => void) | null = null;
let ports: { close(): void }[] = [];

/** Hands on the bytes of every MIDI input; resolves to why not, or an empty string. */
export async function hearMidi(to: (bytes: Uint8Array) => void): Promise<string> {
  unhearMidi();
  midi = (event) => to(packet(event));
  addEventListener('midi', midi);
  const native = bridge();
  if (native) return native.listenMidi ? native.listenMidi() : 'this build of the app has no MIDI';
  // A browser hands the bytes over itself.
  if (!navigator.requestMIDIAccess) return 'this browser has no MIDI';
  try {
    const access = await navigator.requestMIDIAccess();
    const wire = () => {
      for (const port of access.inputs.values()) {
        port.onmidimessage = (e) => e.data && to(e.data);
      }
    };
    wire();
    access.onstatechange = wire;
    ports = [{ close: () => ((access.onstatechange = null), access.inputs.forEach((p) => (p.onmidimessage = null))) }];
    return '';
  } catch (error) {
    return `MIDI was not allowed: ${(error as Error).message}`;
  }
}

export function unhearMidi(): void {
  if (midi) removeEventListener('midi', midi);
  midi = null;
  for (const port of ports) port.close();
  ports = [];
  bridge()?.stopMidi?.();
}

// A light tap under the finger where something lands: the centre, 0 dB, a snap, a finished job.
import { settings } from './settings.svelte.ts';

export function tap(): void {
  if (settings.haptics) navigator.vibrate?.(8);
}

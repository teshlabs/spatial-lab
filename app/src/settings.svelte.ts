// What the person has chosen for the app itself, kept on the device. Nothing here changes a song
// or a file made from one.

const DEFAULTS = {
  /** Messages about the device keeping up. */
  notices: true,
  names: true,
  loudness: true,
  opening: 'on' as 'on' | 'silent' | 'off',
  /** The opening has been seen once. */
  opened: false,
  /** How long a finger rests on a sound before its options open, in milliseconds. */
  hold: 550,
  awake: true,
  /** A light tap at centre, 0 dB, snap points and when something finishes. */
  haptics: true,
};

export type Settings = typeof DEFAULTS;

function load(): Settings {
  try {
    return { ...DEFAULTS, ...JSON.parse(globalThis.localStorage?.getItem('settings') ?? '{}') };
  } catch {
    return { ...DEFAULTS };
  }
}

export const settings = $state(load());

export function choose<K extends keyof Settings>(key: K, to: Settings[K]): void {
  settings[key] = to;
  localStorage.setItem('settings', JSON.stringify(settings));
}

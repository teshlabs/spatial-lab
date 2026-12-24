// What the person has chosen for the app itself, kept on the device. Nothing here changes a song
// or a file made from one.

export const ACCENTS = { amber: '#ffb000', blue: '#5aa9ff', green: '#5fd08a', white: '#e8eaed' } as const;

const DEFAULTS = {
  accent: 'amber' as keyof typeof ACCENTS,
  /** Messages about the device keeping up. */
  notices: true,
  names: true,
  loudness: true,
  opening: 'on' as 'on' | 'silent' | 'off',
  /** How long a finger rests on a sound before its options open, in milliseconds. */
  hold: 550,
  awake: true,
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

function apply(): void {
  globalThis.document?.documentElement.style.setProperty('--amber', ACCENTS[settings.accent] ?? ACCENTS.amber);
}

export function choose<K extends keyof Settings>(key: K, to: Settings[K]): void {
  settings[key] = to;
  localStorage.setItem('settings', JSON.stringify(settings));
  apply();
}

apply();

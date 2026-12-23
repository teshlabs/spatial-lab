// Settings for keeping speech clear over music (engine/effects/make_space).

export const SPACE_MODES = ['off', 'down', 'dip', 'aside', 'dipAndAside'] as const;
export type SpaceMode = (typeof SPACE_MODES)[number];

export const SPACE_NAMES: Record<SpaceMode, string> = {
  off: 'Off',
  down: 'Turn the music down',
  dip: 'Dip where speech sits',
  aside: 'Move the music aside',
  dipAndAside: 'Dip and move aside',
};

export interface MakeSpace {
  mode: SpaceMode;
  /** The id of the sound that is speech. */
  voice: string | null;
  /** 1 is 8 dB down, a 6 dB dip and a move of 34 degrees. */
  amount: number;
}

export const NO_SPACE: MakeSpace = { mode: 'off', voice: null, amount: 1 };

/** What the engine is given: the voice by its place among the tracks. */
export interface SpaceSettings {
  mode: SpaceMode;
  voice: number;
  downDb: number;
  dipDb: number;
  radians: number;
}

export function spaceSettings(s: MakeSpace, ids: string[]): SpaceSettings {
  const voice = s.voice === null ? -1 : ids.indexOf(s.voice);
  return { mode: voice < 0 ? 'off' : s.mode, voice, downDb: 8 * s.amount, dipDb: 6 * s.amount, radians: 0.6 * s.amount };
}

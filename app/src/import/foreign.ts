// A song made somewhere else, as far as it can be carried over: what the DAWproject and AAF readers
// hand on, with a list of what they had to leave behind.

export interface ForeignClip {
  /** A name in `files`. */
  file: string;
  /** Seconds: where it starts in the song, where in the file it starts, and how long it plays. */
  start: number;
  offset: number;
  length: number;
  gainDb: number;
  fadeIn: number;
  fadeOut: number;
}

export interface ForeignTrack {
  name: string;
  gainDb: number;
  mute: boolean;
  /** -1 hard left to 1 hard right, where the track had a pan. */
  pan: number;
  clips: ForeignClip[];
}

export interface Foreign {
  name: string;
  bpm: number | null;
  beats: number;
  unit: number;
  tracks: ForeignTrack[];
  markers: { name: string; start: number }[];
  files: Map<string, Blob>;
  /** Plain sentences, one for each kind of thing not carried over. */
  left: string[];
}

export const gainDb = (linear: number) => (linear > 0 ? Math.max(-60, Math.min(12, Math.round(200 * Math.log10(linear)) / 10)) : -60);

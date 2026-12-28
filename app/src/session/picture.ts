// Keeping a muted film with the song: where it should be, and when it has drifted enough to move.

/** The song time, in seconds, the video should show, or null outside it. */
export function pictureTime(songSeconds: number, start: number, length: number): number | null {
  const at = songSeconds - start;
  return at >= 0 && at <= length ? at : null;
}

/** While playing, a video within this of the song is left to run; a seek stutters more than it helps. */
export const DRIFT = 0.08;

export const offBy = (video: number, wanted: number, playing: boolean): boolean =>
  Math.abs(video - wanted) > (playing ? DRIFT : 0.02);

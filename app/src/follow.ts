// How loud each followed sound is along the song, for the patch bay. Worked out on the main
// thread from the peaks, and read by whatever makes a render.
import { dbToGain, type Project, type Sound } from './project.ts';
import { FOLLOW_HOP } from './patch.ts';
import { loadPeaks } from './session/load-peaks.ts';
import { PEAK_BLOCK, type Peaks } from './session/peaks.ts';
import { RATE } from './audio/engine.ts';

/** The levels a follower reads: how high the clips reach, quick to rise and slower to fall. */
export function followLevels(sound: Pick<Sound, 'clips'>, peaksOf: (audio: string) => Peaks): Uint8Array {
  const end = sound.clips.reduce((e, c) => Math.max(e, c.start + c.length), 0);
  const heard = new Float32Array(Math.ceil(end / FOLLOW_HOP) + 1);
  for (const clip of sound.clips) {
    const peaks = peaksOf(clip.audio), gain = dbToGain(clip.gainDb);
    for (let i = Math.floor(clip.start / FOLLOW_HOP); i * FOLLOW_HOP < clip.start + clip.length; i++) {
      const from = Math.max(0, i * FOLLOW_HOP - clip.start), to = Math.min(clip.length, from + FOLLOW_HOP);
      heard[i] = Math.max(heard[i]!, peaks.height(clip.offset + from, clip.offset + to) * gain);
    }
  }
  let loudest = 1e-4;
  for (const v of heard) loudest = Math.max(loudest, v);
  const fall = Math.exp(-FOLLOW_HOP / (0.2 * RATE));
  const out = new Uint8Array(heard.length);
  let level = 0;
  for (let i = 0; i < heard.length; i++) {
    level = Math.max(heard[i]! / loudest, level * fall);
    out[i] = Math.round(255 * Math.min(1, level));
  }
  return out;
}

let known: { key: string; levels: Uint8Array } | null = null;

const keyOf = (p: Project, s: Sound) => `${p.id}:${JSON.stringify(s.clips)}`;

/** The followed sound's levels, or null while they are not worked out. */
export function followed(p: Project): Uint8Array | null {
  const sound = p.sounds.find((s) => s.id === p.patch?.follow.sound);
  return sound && known?.key === keyOf(p, sound) ? known.levels : null;
}

/** Works out the followed sound's levels. True if a render made now would differ. */
export async function prepareFollow(p: Project): Promise<boolean> {
  const sound = p.sounds.find((s) => s.id === p.patch?.follow.sound);
  if (!sound || !p.patch!.cables.some((c) => c.from === 'follow')) return false;
  const key = keyOf(p, sound);
  if (known?.key === key) return false;
  {
    const peaks = new Map<string, Peaks>();
    for (const clip of sound.clips) {
      if (!peaks.has(clip.audio)) peaks.set(clip.audio, await loadPeaks(p.id, sound.takes.find((t) => t.id === clip.audio)!));
    }
    known = { key, levels: followLevels(sound, (id) => peaks.get(id)!) };
  }
  return true;
}

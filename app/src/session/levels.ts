// How loud some sounds are along the song, read from the peaks kept beside their recordings.
import type { Project, Sound } from '../project.ts';
import { songFrames } from '../project.ts';
import { loadPeaks } from './load-peaks.ts';
import { PEAK_BLOCK } from './peaks.ts';

/**
 * The highest of the sounds' clips in each PEAK_BLOCK frames of the song, as `Peaks.height`
 * reads it: the square root of the level.
 */
export async function songLevels(project: Project, sounds: readonly Sound[]): Promise<Float32Array> {
  const levels = new Float32Array(Math.ceil(songFrames(project) / PEAK_BLOCK));
  for (const s of sounds) {
    for (const clip of s.clips) {
      const peaks = await loadPeaks(project.id, s.takes.find((t) => t.id === clip.audio)!);
      const first = Math.ceil(clip.start / PEAK_BLOCK);
      const end = Math.floor((clip.start + clip.length) / PEAK_BLOCK);
      for (let i = first; i < end; i++) {
        const at = clip.offset + i * PEAK_BLOCK - clip.start;
        levels[i] = Math.max(levels[i]!, peaks.height(at, at + PEAK_BLOCK));
      }
    }
  }
  return levels;
}

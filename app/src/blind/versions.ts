// The two versions a test compares, and the passage they are heard over.
import { followed } from '../follow.ts';
import type { Renderer } from '../audio/engine.ts';
import { RATE } from '../audio/engine.ts';
import { copy } from '../copy.ts';
import type { Choice, Decision } from '../decisions.ts';
import { movementOf, newMovement } from '../movement.ts';
import { applyMix, captureMix, render, songFrames, tracks, type Mix, type Project, type Render, type Track } from '../project.ts';
import type { Version } from './test.ts';

export const PASSAGE = 10 * RATE;

/** The current mix with one sound as `choice` had it. */
function mixWith(p: Project, id: string, choice: Choice): Mix {
  const changed = copy(p);
  const sound = changed.sounds.find((s) => s.id === id)!;
  const { movement, ...settings } = choice;
  Object.assign(sound, copy(settings));
  const now = movementOf(changed.movements, id);
  if (!movement) {
    if (now) now.members = now.members.filter((m) => m !== id);
    changed.movements = changed.movements.filter((m) => m.members.length);
  } else if (now) {
    Object.assign(now, copy(movement));
  } else {
    changed.movements.push({ ...newMovement(crypto.randomUUID(), movement.shape, [id]), ...copy(movement) });
  }
  return captureMix(changed);
}

/** Before and after a logged change, in that order. */
export function changeVersions(p: Project, entry: Decision, after: Choice): [Version, Version] {
  return [
    { label: 'Before', mix: mixWith(p, entry.soundId, entry.before), renderer: 'heads' },
    { label: 'After', mix: mixWith(p, entry.soundId, after), renderer: 'heads' },
  ];
}

export function rendererVersions(p: Project): [Version, Version] {
  const version = (label: string, renderer: Renderer): Version => ({ label, renderer, mix: captureMix(p) });
  return [version('Old renderer', 'field'), version('New renderer', 'heads')];
}

/**
 * What the engine is told for a version of the song, and the audio it plays: a frozen sound plays
 * its frozen file only while the version has what that was made from. Solo is for listening to
 * parts, so it is off.
 */
export function renderOf(p: Project, version: Version): { render: Render; tracks: Track[] } {
  const song = copy(p);
  applyMix(song, version.mix);
  for (const s of song.sounds) s.solo = false;
  for (const g of song.groups) g.solo = false;
  return { render: render(song, 'space', 0, undefined, followed(song)), tracks: tracks(song) };
}

/**
 * Ten seconds from the loop's start, or from the playhead. If the sound being tested is silent
 * there, from where it first plays.
 */
export function passage(p: Project, playhead: number, sound?: string): { from: number; to: number } {
  const end = songFrames(p);
  const at = (from: number) => {
    const start = Math.max(0, Math.min(from, end - PASSAGE));
    return { from: start, to: Math.min(end, start + PASSAGE) };
  };
  const chosen = at(p.loop.on && p.loop.to > p.loop.from ? p.loop.from : playhead);
  const clips = p.sounds.find((s) => s.id === sound)?.clips;
  if (!clips?.length || clips.some((c) => c.start < chosen.to && c.start + c.length > chosen.from)) return chosen;
  return at(Math.min(...clips.map((c) => c.start)));
}

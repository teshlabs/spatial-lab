// What a step in the history did, said from the song before it and after it, so that no change has
// to name itself and none can be named wrongly.
import type { Project, Sound } from './project.ts';

const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);

/** What a change to a sound is called, by the first of its fields that differs. */
const SOUND: [keys: (keyof Sound)[], said: string][] = [
  [['name'], 'Renamed'],
  [['azimuth', 'elevation', 'distance'], 'Moved'],
  [['motion'], 'Movement of'],
  [['gainDb'], 'Level of'],
  [['mute'], 'Mute on'],
  [['solo'], 'Solo on'],
  [['width'], 'Width of'],
  [['effects'], 'Effects on'],
  [['clips', 'takes'], 'Audio of'],
  [['mode', 'room', 'early', 'tail'], 'Room of'],
];

const SONG: [key: keyof Project, said: string][] = [
  ['layout', 'Speakers changed'],
  ['panner', 'Placing changed'],
  ['environment', 'Space changed'],
  ['rooms', 'Room model changed'],
  ['tempo', 'Tempo changed'],
  ['sections', 'Sections changed'],
  ['movements', 'Movement paths changed'],
  ['master', 'Master changed'],
  ['returns', 'Reverb and spaces changed'],
  ['groups', 'Groups changed'],
  ['snapshots', 'Snapshot kept'],
  ['patch', 'Patch bay changed'],
  ['delivery', 'Delivery settings changed'],
  ['lanes', 'Automation changed'],
];

export function stepName(before: Project, after: Project): string {
  const was = new Map(before.sounds.map((s) => [s.id, s]));
  const added = after.sounds.filter((s) => !was.has(s.id));
  const removed = before.sounds.filter((s) => !after.sounds.some((t) => t.id === s.id));
  const many = (said: string, sounds: Sound[]) => (sounds.length === 1 ? `${said} ${sounds[0]!.name}` : `${said} ${sounds.length} sounds`);
  if (added.length) return many('Added', added);
  if (removed.length) return many('Removed', removed);

  const changed = after.sounds.filter((s) => !same(was.get(s.id), s));
  if (changed.length) {
    for (const [keys, said] of SOUND) {
      const these = changed.filter((s) => keys.some((k) => !same(was.get(s.id)![k], s[k])));
      if (these.length) return many(said, these);
    }
    return many('Changed', changed);
  }
  for (const [key, said] of SONG) if (!same(before[key], after[key])) return said;
  return 'Changed the song';
}

// Brings songs saved by earlier versions up to date, so that they open and sound as they did.
import { MASTER, REVERB } from './effects.ts';
import { NO_SPACE } from './make-space.ts';
import { COLOURS, roomReturn, VERSION, WHOLE_SONG, wholeClip, type Project } from './project.ts';

// Earlier shapes are loose on purpose: songs from several versions come through here.
type Old = Record<string, any>;

/**
 * Version 1 had Wide as a mode and Near with no room. Wide is now Room with a width, and a
 * sound that was Near keeps no room until a mode is picked for it again.
 */
function modes(s: Old, channels: number): void {
  if (s.mode === 'wide') {
    s.mode = 'room';
    s.width ||= 90;
    s.room = 1;
    return;
  }
  // A width left over from Wide did nothing to a mono sound in another mode, and now would.
  if (channels === 1) s.width = 0;
  s.room = s.mode === 'near' ? 0 : 1;
}

function fromVersion1(p: Old): void {
  p.layout ??= 'free';
  p.snapshots ??= [null, null, null, null];
  p.decisions ??= [];
  p.master ??= { ...MASTER };
  p.makeSpace ??= { ...NO_SPACE };
  p.returns = [roomReturn(p.reverb ?? REVERB)];
  delete p.reverb;
  p.groups = [];
  p.lanes = [];
  p.tempo = { bpm: null, beats: 4, unit: 4 };
  p.key = null;
  p.sections = [];
  const channels = new Map<string, number>();
  for (const s of p.sounds as Old[]) {
    channels.set(s.id, s.channels);
    const ref = { id: s.id, channels: s.channels, frames: s.frames };
    s.takes = [ref];
    s.clips = [wholeClip(ref)];
    delete s.frames;
    s.group = null;
    s.motion ??= null;
    s.effects ??= [];
    s.frozen = null;
    modes(s, s.channels);
  }
  for (const mix of p.snapshots as (Old | null)[]) {
    if (!mix) continue;
    mix.returns = [roomReturn(mix.reverb ?? REVERB)];
    delete mix.reverb;
    mix.groups = [];
    mix.lanes = [];
    mix.master ??= { ...MASTER };
    mix.makeSpace ??= { ...NO_SPACE };
    for (const s of mix.sounds as Old[]) {
      s.group = null;
      modes(s, channels.get(s.id) ?? 1);
    }
  }
  for (const d of p.decisions as Old[]) {
    for (const choice of [d.before, d.after]) if (choice) modes(choice, channels.get(d.soundId) ?? 1);
  }
  p.version = VERSION;
}

export function upgrade(p: Old): Project {
  if (p.version === 1) fromVersion1(p);
  // The limiter has grown since the first songs: they keep their push and release, and a ceiling
  // lower than its range comes up to the bottom of it.
  const master = (m: Old) => ({ ...MASTER, ...m, ceilingDb: Math.min(-1, Math.max(-6, m.ceilingDb ?? MASTER.ceilingDb)) });
  p.master = master(p.master ?? {});
  for (const mix of (p.snapshots ?? []) as (Old | null)[]) if (mix) mix.master = master(mix.master ?? {});
  // Entries logged before the notebook had standings. Paths round the head were not logged then.
  for (const d of (p.decisions ?? []) as Old[]) {
    d.id ??= crypto.randomUUID();
    d.standing ??= 'hunch';
    d.by ??= null;
    for (const choice of [d.before, d.after]) if (choice) choice.movement ??= null;
  }
  p.tests ??= [];
  // Songs saved before the loop was kept went round whole.
  p.loop ??= { ...WHOLE_SONG };
  // Songs and kept mixes from before sounds could travel together.
  p.movements ??= [];
  for (const mix of (p.snapshots ?? []) as (Old | null)[]) if (mix) mix.movements ??= [];
  // Sounds saved before they had a type, a colour and a file name.
  (p.sounds as Old[]).forEach((s, i) => {
    s.kind ??= null;
    s.colour ??= COLOURS[i % COLOURS.length];
    s.file ??= s.name;
    // A movement recorded before paths went round the head keeps its shape.
    s.through ??= !!s.motion;
  });
  for (const mix of (p.snapshots ?? []) as (Old | null)[]) {
    for (const s of (mix?.sounds ?? []) as Old[]) s.through ??= !!s.motion;
  }
  return p as Project;
}

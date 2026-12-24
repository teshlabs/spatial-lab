// Brings songs saved by earlier versions up to date, so that they open and sound as they did.
import { MASTER, REVERB } from './effects.ts';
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

/** The colours of earlier versions, which give way to the ones in the same place now. */
const EARLIER = ['#f0b98d', '#d98b4e', '#e0b04c', '#c9cf7a', '#8fc0a0', '#c7a3cf'];

function recolour(p: Old): void {
  for (const s of p.sounds as Old[]) {
    const at = EARLIER.indexOf(s.colour);
    if (at >= 0) s.colour = COLOURS[at]!;
  }
}

function fromVersion1(p: Old): void {
  p.layout ??= 'free';
  // Songs saved before environments keep the room they were mixed in.
  p.environment ??= 'measured';
  for (const mix of p.snapshots ?? []) if (mix) mix.environment ??= 'measured';
  p.snapshots ??= [null, null, null, null];
  p.decisions ??= [];
  p.master ??= { ...MASTER };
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

/**
 * The spatial delay had five numbers, with a level in dB where Eko has Blend. It keeps its sound:
 * five echoes, cross-faded when the time changes.
 */
function eko(p: Old): void {
  const blend = (db: number) => 0.5 * 10 ** (Math.min(0, db) / 20);
  const settings = (v: number[] | undefined): number[] | undefined =>
    v && v.length <= 5
      ? [v[0] ?? 300, v[1] ?? 0.45, blend(v[2] ?? -12), v[3] ?? 72, v[4] ?? 5000, 5, 20, 0, 0, 0, 1, 0, 0, 1, 0]
      : v;
  const old = new Set<string>();
  const sounds = [p.sounds, ...((p.snapshots ?? []) as (Old | null)[]).map((m) => m?.sounds ?? [])].flat() as Old[];
  for (const s of sounds) {
    for (const e of (s.effects ?? []) as Old[]) {
      if (e.type !== 'delay') continue;
      if ((e.p?.length ?? 0) <= 5) old.add(s.id);
      e.p = settings(e.p);
      e.b = settings(e.b);
    }
  }
  const lanes = [p.lanes, ...((p.snapshots ?? []) as (Old | null)[]).map((m) => m?.lanes ?? [])];
  for (const lane of lanes.flat() as Old[]) {
    if (lane?.control === 'fx.delay.2' && old.has(lane.target)) {
      for (const point of lane.points as Old[]) point.v = blend(point.v);
    }
  }
}

/** "Make space for speech" was one setting for the whole song; it is Give Way for the whole mix. */
function give(p: Old): void {
  const s = p.makeSpace as Old | undefined;
  delete p.makeSpace;
  if (p.giveWay !== undefined) return;
  p.giveWay = null;
  if (!s || s.mode === 'off' || !s.voice) return;
  const down = s.mode === 'down', dips = s.mode === 'dip' || s.mode === 'dipAndAside';
  const moves = s.mode === 'aside' || s.mode === 'dipAndAside';
  const a = (s.amount as number | undefined) ?? 1;
  // The old detector's times were exponential; these ramps are over about as long.
  p.giveWay = {
    type: 'giveway', on: true, lead: s.voice,
    p: [down ? -8 * a : 0, dips ? -6 * a : 0, 2000, moves ? Math.round(34 * a) : 0, -45, 300, 70, 600],
  };
}

export function upgrade(p: Old): Project {
  if (p.version === 1) fromVersion1(p);
  recolour(p);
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
  eko(p);
  give(p);
  for (const mix of (p.snapshots ?? []) as (Old | null)[]) if (mix) give(mix);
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

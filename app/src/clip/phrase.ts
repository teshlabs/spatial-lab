// What the clip editor does to a phrase, which is the clips of one sound in a stretch of the
// song: cutting at hits, taking the gaps out, choosing takes, and following a stretch. None of
// it touches audio.
import { RATE } from '../audio/engine.ts';
import type { AudioRef, Clip, Made } from '../project.ts';
import { cut, SHORTEST } from '../session/view.ts';

export interface Span {
  from: number;
  to: number;
}

/** How a recording is shaped, without which recording. */
export type Shape = Omit<Made, 'of' | 'voice'>;

export const PLAIN: Shape = { stretch: 1, pitch: 0, throat: 0, reverse: false };

export const isPlain = (s: Shape) => s.stretch === 1 && s.pitch === 0 && s.throat === 0 && !s.reverse;

/** Only the shape: which recording it is of must not travel to another. */
export const shapeOf = (ref: AudioRef): Shape => {
  if (!ref.made) return PLAIN;
  const { stretch, pitch, throat, reverse } = ref.made;
  return { stretch, pitch, throat, reverse };
};

export const originalOf = (ref: AudioRef): string => ref.made?.of ?? ref.id;

/** The sound's takes as recorded or brought in, without what was worked out from them. */
export const originals = (takes: readonly AudioRef[]) => takes.filter((t) => !t.made);

/** The name a shaped take is stored under, the same for the same shape of the same take. */
export function madeId(of: string, shape: Shape, voice: boolean): string {
  if (isPlain(shape)) return of;
  const n = (v: number) => Math.round(v * 1000);
  return `made-${of}_${n(shape.stretch)}_${n(shape.pitch)}_${n(shape.throat)}_${+shape.reverse}${voice ? 'v' : ''}`;
}

const inside = (c: Clip, span: Span) => c.start >= span.from && c.start < span.to;

/** The clips of the phrase, earliest first. */
export const phrase = (clips: readonly Clip[], span: Span) => clips.filter((c) => inside(c, span)).sort((a, b) => a.start - b.start);

/** The sound's clips with those of the phrase replaced. */
export const replaced = (clips: readonly Clip[], span: Span, by: readonly Clip[]) =>
  [...clips.filter((c) => !inside(c, span)), ...by].sort((a, b) => a.start - b.start);

/** The clips cut at each of the places that falls inside one. */
export function splitAt(clips: readonly Clip[], places: readonly number[], id: () => string): Clip[] {
  let out = [...clips];
  for (const at of places) out = out.flatMap((c) => (at > c.start && at < c.start + c.length ? (cut(c, at, id()) ?? [c]) : [c]));
  return out;
}

/** The level of the phrase between two frames of the song, from 0 to 1. */
export type Level = (from: number, to: number) => number;

/** The level of one clip's own audio between two frames of the song. */
export type ClipLevel = (clip: Clip, from: number, to: number) => number;

const STEP = 256;

/**
 * Where hits begin: the level jumps to twice what it has just been. They are at least 150 ms
 * apart, and the start of the phrase is not one.
 */
export function hits(level: Level, span: Span): number[] {
  const found: number[] = [];
  let loudest = 0;
  for (let at = span.from; at < span.to; at += STEP) loudest = Math.max(loudest, level(at, at + STEP));
  const before: number[] = [];
  let last = span.from;
  for (let at = span.from; at < span.to; at += STEP) {
    const now = level(at, at + STEP);
    const mean = before.length ? before.reduce((a, b) => a + b, 0) / before.length : 0;
    if (now > 2 * mean && now > loudest / 8 && at - last >= 0.15 * RATE) {
      found.push(at);
      last = at;
    }
    before.push(now);
    if (before.length > 10) before.shift();
  }
  return found;
}

/** A gap is quieter than this, -45 dBFS, for at least a fifth of a second. */
const QUIET = 0.0056, LEAST_GAP = 0.2 * RATE;
const KEPT = 0.02 * RATE, FADE = 0.01 * RATE;

/** The clips with their gaps taken out, leaving 20 ms either side and fading into it. */
export function cleanGaps(clips: readonly Clip[], level: ClipLevel, id: () => string): Clip[] {
  return clips.flatMap((clip) => {
    const end = clip.start + clip.length;
    // Where a clip hands over to the next it is fading out, and what is there is not judged.
    const heard = end - clip.fadeOut;
    const gaps: Span[] = [];
    let since = -1;
    for (let at = clip.start; at < heard + STEP; at += STEP) {
      const quiet = at < heard && level(clip, at, Math.min(heard, at + STEP)) < QUIET;
      if (quiet && since < 0) since = at;
      if (quiet || since < 0) continue;
      const to = at < heard ? at : end;
      if (to - since >= LEAST_GAP) {
        gaps.push({ from: since === clip.start ? since : since + KEPT, to: to === end ? to : to - KEPT });
      }
      since = -1;
    }
    if (!gaps.length) return [clip];
    const kept: Clip[] = [];
    let from = clip.start;
    for (const gap of [...gaps, { from: end, to: end }]) {
      const length = gap.from - from;
      if (length >= SHORTEST) {
        kept.push({
          ...clip,
          id: kept.length ? id() : clip.id,
          start: from,
          offset: clip.offset + from - clip.start,
          length,
          fadeIn: from === clip.start ? clip.fadeIn : FADE,
          fadeOut: gap.from === end ? clip.fadeOut : FADE,
        });
      }
      from = gap.to;
    }
    return kept;
  });
}

/** Where a clip lies in the recording as it was, whatever shape it is played in. */
function unshaped(clip: Clip, shape: Shape, frames: number) {
  const offset = clip.offset / shape.stretch, length = clip.length / shape.stretch;
  return { offset: shape.reverse ? frames - offset - length : offset, length };
}

/** The same stretch of the original, in a recording shaped another way. */
export function reshaped(clip: Clip, was: Shape, will: Shape, frames: number): Pick<Clip, 'offset' | 'length'> {
  const { offset, length } = unshaped(clip, was, frames);
  const from = will.reverse ? frames - offset - length : offset;
  const total = Math.round(frames * will.stretch);
  const at = Math.min(total - SHORTEST, Math.max(0, Math.round(from * will.stretch)));
  return { offset: at, length: Math.max(SHORTEST, Math.min(total - at, Math.round(length * will.stretch))) };
}

/**
 * The phrase with every clip in the shape `will`: each plays the same part of its take, the
 * places between them stretch with them, and turning it round turns their order too.
 * `takes` must hold every shaped recording the result names.
 */
export function reshape(clips: readonly Clip[], takes: readonly AudioRef[], will: Shape, voice: boolean, span: Span) {
  const ref = (id: string) => takes.find((t) => t.id === id)!;
  let to = span.from;
  const out = clips.map((clip) => {
    const own = ref(clip.audio), was = shapeOf(own), original = ref(originalOf(own));
    const by = will.stretch / was.stretch;
    const part = reshaped(clip, was, will, original.frames);
    let start = span.from + Math.round((clip.start - span.from) * by);
    if (was.reverse !== will.reverse) start = span.from + Math.round((span.to - span.from) * by) - (start - span.from) - part.length;
    start = Math.max(span.from, start);
    to = Math.max(to, start + part.length);
    const turned = was.reverse !== will.reverse;
    return {
      ...clip,
      audio: madeId(original.id, will, voice),
      start,
      ...part,
      fadeIn: Math.min(part.length, Math.round((turned ? clip.fadeOut : clip.fadeIn) * by)),
      fadeOut: Math.min(part.length, Math.round((turned ? clip.fadeIn : clip.fadeOut) * by)),
    };
  });
  return { clips: out.sort((a, b) => a.start - b.start), span: { from: span.from, to } };
}

/** Where one take hands over to another, they cross over this long. */
const CROSS = 0.005 * RATE;

/**
 * The phrase with `segment` played from another take, in step with what was there. `audio` is
 * the take, or its shaped recording, and `frames` its length.
 */
export function chooseTake(clips: readonly Clip[], segment: Span, audio: string, frames: number, id: () => string): Clip[] {
  const cutUp = splitAt(clips, [segment.from, segment.to], id);
  const within = (c: Clip) => c.start >= segment.from && c.start < segment.to;
  const first = cutUp.find(within);
  if (!first) return cutUp;
  // The takes run side by side: the same frame of each belongs to the same moment of the song.
  const offset = Math.max(0, first.offset + segment.from - first.start);
  const end = Math.max(...cutUp.filter(within).map((c) => c.start + c.length));
  const length = Math.min(end - segment.from, frames - offset);
  const others = cutUp.filter((c) => !within(c));
  if (length < SHORTEST) return cutUp;
  const before = others.find((c) => Math.abs(c.start + c.length - segment.from) <= 1);
  const after = others.find((c) => Math.abs(c.start - (segment.from + length)) <= 1);
  const chosen: Clip = {
    ...first,
    audio,
    start: segment.from,
    offset,
    length: length + (after ? Math.min(CROSS, frames - offset - length) : 0),
    fadeIn: before ? CROSS : first.fadeIn,
    fadeOut: after ? CROSS : cutUp.filter(within).at(-1)!.fadeOut,
  };
  return [...others.map((c) => {
    if (c === before) return { ...c, length: c.length + CROSS, fadeOut: CROSS };
    if (c === after) return { ...c, fadeIn: CROSS };
    return c;
  }), chosen].sort((a, b) => a.start - b.start);
}

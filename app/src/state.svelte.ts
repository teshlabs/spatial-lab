import { glideStep } from './glide.ts';
import { bringAlong, paired } from './group-move.ts';
import type { Format } from './export/compressed.ts';
import type { EncodeReply, EncodeRequest } from './export/compressed.worker.ts';
import { readAdm, split, type AdmFile } from './export/adm-read.ts';
import type { Report } from './export/report.ts';
// The open song, and the one place that changes it: every change is heard, saved, measured and
// can be undone.
import { turnOf } from './stage/room.ts';
import { addSession, SESSION_TYPE, sessionFile } from './session/file.ts';
import { asWav } from './import/decode.ts';
import { readDawproject } from './import/dawproject.ts';
import { readAaf } from './import/aaf.ts';
import { takeApart } from './import/multichannel.ts';
import { importNatively } from './import/native.ts';
import { megabytes, storedBytes } from './import/space.ts';
import { fileSetup } from './setups.ts';
import { copy } from './copy.ts';
import { Player, STOPPED, type Transport } from './audio/player.ts';
import { engineAssets, stretchAsset } from './audio/assets.ts';
import { chooseTake, madeId, originalOf, phrase, replaced, reshape, shapeOf, type Shape as TakeShape, type Span } from './clip/phrase.ts';
import type { ShapeReply, ShapeRequest } from './clip/worker.ts';
import { type Layout, instantiate, MAX_SOUNDS, RATE, testSignal, type Signal } from './audio/engine.ts';
import { finished, verdict, type Answer, type BlindTest } from './blind/test.ts';
import { closeDecision, decisionFile, glance, setStanding, track } from './decisions.ts';
import { DEMO_PARTS } from './demo.ts';
import { bridge, read, type Bridge } from './native/device.ts';
import { SaveQueue, type Save } from './save/queue.ts';
import { setOut } from './demo/song.ts';
import { FX, isInsert, MASTER, MAX_DELAYS, MAX_FANS, MAX_SLOWS, MAX_TRIOS, MAX_TUNES, MAX_INSERTS, newEffect, ordered, type Effect, type FxType, type RoomRef } from './effects.ts';
import { readRoomFile } from './import/room.ts';
import type { Point } from './automation.ts';
import { keepClose, valueAt } from './curve.ts';
import { stepName } from './step-name.ts';
import { History } from './history.ts';
import { keepVersion, readVersion, versionAudio } from './storage/versions.ts';
import { movementOf, newMovement, travelFrom, type Movement, type Shape } from './movement.ts';
import { songLevels } from './session/levels.ts';
import { analyse } from './tone.ts';
import { PEAK_BLOCK } from './session/peaks.ts';
import type { AutoMode } from './write.ts';
import type { ImportReply, ImportRequest } from './import/worker.ts';
import { measureTrims, type Measuring } from './export/trims.ts';
import { trims } from './match/loudness.ts';
import { nativeRender, nativeSurround } from './native/render.ts';
import { FILES, type ExportReply, type ExportRequest } from './export/worker.ts';
import { Matcher, workFor, type Matched } from './match/matcher.ts';
import { followed, prepareFollow } from './follow.ts';
import { burst } from './ears/burst.ts';
import type { Correction } from './ears/filters.ts';
import { matchDb } from './ears/monitor.ts';
import { PLACES } from './ears/places.ts';
import { loadEars, saveEars, type Ears } from './ears/store.ts';
import type { Trial } from './ears/trials.ts';
import { headAsset, useHead } from './audio/assets.ts';
import { albumZip, type Track as AlbumTrack } from './export/album.ts';
import { DELIVERY_SETTINGS } from './delivery.ts';
import { deliveryChecks, type Check, type Fix } from './export/delivery-check.ts';
import type { MeasureReply, MeasureRequest } from './export/measure.worker.ts';
import type { LoudnessReply, LoudnessRequest } from './export/loudness.worker.ts';
import type { Loudness } from './export/surround.ts';
import { TAIL } from './export/render.ts';
import { MORE, type More, type MoreReply, type MoreRequest } from './export/more.worker.ts';
import type { HeadName } from './audio/filters.ts';
import { type Clip, spaceOf, spaceReturn, applyMix, captureMix, cleanName, emptyProject, frozenId, FROZEN_TAIL, insertLanes, inSong, inserts, isFrozen, isHeld, KIND_ROLE, madeFrom, isInsertControl, wiresTo, newSound, settleSpaces, songFrames, soundEnd, soundTrack, tracks, trimmed, type AudioRef, type Kind, type Project, type Render, type Side, type Sound, type SpaceSlot, COLOURS, KINDS } from './project.ts';
import {
  audioHandle, deleteAudio, deleteProject, exportHandle, listAudio, listProjects, loadProject, saveProject, removeVideo, saveVideo } from './storage/opfs.ts';
import type { Snap, TimeSnap } from './session/view.ts';
import type { FreezeReply, FreezeRequest } from './freeze/worker.ts';

export const player = new Player();

/** The screens of an open song. */
export const SCREENS = ['session', 'stage', 'console', 'rack', 'ears', 'notes'] as const;
export type Screen = (typeof SCREENS)[number] | 'master' | 'motion';

/** A file on its way in, as the Load stems screen lists it. */
export interface Import {
  id: string;
  file: string;
  /** How far it is converted, from 0 to 1. */
  done: number;
  /** Why it was refused. */
  refused?: string;
}

export type Tool = 'move' | 'cut' | 'draw';

/** How the session screen is being looked at. None of it is saved with the song. */
function newTimeline() {
  return {
    /** The frame at the left edge. */
    left: 0,
    /** Frames to a pixel, or 0 to fit the whole song. */
    perPx: 0,
    /** The height of a row, and how far they are scrolled. */
    row: 46,
    top: 0,
    tool: 'move' as Tool,
    snap: '1/16' as Snap,
    timeSnap: '0.1 s' as TimeSnap,
    /** The control whose lane is open under the selected sound. */
    lane: null as string | null,
    /** The groups that are open. */
    open: [] as string[],
    /** The id of the clip picked out. */
    clip: null as string | null,
  };
}

export const app = $state({
  project: null as Project | null,
  screen: 'session' as Screen,
  /** The stretch of a sound the clip editor is open on. */
  editing: null as { sound: string; from: number; to: number; stretched?: boolean } | null,
  /** A take is being worked out or loaded. */
  shaping: false,
  timeline: newTimeline(),
  /** Groups opened on the console. */
  console: { open: [] as string[] },
  /** What is done to the sound on its way to the headphones. Exports never hear it. */
  monitor: { db: 0, dim: false, mono: false },
  /** The head, the check's answers and the headphone correction, kept on this device. */
  ears: loadEars(),
  /** Stems, 7.1.4 or ADM being made, or made last. */
  /** How far an album has got, while one is being made. */
  album: null as number | null,
  /** The delivery check: how far it has got, then what it found. */
  /** Whether the microphone is being recorded. */
  capturing: false,
  /** The loudness of the voices alone, as last measured. */
  dialogue: null as number | 'measuring' | 'none' | null,
  checking: null as number | null,
  checks: null as Check[] | null,
  more: null as { kind: More; done: number; file: File | null; report?: Report } | null,
  /** The place the mix is being heard in, by its id. */
  place: null as string | null,
  /** The setup the mix is heard as, when not as the song has it. Renders keep the song's. */
  listenAs: null as Layout | null,
  /** Speaker channels of the heard setup that are muted or heard alone, a bit each. */
  muted: 0,
  soloed: 0,
  /** How the Stage shows the song. */
  stage: {
    mode: 'room' as 'room' | 'above', view: 3, heat: true, turn: turnOf() as readonly number[], zoom: 1, panX: 0, panY: 0,
    /** What lies over the space while it is asked for. */
    list: false, details: false, options: false,
    /** Keeps the room still under the fingers; sounds still move. */
    locked: false,
  },
  /** The effect whose face the rack has up. */
  face: null as FxType | null,
  /** The patch bay, over the rack. */
  bay: false,
  /** The space return whose face the rack has up. */
  space: null as SpaceSlot | null,
  /** The group's or the mix's Give Way whose face the rack has up. */
  giveWay: null as GiveWayTarget | null,
  /** The group whose Third Mainland face the rack has up. */
  glue: null as string | null,
  /** Whether Last Bus Stop's face is up, over whichever screen asked for it. */
  limiter: false,
  /** The sound the screens are about. */
  selected: 0,
  /** Several sounds are being taken at once, and which: by id. */
  /** How long going to a snapshot takes, in seconds. */
  glide: 0,
  /** What the lists of sounds are narrowed to. */
  find: '',
  picking: false,
  picked: [] as string[],
  /** Armed to record a movement: the next drag on the stage is written as the song plays. */
  recording: false,
  /** What moving a control during playback does to its lane (see write.ts). */
  auto: 'read' as AutoMode,
  /** The controls being written, as `target/control`; their lanes are not played meanwhile. */
  writing: [] as string[],
  /** A short word about what just happened under the hand. */
  hint: '',
  /** About how much room the files last picked take once stored. */
  needed: 0,
  /** Set while the Load stems screen is up, with what has been picked. */
  stems: null as Import[] | null,
  projects: [] as Project[],
  transport: STOPPED as Transport,
  /** What is being imported, as a line to show. */
  busy: '',
  /** Bytes left for songs, as last asked. */
  free: Infinity,
  /** The folder songs are backed up to, by name, or '' while none is chosen. The Android app only. */
  backupFolder: '',
  /** How the last backup went, in words, or '' before one. */
  backup: '',
  /** Files on their way to the phone's Downloads, and those just saved. The Android app only. */
  saves: [] as Save[],
  /** How many pieces of work are unfinished that must not be cut short: writes, mostly. */
  holding: 0,
  problems: [] as string[],
  /** Which side of the Stereo | Space switch is heard. */
  side: 'space' as Side,
  match: { done: 0, space: 0, stereo: 0 } as Matched,
  /** The loudness match in use, in dB for each side. */
  trim: { space: 0, stereo: 0 },
  undoable: false,
  redoable: false,
  /** How far playback has stepped down to keep up (see audio/governor.ts). */
  level: 0,
  /** The name of the sound being frozen, or nothing. */
  freezing: '',
  /** A render under way, or the files it made. Any change to the song discards both. */
  /** A render being turned into FLAC or MP3. */
  encoding: null as null | { kind: string; done: number },
  export: null as null | { done: number; files: { kind: string; file: File; report: Report }[] },
});

/** Told of every report from the audio thread, before the screens see it. */
export const transportWatchers: ((t: Transport) => void)[] = [];
player.onTransport = (t) => {
  for (const watch of transportWatchers) watch(t);
  matcher.pace(t.playing);
  app.transport = t;
};
player.onError = (reason) => app.problems.push(reason);
player.onLevel = (level) => (app.level = level);

export async function refresh() {
  app.projects = await listProjects();
  app.free = await freeBytes().catch(() => Infinity);
}

/** Puts the open song back as it was; how it stands now is kept as a version first. */
export async function restoreVersion(at: number): Promise<void> {
  const project = app.project;
  if (!project) return;
  app.problems = [];
  try {
    await flush();
    const now = current();
    const then = await readVersion(project.id, at);
    await keepVersion(now);
    player.stop();
    const restored = { ...then, id: now.id, session: now.session, decisions: now.decisions };
    await saveProject(restored);
    await show(restored);
  } catch (error) {
    app.problems.push(`not restored: ${(error as Error).message}`);
  }
}

let saveTimer: ReturnType<typeof setTimeout> | undefined;
/** While a song is being worked on, a version is kept this often. */
const VERSION_EVERY = 10 * 60 * 1000;
let versioned = 0;
let unsaved: Project | null = null;

export async function flush() {
  clearTimeout(saveTimer);
  const project = unsaved;
  unsaved = null;
  if (!project) return;
  try {
    const written = copy(project) as Project;
    await saveProject(written);
    changedSince.add(written.id);
    if (Date.now() - versioned > VERSION_EVERY) {
      versioned = Date.now();
      await keepVersion(written);
    }
  } finally {
    // The count taken when the change was made.
    app.holding--;
  }
}

export function save() {
  if (!app.project) return;
  // Copied when written, not at every step of a drag.
  if (!unsaved) app.holding++;
  unsaved = app.project;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => flush().catch((e: Error) => app.problems.push(`not saved: ${e.message}`)), 300);
}

const history = new History<Project>();
/** Set when the switch was tapped before the mix had been fully measured. */
let waitingForMatch = false;
/** Set until the open song's first full measurement is heard. */
let unmatched = true;

const current = () => copy(app.project) as Project;

let heardLayout: Layout = 'free';

/** The song as it is being listened to. */
function heard(): Project {
  const project = current();
  if (app.listenAs) project.layout = app.listenAs;
  return project;
}

/** Hears the mix as this setup, at the loudness of the stereo mix; null is the song's own. */
export function listenAs(layout: Layout | null) {
  app.listenAs = layout;
  cutSpeakers(0, 0);
  forgetExport();
  waitingForMatch = true;
  matcher.update(heard);
  hear();
}

/** Turns what is heard on headphones with the head. */
export function turnHead(yaw: number, pitch: number, roll: number) {
  player.listener(yaw, pitch, roll);
}

export function loudnessAgain() {
  player.loudnessAgain();
}

export function cutSpeakers(muted: number, soloed: number) {
  app.muted = muted;
  app.soloed = soloed;
  player.speakers(soloed || ~muted, soloed !== 0);
}

/** The audio the player was last given, to notice when a change calls for other audio. */
let loaded = '';
const audioOf = (project: Project) => JSON.stringify(tracks(project));

function hear() {
  if (!app.project) return;
  const project = heard();
  // The bits of a cut mean other speakers in another setup.
  if (project.layout !== heardLayout) {
    heardLayout = project.layout;
    if (app.muted || app.soloed) cutSpeakers(0, 0);
  }
  // Freezing, unfreezing and undoing either swap a sound's audio.
  if (audioOf(project) !== loaded) return void reload();
  player.apply(project, app.side, app.trim[app.side], new Set(app.writing));
}

/** Loads the song's audio again and carries on from where it was. */
async function reload() {
  const { frame, playing } = app.transport;
  if (await loadAudio(app.project!)) return;
  player.seek(frame);
  if (playing) void player.play();
}

// Trims are taken for a song's first measurement, so that what is heard is what a render will be.
// After that they change when the switch is tapped, so levels do not move while a mix is made.
function takeTrim() {
  const { space, stereo } = app.match;
  if (space === app.trim.space && stereo === app.trim.stereo) return;
  app.trim = { space, stereo };
  hear();
}

/** Forgets what has been measured, so that the next render measures again. For the phone check. */
export function unmeasure() {
  matcher.stop();
  app.match = { done: 0, space: 0, stereo: 0 };
}

const matcher = new Matcher(
  (match) => {
    app.match = match;
    // A song's first measurement is taken once it is whole: each change of level is work for the
    // engine, and in the Android app the song's movement is sent again with it.
    if (waitingForMatch || (unmatched && match.done === 1)) takeTrim();
    if (match.done === 1) waitingForMatch = unmatched = false;
  },
  (reason) => app.problems.push(reason),
);

export const delaysFull = (p: Project) =>
  p.sounds.filter((s) => s.effects.some((e) => e.type === 'delay')).length >= MAX_DELAYS;

export const fansFull = (p: Project) =>
  p.sounds.filter((s) => s.effects.some((e) => e.type === 'owambe')).length >= MAX_FANS;

export const triosFull = (p: Project) =>
  p.sounds.filter((s) => s.effects.some((e) => e.type === 'keke')).length >= MAX_TRIOS;

export const slowsFull = (p: Project) =>
  p.sounds.filter((s) => s.effects.some((e) => e.type === 'goslow')).length >= MAX_SLOWS;

export const tunesFull = (p: Project) =>
  p.sounds.filter((s) => s.effects.some((e) => e.type === 'oriki')).length >= MAX_TUNES;

/** The effects that can be added to a sound. */
export function addable(p: Project, s: Sound): FxType[] {
  return FX.filter(
    (t) =>
      // Third Mainland is a group's, and the bed's EQ the bed's.
      t !== 'mainland' &&
      t !== 'bedeq' &&
      !s.effects.some((e) => e.type === t) &&
      !(t === 'delay' && delaysFull(p)) &&
      !(t === 'owambe' && fansFull(p)) &&
      !(t === 'keke' && triosFull(p)) &&
      !(t === 'goslow' && slowsFull(p)) &&
      !(t === 'oriki' && tunesFull(p)) &&
      !(isInsert(t) && inserts(s).length >= MAX_INSERTS) &&
      // A new insert would undo the freeze, so it waits for Unfreeze.
      !(isHeld(p, s) && isInsert(t)),
  );
}

/** A sound that travels is placed, so a dry one is brought near. */
function placed(p: Project, ids: readonly string[]) {
  for (const s of p.sounds) if (ids.includes(s.id) && s.mode === 'dry') s.mode = 'near';
}

/** Gives the chosen sound's movement a shape, starting one for it if it has none. */
export function shapeFor(index: number, shape: Shape) {
  edit((p) => {
    const { id } = p.sounds[index]!;
    const movement = movementOf(p.movements, id);
    if (movement) movement.shape = shape;
    else p.movements.push(newMovement(crypto.randomUUID(), shape, [id]));
    placed(p, [id]);
  });
}

export function changeMovement(id: string, change: (m: Movement) => void, key = '') {
  edit((p) => {
    const movement = p.movements.find((m) => m.id === id);
    if (movement) change(movement);
  }, key);
}

/** Who travels together. They are spaced evenly; a movement with nobody left goes. */
export function setMembers(id: string, members: string[]) {
  edit((p) => {
    for (const m of p.movements) if (m.id !== id) m.members = m.members.filter((s) => !members.includes(s));
    const movement = p.movements.find((m) => m.id === id);
    if (movement) {
      movement.members = members;
      movement.apart = Math.round(360 / Math.max(1, members.length));
    }
    p.movements = p.movements.filter((m) => m.members.length);
    placed(p, members);
  });
}

/** Seconds of travel are worked out on a grid this fine, 50 ms. */
const TRAVEL_BLOCKS = 9;

/** What a movement's travel by loudness is made from. */
function travelSource(p: Project, m: Movement): { sounds: Sound[]; from: string } {
  const sounds = p.sounds.filter((s) => m.members.includes(s.id));
  const clips = sounds.map((s) => s.clips.map((c) => [c.audio, c.start, c.offset, c.length]));
  return { sounds, from: JSON.stringify([songFrames(p), clips]) };
}

/**
 * Works out again how far the movements led by loudness have got, where their sounds or the
 * song's length have changed. It follows from the song, so it is not a change to undo.
 */
async function refreshTravel() {
  const project = app.project;
  if (!project) return;
  for (const movement of project.movements) {
    if (movement.driver !== 'loudness') continue;
    const { sounds, from } = travelSource(project, movement);
    if (movement.travel?.from === from) continue;
    const heights = await songLevels(copy(project) as Project, copy(sounds) as Sound[]);
    // The song may have changed while the peaks were read; a later call then has it in hand.
    const now = app.project?.id === project.id ? app.project.movements.find((m) => m.id === movement.id) : undefined;
    if (!now || now.travel?.from === from || travelSource(app.project!, now).from !== from) return;
    const levels = new Float32Array(Math.ceil(heights.length / TRAVEL_BLOCKS));
    for (let i = 0; i < heights.length; i++) {
      const k = (i / TRAVEL_BLOCKS) | 0;
      levels[k] = Math.max(levels[k]!, heights[i]! ** 2);
    }
    now.travel = { from, points: travelFrom(levels, TRAVEL_BLOCKS * PEAK_BLOCK) };
    changed();
  }
}

/** The pass of a finger leading a movement, while it is down. */
let leading: { id: string; before: Point[]; taken: Point[]; gesture: number } | null = null;
let leads = 0;

const heldAt = (points: readonly Point[], t: number) => (points.length ? valueAt(points, t) : 0);

/** The finger has a movement `laps` round at this moment of the song. */
export function lead(id: string, laps: number) {
  const movement = app.project?.movements.find((m) => m.id === id);
  if (!movement) return;
  leading ??= { id, before: copy(movement.finger) as Point[], taken: [], gesture: ++leads };
  const t = Math.round(player.heardFrame());
  const last = leading.taken.at(-1);
  // The song has gone back, or has not moved: the pass carries on from where it is.
  if (last && t <= last.t) return;
  leading.taken.push({ t, v: laps, join: 'line' });
  writeLead(leading.taken, `lead:${leading.gesture}`);
}

/** Puts a pass into the finger's points: what was there before it, the pass, and what comes after. */
function writeLead(taken: Point[], key: string) {
  const { id, before } = leading!;
  const [start, end] = [taken[0]!.t, taken.at(-1)!.t];
  const held: Point[] = start > 0 ? [{ t: start - 1, v: heldAt(before, start - 1), join: 'step' }] : [];
  edit(
    (p) => {
      const movement = p.movements.find((m) => m.id === id);
      if (movement) movement.finger = [...before.filter((q) => q.t < start - 1), ...held, ...taken, ...before.filter((q) => q.t > end)];
    },
    key,
    Infinity,
  );
}

export function endLead() {
  if (!leading) return;
  const { taken, gesture } = leading;
  if (taken.length) writeLead(keepClose(taken, taken.map((p) => p.v), 0.004), `lead:${gesture}`);
  leading = null;
}

/** A plugin as it is put on a sound: Give Way there makes room for the likely voice among the others. */
export function newEffectOn(p: Project, index: number, type: FxType): Effect {
  const effect = newEffect(type);
  if (type !== 'giveway') return effect;
  const others = p.sounds.filter((_, i) => i !== index);
  return { ...effect, lead: (others.find((s) => s.role === 'spotlight') ?? others[0])?.id ?? null };
}

export function addEffect(index: number, type: FxType) {
  edit((p) => {
    p.sounds[index]!.effects = ordered([...p.sounds[index]!.effects, newEffectOn(p, index, type)]);
    settleSpaces(p);
  });
}

/** Whose Give Way: a group's, or the whole mix's. */
export type GiveWayTarget = 'mix' | { group: string };

export const giveWayFor = (p: Project, target: GiveWayTarget): Effect | null =>
  (target === 'mix' ? p.giveWay : p.groups.find((g) => g.id === target.group)?.giveWay) ?? null;

/** Shows the face of a group's or the mix's Give Way, putting one there first if there is none. */
export function openGiveWay(target: GiveWayTarget) {
  const project = app.project!;
  if (!giveWayFor(project, target)) {
    // It gives way to the likely voice from among the sounds that are not under it.
    const outside = project.sounds.filter((s) => target === 'mix' || s.group !== target.group);
    const lead = outside.find((s) => s.role === 'spotlight') ?? outside[0] ?? project.sounds[0];
    edit((p) => {
      const effect = { ...newEffect('giveway'), lead: lead?.id ?? null };
      if (target === 'mix') p.giveWay = effect;
      else p.groups.find((g) => g.id === target.group)!.giveWay = effect;
    });
  }
  app.face = null;
  app.space = null;
  app.glue = null;
  app.giveWay = target;
  app.screen = 'rack';
}

/** Shows the face of a group's Third Mainland, putting one there first if there is none. */
export function openGlue(group: string) {
  if (!app.project!.groups.find((g) => g.id === group)?.glue) {
    edit((p) => (p.groups.find((g) => g.id === group)!.glue = newEffect('mainland')));
  }
  app.face = null;
  app.space = null;
  app.giveWay = null;
  app.glue = group;
  app.screen = 'rack';
}

export const removeGlue = (group: string) => edit((p) => void (p.groups.find((g) => g.id === group)!.glue = null));

export function removeGiveWay(target: GiveWayTarget) {
  edit((p) => {
    if (target === 'mix') p.giveWay = null;
    else p.groups.find((g) => g.id === target.group)!.giveWay = null;
  });
}

/** Shows the face of one of a sound's effects. */
export function openFace(index: number, type: FxType) {
  app.selected = index;
  app.face = type;
  app.space = null;
  app.giveWay = null;
  app.glue = null;
  app.screen = 'rack';
}

/** Makes a space return that is not there yet. */
export function addSpace(slot: SpaceSlot) {
  edit((p) => {
    if (spaceOf(p, slot)) return;
    p.returns.push(spaceReturn(slot));
    p.returns.sort((a, b) => a.id.localeCompare(b.id));
  });
}

/** Shows the face of a space return. */
export function openSpace(slot: SpaceSlot) {
  app.face = null;
  app.giveWay = null;
  app.glue = null;
  app.space = slot;
  app.screen = 'rack';
}

/** Goes back to the whole song from a marked part, leaving repeat as it was. */
export function clearPart(): void {
  edit((p) => (p.loop = { on: p.loop.on, from: 0, to: 0 }));
}

export function toggle() {
  if (app.transport.playing) {
    app.transport.playing = false;
    player.pause();
  } else {
    app.transport.playing = true;
    void player.play();
  }
}

/** Arms recording, which happens on the stage, or lets it go. */
export function record() {
  app.recording = !app.recording;
  if (app.recording) app.screen = 'stage';
}

const DIM_DB = -20;

export function setMonitor(change: Partial<typeof app.monitor>) {
  Object.assign(app.monitor, change);
  const { db, dim, mono } = app.monitor;
  player.setMonitor(10 ** ((db + (dim ? DIM_DB : 0)) / 20), mono);
}

export function listen(side: Side) {
  app.side = side;
  waitingForMatch = app.match.done < 1;
  app.trim = { space: app.match.space, stereo: app.match.stereo };
  hear();
}

/** Works out what a follower cable reads, and has it heard once it is known. */
function follow() {
  if (app.project) void prepareFollow(app.project).then((fresh) => fresh && hear(), () => {});
}

function changed() {
  forgetExport();
  forgetMore();
  hear();
  follow();
  save();
  matcher.update(heard);
  void refreshTravel();
}

/**
 * Makes a change to the open song. Changes with the same `key` in quick succession are undone
 * in one step.
 */
export function edit(change: (project: Project) => void, key = '', within?: number) {
  if (!app.project) return;
  history.record(key, performance.now(), current, within);
  app.undoable = true;
  app.redoable = false;
  const before = glance(app.project);
  const pairs = paired(app.project);
  change(app.project);
  bringAlong(app.project, pairs);
  track(app.project, before);
  changed();
}

export function undo() {
  if (!app.project) return;
  stopGlide();
  const now = JSON.stringify(current());
  let previous = history.undo();
  // Undoing a stretch would leave the editor's span where the stretch put it.
  if (app.editing?.stretched) app.editing = null;
  // A gesture that ended where it began leaves a step with nothing in it.
  while (previous && JSON.stringify(previous) === now) previous = history.undo();
  app.undoable = history.size > 0;
  if (!previous) return;
  history.undone(JSON.parse(now) as Project);
  app.redoable = true;
  put(previous);
}

export function redo() {
  if (!app.project) return;
  const next = history.redo(current());
  if (!next) return;
  if (app.editing?.stretched) app.editing = null;
  app.undoable = true;
  app.redoable = history.ahead > 0;
  put(next);
}

/** The steps that can be gone back or forward to, each named for what it changed, and where the song is. */
export function steps(): { names: string[]; at: number } {
  if (!app.project) return { names: [], at: 0 };
  const states = history.all(current());
  return { names: states.slice(1).map((after, i) => stepName(states[i]!, after)), at: history.size };
}

/** Undoes or redoes until the song is as it was after step `to` (0 before the oldest kept). */
export function goTo(to: number): void {
  for (let n = history.size; n > to && app.undoable; n--) undo();
  for (let n = history.size; n < to && app.redoable; n++) redo();
}

function put(previous: Project) {
  // The loop is where the mixer is working and a listener's answers cannot be taken back, so
  // neither is part of what is undone.
  previous.loop = current().loop;
  previous.tests = current().tests;
  for (const entry of current().decisions) {
    if (entry.by === 'test') setStanding(previous, entry.id, entry.standing, 'test');
  }
  app.project = previous;
  changed();
}

export function keepSnapshot(slot: number) {
  edit((p) => (p.snapshots[slot] = captureMix(current())));
}

export function recallSnapshot(slot: number) {
  const mix = current().snapshots[slot];
  stopGlide();
  if (!mix) return;
  if (!app.glide) return edit((p) => applyMix(p, mix));
  const from = captureMix(current());
  const began = performance.now();
  // One step to undo, however long it takes.
  const key = `glide:${++glides}`;
  gliding = setInterval(() => {
    const share = Math.min(1, (performance.now() - began) / (1000 * app.glide));
    if (share < 1) return edit((p) => glideStep(p, from, mix, share), key, Infinity);
    stopGlide();
    edit((p) => applyMix(p, mix), key, Infinity);
  }, 50);
}

let glides = 0;
let gliding: ReturnType<typeof setInterval> | undefined;

/** Leaves a glide where it has got to. */
function stopGlide() {
  clearInterval(gliding);
  gliding = undefined;
}

/** Whatever is at work on an export, so that it can be given up. */
let exporting: { stop(): void }[] = [];

function forgetExport() {
  for (const job of exporting) job.stop();
  exporting = [];
  app.export = null;
}

async function hearAs(): Promise<void> {
  const place = PLACES.find((p) => p.id === app.place) ?? null;
  const db = place ? await matchDb(place) : 0;
  // A later tap may have overtaken this one while the level was measured.
  if ((place?.id ?? null) === app.place) player.setHearing(copy(app.ears.correction) as Correction, place, db);
}

export function hearIn(place: string | null): void {
  app.place = place;
  void hearAs();
}

export function keepEars(part: Partial<Ears>): void {
  Object.assign(app.ears, part);
  saveEars(copy(app.ears) as Ears);
  if (part.correction) void hearAs();
}

export async function chooseHead(head: HeadName): Promise<void> {
  if (head === app.ears.head) return;
  try {
    const filters = await useHead(head);
    player.setHead(filters);
    app.transport.playing = false;
    keepEars({ head });
    // What was measured or exported with the other head is not this one's.
    matcher.stop();
    changed();
  } catch (error) {
    app.problems.push(`the head was not changed: ${(error as Error).message}`);
  }
}

export async function playBurst({ head, azimuth }: Trial): Promise<void> {
  player.pause();
  app.transport.playing = false;
  try {
    const [{ wasm, filters }, taps] = await Promise.all([engineAssets(), headAsset(head)]);
    burstModule ??= await WebAssembly.compile(wasm.slice(0));
    await player.playOnce(burst(burstModule, filters, taps, azimuth));
  } catch (error) {
    app.problems.push(`the sound could not be played: ${(error as Error).message}`);
  }
}
let burstModule: WebAssembly.Module | undefined;

/** `inPage` keeps to the web layer's renderer on Android too, for the phone check to time. */
export async function exportSong(inPage = false) {
  forgetExport();
  app.problems = [];
  player.pause();
  app.transport.playing = false;
  const trim = app.match.done === 1 && !app.listenAs ? { space: app.match.space, stereo: app.match.stereo } : null;
  // Said before anything is waited for: whoever asked takes no export to mean it was given up.
  app.export = { done: 0, files: [] };
  try {
    const native = bridge();
    await (native?.renderNew && !inPage ? renderNatively(native, trim) : renderSong(trim));
  } catch (error) {
    forgetExport();
    app.problems.push(`not exported: ${(error as Error).message}`);
  }
}

async function renderSong(trim: typeof app.trim | null) {
  await prepareFollow(current());
  const work = workFor(current());
  const { wasm, filters } = await engineAssets();
  if (!app.export) return;
  const song = { projectId: work.projectId, wasm, filters, tracks: work.tracks, length: work.length };
  // The share of the whole that measuring takes, when it has to be done: one pass of two.
  const measuring = trim ? 0 : 0.5;
  if (!trim) {
    const job = measureTrims({ ...song, space: work.space, stereo: work.stereo }, (done) => {
      app.export = { done: done * measuring, files: [] };
    });
    exporting = [job];
    trim = await job.result;
    if (exporting[0] !== job) return;
  }
  const done = FILES.map(() => 0);
  const reports: Report[] = [];
  const workers = FILES.map(() => new Worker(new URL('./export/worker.ts', import.meta.url), { type: 'module' }));
  const jobs = workers.map((w) => ({ stop: () => w.terminate() }));
  exporting = jobs;
  await Promise.all(
    FILES.map(
      (name, i) =>
        new Promise<void>((resolve, reject) => {
          const worker = workers[i]!;
          worker.onerror = (e) => reject(new Error(e.message));
          worker.onmessage = (event: MessageEvent<ExportReply>) => {
            const reply = event.data;
            if (reply.type === 'failed') return reject(new Error(reply.reason));
            if (reply.type === 'done') return resolve(void (reports[i] = reply.report));
            done[i] = reply.done;
            app.export = { done: measuring + Math.min(0.99, (done[0]! + done[1]!) / 2) * (1 - measuring), files: [] };
          };
          const side = name === 'binaural' ? 'space' : 'stereo';
          worker.postMessage({ ...song, name, render: work[side], trim: trim![side] } satisfies ExportRequest);
        }),
    ),
  );
  const files = await Promise.all(
    FILES.map(async (kind, i) => ({ kind, file: await (await exportHandle(work.projectId, kind)).getFile(), report: reports[i]! })),
  );
  if (exporting !== jobs) return;
  for (const job of jobs) job.stop();
  exporting = [];
  // What is heard from here on is what was written.
  app.trim = trim;
  hear();
  app.export = { done: 1, files };
}

/** As renderSong, by the app's own engine. */
async function renderNatively(native: Bridge, trim: typeof app.trim | null) {
  await prepareFollow(current());
  const work = workFor(current());
  const { filters } = await engineAssets();
  if (!app.export) return;
  const song = { projectId: work.projectId, filters, tracks: work.tracks, length: work.length };
  const sides = [work.space, work.stereo];
  const measuring = trim ? 0 : 0.5;
  /** Renders both sides at once, each on a core or more of its own. */
  const both = async (renders: Render[], names: string[], from: number, share: number) => {
    const done = renders.map(() => 0);
    const jobs = renders.map((render, i) =>
      nativeRender(native, song, render, names[i]!, (part) => {
        done[i] = part;
        app.export = { done: from + Math.min(0.99, done.reduce((a, b) => a + b) / done.length) * share, files: [] };
      }),
    );
    exporting = jobs;
    const made = await Promise.all(jobs.map((job) => job.result));
    return exporting === jobs ? made : null;
  };
  // The stereo side is never turned (match/loudness.ts), so with no whole-mix controls set, the
  // render that measures it is already the file, and is written the once.
  const once = !trim && JSON.stringify(sides[1]!.master) === JSON.stringify(MASTER);
  let stereo: Awaited<ReturnType<typeof nativeRender>['result']> | null = null;
  if (!trim) {
    const measured = await both(sides, ['', once ? FILES[1] : ''], 0, measuring);
    if (!measured) return;
    trim = trims(measured[0]!.lufs, measured[1]!.lufs);
    if (once) stereo = measured[1]!;
  }
  const finals = [trimmed(sides[0]!, trim.space), trimmed(sides[1]!, trim.stereo)];
  const wanted = stereo ? 1 : 2;
  const rendered = await both(finals.slice(0, wanted), FILES.slice(0, wanted), measuring, 1 - measuring);
  if (!rendered) return;
  const made = stereo ? [...rendered, stereo] : rendered;
  exporting = [];
  // What is heard from here on is what was written.
  app.trim = trim;
  hear();
  app.export = { done: 1, files: FILES.map((kind, i) => ({ kind, file: made[i]!.file!, report: { lufs: made[i]!.lufs, peak: made[i]!.peak, turned: 0, channels: 2 } })) };
}

/**
 * Saves a two-channel render in the chosen format, encoding it first where that is not WAV; `as`
 * is what the file is called after the song. Settles once it is on its way, or has failed.
 */
export function saveExport(file: File, kind: string, format: Format = 'wav', as = kind): Promise<void> {
  const name = `${app.project!.name} ${as}.${format}`;
  if (format === 'wav') return Promise.resolve(download(file, name));
  let over = () => {};
  const done = new Promise<void>((resolve) => (over = resolve));
  const worker = (encoder = new Worker(new URL('./export/compressed.worker.ts', import.meta.url), { type: 'module' }));
  const end = (problem?: string) => {
    worker.terminate();
    app.encoding = null;
    if (problem) app.problems.push(`${name} not saved: ${problem}`);
    over();
  };
  app.encoding = { kind, done: 0 };
  worker.onerror = (e) => end(e.message);
  worker.onmessage = (event: MessageEvent<EncodeReply>) => {
    const reply = event.data;
    if (reply.type === 'progress') return void (app.encoding = { kind, done: reply.done });
    if (reply.type === 'failed') return end(reply.reason);
    end();
    download(reply.file, name);
  };
  worker.postMessage({ wav: file, format } satisfies EncodeRequest);
  return done;
}

let encoder: Worker | null = null;

/** What is being rendered and how far it is, for the phone's notification; null when nothing. */
export function renderProgress(): { title: string; percent: number } | null {
  const [title, done] =
    app.export && app.export.done < 1 ? ['Rendering binaural and stereo', app.export.done]
    : app.more && !app.more.file ? [`Rendering ${app.more.kind}`, app.more.done]
    : app.encoding ? ['Encoding', app.encoding.done]
    : [null, 0];
  return title === null ? null : { title, percent: Math.floor(done * 100) };
}

/** Gives up whatever is being rendered, as the notification's Cancel asks. */
export function cancelRender(): void {
  forgetExport();
  forgetMore();
  encoder?.terminate();
  encoder = null;
  app.encoding = null;
}

/** The worker or the app's own render that is making the file. */
let making: Worker | { stop(): void } | null = null;
let measuringMore: Measuring | null = null;

function forgetMore() {
  app.checking = null;
  measuringMore?.stop();
  measuringMore = null;
  if (making instanceof Worker) making.terminate();
  else making?.stop();
  making = null;
  app.more = null;
}

const savedAs = (kind: More) => (kind === 'speakers' ? fileSetup(current().layout).name : kind === 'adm' ? 'ADM' : kind === 'ambisonics' ? 'AmbiX' : kind === 'iamf' ? '7.1.4' : kind === 'objects' ? 'objects' : 'stems');

/** Makes stems, a file for the speakers or an ADM file, and saves it once it is whole. */
/** `inPage` keeps to the web layer's renderer on Android too, for the phone check to time. */
export async function exportMore(kind: More, keep = true, inPage = false): Promise<void> {
  forgetMore();
  app.problems = [];
  player.pause();
  app.transport.playing = false;
  app.more = { kind, done: 0, file: null };
  try {
    await prepareFollow(current());
    const project = current();
    const work = workFor(project);
    let trim = app.match.done === 1 && !app.listenAs ? { space: app.match.space, stereo: app.match.stereo } : null;
    const stems = project.sounds.map((sound) => ({
      name: sound.name,
      channels: sound.channels,
      track: soundTrack(sound),
      inserts: inserts(sound).map((e) => inSong(e, project)),
      lanes: insertLanes(project, sound),
      wires: wiresTo(project, sound.id, followed(project)).filter((w) => isInsertControl(w.control)),
    }));
    const { wasm, filters } = await engineAssets();
    // Given up, or the song changed, while that was read.
    if (app.more?.kind !== kind || making || measuringMore) return;
    // Stems are written as each sound is, at no particular loudness.
    const measured = trim || kind === 'stems' ? 0 : 0.5;
    if (measured) {
      const job = (measuringMore = measureTrims(
        { projectId: work.projectId, wasm, filters, tracks: work.tracks, length: work.length, space: work.space, stereo: work.stereo },
        (done) => (app.more = { kind, done: done * measured, file: null }),
      ));
      trim = await job.result;
      if (measuringMore !== job) return;
      measuringMore = null;
    }
    const native = bridge();
    if (native?.renderSurround && !inPage && (kind === 'speakers' || kind === 'adm')) {
      const matched = trimmed(work.space, trim!.space);
      const job = nativeSurround(
        native,
        { projectId: work.projectId, filters, tracks: work.tracks, length: work.length },
        { render: matched, setup: fileSetup(work.space.layout), names: stems.map((s) => s.name), song: project.name },
        kind,
        (done) => {
          if (making === job) app.more = { kind, done: measured + Math.min(0.99, done) * (1 - measured), file: null };
        },
      );
      making = job;
      const made = await job.result;
      if (making !== job) return;
      making = null;
      app.more = { kind, done: 1, ...made };
      if (keep) saveMore();
      return;
    }
    const worker = (making = new Worker(new URL('./export/more.worker.ts', import.meta.url), { type: 'module' }));
    const failed = (reason: string) => {
      forgetMore();
      app.problems.push(`not exported: ${reason}`);
    };
    worker.onerror = (e) => failed(e.message);
    worker.onmessage = async (event: MessageEvent<MoreReply>) => {
      if (making !== worker) return;
      const reply = event.data;
      if (reply.type === 'failed') return failed(reply.reason);
      if (reply.type === 'progress') return void (app.more = { kind, done: measured + reply.done * (1 - measured), file: null });
      const file = await (await exportHandle(work.projectId, kind, MORE[kind])).getFile();
      if (making !== worker) return;
      worker.terminate();
      making = null;
      app.more = { kind, done: 1, file, report: reply.report };
      if (keep) saveMore();
    };
    const length = work.length + (kind === 'stems' ? FROZEN_TAIL : 0);
    // An IAMF file always holds 7.1.4, whatever speakers the song is being worked on for.
    const space = kind === 'iamf' ? workFor({ ...project, layout: '7.1.4' }).space : work.space;
    const full = kind === 'objects' ? workFor({ ...project, layout: '7.1.4' }).space : undefined;
    worker.postMessage({ ...work, space, full, length, kind, wasm, filters, trim, song: project.name, stems } satisfies MoreRequest);
  } catch (error) {
    forgetMore();
    app.problems.push(`not exported: ${(error as Error).message}`);
  }
}

let checked: { found: Loudness; frames: number } | null = null;

/** Measures the song as an ADM delivery, without writing anything, and lists what would be turned away. */
export async function checkDelivery(): Promise<void> {
  forgetMore();
  app.problems = [];
  app.checks = null;
  player.pause();
  app.transport.playing = false;
  app.checking = 0;
  try {
    await prepareFollow(current());
    const project = current();
    const work = workFor(project);
    const { wasm, filters } = await engineAssets();
    let trim = app.match.done === 1 && !app.listenAs ? app.match.space : null;
    if (trim === null) {
      const job = (measuringMore = measureTrims(
        { projectId: work.projectId, wasm, filters, tracks: work.tracks, length: work.length, space: work.space, stereo: work.stereo },
        (done) => (app.checking = done / 2),
      ));
      trim = (await job.result).space;
      if (measuringMore !== job) return;
      measuringMore = null;
    }
    const matched = trimmed(work.space, trim);
    const found = await new Promise<Loudness>((resolve, reject) => {
      const worker = (making = new Worker(new URL('./export/loudness.worker.ts', import.meta.url), { type: 'module' }));
      worker.onerror = (e) => reject(new Error(e.message));
      worker.onmessage = (event: MessageEvent<LoudnessReply>) => {
        worker.terminate();
        making = null;
        if (event.data.type === 'failed') reject(new Error(event.data.reason));
        else resolve(event.data);
      };
      const job = { setup: fileSetup(work.space.layout), render: matched, channels: work.tracks.map((t) => t.channels), length: work.length, names: project.sounds.map((s) => s.name), song: project.name };
      worker.postMessage({ projectId: work.projectId, wasm, filters, tracks: work.tracks, job } satisfies LoudnessRequest);
    });
    app.checks = deliveryChecks({
      found,
      level: project.delivery?.level ?? 0,
      headphones: project.sounds.filter((_, i) => (matched.settings[i]?.gain ?? 0) > 0).map((s) => s.binaural ?? 'mid'),
      // Both files run for the song and the same tail after it.
      frames: work.length + TAIL,
      stereoFrames: work.length + TAIL,
    });
    checked = { found, frames: work.length + TAIL };
  } catch (error) {
    app.problems.push(`not checked: ${(error as Error).message}`);
  }
  app.checking = null;
}

/** Keeps a film with the song, or with null takes it away. */
export async function setPicture(file: File | null): Promise<void> {
  const project = app.project!;
  try {
    if (file) await saveVideo(project.id, file);
    else await removeVideo(project.id);
  } catch (error) {
    app.problems.push(`the film was not kept: ${(error as Error).message}`);
    return;
  }
  if (app.project?.id !== project.id) return;
  edit((p) => (p.picture = file ? { name: file.name, start: p.picture?.start ?? 0 } : undefined));
}

/** The integrated loudness of the voices, through the song's mix, with everything else silent. */
export async function dialogueLoudness(): Promise<void> {
  app.dialogue = 'measuring';
  try {
    await prepareFollow(current());
    const project = current();
    if (!project.sounds.some((s) => s.kind === 'voice')) {
      app.dialogue = 'none';
      return;
    }
    const work = workFor(project);
    const { wasm, filters } = await engineAssets();
    const only = { ...work.space, settings: work.space.settings.map((s, i) => (project.sounds[i]!.kind === 'voice' ? s : { ...s, gain: 0 })) };
    app.dialogue = await new Promise<number>((resolve, reject) => {
      const worker = new Worker(new URL('./export/measure.worker.ts', import.meta.url), { type: 'module' });
      worker.onerror = (e) => reject(new Error(e.message));
      worker.onmessage = (event: MessageEvent<MeasureReply>) => {
        if (event.data.type === 'progress') return;
        worker.terminate();
        if (event.data.type === 'failed') reject(new Error(event.data.reason));
        else resolve(event.data.lufs);
      };
      worker.postMessage({ projectId: work.projectId, wasm, filters, tracks: work.tracks, length: work.length, render: only } satisfies MeasureRequest);
    });
  } catch (error) {
    app.dialogue = null;
    app.problems.push(`not measured: ${(error as Error).message}`);
  }
}

/** Makes the change a failed check asks for, and marks it mended without measuring again. */
export function mendDelivery(fix: Fix): void {
  edit((p) => {
    const delivery = { ...DELIVERY_SETTINGS, ...p.delivery };
    if (fix.kind === 'quieter') p.delivery = { ...delivery, level: (delivery.level ?? 0) - fix.db };
    else if (fix.kind === 'headphones') for (const s of p.sounds) delete s.binaural;
    else for (const s of p.sounds) if (s.lfe) s.lfe /= 2;
  });
  forgetMore();
  // The low channel has to be heard again; the rest follows from what was measured.
  if (fix.kind === 'low') return void checkDelivery();
  const project = current();
  app.checks = deliveryChecks({
    found: checked!.found,
    level: project.delivery?.level ?? 0,
    headphones: project.sounds.map((s) => s.binaural ?? 'mid'),
    frames: checked!.frames,
    stereoFrames: checked!.frames,
  });
}

export interface AlbumEntry {
  id: string;
  joined: boolean;
}

let album: { stop(): void } | null = null;

export function stopAlbum(): void {
  album?.stop();
  album = null;
  app.album = null;
}

/** Renders each song in order as its own Render screen would, and saves them as one ZIP. */
export async function makeAlbum(entries: AlbumEntry[], side: 'binaural' | 'stereo'): Promise<void> {
  stopAlbum();
  app.problems = [];
  player.pause();
  let stopped = false;
  let running: { stop(): void } | null = null;
  const mine = (album = { stop: () => ((stopped = true), running?.stop()) });
  app.album = 0;
  try {
    await flush();
    const { wasm, filters } = await engineAssets();
    const tracksOf: AlbumTrack[] = [];
    for (const [i, entry] of entries.entries()) {
      const project = await loadProject(entry.id);
      await prepareFollow(project);
      const work = workFor(project);
      const song = { projectId: work.projectId, wasm, filters, tracks: work.tracks, length: work.length };
      const told = (done: number) => {
        if (album === mine) app.album = ((i + done) / entries.length) * 0.95;
      };
      const measuring = measureTrims({ ...song, space: work.space, stereo: work.stereo }, (done) => told(done / 2));
      running = measuring;
      const trim = await measuring.result;
      if (stopped) return;
      await new Promise<void>((resolve, reject) => {
        const worker = new Worker(new URL('./export/worker.ts', import.meta.url), { type: 'module' });
        running = { stop: () => worker.terminate() };
        worker.onerror = (e) => (worker.terminate(), reject(new Error(e.message)));
        worker.onmessage = (event: MessageEvent<ExportReply>) => {
          const reply = event.data;
          if (reply.type === 'progress') return told(0.5 + reply.done / 2);
          worker.terminate();
          if (reply.type === 'failed') reject(new Error(reply.reason));
          else resolve();
        };
        const which = side === 'binaural' ? 'space' : 'stereo';
        worker.postMessage({ ...song, name: side, render: work[which], trim: trim[which] } satisfies ExportRequest);
      });
      if (stopped) return;
      const wav = await (await exportHandle(work.projectId, side)).getFile();
      tracksOf.push({ name: project.name, wav, frames: work.length, joined: entry.joined });
    }
    const zip = await albumZip(tracksOf, (done) => {
      if (album === mine) app.album = 0.95 + 0.05 * done;
    });
    if (stopped) return;
    download(zip, `Album ${side}.zip`);
  } catch (error) {
    if (!stopped) app.problems.push(`album not made: ${(error as Error).message}`);
  }
  if (album === mine) stopAlbum();
}

export function saveMore(): void {
  const made = app.more;
  if (made?.file) download(made.file, `${app.project!.name} ${savedAs(made.kind)}.${MORE[made.kind]}`);
}

function forgetHistory() {
  history.clear();
  app.undoable = false;
  app.redoable = false;
}

/** True when the player kept its place (see Player.load). */
async function loadAudio(project: Project): Promise<boolean> {
  const song = copy(project) as Project;
  loaded = audioOf(song);
  let kept = false;
  try {
    kept = await player.load(song);
    hear();
    follow();
  } catch (error) {
    app.problems.push(`playback is not available: ${(error as Error).message}`);
  }
  matcher.update(heard);
  return kept;
}

async function show(project: Project) {
  forgetHistory();
  forgetMore();
  app.listenAs = null;
  cutSpeakers(0, 0);
  matcher.stop();
  app.screen = 'session';
  app.editing = null;
  app.timeline = newTimeline();
  app.face = null;
  app.bay = false;
  app.space = null;
  app.giveWay = null;
  app.glue = null;
  app.limiter = false;
  app.selected = 0;
  app.picking = false;
  app.picked = [];
  app.find = '';
  stopGlide();
  app.recording = false;
  app.writing = [];
  app.side = 'space';
  app.trim = { space: 0, stereo: 0 };
  waitingForMatch = false;
  unmatched = true;
  app.project = project;
  app.transport = { ...STOPPED };
  await loadAudio(app.project);
  void refreshTravel();
}

/** Renders no sound refers to any more. Undo starts afresh on opening, so nothing can want them. */
async function dropUnused(project: Project) {
  const used = new Set(project.sounds.map((s) => s.frozen && frozenId(s.frozen.key)));
  for (const s of project.sounds) {
    for (const clip of s.clips) used.add(clip.audio);
    s.takes = s.takes.filter((t) => !t.made || used.has(t.id));
  }
  for (const id of await versionAudio(project.id)) used.add(id);
  for (const id of await listAudio(project.id)) if (/^(frozen|made)-/.test(id) && !used.has(id)) await deleteAudio(project.id, id);
}

/** Opens the clip editor on the stretch of the song a clip covers. */
export function openClip(index: number, clipId: string) {
  const sound = current().sounds[index]!;
  const clip = sound.clips.find((c) => c.id === clipId);
  if (!clip) return;
  app.selected = index;
  app.editing = { sound: sound.id, from: clip.start, to: clip.start + clip.length };
}

/** The named shaping of a take, worked out and stored if the sound does not have it yet. */
async function shapedTake(projectId: string, sound: Sound, of: string, shape: TakeShape, voice: boolean): Promise<AudioRef> {
  const id = madeId(of, shape, voice);
  const known = sound.takes.find((t) => t.id === id);
  if (known) return known;
  const { channels } = sound.takes.find((t) => t.id === of)!;
  const made = { of, ...shape, voice };
  const wasm = await stretchAsset();
  const worker = new Worker(new URL('./clip/worker.ts', import.meta.url), { type: 'module' });
  app.holding++;
  try {
    const frames = await new Promise<number>((resolve, reject) => {
      worker.onerror = (e) => reject(new Error(e.message));
      worker.onmessage = (event: MessageEvent<ShapeReply>) =>
        event.data.type === 'done' ? resolve(event.data.frames) : reject(new Error(event.data.reason));
      worker.postMessage({ projectId, wasm, id, channels, made } satisfies ShapeRequest);
    });
    return { id, channels, frames, made };
  } finally {
    app.holding--;
    worker.terminate();
  }
}

/** Works out what the phrase needs and then changes it in one step, which Undo takes back. */
async function withShaped(
  soundId: string,
  needs: { of: string; shape: TakeShape }[],
  change: (sound: Sound) => void,
) {
  const project = current();
  const sound = project.sounds.find((s) => s.id === soundId);
  if (!sound || app.shaping) return;
  app.shaping = true;
  app.problems = [];
  try {
    const voice = sound.kind === 'voice';
    const fresh: AudioRef[] = [];
    for (const { of, shape } of needs) {
      const take = await shapedTake(project.id, sound, of, shape, voice);
      if (!sound.takes.some((t) => t.id === take.id) && !fresh.some((t) => t.id === take.id)) fresh.push(take);
    }
    // Another song may have been opened while the work went on.
    if (app.project?.id !== project.id) return;
    edit((p) => {
      const own = p.sounds.find((s) => s.id === soundId)!;
      own.takes.push(...fresh);
      change(own);
    });
  } catch (error) {
    app.problems.push(`not changed: ${(error as Error).message}`);
  } finally {
    app.shaping = false;
  }
}

/** Stretches, pitches or turns round the phrase in the editor. */
export async function shapePhrase(will: TakeShape) {
  const editing = app.editing!;
  const sound = current().sounds.find((s) => s.id === editing.sound)!;
  const needs = phrase(sound.clips, editing).map((c) => ({ of: originalOf(sound.takes.find((t) => t.id === c.audio)!), shape: will }));
  let to = editing.to;
  await withShaped(editing.sound, needs, (own) => {
    const next = reshape(phrase(own.clips, editing), own.takes, will, own.kind === 'voice', editing);
    own.clips = replaced(own.clips, editing, next.clips);
    to = next.span.to;
  });
  if (app.editing?.sound === editing.sound) app.editing = { ...editing, to, stretched: to !== editing.to || editing.stretched };
}

/** Plays one part of the phrase from another of the sound's takes. */
export async function takeFor(segment: Span, of: string) {
  const editing = app.editing!;
  const sound = current().sounds.find((s) => s.id === editing.sound)!;
  const first = phrase(sound.clips, editing)[0];
  if (!first) return;
  const shape = shapeOf(sound.takes.find((t) => t.id === first.audio)!);
  await withShaped(editing.sound, [{ of, shape }], (own) => {
    const take = own.takes.find((t) => t.id === madeId(of, shape, own.kind === 'voice'))!;
    const next = chooseTake(phrase(own.clips, editing), segment, take.id, take.frames, () => crypto.randomUUID());
    own.clips = replaced(own.clips, editing, next);
  });
}

/** Changes the phrase's clips in one step. */
export function editPhrase(change: (clips: Clip[]) => Clip[], key = '') {
  const editing = app.editing!;
  edit((p) => {
    const own = p.sounds.find((s) => s.id === editing.sound)!;
    own.clips = replaced(own.clips, editing, change(phrase(own.clips, editing)));
  }, key);
}

/** Loads another recording of a sound, to take parts from. */
export async function addTake(soundId: string, file: File) {
  const project = current();
  app.shaping = true;
  app.problems = [];
  try {
    await importFiles(project.id, [file], (reply) => {
      if (app.project?.id !== project.id) return;
      const sound = app.project.sounds.find((s) => s.id === soundId);
      if (reply.type === 'failed') app.problems.push(`not added: ${reply.reason}`);
      if (reply.type !== 'done' || !sound) return;
      edit((p) => p.sounds.find((s) => s.id === soundId)!.takes.push({ id: reply.id, channels: reply.channels, frames: reply.frames }));
    });
  } catch (error) {
    app.problems.push(`not added: ${(error as Error).message}`);
  } finally {
    app.shaping = false;
  }
}

let freezer: Worker | null = null;

/** Renders the sound's inserts to storage and plays that in their place. */
export async function freezeSound(index: number, auto = false) {
  const project = current();
  const sound = project.sounds[index]!;
  // Asking for a freeze the app already made makes it the person's own.
  if (!auto && isFrozen(project, sound) && sound.frozen!.auto) return edit(() => delete sound.frozen!.auto);
  if (app.freezing || !inserts(sound).length || isFrozen(project, sound)) return;
  app.freezing = sound.name;
  app.problems = [];
  try {
    const { wasm, filters } = await engineAssets();
    const made = madeFrom(project, sound);
    await prepareFollow(project);
    const wires = wiresTo(project, sound.id, followed(project)).filter((w) => isInsertControl(w.control));
    const worker = (freezer = new Worker(new URL('./freeze/worker.ts', import.meta.url), { type: 'module' }));
    const key = await new Promise<string>((resolve, reject) => {
      worker.onerror = (e) => reject(new Error(e.message));
      worker.onmessage = (event: MessageEvent<FreezeReply>) =>
        event.data.type === 'done' ? resolve(event.data.key) : reject(new Error(event.data.reason));
      worker.postMessage({
        projectId: project.id, wasm, filters, track: soundTrack(sound), frames: soundEnd(sound) + FROZEN_TAIL,
        inserts: inserts(sound).map((e) => inSong(e, project)), lanes: insertLanes(project, sound), wires,
      } satisfies FreezeRequest);
    });
    // The song may have been closed or the sound changed while it was rendering.
    const now = app.project?.id === project.id ? app.project.sounds.find((s) => s.id === sound.id) : undefined;
    if (now && madeFrom(current(), copy(now) as Sound) === made) {
      // The app's own freeze is no step of the person's, to be undone.
      if (auto) {
        now.frozen = { key, made, auto };
        changed();
      } else edit(() => (now.frozen = { key, made }));
    }
  } catch (error) {
    app.problems.push(`${sound.name} was not frozen: ${(error as Error).message}`);
  } finally {
    freezer?.terminate();
    freezer = null;
    app.freezing = '';
  }
}

export function unfreezeSound(index: number) {
  edit((p) => (p.sounds[index]!.frozen = null));
}

/** The sounds whose inserts cost the most to run live, dearest first. */
export function dearest(project: Project): number[] {
  // Relative cost per channel, from the engine's benchmark.
  const cost: Partial<Record<FxType, number>> = { festac: 20, palmwine: 9, suya: 8, gangan: 3, saturator: 4, compressor: 1, eq: 1, cut: 1 };
  return project.sounds
    .map((s, i) => ({
      i,
      cost: isFrozen(project, s) ? 0 : inserts(s).reduce((sum, e) => sum + (e.on ? (cost[e.type] ?? 0) : 0), 0) * s.channels,
    }))
    .filter((s) => s.cost > 0)
    .sort((a, b) => b.cost - a.cost)
    .map((s) => s.i);
}

export async function open(id: string) {
  app.problems = [];
  try {
    await openStored(id);
  } catch (error) {
    app.problems.push(`not opened: ${(error as Error).message}`);
  }
}

async function openStored(id: string) {
  const project = await loadProject(id);
  // As it was left, before anything this session does.
  await keepVersion(project);
  versioned = Date.now();
  await dropUnused(project);
  // What was left open last time belongs to that session.
  closeDecision(project);
  project.session += 1;
  await saveProject(project);
  await show(project);
}

/** Saves the open song, recordings and all, as one file that `openFile` reads anywhere. */
export async function saveSession(): Promise<void> {
  try {
    await flush();
    const project = current();
    const file = await sessionFile(project, (done) => (app.busy = `Packing ${Math.floor(done * 100)}%`));
    download(file, `${project.name}.${SESSION_TYPE}`);
  } catch (error) {
    app.problems.push(`no session file was made: ${(error as Error).message}`);
  } finally {
    app.busy = '';
  }
}

export async function openFile([file]: File[]): Promise<void> {
  app.problems = [];
  app.busy = 'Opening';
  try {
    await openStored(await addSession(file!));
  } catch (error) {
    app.problems.push(`not opened: ${(error as Error).message}`);
    await refresh();
  } finally {
    app.busy = '';
  }
}

export async function close() {
  // What is still arriving would be lost.
  if (app.busy.startsWith('Loading')) {
    app.problems = ['Wait until the stems have loaded before leaving the song.'];
    return;
  }
  player.stop();
  matcher.stop();
  forgetExport();
  await flush();
  // A song that never received a sound is not worth keeping.
  if (app.project && !app.project.sounds.length) await deleteProject(app.project.id);
  else void backUp();
  app.project = null;
  app.stems = null;
  app.problems = [];
  await refresh();
}

/** A deletion under way, so that a new song does not count the one going. */
let removing: Promise<unknown> = Promise.resolve();

/** A new name for a song that is not open. */
export async function renameSong(id: string, name: string) {
  const project = await loadProject(id);
  await saveProject({ ...project, name });
  await refresh();
}

/** A second song with its own copy of the recordings, made by way of its session file. */
export async function copySong(id: string) {
  app.problems = [];
  app.busy = 'Copying';
  try {
    const project = await loadProject(id);
    const made = await loadProject(await addSession(await sessionFile(project)));
    await saveProject({ ...made, name: `${project.name} copy` });
  } catch (error) {
    app.problems.push(`not copied: ${(error as Error).message}`);
  } finally {
    app.busy = '';
    await refresh();
  }
}

/** The song as one session file, saved without opening it. */
export async function backUpSong(id: string) {
  app.problems = [];
  app.busy = 'Packing';
  try {
    const project = await loadProject(id);
    download(await sessionFile(project), `${project.name}.${SESSION_TYPE}`);
  } catch (error) {
    app.problems.push(`no session file was made: ${(error as Error).message}`);
  } finally {
    app.busy = '';
  }
}

export async function remove(id: string) {
  const gone = deleteProject(id);
  removing = gone.catch(() => {});
  await gone;
  await refresh();
}

interface Imported extends AudioRef {
  name: string;
}

/** Converts and stores the files in a worker, telling `on` how each one goes. */
async function importFiles(projectId: string, files: File[], on: (reply: ImportReply, id: string, file: File) => void) {
  // Ask the browser not to clear the songs when the phone runs low on space.
  void navigator.storage.persist?.();
  const { wasm } = await engineAssets();
  const request: ImportRequest = { projectId, wasm, files: [] };
  const byId = new Map<string, File>();
  for (const file of files) {
    const id = crypto.randomUUID();
    byId.set(id, file);
    on({ type: 'progress', id, done: 0 }, id, file);
  }
  // Several at once, as many as there are cores to spare. Each lane decodes a file and converts it
  // before taking the next, so no more decoded audio is in hand than there are lanes. The songs'
  // sounds stand in the files' order, so a file that finishes early waits for those before it to
  // be told.
  const finished = new Map<string, ImportReply>();
  const order = [...byId.keys()];
  let told = 0;
  const tell = () => {
    for (let reply; told < order.length && (reply = finished.get(order[told]!)); told++) on(reply, order[told]!, byId.get(order[told]!)!);
  };
  // What the Android app takes it imports itself; the page converts the rest.
  const native = bridge();
  const left = native
    ? await importNatively(native, projectId, byId, (reply) => {
        if (reply.type === 'finished') return;
        if (reply.type === 'progress') return on(reply, reply.id, byId.get(reply.id)!);
        finished.set(reply.id, reply);
        tell();
      })
    : null;
  const waiting = [...byId].filter(([id]) => left?.has(id) ?? true);
  if (!waiting.length) return;
  const spare = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1, waiting.length));
  const workers = Array.from({ length: spare }, () => new Worker(new URL('./import/worker.ts', import.meta.url), { type: 'module' }));
  /** Converts one decoded file and settles when the worker has no more to say about it. */
  const converted = (worker: Worker, id: string, file: Blob) =>
    new Promise<void>((resolve, reject) => {
      worker.onerror = (e) => reject(new Error(e.message));
      worker.onmessage = (event: MessageEvent<ImportReply>) => {
        const reply = event.data;
        if (reply.type === 'finished') return resolve();
        if (reply.type === 'progress') return on(reply, reply.id, byId.get(reply.id)!);
        finished.set(reply.id, reply);
        tell();
      };
      worker.postMessage({ ...request, files: [{ id, file }] } satisfies ImportRequest);
    });
  try {
    await Promise.all(
      workers.map(async (worker) => {
        for (let next; (next = waiting.shift()); ) {
          const [id, file] = next;
          let wav: Blob;
          try {
            wav = await asWav(file);
          } catch (error) {
            finished.set(id, { type: 'failed', id, reason: (error as Error).message });
            tell();
            continue;
          }
          await converted(worker, id, wav);
        }
      }),
    );
  } finally {
    for (const worker of workers) worker.terminate();
  }
}

/** Room left for songs: the phone's own figure in the app, the browser's allowance elsewhere. */
async function freeBytes(): Promise<number> {
  const native = bridge();
  if (native?.freeBytes) return native.freeBytes();
  const { quota = Infinity, usage = 0 } = (await navigator.storage.estimate?.()) ?? {};
  return quota - usage;
}

const byName = (files: File[]) => [...files].sort((a, b) => a.name.localeCompare(b.name));

/** Brings files into the open song, showing each on the Load stems screen. */
async function bring(files: File[]) {
  const project = app.project!;
  app.problems = [];
  app.stems ??= [];
  // A whole mix in one file comes in as a sound for each of its speakers.
  const placed = new Map<string, Partial<Sound>>();
  try {
    app.busy = 'Loading';
    files = (
      await Promise.all(
        files.map(async (file) => {
          const parts = await takeApart(file);
          return (
            parts?.map(({ name, wav, spot, low, bed }) => {
              const made = new File([wav], `${name}.wav`, { type: 'audio/wav' });
              // The file already holds the room it was mixed in.
              placed.set(made.name, { ...spot, width: 0, room: 0, mode: low ? 'dry' : 'near', ...(low ? { low } : {}), ...(bed ? { bed } : {}) });
              return made;
            }) ?? [file]
          );
        }),
      )
    ).flat();
  } catch (error) {
    app.problems.push(`not loaded: ${(error as Error).message}`);
    app.busy = '';
    return;
  }
  const room = MAX_SOUNDS - project.sounds.length;
  if (files.length > room) app.problems.push(`A song holds ${MAX_SOUNDS} sounds. The rest were left out.`);
  const taken = byName(files).slice(0, room);
  app.busy = 'Loading';
  try {
    // Said, and checked, before anything is written.
    app.needed = (await Promise.all(taken.map((f) => storedBytes(f, !!bridge())))).reduce((a, b) => a + b, 0);
    const free = await freeBytes();
    if (app.needed * 1.05 > free) {
      app.problems.push(`Not loaded: these files need about ${megabytes(app.needed)} and there is ${megabytes(free)} free. Make room, or load fewer.`);
      return;
    }
    let waiting = taken.length;
    await importFiles(project.id, taken, (reply, id, file) => {
      // Left for the songs list while the files were still coming.
      if (app.project?.id !== project.id) return;
      // Gone once the song has been opened; what still comes goes straight into it.
      let entry = app.stems?.find((e) => e.id === id);
      if (app.stems && !entry) {
        app.stems.push({ id, file: file.name, done: 0 });
        entry = app.stems.at(-1)!;
      }
      if (reply.type === 'progress') {
        if (entry) entry.done = reply.done;
        return;
      }
      waiting--;
      if (!app.stems) app.busy = waiting ? `Loading ${waiting} more` : '';
      if (reply.type === 'failed') {
        if (entry) entry.refused = reply.reason;
        else app.problems.push(`${file.name} not loaded: ${reply.reason}`);
      } else if (reply.type === 'done') {
        if (entry) entry.done = 1;
        const sounds = app.project.sounds;
        sounds.push({ ...newSound(reply, cleanName(file.name), sounds.length, file.name), ...placed.get(file.name) });
        if (app.stems) return save();
        // Into the open song. Undo starts again, or it would take the arrival back.
        forgetHistory();
        changed();
      }
    });
  } catch (error) {
    app.problems.push(`loading stopped: ${(error as Error).message}`);
  } finally {
    app.busy = '';
  }
}

/** The first "Song N" no kept song has, since songs can be deleted from anywhere in the list. */
async function freeName(): Promise<string> {
  // Read from storage: the list on screen may not have caught up with a deletion.
  await removing;
  const taken = new Set((await listProjects()).map((p) => p.name));
  let n = 1;
  while (taken.has(`Song ${n}`)) n++;
  return `Song ${n}`;
}

export async function createSong(files: File[], layout: Project['layout'] = 'free') {
  let project: Project;
  // Saved before the audio, so that an import cut short still shows up and can be deleted.
  try {
    project = { ...emptyProject(await freeName()), layout };
    await saveProject(project);
  } catch (error) {
    app.problems.push(`no song was started: ${(error as Error).message}`);
    return;
  }
  forgetHistory();
  forgetMore();
  matcher.stop();
  app.project = project;
  app.transport = { ...STOPPED };
  const master = files.length === 1 && /\.(wav|bwf)$/i.test(files[0]!.name) ? await readAdm(files[0]!).catch(() => null) : null;
  if (master) await bringMaster(files[0]!, master);
  else if (files.some((f) => foreignName(f.name))) await bringForeign(files.find((f) => foreignName(f.name))!, files.filter((f) => !foreignName(f.name)));
  else await bring(files);
}

const foreignName = (name: string) => /\.(dawproject|aaf)$/i.test(name);

/**
 * A song made in another program: its tracks come in as sounds with their clips where they were,
 * and what could not be carried is listed.
 */
async function bringForeign(file: File, beside: File[]) {
  const project = app.project!;
  app.problems = [];
  app.stems = [];
  app.busy = 'Loading';
  try {
    const name = file.name.replace(/\.[^.]+$/, '');
    const found = /\.aaf$/i.test(file.name) ? await readAaf(file, name, beside) : await readDawproject(file, name);
    if (!found.tracks.length) throw new Error('it has no audio tracks with clips');
    // Each recording a track plays is imported once for that track, as one of its sound's takes.
    const wanted = found.tracks.flatMap((track) => [...new Set(track.clips.map((c) => c.file))].map((path) => ({ track, path })));
    const room = wanted.slice(0, MAX_SOUNDS);
    if (room.length < wanted.length) found.left.push(`A song holds ${MAX_SOUNDS} sounds. The rest were left out.`);
    const made = room.map(({ track, path }, i) => ({
      track,
      path,
      // Audio held inside an AAF file has no name of its own, only an identifier.
      file: new File([found.files.get(path)!], /\.\w+$/.test(path) ? `${i + 1} ${path.split('/').at(-1)!}` : `${i + 1} ${track.name}.wav`),
    }));
    const audio = new Map<File, AudioRef>();
    await importFiles(project.id, made.map((m) => m.file), (reply, id, from) => {
      if (reply.type === 'progress') {
        const entry = app.stems?.find((e) => e.id === id);
        if (entry) entry.done = reply.done;
        else app.stems?.push({ id, file: from.name, done: reply.done });
      } else if (reply.type === 'failed') found.left.push(`${from.name} not loaded: ${reply.reason}`);
      else if (reply.type === 'done') audio.set(from, { id: reply.id, channels: reply.channels, frames: reply.frames });
    });
    if (app.project?.id !== project.id) return;
    const sounds = app.project.sounds;
    for (const track of found.tracks) {
      const mine = made.filter((m) => m.track === track && audio.has(m.file));
      if (!mine.length) continue;
      const sound = newSound(audio.get(mine[0]!.file)!, track.name, sounds.length, mine[0]!.file.name.replace(/^\d+ /, ''));
      sound.takes = mine.map((m) => audio.get(m.file)!);
      sound.gainDb = track.gainDb;
      sound.mute = track.mute;
      // A pan becomes a direction between the two front speakers.
      sound.azimuth = Math.round(-30 * track.pan);
      sound.clips = track.clips.flatMap((clip) => {
        const take = mine.find((m) => m.path === clip.file);
        if (!take) return [];
        const ref = audio.get(take.file)!;
        const offset = Math.min(ref.frames - 1, Math.round(clip.offset * RATE));
        const length = Math.min(ref.frames - offset, Math.round(clip.length * RATE));
        if (length <= 0) return [];
        const fade = (s: number) => Math.min(length, Math.round(s * RATE));
        return [{ id: crypto.randomUUID(), audio: ref.id, start: Math.round(clip.start * RATE), offset, length, gainDb: clip.gainDb, fadeIn: fade(clip.fadeIn), fadeOut: fade(clip.fadeOut) }];
      });
      sounds.push(sound);
    }
    app.project.name = found.name;
    app.project.tempo = { ...app.project.tempo, bpm: found.bpm, beats: found.beats, unit: found.unit };
    app.project.sections = found.markers.map((m) => ({ id: crypto.randomUUID(), name: m.name, start: Math.round(m.start * RATE) })).sort((a, b) => a.start - b.start);
    app.problems.push(...found.left);
    app.stems = app.stems?.map((e) => ({ ...e, done: 1 })) ?? null;
    save();
  } catch (error) {
    app.problems.push(`not opened: ${(error as Error).message}`);
  } finally {
    app.busy = '';
  }
}

/** An immersive master comes in as a sound for each channel, standing and moving as it says. */
async function bringMaster(file: File, master: AdmFile) {
  const project = app.project!;
  app.problems = [];
  app.stems = [];
  app.busy = 'Loading';
  let parts: Awaited<ReturnType<typeof split>>;
  try {
    parts = await split(file, master);
  } catch (error) {
    app.problems.push(`not opened: ${(error as Error).message}`);
    app.busy = '';
    return;
  }
  // Names are how each sound is matched to its channel again, so no two may be alike.
  const taken = new Set<string>();
  const named = parts.map(({ track, wav }) => {
    let name = track.name.replace(/[/\\:]/g, ' ') || `Track ${track.channel + 1}`;
    while (taken.has(name)) name += ` ${track.channel + 1}`;
    taken.add(name);
    return { track, file: new File([wav], `${name}.wav`, { type: 'audio/wav' }) };
  });
  await bring(named.map((n) => n.file));
  if (app.project?.id !== project.id) return;
  for (const { track, file } of named) {
    const sound = app.project.sounds.find((s) => s.file === file.name);
    if (!sound) continue;
    Object.assign(sound, track.spot);
    sound.gainDb = track.gainDb;
    sound.motion = track.path;
    sound.width = 0;
    // The master already holds the room it was mixed in.
    sound.room = 0;
    sound.mode = track.lfe ? 'dry' : 'near';
    if (track.lfe) sound.low = true;
    sound.binaural = track.headphones === 'mid' ? undefined : track.headphones;
  }
  app.project.delivery = master.delivery;
  if (master.name) app.project.name = master.name;
  save();
}

export async function addSounds(files: File[]) {
  if (!app.stems) {
    player.stop();
    matcher.stop();
    forgetHistory();
  }
  await bring(files);
}

/**
 * Adds a recording as a sound that starts at `frame` in the song, taken earlier by the time it was
 * late against what was being heard.
 */
export async function recordedSound(wav: File, frame: number, latency: number): Promise<void> {
  const before = app.project!.sounds.length;
  await addSounds([wav]);
  const sound = app.project?.sounds.length === before + 1 ? app.project.sounds[before] : undefined;
  const clip = sound?.clips[0];
  if (!clip) return;
  const at = frame - Math.round(latency * RATE);
  clip.start = Math.max(0, at);
  // What was played before the song's start is left off the front.
  clip.offset = Math.min(clip.length - 1, Math.max(0, -at));
  clip.length -= clip.offset;
  app.selected = before;
  changed();
}

/** Says what a sound is while loading it, which also sets the role compared in the research file. */
export function setKind(sound: Sound, kind: Kind) {
  sound.kind = kind;
  sound.colour = COLOURS[KINDS.indexOf(kind)]!;
  sound.role = KIND_ROLE[kind];
  save();
}

/** Leaves the Load stems screen for the song. */
export async function openSession() {
  await flush();
  if (app.busy === 'Loading') app.busy = 'Loading the rest';
  app.stems = null;
  app.problems = [];
  await show(current());
}

/** Adds ten seconds of a test signal as a sound, for checking the chain and the earphones. */
export async function addSignal(kind: Signal) {
  const project = app.project!;
  if (project.sounds.length >= MAX_SOUNDS) return;
  player.stop();
  matcher.stop();
  forgetHistory();
  const { wasm } = await engineAssets();
  const audio = testSignal(instantiate(new WebAssembly.Module(wasm)), kind, RATE * 10);
  project.sounds.push(newSound(await storeAudio(project.id, [audio]), kind, project.sounds.length));
  await saveProject(copy(project) as Project);
  await loadAudio(project);
}

/** Reads a WAV impulse response into the open song, for a Harmattan to load. */
export async function importRoom(file: File): Promise<{ room: RoomRef; cut: boolean }> {
  const project = current();
  app.busy = 'Loading';
  try {
    const { wasm } = await engineAssets();
    const { channels, cut } = await readRoomFile(instantiate(new WebAssembly.Module(wasm)), file);
    const id = await writeAudio(project.id, channels);
    const count = channels.length as RoomRef['channels'];
    return { room: { id, channels: count, frames: channels[0]!.length, name: cleanName(file.name) }, cut };
  } finally {
    app.busy = '';
  }
}

async function storeAudio(projectId: string, channels: Float32Array<ArrayBuffer>[]): Promise<AudioRef> {
  const id = await writeAudio(projectId, channels);
  return { id, channels: channels.length === 2 ? 2 : 1, frames: channels[0]!.length };
}

/** Stores channels of audio under a new name, interleaved. */
async function writeAudio(projectId: string, channels: Float32Array<ArrayBuffer>[]): Promise<string> {
  const id = crypto.randomUUID();
  const frames = channels[0]!.length;
  const out = await (await audioHandle(projectId, id, true)).createWritable();
  const interleaved = new Float32Array(frames * channels.length);
  channels.forEach((c, k) => c.forEach((v, i) => (interleaved[i * channels.length + k] = v)));
  await out.write(interleaved);
  await out.close();
  return id;
}

/** A song made in code: thirty-two sounds, placed, moving and played through the plugins. */
export async function openDemo() {
  if (openingDemo) return;
  openingDemo = true;
  try {
    await makeDemo();
  } catch (error) {
    app.problems.push(`the demo was not made: ${(error as Error).message}`);
  } finally {
    openingDemo = false;
    app.busy = '';
  }
}

let openingDemo = false;

async function makeDemo() {
  app.problems = [];
  // The one made before, with whatever has been done to it since; deleting it makes a fresh one.
  const kept = (await listProjects()).find((p) => p.name === 'Demo' && p.sounds.length === DEMO_PARTS.length);
  if (kept) return open(kept.id);
  const project = emptyProject('Demo');
  await saveProject(project);
  const ids: string[] = [];
  const worker = new Worker(new URL('./demo/worker.ts', import.meta.url), { type: 'module' });
  try {
    for (const [i, part] of DEMO_PARTS.entries()) {
      app.busy = `Making the demo: ${part.name}, ${i + 1} of ${DEMO_PARTS.length}`;
      const loop = await new Promise<Float32Array<ArrayBuffer>>((done, failed) => {
        worker.onmessage = (event) => done(event.data);
        worker.onerror = (event) => failed(new Error(event.message));
        worker.postMessage(i);
      });
      ids.push((await storeAudio(project.id, [loop])).id);
    }
  } finally {
    worker.terminate();
  }
  setOut(project, ids);
  await saveProject(project);
  await show(project);
}

/** Adds songs to compare the tone with. Only their average spectrum is kept. */
export async function addTones(files: File[]) {
  app.problems = [];
  const context = new OfflineAudioContext(2, 1, RATE);
  for (const file of files) {
    app.busy = `Listening to ${file.name}`;
    try {
      const audio = await context.decodeAudioData(await file.arrayBuffer());
      const bands = analyse(Array.from({ length: audio.numberOfChannels }, (_, c) => audio.getChannelData(c)), audio.sampleRate);
      if (!bands) throw new Error('is silent');
      edit((p) => (p.tones = [...(p.tones ?? []), { name: file.name.replace(/\.[^.]+$/, ''), bands }]));
    } catch (error) {
      const why = (error as Error).message;
      app.problems.push(`${file.name} ${why === 'is silent' ? why : 'could not be read as audio'}`);
    }
  }
  app.busy = '';
}

export async function setReference(files: File[]) {
  const project = app.project!;
  app.problems = [];
  player.stop();
  matcher.stop();
  let mix: Imported | undefined;
  app.busy = 'Loading your stereo mix';
  try {
    await importFiles(project.id, [files[0]!], (reply, _, file) => {
      if (reply.type === 'failed') app.problems.push(`${file.name}: ${reply.reason}`);
      else if (reply.type === 'done') mix = { ...reply, name: file.name };
    });
  } catch (error) {
    app.problems.push(`your mix was not loaded: ${(error as Error).message}`);
  } finally {
    app.busy = '';
  }
  if (!mix) return loadAudio(project);
  forgetHistory();
  const old = project.reference;
  project.reference = { id: mix.id, channels: mix.channels, frames: mix.frames };
  await saveProject(copy(project) as Project);
  if (old && !(await versionAudio(project.id)).has(old.id)) await deleteAudio(project.id, old.id);
  await loadAudio(project);
}

export const seconds = (frames: number) => {
  const s = Math.floor(frames / RATE);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

// Tests and their answers are kept without a step to undo: an answer given stays given.

export function addTest(test: BlindTest) {
  (app.project!.tests ??= []).push(test);
  save();
}

export function removeTest(id: string) {
  app.project!.tests = app.project!.tests.filter((t) => t.id !== id);
  save();
}

/** Keeps a sitting's answers, and lets a test that is now finished say how its entry stands. */
export function addAnswers(id: string, answers: Answer[]) {
  const project = app.project!;
  const test = project.tests.find((t) => t.id === id);
  if (!test || finished(test)) return;
  test.answers.push(...answers);
  const entry = project.decisions.find((d) => d.id === test.entry);
  const said = entry && verdict(copy(test) as BlindTest, entry.standing);
  if (said) setStanding(project, entry.id, said, 'test');
  save();
}

/** A file of one's own to keep. */
export function saveText(text: string, type: string, name: string) {
  download(new Blob([text], { type }), name);
}

export function downloadDecisions() {
  const project = current();
  const json = JSON.stringify(decisionFile(project, app.ears.head), null, 2);
  download(new Blob([json], { type: 'application/json' }), `${project.name} decisions.json`);
}

let queue: SaveQueue | null = null;

function savesTo(native: Bridge): SaveQueue {
  let holding = false;
  return (queue ??= new SaveQueue(native, read, (saves) => {
    app.saves = saves;
    const now = saves.some((s) => s.state === 'waiting' || s.state === 'saving');
    if (now !== holding) app.holding += (holding = now) ? 1 : -1;
  }));
}

// A copy of each song, as a session file, in a folder of the person's choosing: what is in it
// outlives the app being removed.
const changedSince = new Set<string>();
let backups: SaveQueue | null = null;

function backupsTo(native: Bridge): SaveQueue {
  let holding = false;
  const folder = {
    saveOpen: (name: string, type: string, bytes: number) => native.backupOpen!(name, type, bytes),
    saveWrite: (handle: number, data: string) => native.backupWrite!(handle, data),
    saveClose: (handle: number) => native.backupClose!(handle),
    saveCancel: (handle: number) => native.backupCancel!(handle),
  };
  return (backups ??= new SaveQueue(folder, read, (saves) => {
    const last = saves.at(-1);
    app.backup = !last ? '' : last.state === 'saved' ? `${last.savedAs} backed up.` : last.state === 'failed' ? `Not backed up: ${last.reason}` : 'Backing up';
    const now = saves.some((s) => s.state === 'waiting' || s.state === 'saving');
    if (now !== holding) app.holding += (holding = now) ? 1 : -1;
  }));
}

/** Backs up the open song if it has changed since it last was, or anyway when `asked`. */
export async function backUp(asked = false): Promise<void> {
  const native = bridge();
  if (!native?.backupOpen || !app.backupFolder || !app.project?.sounds.length) return;
  const project = current();
  if (!asked && !changedSince.has(project.id)) return;
  changedSince.delete(project.id);
  try {
    const file = await sessionFile(project);
    // The id keeps two songs of one name apart, and the same song over its own copy.
    backupsTo(native).add(file, `${project.name} (${project.id.slice(0, 4)}).${SESSION_TYPE}`);
  } catch (error) {
    changedSince.add(project.id);
    app.backup = `Not backed up: ${(error as Error).message}`;
  }
}

export function chooseBackupFolder(): void {
  bridge()?.chooseBackupFolder?.();
}

const readBackupFolder = () => (app.backupFolder = bridge()?.backupFolder?.() ?? '');
readBackupFolder();
window.addEventListener('spatial-backup', () => {
  readBackupFolder();
  void backUp(true);
});

export const cancelSave = (id: number) => queue?.cancel(id);
export const retrySave = (id: number) => queue?.retry(id);
export const dismissSave = (id: number) => queue?.dismiss(id);

/** Hands a saved file to another app, saying why if it cannot. */
export function handOver(save: Save, how: 'open' | 'share'): void {
  const native = bridge()!;
  const problem = how === 'open' ? native.openSaved(save.address) : native.shareSaved(save.address);
  if (problem) app.problems.push(problem);
}

function download(file: Blob, name: string) {
  const native = bridge();
  if (native) {
    // A WebView cannot save a file by itself.
    savesTo(native).add(file, name);
    return;
  }
  const link = document.createElement('a');
  link.href = URL.createObjectURL(file);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
}

// From the Android app: a media key, and earphones pulled out.
window.addEventListener('spatial-toggle', () => app.project && toggle());
window.addEventListener('spatial-pause', () => app.transport.playing && toggle());

// Nothing should be lost when the phone is locked or the app is put away.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') void flush().then(() => backUp());
});

export const length = () => (app.project ? songFrames(app.project) : 0);

/** Takes several sounds at once, starting with the one in hand, or goes back to one. */
export function pickSeveral(on: boolean) {
  app.picking = on;
  const one = app.project?.sounds[Math.min(app.selected, app.project.sounds.length - 1)];
  app.picked = on && one ? [one.id] : [];
}

export function pick(id: string) {
  app.picked = app.picked.includes(id) ? app.picked.filter((p) => p !== id) : [...app.picked, id];
}

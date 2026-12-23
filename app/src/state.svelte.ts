// The open song, and the one place that changes it: every change is heard, saved, measured and
// can be undone.
import { Player, type Transport } from './audio/player.ts';
import { engineAssets } from './audio/assets.ts';
import { instantiate, MAX_SOUNDS, RATE, testSignal, type Signal } from './audio/engine.ts';
import { closeDecision, decisionFile, glance, track } from './decisions.ts';
import { demoTracks } from './demo.ts';
import { MASTER, newEffect, REVERB, type FxType } from './effects.ts';
import { NO_SPACE } from './make-space.ts';
import { History } from './history.ts';
import type { ImportReply, ImportRequest } from './import/worker.ts';
import { FILES, type ExportReply, type ExportRequest } from './export/worker.ts';
import { Matcher, workFor, type Matched } from './match/matcher.ts';
import {
  applyMix, captureMix, frozenId, inserts, insertsOf, isFrozen, newSound, songFrames, tracks,
  type AudioRef, type Project, type Side, type Sound,
} from './project.ts';
import {
  audioHandle, deleteAudio, deleteProject, exportHandle, listAudio, listProjects, loadProject, saveProject,
} from './storage/opfs.ts';
import type { FreezeReply, FreezeRequest } from './freeze/worker.ts';

export const player = new Player();

export const app = $state({
  project: null as Project | null,
  projects: [] as Project[],
  transport: { frame: 0, playing: false, waiting: false, stalls: 0, overflow: 0, lateMisses: -1, peakDb: -120, lufs: -Infinity, truePeak: -120 } as Transport,
  /** What is being imported, as a line to show. */
  busy: '',
  problems: [] as string[],
  /** Which side of the Stereo | Space switch is heard. */
  side: 'space' as Side,
  match: { done: 0, space: 0, stereo: 0 } as Matched,
  /** The loudness match in use, in dB for each side. */
  trim: { space: 0, stereo: 0 },
  undoable: false,
  /** How far playback has stepped down to keep up (see audio/governor.ts). */
  level: 0,
  /** The name of the sound being frozen, or nothing. */
  freezing: '',
  /** A render under way, or the files it made. Any change to the song discards both. */
  export: null as null | { done: number; files: { kind: string; file: File }[] },
});

player.onTransport = (t) => (app.transport = t);
player.onError = (reason) => app.problems.push(reason);
player.onLevel = (level) => (app.level = level);

export async function refresh() {
  app.projects = await listProjects();
}

let saveTimer: ReturnType<typeof setTimeout> | undefined;
let unsaved: Project | null = null;

export async function flush() {
  clearTimeout(saveTimer);
  const project = unsaved;
  unsaved = null;
  if (project) await saveProject(project);
}

export function save() {
  if (!app.project) return;
  unsaved = $state.snapshot(app.project) as Project;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => flush().catch((e: Error) => app.problems.push(`not saved: ${e.message}`)), 300);
}

const history = new History<Project>();
/** Set when the switch was tapped before the mix had been fully measured. */
let waitingForMatch = false;

const current = () => $state.snapshot(app.project) as Project;

/** The audio the player was last given, to notice when a change calls for other audio. */
let loaded = '';
const audioOf = (project: Project) => tracks(project).map((t) => t.id).join();

function hear() {
  if (!app.project) return;
  // Freezing, unfreezing and undoing either swap a sound's audio.
  if (audioOf(current()) !== loaded) return void reload();
  player.apply(current(), app.side, app.trim[app.side]);
}

/** Loads the song's audio again and carries on from where it was. */
async function reload() {
  const { frame, playing } = app.transport;
  await loadAudio(app.project!);
  player.seek(frame);
  if (playing) void player.play();
}

// Trims change when the switch is tapped, and afterwards only to finish a match that was still
// under way, so levels do not move while a mix is being made in Space.
function takeTrim() {
  const { space, stereo } = app.match;
  if (space === app.trim.space && stereo === app.trim.stereo) return;
  app.trim = { space, stereo };
  hear();
}

const matcher = new Matcher(
  (match) => {
    app.match = match;
    if (waitingForMatch || app.side === 'stereo') takeTrim();
    if (match.done === 1) waitingForMatch = false;
  },
  (reason) => app.problems.push(reason),
);

export function listen(side: Side) {
  app.side = side;
  waitingForMatch = app.match.done < 1;
  app.trim = { space: app.match.space, stereo: app.match.stereo };
  hear();
}

function changed() {
  forgetExport();
  hear();
  save();
  matcher.update(current);
}

/**
 * Makes a change to the open song. Changes with the same `key` in quick succession are undone
 * in one step.
 */
export function edit(change: (project: Project) => void, key = '', within?: number) {
  if (!app.project) return;
  history.record(key, performance.now(), current, within);
  app.undoable = true;
  const before = glance(app.project);
  change(app.project);
  track(app.project, before);
  changed();
}

export function undo() {
  if (!app.project) return;
  const now = JSON.stringify(current());
  let previous = history.undo();
  // A gesture that ended where it began leaves a step with nothing in it.
  while (previous && JSON.stringify(previous) === now) previous = history.undo();
  app.undoable = history.size > 0;
  if (!previous) return;
  app.project = previous;
  changed();
}

export function keepSnapshot(slot: number) {
  edit((p) => (p.snapshots[slot] = captureMix(current())));
}

export function recallSnapshot(slot: number) {
  const mix = current().snapshots[slot];
  if (mix) edit((p) => applyMix(p, mix));
}

let exporter: Worker | null = null;

function forgetExport() {
  exporter?.terminate();
  exporter = null;
  app.export = null;
}

export async function exportSong() {
  forgetExport();
  app.problems = [];
  player.pause();
  app.transport.playing = false;
  const work = workFor(current());
  const trim = app.match.done === 1 ? { space: app.match.space, stereo: app.match.stereo } : null;
  app.export = { done: 0, files: [] };
  const { wasm, filters } = await engineAssets();
  if (!app.export) return;
  const worker = new Worker(new URL('./export/worker.ts', import.meta.url), { type: 'module' });
  exporter = worker;
  const failed = (reason: string) => {
    forgetExport();
    app.problems.push(`not exported: ${reason}`);
  };
  worker.onerror = (e) => failed(e.message);
  worker.onmessage = async (event: MessageEvent<ExportReply>) => {
    const reply = event.data;
    if (reply.type === 'failed') return failed(reply.reason);
    if (reply.type === 'progress') {
      app.export = { done: reply.done, files: [] };
      return;
    }
    const files = await Promise.all(
      FILES.map(async (kind) => ({ kind, file: await (await exportHandle(work.projectId, kind)).getFile() })),
    );
    if (exporter !== worker) return;
    worker.terminate();
    // What is heard from here on is what was written.
    app.trim = reply.trim;
    hear();
    app.export = { done: 1, files };
  };
  worker.postMessage({ ...work, wasm, filters, trim } satisfies ExportRequest);
}

export const saveExport = (file: File, kind: string) => download(file, `${app.project!.name} ${kind}.wav`);

function forgetHistory() {
  history.clear();
  app.undoable = false;
}

async function loadAudio(project: Project) {
  const song = $state.snapshot(project) as Project;
  loaded = audioOf(song);
  try {
    await player.load(song);
    hear();
  } catch (error) {
    app.problems.push(`playback is not available: ${(error as Error).message}`);
  }
  matcher.update(current);
}

async function show(project: Project) {
  forgetHistory();
  matcher.stop();
  app.side = 'space';
  app.trim = { space: 0, stereo: 0 };
  app.project = project;
  app.transport = { frame: 0, playing: false, waiting: false, stalls: 0, overflow: 0, lateMisses: -1, peakDb: -120, lufs: -Infinity, truePeak: -120 };
  await loadAudio(app.project);
}

/** Renders no sound refers to any more. Undo starts afresh on opening, so nothing can want them. */
async function dropUnused(project: Project) {
  const used = new Set(project.sounds.map((s) => s.frozen && frozenId(s.frozen.key)));
  for (const id of await listAudio(project.id)) if (id.startsWith('frozen-') && !used.has(id)) await deleteAudio(project.id, id);
}

let freezer: Worker | null = null;

/** Renders the sound's inserts to storage and plays that in their place. */
export async function freezeSound(index: number) {
  const project = current();
  const sound = project.sounds[index]!;
  if (app.freezing || !inserts(sound).length || isFrozen(sound)) return;
  app.freezing = sound.name;
  app.problems = [];
  try {
    const { wasm, filters } = await engineAssets();
    const made = insertsOf(sound);
    const worker = (freezer = new Worker(new URL('./freeze/worker.ts', import.meta.url), { type: 'module' }));
    const key = await new Promise<string>((resolve, reject) => {
      worker.onerror = (e) => reject(new Error(e.message));
      worker.onmessage = (event: MessageEvent<FreezeReply>) =>
        event.data.type === 'done' ? resolve(event.data.key) : reject(new Error(event.data.reason));
      const { id, channels, frames } = sound;
      worker.postMessage({
        projectId: project.id, wasm, filters, sound: { id, channels, frames }, inserts: inserts(sound),
      } satisfies FreezeRequest);
    });
    // The song may have been closed or the sound changed while it was rendering.
    const now = app.project?.id === project.id ? app.project.sounds.find((s) => s.id === sound.id) : undefined;
    if (now && insertsOf($state.snapshot(now) as Sound) === made) edit(() => (now.frozen = { key, inserts: made }));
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
  const cost: Partial<Record<FxType, number>> = { saturator: 4, compressor: 1, eq: 1, cut: 1 };
  return project.sounds
    .map((s, i) => ({
      i,
      cost: isFrozen(s) ? 0 : inserts(s).reduce((sum, e) => sum + (e.on ? (cost[e.type] ?? 0) : 0), 0) * s.channels,
    }))
    .filter((s) => s.cost > 0)
    .sort((a, b) => b.cost - a.cost)
    .map((s) => s.i);
}

export async function open(id: string) {
  app.problems = [];
  const project = await loadProject(id);
  await dropUnused(project);
  // What was left open last time belongs to that session.
  closeDecision(project);
  project.session += 1;
  await saveProject(project);
  await show(project);
}

export async function close() {
  player.stop();
  matcher.stop();
  forgetExport();
  await flush();
  app.project = null;
  app.problems = [];
  await refresh();
}

export async function remove(id: string) {
  await deleteProject(id);
  await refresh();
}

const fileName = (f: File) => f.name.replace(/\.[^.]*$/, '');

async function importFiles(projectId: string, files: File[]) {
  // Ask the browser not to clear the songs when the phone runs low on space.
  void navigator.storage.persist?.();
  const { wasm } = await engineAssets();
  const request: ImportRequest = { projectId, wasm, files: files.map((file) => ({ id: crypto.randomUUID(), file })) };
  const byId = new Map(request.files.map((f) => [f.id, f.file]));
  const done: { id: string; name: string; channels: 1 | 2; frames: number }[] = [];
  const worker = new Worker(new URL('./import/worker.ts', import.meta.url), { type: 'module' });
  try {
    await new Promise<void>((resolve, reject) => {
      worker.onerror = (e) => reject(new Error(e.message));
      worker.onmessage = (event: MessageEvent<ImportReply>) => {
        const reply = event.data;
        if (reply.type === 'finished') return resolve();
        const name = fileName(byId.get(reply.id)!);
        if (reply.type === 'progress') {
          app.busy = `Importing ${name}, ${done.length + 1} of ${files.length}: ${Math.round(reply.done * 100)}%`;
        } else if (reply.type === 'failed') app.problems.push(`${name}: ${reply.reason}`);
        else done.push({ id: reply.id, name, channels: reply.channels, frames: reply.frames });
      };
      worker.postMessage(request);
    });
  } finally {
    worker.terminate();
    app.busy = '';
  }
  return done;
}

const audioFiles = (list: FileList) => [...list].sort((a, b) => a.name.localeCompare(b.name));

function emptyProject(name: string): Project {
  return {
    version: 1,
    id: crypto.randomUUID(),
    name,
    created: new Date().toISOString(),
    session: 1,
    sounds: [],
    reference: null,
    layout: 'free',
    snapshots: [null, null, null, null],
    decisions: [],
    reverb: { ...REVERB },
    master: { ...MASTER },
    makeSpace: { ...NO_SPACE },
  };
}

export async function createSong(list: FileList) {
  app.problems = [];
  let files = audioFiles(list);
  if (files.length > MAX_SOUNDS) {
    app.problems.push(`A song holds ${MAX_SOUNDS} sounds. The rest were left out.`);
    files = files.slice(0, MAX_SOUNDS);
  }
  const project = emptyProject(`Song ${app.projects.length + 1}`);
  // Saved before the audio, so that an import cut short still shows up and can be deleted.
  await saveProject(project);
  project.sounds = (await importFiles(project.id, files)).map((d) => newSound(d, d.name));
  if (!project.sounds.length) {
    await deleteProject(project.id);
    return;
  }
  await saveProject(project);
  await show(project);
}

export async function addSounds(list: FileList) {
  const project = app.project!;
  app.problems = [];
  const room = MAX_SOUNDS - project.sounds.length;
  if (list.length > room) app.problems.push(`A song holds ${MAX_SOUNDS} sounds. Some were left out.`);
  player.stop();
  matcher.stop();
  forgetHistory();
  const added = await importFiles(project.id, audioFiles(list).slice(0, room));
  project.sounds.push(...added.map((d) => newSound(d, d.name)));
  await saveProject($state.snapshot(project) as Project);
  await loadAudio(project);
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
  project.sounds.push(newSound(await storeAudio(project.id, [audio]), kind));
  await saveProject($state.snapshot(project) as Project);
  await loadAudio(project);
}

async function storeAudio(projectId: string, channels: Float32Array<ArrayBuffer>[]): Promise<AudioRef> {
  const id = crypto.randomUUID();
  const frames = channels[0]!.length;
  const out = await (await audioHandle(projectId, id, true)).createWritable();
  const interleaved = new Float32Array(frames * channels.length);
  channels.forEach((c, k) => c.forEach((v, i) => (interleaved[i * channels.length + k] = v)));
  await out.write(interleaved);
  await out.close();
  return { id, channels: channels.length === 2 ? 2 : 1, frames };
}

/** A song made in code: a voice with music around it, already placed, with making space on. */
export async function openDemo() {
  if (openingDemo) return;
  openingDemo = true;
  try {
    await makeDemo();
  } finally {
    openingDemo = false;
  }
}

let openingDemo = false;

async function makeDemo() {
  app.problems = [];
  const project = emptyProject('Demo');
  await saveProject(project);
  const places: Record<string, Partial<Sound>> = {
    voice: { effects: [{ ...newEffect('reverb'), p: [-24] }] },
    pad: { mode: 'room', distance: 2, width: 110, gainDb: -4, effects: [newEffect('reverb')] },
    bass: { mode: 'dry', azimuth: 25, distance: 1.4, gainDb: -2 },
    pluck: { azimuth: 55, elevation: 15, distance: 1.5, effects: [{ ...newEffect('delay'), p: [375, 0.35, -14, 110, 5000] }] },
    shaker: { azimuth: -70, distance: 1.2 },
  };
  for (const track of demoTracks()) {
    const sound = newSound(await storeAudio(project.id, track.channels), track.name);
    project.sounds.push({ ...sound, ...places[track.name] });
  }
  project.sounds.find((s) => s.name === 'bass')!.role = 'foundation';
  project.makeSpace = { mode: 'dipAndAside', voice: project.sounds[0]!.id, amount: 1 };
  await saveProject(project);
  await show(project);
}

export async function setReference(list: FileList) {
  const project = app.project!;
  app.problems = [];
  player.stop();
  matcher.stop();
  const [mix] = await importFiles(project.id, [list[0]!]);
  if (!mix) return loadAudio(project);
  forgetHistory();
  const old = project.reference;
  project.reference = { id: mix.id, channels: mix.channels, frames: mix.frames };
  await saveProject($state.snapshot(project) as Project);
  if (old) await deleteAudio(project.id, old.id);
  await loadAudio(project);
}

export const seconds = (frames: number) => {
  const s = Math.floor(frames / RATE);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

export function downloadDecisions() {
  const project = current();
  const json = JSON.stringify(decisionFile(project), null, 2);
  download(new Blob([json], { type: 'application/json' }), `${project.name} decisions.json`);
}

function download(file: Blob, name: string) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(file);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
}

// Nothing should be lost when the phone is locked or the app is put away.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') void flush();
});

export const length = () => (app.project ? songFrames(app.project) : 0);

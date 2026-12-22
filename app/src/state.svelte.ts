// The open song, and the one place that changes it: every change is heard and saved.
import { Player, type Transport } from './audio/player.ts';
import { engineAssets } from './audio/assets.ts';
import { MAX_SOURCES, RATE } from './audio/engine.ts';
import type { ImportReply, ImportRequest } from './import/worker.ts';
import { newSound, songFrames, type Project } from './project.ts';
import { deleteAudio, deleteProject, listProjects, loadProject, saveProject } from './storage/opfs.ts';

export const player = new Player();

export const app = $state({
  project: null as Project | null,
  projects: [] as Project[],
  transport: { frame: 0, playing: false, waiting: false, stalls: 0, peakDb: -120 } as Transport,
  /** What is being imported, as a line to show. */
  busy: '',
  problems: [] as string[],
});

player.onTransport = (t) => (app.transport = t);
player.onError = (reason) => app.problems.push(reason);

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

/** Makes a change to the open song, so that it is heard and saved. */
export function edit(change: (project: Project) => void) {
  if (!app.project) return;
  change(app.project);
  player.apply($state.snapshot(app.project) as Project);
  save();
}

async function loadAudio(project: Project) {
  try {
    await player.load($state.snapshot(project) as Project);
  } catch (error) {
    app.problems.push(`playback is not available: ${(error as Error).message}`);
  }
}

async function show(project: Project) {
  app.project = project;
  app.transport = { frame: 0, playing: false, waiting: false, stalls: 0, peakDb: -120 };
  await loadAudio(app.project);
}

export async function open(id: string) {
  app.problems = [];
  const project = await loadProject(id);
  project.session += 1;
  await saveProject(project);
  await show(project);
}

export async function close() {
  player.stop();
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

export async function createSong(list: FileList) {
  app.problems = [];
  let files = audioFiles(list);
  if (files.length > MAX_SOURCES) {
    app.problems.push(`A song holds ${MAX_SOURCES} sounds. The rest were left out.`);
    files = files.slice(0, MAX_SOURCES);
  }
  const project: Project = {
    version: 1,
    id: crypto.randomUUID(),
    name: `Song ${app.projects.length + 1}`,
    created: new Date().toISOString(),
    session: 1,
    sounds: [],
    reference: null,
    layout: 'free',
  };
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
  const room = MAX_SOURCES - project.sounds.length;
  if (list.length > room) app.problems.push(`A song holds ${MAX_SOURCES} sounds. Some were left out.`);
  player.stop();
  const added = await importFiles(project.id, audioFiles(list).slice(0, room));
  project.sounds.push(...added.map((d) => newSound(d, d.name)));
  await saveProject($state.snapshot(project) as Project);
  await loadAudio(project);
}

export async function setReference(list: FileList) {
  const project = app.project!;
  app.problems = [];
  player.stop();
  const [mix] = await importFiles(project.id, [list[0]!]);
  if (!mix) return;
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

export const length = () => (app.project ? songFrames(app.project) : 0);

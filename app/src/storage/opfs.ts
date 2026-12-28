// Songs live in the browser's private file space. Nothing is ever uploaded.
//   projects/<id>/project.json
//   projects/<id>/audio/<sound id>.f32    32-bit float, 48 kHz, channels interleaved
//   projects/<id>/audio/<sound id>.ref    for a sound the Android app imported itself: where it is
//   projects/<id>/peaks/<sound id>.u8     what to draw of it (see session/peaks.ts)
import type { Project } from '../project.ts';
import { upgrade } from '../upgrade.ts';

const root = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('projects', { create: true });
const projectDir = async (id: string) => (await root()).getDirectoryHandle(id, { create: true });
const audioDir = async (id: string) => (await projectDir(id)).getDirectoryHandle('audio', { create: true });

export async function audioHandle(projectId: string, soundId: string, create = false): Promise<FileSystemFileHandle> {
  return (await audioDir(projectId)).getFileHandle(`${soundId}.f32`, { create });
}

/** A recording as its readers see it: interleaved 32-bit floats, however it is kept. */
export interface Recording {
  readonly size: number;
  slice(from: number, to: number): { arrayBuffer(): Promise<ArrayBuffer> };
  arrayBuffer(): Promise<ArrayBuffer>;
  /** Kept by the Android app in its own storage, which the native engine reads for itself. */
  readonly imported?: boolean;
}

/** What the Android app says of a recording it imported (see import/native.ts). */
export interface Imported {
  ext: 's16' | 's24' | 'f32';
  channels: 1 | 2;
  frames: number;
}

/** The part of an imported recording from byte `from` to `to`, served by the app as floats. */
async function served(soundId: string, ext: string, from: number, to: number): Promise<ArrayBuffer> {
  const reply = await fetch(`${self.location.origin}/stored/${soundId}.${ext}?from=${from}&to=${to}`);
  const data = reply.ok ? await reply.arrayBuffer() : null;
  // Short means the file on the phone is cut off or gone, which must not pass for silence.
  if (!data || data.byteLength !== to - from) throw new Error('a recording is missing from the phone');
  return data;
}

async function importedRef(projectId: string, soundId: string): Promise<Imported | null> {
  try {
    const handle = await (await audioDir(projectId)).getFileHandle(`${soundId}.ref`);
    return JSON.parse(await (await handle.getFile()).text()) as Imported;
  } catch {
    return null;
  }
}

export async function audioFile(projectId: string, soundId: string): Promise<Recording> {
  let ref: Imported | null = null;
  try {
    return await (await audioHandle(projectId, soundId)).getFile();
  } catch (error) {
    ref = await importedRef(projectId, soundId);
    if (!ref) throw error;
  }
  const size = ref.frames * ref.channels * 4;
  const slice = (from: number, to: number) => {
    const [a, b] = [Math.min(from, size), Math.min(to, size)];
    return { arrayBuffer: () => (b > a ? served(soundId, ref.ext, a, b) : Promise.resolve(new ArrayBuffer(0))) };
  };
  return { size, slice, arrayBuffer: () => slice(0, size).arrayBuffer(), imported: true };
}

/** A recording as a Blob of floats, for packing into a file. */
export async function audioBlob(projectId: string, soundId: string): Promise<Blob> {
  const audio = await audioFile(projectId, soundId);
  return audio instanceof Blob ? audio : new Blob([await audio.arrayBuffer()]);
}

export async function saveImported(projectId: string, soundId: string, ref: Imported): Promise<void> {
  const handle = await (await audioDir(projectId)).getFileHandle(`${soundId}.ref`, { create: true });
  const out = await handle.createWritable();
  await out.write(JSON.stringify(ref));
  await out.close();
}

/** Tells the app to delete what it imported, which this storage only points to. */
const forget = (soundId: string) => (globalThis as { SpatialNative?: { forget?(id: string): void } }).SpatialNative?.forget?.(soundId);

const peaksDir = async (id: string) => (await projectDir(id)).getDirectoryHandle('peaks', { create: true });

export async function savePeaks(projectId: string, soundId: string, blocks: Uint8Array<ArrayBuffer>): Promise<void> {
  const handle = await (await peaksDir(projectId)).getFileHandle(`${soundId}.u8`, { create: true });
  const out = await handle.createWritable();
  await out.write(blocks);
  await out.close();
}

export async function readPeaks(projectId: string, soundId: string): Promise<Uint8Array | null> {
  try {
    const handle = await (await peaksDir(projectId)).getFileHandle(`${soundId}.u8`);
    return new Uint8Array(await (await handle.getFile()).arrayBuffer());
  } catch {
    return null;
  }
}

/** Where a rendered WAV file is built before it is saved out of the browser. */
export async function exportHandle(projectId: string, name: string, type = 'wav'): Promise<FileSystemFileHandle> {
  const exports = await (await projectDir(projectId)).getDirectoryHandle('exports', { create: true });
  return exports.getFileHandle(`${name}.${type}`, { create: true });
}

/** A writable replaces the file only when closed, so a crash leaves the last good copy. */
export async function saveProject(project: Project): Promise<void> {
  const handle = await (await projectDir(project.id)).getFileHandle('project.json', { create: true });
  const out = await handle.createWritable();
  await out.write(JSON.stringify(project));
  await out.close();
}

export async function loadProject(id: string): Promise<Project> {
  const handle = await (await projectDir(id)).getFileHandle('project.json');
  return upgrade(JSON.parse(await (await handle.getFile()).text()) as Project);
}

export async function listProjects(): Promise<Project[]> {
  const found: Project[] = [];
  for await (const [id, handle] of (await root()).entries()) {
    if (handle.kind !== 'directory') continue;
    // A folder without a readable project file is an import that never finished.
    await loadProject(id).then((p) => found.push(p), () => undefined);
  }
  return found.sort((a, b) => b.created.localeCompare(a.created));
}

/** A copy of the film chosen for a song, so that it opens with the song. */
export async function saveVideo(projectId: string, file: Blob): Promise<void> {
  const out = await (await (await projectDir(projectId)).getFileHandle('picture', { create: true })).createWritable();
  await file.stream().pipeTo(out);
}

export async function videoFile(projectId: string): Promise<File | null> {
  try {
    return await (await (await projectDir(projectId)).getFileHandle('picture')).getFile();
  } catch {
    return null;
  }
}

export async function removeVideo(projectId: string): Promise<void> {
  await (await projectDir(projectId)).removeEntry('picture').catch(() => {});
}

export async function deleteProject(id: string): Promise<void> {
  for await (const name of (await audioDir(id)).keys()) if (name.endsWith('.ref')) forget(name.slice(0, -4));
  await (await root()).removeEntry(id, { recursive: true });
}

export async function listAudio(projectId: string): Promise<string[]> {
  const ids: string[] = [];
  for await (const name of (await audioDir(projectId)).keys()) ids.push(name.replace(/\.(f32|ref)$/, ''));
  return ids;
}

export async function deleteAudio(projectId: string, soundId: string): Promise<void> {
  const dir = await audioDir(projectId);
  if (await importedRef(projectId, soundId)) {
    forget(soundId);
    await dir.removeEntry(`${soundId}.ref`);
  } else {
    await dir.removeEntry(`${soundId}.f32`);
  }
  // There may be none yet.
  await (await peaksDir(projectId)).removeEntry(`${soundId}.u8`).catch(() => {});
}

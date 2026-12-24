// Songs live in the browser's private file space. Nothing is ever uploaded.
//   projects/<id>/project.json
//   projects/<id>/audio/<sound id>.f32    32-bit float, 48 kHz, channels interleaved
//   projects/<id>/peaks/<sound id>.u8     what to draw of it (see session/peaks.ts)
import type { Project } from '../project.ts';
import { upgrade } from '../upgrade.ts';

const root = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('projects', { create: true });
const projectDir = async (id: string) => (await root()).getDirectoryHandle(id, { create: true });
const audioDir = async (id: string) => (await projectDir(id)).getDirectoryHandle('audio', { create: true });

export async function audioHandle(projectId: string, soundId: string, create = false): Promise<FileSystemFileHandle> {
  return (await audioDir(projectId)).getFileHandle(`${soundId}.f32`, { create });
}

export async function audioFile(projectId: string, soundId: string): Promise<File> {
  return (await audioHandle(projectId, soundId)).getFile();
}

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

export async function deleteProject(id: string): Promise<void> {
  await (await root()).removeEntry(id, { recursive: true });
}

export async function listAudio(projectId: string): Promise<string[]> {
  const ids: string[] = [];
  for await (const name of (await audioDir(projectId)).keys()) ids.push(name.replace(/\.f32$/, ''));
  return ids;
}

export async function deleteAudio(projectId: string, soundId: string): Promise<void> {
  await (await audioDir(projectId)).removeEntry(`${soundId}.f32`);
  // There may be none yet.
  await (await peaksDir(projectId)).removeEntry(`${soundId}.u8`).catch(() => {});
}

// A session file holds a whole song, to keep or to move to another device: a ZIP, entries stored
// as they are, of project.json and every recording the song has. The recordings are read a
// piece at a time, and the ZIP is made of the stored files themselves, so a long song costs
// next to no memory.
import { crc32, header } from '../export/zip.ts';
import { VERSION, type Project } from '../project.ts';
import { audioFile, audioHandle, deleteProject, listAudio, loadProject, saveProject } from '../storage/opfs.ts';
import { upgrade } from '../upgrade.ts';

export const SESSION_TYPE = 'spatiallab';
const AUDIO = /^audio\/([A-Za-z0-9_-][A-Za-z0-9._-]*)\.f32$/;
const PIECE = 1 << 20;
const WRONG = 'not a Spatial Lab session file, or a damaged one';

async function checksum(file: Blob): Promise<number> {
  let crc = 0;
  for (let at = 0; at < file.size; at += PIECE) crc = crc32(new Uint8Array(await file.slice(at, at + PIECE).arrayBuffer()), crc);
  return crc;
}

export async function zipOf(files: readonly [name: string, file: Blob][]): Promise<Blob> {
  const parts: BlobPart[] = [];
  const directory: Uint8Array<ArrayBuffer>[] = [];
  let at = 0;
  for (const [name, file] of files) {
    const entry = { name: new TextEncoder().encode(name), crc: await checksum(file), size: file.size, offset: at };
    parts.push(header(0x04034b50, entry), file);
    directory.push(header(0x02014b50, entry));
    at += 30 + entry.name.length + file.size;
  }
  if (at > 0xffffffff) throw new Error('the song is too large for one session file');
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, directory.reduce((n, d) => n + d.length, 0), true);
  end.setUint32(16, at, true);
  return new Blob([...parts, ...directory, end.buffer], { type: 'application/zip' });
}

export async function unzip(zip: Blob): Promise<Map<string, Blob>> {
  const view = async (at: number, length: number) => {
    if (at < 0 || at + length > zip.size) throw new Error(WRONG);
    return new DataView(await zip.slice(at, at + length).arrayBuffer());
  };
  const end = await view(zip.size - 22, 22);
  if (end.getUint32(0, true) !== 0x06054b50) throw new Error(WRONG);
  const found = new Map<string, Blob>();
  let at = end.getUint32(16, true);
  for (let i = 0; i < end.getUint16(10, true); i++) {
    const entry = await view(at, 46);
    if (entry.getUint32(0, true) !== 0x02014b50 || entry.getUint16(10, true) !== 0) throw new Error(WRONG);
    const size = entry.getUint32(20, true);
    const length = entry.getUint16(28, true);
    const name = new TextDecoder().decode(await view(at + 46, length));
    const offset = entry.getUint32(42, true);
    const local = await view(offset, 30);
    const start = offset + 30 + local.getUint16(26, true) + local.getUint16(28, true);
    const file = zip.slice(start, start + size);
    if (file.size !== size || (await checksum(file)) !== entry.getUint32(16, true)) throw new Error(WRONG);
    found.set(name, file);
    at += 46 + length + entry.getUint16(30, true) + entry.getUint16(32, true);
  }
  return found;
}

export async function sessionFile(project: Project): Promise<Blob> {
  const files: [string, Blob][] = [['project.json', new Blob([JSON.stringify(project)])]];
  for (const id of (await listAudio(project.id)).sort()) files.push([`audio/${id}.f32`, await audioFile(project.id, id)]);
  return zipOf(files);
}

/** Adds the song in a session file beside the ones already here, and returns its id. */
export async function addSession(file: Blob): Promise<string> {
  const entries = await unzip(file);
  const text = entries.get('project.json');
  if (!text) throw new Error(WRONG);
  const saved = JSON.parse(await text.text()) as Project;
  if (saved.version > VERSION) throw new Error('this session was saved by a newer version of Spatial Lab: update first');
  const project = upgrade(saved);
  project.id = crypto.randomUUID();
  try {
    for (const [name, audio] of entries) {
      const id = AUDIO.exec(name)?.[1];
      if (!id) continue;
      const out = await (await audioHandle(project.id, id, true)).createWritable();
      await out.write(audio);
      await out.close();
    }
    // Last, so that a song cut short is not listed.
    await saveProject(project);
    await loadProject(project.id);
  } catch (error) {
    await deleteProject(project.id).catch(() => {});
    throw error;
  }
  return project.id;
}

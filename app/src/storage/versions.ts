// Earlier versions of a song: copies of project.json, taken without being asked. The recordings are
// never rewritten, so a copy of the song's description is the whole of how it stood.
import type { Project } from '../project.ts';
import { upgrade } from '../upgrade.ts';

export interface Version {
  /** When it was kept, in milliseconds; also its name. */
  at: number;
  sounds: number;
  name: string;
}

const RECENT = 20;
const MOST = 40;

/** Which of the versions kept at these times to let go: all but the newest, then one for each day. */
export function toDrop(times: number[]): number[] {
  const newest = [...times].sort((a, b) => b - a);
  const days = new Set<string>();
  const kept: number[] = [];
  const dropped: number[] = [];
  for (const [i, at] of newest.entries()) {
    const day = new Date(at).toDateString();
    if (kept.length < MOST && (i < RECENT || !days.has(day))) kept.push(at);
    else dropped.push(at);
    days.add(day);
  }
  return dropped;
}

/** Whether two states of a song differ in anything that would be missed. */
export function changed(a: Project, b: Project): boolean {
  const of = (p: Project) => JSON.stringify({ ...p, session: 0, decisions: undefined });
  return of(a) !== of(b);
}

const folder = async (id: string) => {
  const projects = await (await navigator.storage.getDirectory()).getDirectoryHandle('projects', { create: true });
  return (await projects.getDirectoryHandle(id, { create: true })).getDirectoryHandle('versions', { create: true });
};

async function times(id: string): Promise<number[]> {
  const found: number[] = [];
  for await (const name of (await folder(id)).keys()) if (/^\d+\.json$/.test(name)) found.push(Number(name.slice(0, -5)));
  return found.sort((a, b) => b - a);
}

export async function readVersion(id: string, at: number): Promise<Project> {
  const handle = await (await folder(id)).getFileHandle(`${at}.json`);
  return upgrade(JSON.parse(await (await handle.getFile()).text()) as Project);
}

/** Keeps the song as it stands, unless the newest version is already so. */
export async function keepVersion(project: Project, at = Date.now()): Promise<void> {
  if (!project.sounds.length) return;
  const have = await times(project.id);
  if (have.length && !changed(await readVersion(project.id, have[0]!).catch(() => ({ ...project, sounds: [] })), project)) return;
  const dir = await folder(project.id);
  const out = await (await dir.getFileHandle(`${at}.json`, { create: true })).createWritable();
  await out.write(JSON.stringify(project));
  await out.close();
  for (const old of toDrop([at, ...have])) await dir.removeEntry(`${old}.json`).catch(() => {});
}

/** Every version that can be read, the newest first. */
export async function listVersions(id: string): Promise<Version[]> {
  const found: Version[] = [];
  for (const at of await times(id)) {
    await readVersion(id, at).then(
      (p) => found.push({ at, sounds: p.sounds.length, name: p.name }),
      () => undefined,
    );
  }
  return found;
}

/** The recordings any earlier version plays, which must not be deleted while it is kept. */
export async function versionAudio(id: string): Promise<Set<string>> {
  const used = new Set<string>();
  for (const at of await times(id)) {
    const project = await readVersion(id, at).catch(() => null);
    if (!project) continue;
    if (project.reference) used.add(project.reference.id);
    for (const sound of project.sounds) {
      for (const clip of sound.clips) used.add(clip.audio);
      for (const take of sound.takes) used.add(take.id);
    }
  }
  return used;
}

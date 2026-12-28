// A song's setup kept by name and put on another: the space, the master chain, groups, returns and
// how each sound is set, matched by name and then by kind. No audio, and nothing tied to a time in
// the song.
import { copy } from './copy.ts';
import { captureMix, settleSpaces, type Kind, type Mix, type Project } from './project.ts';

export interface Template {
  name: string;
  mix: Mix;
  sounds: { id: string; name: string; kind: Kind | null }[];
}

export function makeTemplate(name: string, p: Project): Template {
  const mix = captureMix(copy(p) as Project);
  mix.lanes = [];
  mix.movements = [];
  delete mix.patch;
  for (const s of mix.sounds) delete (s as Partial<Mix['sounds'][number]>).motion;
  return { name, mix, sounds: p.sounds.map(({ id, name, kind }) => ({ id, name, kind })) };
}

/** Which sound of the song takes each of the template's settings. */
export function matches(p: Project, t: Template): Map<string, string> {
  const free = new Set(p.sounds.map((s) => s.id));
  const found = new Map<string, string>();
  const take = (same: (s: Project['sounds'][number], o: Template['sounds'][number]) => boolean) => {
    for (const old of t.sounds) {
      const sound = !found.has(old.id) && p.sounds.find((s) => free.has(s.id) && same(s, old));
      if (sound) found.set(old.id, sound.id), free.delete(sound.id);
    }
  };
  take((s, o) => s.name.toLowerCase() === o.name.toLowerCase());
  take((s, o) => !!o.kind && s.kind === o.kind);
  return found;
}

/** Puts the template on the song. Returns how many of its sounds found a match. */
export function applyTemplate(p: Project, t: Template): number {
  const found = matches(p, t);
  // Effects name other sounds by id (what one ducks under), so every id is carried across.
  let text = JSON.stringify(t.mix);
  for (const [old, now] of found) text = text.replaceAll(`"${old}"`, `"${now}"`);
  const mix = JSON.parse(text) as Mix;
  Object.assign(p, { layout: mix.layout, panner: mix.panner, rooms: mix.rooms, near: mix.near, bedBus: mix.bedBus, environment: mix.environment, master: mix.master, giveWay: mix.giveWay });
  for (const group of mix.groups) {
    const now = p.groups.find((g) => g.id === group.id);
    if (now) Object.assign(now, group);
    else p.groups.push(group);
  }
  for (const back of mix.returns) {
    const now = p.returns.find((r) => r.id === back.id);
    if (now) Object.assign(now, back);
    else p.returns.push(back);
  }
  p.returns.sort((a, b) => a.id.localeCompare(b.id));
  const taken = new Set(found.values());
  for (const { id, ...settings } of mix.sounds) {
    if (taken.has(id)) Object.assign(p.sounds.find((s) => s.id === id)!, settings);
  }
  settleSpaces(p);
  return found.size;
}

const KEY = 'templates';

export function templates(): Template[] {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '[]') as Template[];
  } catch {
    return [];
  }
}

/** Keeps a template, taking the place of one of the same name. */
export function keepTemplate(t: Template): void {
  localStorage.setItem(KEY, JSON.stringify([...templates().filter((o) => o.name !== t.name), t]));
}

export function dropTemplate(name: string): void {
  localStorage.setItem(KEY, JSON.stringify(templates().filter((o) => o.name !== name)));
}

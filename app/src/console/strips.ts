// Which strips the console shows, in order, and who belongs to which group.
import type { Group, Project } from '../project.ts';

export type Strip =
  | { kind: 'sound'; key: string; index: number }
  | { kind: 'group'; key: string; group: Group; members: number[] }
  | { kind: 'return'; key: string; index: number };

export const membersOf = (p: Project, group: string): number[] =>
  p.sounds.flatMap((s, i) => (s.group === group ? [i] : []));

/**
 * The sounds in their order, each group standing where its first member does with the others
 * behind it (shown only while it is open), and then the returns.
 */
export function strips(p: Project, open: readonly string[]): Strip[] {
  const out: Strip[] = [];
  const placed = new Set<string>();
  p.sounds.forEach((s, index) => {
    const group = p.groups.find((g) => g.id === s.group);
    if (!group) {
      out.push({ kind: 'sound', key: s.id, index });
      return;
    }
    if (placed.has(group.id)) return;
    placed.add(group.id);
    const members = membersOf(p, group.id);
    out.push({ kind: 'group', key: group.id, group, members });
    if (open.includes(group.id)) {
      for (const i of members) out.push({ kind: 'sound', key: p.sounds[i]!.id, index: i });
    }
  });
  p.returns.forEach((r, index) => out.push({ kind: 'return', key: r.id, index }));
  return out;
}

function nextName(groups: readonly Group[]): string {
  for (let n = 1; ; n++) {
    if (!groups.some((g) => g.name === `Group ${n}`)) return `Group ${n}`;
  }
}

/** A group with nobody in it goes, and its lanes with it. */
function prune(p: Project): void {
  const empty = p.groups.filter((g) => !p.sounds.some((s) => s.group === g.id)).map((g) => g.id);
  p.groups = p.groups.filter((g) => !empty.includes(g.id));
  p.lanes = p.lanes.filter((l) => !empty.includes(l.target));
}

/** Moves a sound into a group, into a new one, or out of any. */
export function setGroup(p: Project, index: number, to: string | 'new' | null, id: () => string = () => crypto.randomUUID()): void {
  let group = to;
  if (to === 'new') {
    group = id();
    p.groups.push({ id: group, name: nextName(p.groups), gainDb: 0, mute: false, solo: false });
  }
  p.sounds[index]!.group = group;
  prune(p);
}

/** Takes a group apart. Its sounds stay, at their own levels. */
export function ungroup(p: Project, group: string): void {
  for (const s of p.sounds) if (s.group === group) s.group = null;
  prune(p);
}

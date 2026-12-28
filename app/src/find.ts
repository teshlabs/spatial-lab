// Finding sounds in a long list, by any of what they are: name, kind, group or headphone mode.
import type { Project, Sound } from './project.ts';

export function found(p: Project, s: Sound, text: string): boolean {
  const words = text.trim().toLowerCase().split(/\s+/);
  const group = p.groups.find((g) => g.id === s.group)?.name;
  const known = [s.name, s.kind, group, s.mode, s.mute && 'muted', s.solo && 'solo'].filter(Boolean).join(' ').toLowerCase();
  return words.every((w) => known.includes(w));
}

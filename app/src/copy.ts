/**
 * A plain copy of plain data: objects, arrays and simple values, as the song is made of.
 * Svelte's `$state.snapshot` calls `structuredClone` on every number, which with a few hundred
 * numbers to an effect cost tens of milliseconds at each movement of a drag.
 */
export function copy<T>(value: T): T {
  if (typeof value !== 'object' || value === null) return value;
  if (Array.isArray(value)) return value.map(copy) as T;
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(value)) out[key] = copy((value as Record<string, unknown>)[key]);
  return out as T;
}

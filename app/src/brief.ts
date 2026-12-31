// A name cut to fit is cut in the middle: names that start alike are told apart by their ends,
// such as a take's number.

/** The name in at most `most` characters, keeping its start and its end. */
export function brief(name: string, most: number): string {
  if (name.length <= most) return name;
  const end = Math.floor((most - 1) / 2);
  return `${name.slice(0, most - 1 - end).trimEnd()}…${name.slice(-end).trimStart()}`;
}

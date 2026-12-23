// The law of a fader: its travel from 0 at the bottom to 1 at the top, and the level there.
// Unity sits three quarters up, with 12 dB above it in even steps; below, the steps widen
// toward silence as they do on a desk.

/** A gain low enough to be silence, as the song keeps it. */
export const OFF = -200;
const UNITY = 0.75;
export const TOP_DB = 12;
/** Travel at and under this is off. */
const SILENT = 0.02;

export function toDb(travel: number): number {
  if (travel <= SILENT) return OFF;
  const db = travel >= UNITY ? ((travel - UNITY) / (1 - UNITY)) * TOP_DB : 40 * Math.log10(travel / UNITY);
  return Math.round(db * 10) / 10;
}

export function toTravel(db: number): number {
  const travel = db >= 0 ? UNITY + (Math.min(db, TOP_DB) / TOP_DB) * (1 - UNITY) : UNITY * 10 ** (db / 40);
  return travel <= SILENT ? 0 : travel;
}

export const levelText = (db: number): string =>
  toTravel(db) === 0 ? 'off' : `${db > 0 ? '+' : ''}${db.toFixed(1)} dB`;

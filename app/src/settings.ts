// What belongs to this device and not to a song.
const KEY = 'spatial-lab';

export interface Settings {
  /** Mix with the short filters because this device cannot keep up with the room. */
  shortFilters: boolean;
}

export function loadSettings(): Settings {
  try {
    return { shortFilters: false, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') };
  } catch {
    return { shortFilters: false };
  }
}

export function saveSettings(settings: Settings): void {
  localStorage.setItem(KEY, JSON.stringify(settings));
}

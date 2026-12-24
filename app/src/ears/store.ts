// What Ears keeps on this device: the head, the check's answers and the headphone correction.
// They belong to the listener, not to a song.
import { HEADS, type HeadName } from '../audio/filters.ts';
import type { Answer } from './trials.ts';
import { NO_CORRECTION, type Correction } from './filters.ts';

export interface Ears {
  head: HeadName;
  answers: Answer[];
  correction: Correction;
}

const KEY = 'ears';

export function loadEars(): Ears {
  const fresh: Ears = { head: 'D1', answers: [], correction: { ...NO_CORRECTION } };
  try {
    const kept = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Ears>;
    return {
      head: HEADS.includes(kept.head!) ? kept.head! : fresh.head,
      answers: Array.isArray(kept.answers) ? kept.answers : fresh.answers,
      correction: { ...fresh.correction, ...kept.correction },
    };
  } catch {
    // Nothing kept, or no storage, as in a test run outside a browser.
    return fresh;
  }
}

export function saveEars(ears: Ears): void {
  localStorage.setItem(KEY, JSON.stringify(ears));
}

// The blind test: two versions of a passage, heard as X and Y. This file holds the rules: the
// order each listener gets, what the answers add up to, and the files they are saved as.
import type { Renderer } from '../audio/engine.ts';
import type { Standing } from '../notebook.ts';
import type { Mix } from '../project.ts';

export const QUESTIONS = [
  { key: 'prefer', ask: 'Which do you prefer?' },
  { key: 'clearer', ask: 'Which is clearer?' },
  { key: 'easier', ask: 'Which is easier to listen to?' },
] as const;
export type Question = (typeof QUESTIONS)[number]['key'];

/** What a listener picked: X, Y, or no difference. */
export type Said = 'x' | 'y' | 'none';

export interface Version {
  label: string;
  mix: Mix;
  renderer: Renderer;
}

export interface Trial {
  /** True when X and Y are the same version, to catch guessing. */
  same: boolean;
  /** Which of the two versions is X, and which Y. */
  x: 0 | 1;
  y: 0 | 1;
}

export interface Answer extends Trial, Record<Question, Said> {
  listener: number;
}

export interface BlindTest {
  id: string;
  title: string;
  created: string;
  /** The passage, in frames of the song. */
  from: number;
  to: number;
  versions: [Version, Version];
  /** Whether the person mixing is checking their own ear, over ROUNDS tries. */
  self: boolean;
  /** How many listeners are wanted, or how many tries for a self check. */
  planned: number;
  answers: Answer[];
  /** The logged change being tested, whose standing the result may move. */
  entry: string | null;
}

export const ROUNDS = 4;

/** A number from 0 to 1 that depends only on the text, to shuffle with. */
function chance(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3ce5);
  h = Math.imul(h ^ (h >>> 13), 0x297a2d39);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** 0 to n - 1, shuffled the same way every time for the same text. */
function shuffled(n: number, text: string): number[] {
  return Array.from({ length: n }, (_, i) => i)
    .map((i) => [chance(`${text}/${i}`), i] as const)
    .sort((a, b) => a[0] - b[0])
    .map(([, i]) => i);
}

/**
 * The trials for a listener, counted from 1: one of the two versions against each other and one
 * of a version against itself. Each four listeners in a row meet all four ways round: which
 * version is X, and which trial comes first. A self check is one trial a time.
 */
export function sitting(test: Pick<BlindTest, 'id' | 'self'>, listener: number): Trial[] {
  const block = Math.floor((listener - 1) / 4);
  const way = shuffled(4, `${test.id}/${block}`)[(listener - 1) % 4]!;
  const x = (way & 1) as 0 | 1;
  const real: Trial = { same: false, x, y: (1 - x) as 0 | 1 };
  if (test.self) return [real];
  const twice = (chance(`${test.id}/same/${listener}`) < 0.5 ? 0 : 1) as 0 | 1;
  const same: Trial = { same: true, x: twice, y: twice };
  return way & 2 ? [same, real] : [real, same];
}

/** Listeners heard so far, each once for each real trial. */
export const answered = (test: BlindTest): number => test.answers.filter((a) => !a.same).length;
export const finished = (test: BlindTest): boolean => answered(test) >= test.planned;

/** The version a pick stands for, or 'none'. */
export const picked = (answer: Trial, said: Said): 0 | 1 | 'none' => (said === 'none' ? 'none' : answer[said]);

/** P(at least k of n) with probability p, summed from the terms. */
function upper(k: number, n: number, p: number): number {
  if (k <= 0) return 1;
  let term = (1 - p) ** n;
  let sum = 0;
  for (let i = 0; i <= n; i++) {
    if (i >= k) sum += term;
    term *= ((n - i) / (i + 1)) * (p / (1 - p));
  }
  return Math.min(1, sum);
}

/** Halves the range until `rising` crosses `target`. */
function solve(rising: (p: number) => number, target: number): number {
  let low = 0;
  let high = 1;
  for (let i = 0; i < 60; i++) {
    const mid = (low + high) / 2;
    if (rising(mid) < target) low = mid;
    else high = mid;
  }
  return (low + high) / 2;
}

/** The exact (Clopper-Pearson) 95% interval for a share of k in n. */
export function interval(k: number, n: number): [number, number] {
  if (n <= 0) return [0, 1];
  const low = k === 0 ? 0 : solve((p) => upper(k, n, p), 0.025);
  const high = k === n ? 1 : solve((p) => upper(k + 1, n, p), 0.975);
  return [low, high];
}

export interface Tally {
  /** Picks of each version, and of no difference. */
  first: number;
  second: number;
  none: number;
  /** The interval for the share who picked the second, among those who picked one. */
  interval: [number, number];
}

export function tally(test: BlindTest, question: Question): Tally {
  const counts = { 0: 0, 1: 0, none: 0 };
  for (const a of test.answers) if (!a.same) counts[picked(a, a[question])]++;
  return { first: counts[0], second: counts[1], none: counts.none, interval: interval(counts[1], counts[0] + counts[1]) };
}

/** Identical pairs on which a difference was claimed, for one question. */
export function guessed(test: BlindTest, question: Question): { claimed: number; of: number } {
  const same = test.answers.filter((a) => a.same);
  return { claimed: same.filter((a) => a[question] !== 'none').length, of: same.length };
}

/**
 * What a finished test of a logged change makes of its standing, or null to leave it; the second
 * version is the change. Listeners support or reject it only if the whole interval of their
 * preference is past one half. A self check that picked it every time repeats a hunch, and one that
 * never did rejects a hunch or a repeat; it does not take back what listeners or a hand have
 * settled.
 */
export function verdict(test: BlindTest, now: Standing): Standing | null {
  if (!finished(test)) return null;
  const { first, second, interval: [low, high] } = tally(test, 'prefer');
  if (!test.self) return low > 0.5 ? 'supported' : high < 0.5 ? 'rejected' : null;
  if (second === test.planned && now === 'hunch') return 'repeated';
  return first === test.planned && (now === 'hunch' || now === 'repeated') ? 'rejected' : null;
}

/** The test as saved. Until every answer is in, nothing says which version X or Y was. */
export function report(test: BlindTest) {
  const done = finished(test);
  const name = (i: 0 | 1) => test.versions[i].label;
  return {
    test: test.title,
    created: test.created,
    self_check: test.self,
    planned: test.planned,
    listeners: answered(test),
    complete: done,
    ...(done && {
      versions: test.versions.map((v) => ({ label: v.label, renderer: v.renderer })),
      results: Object.fromEntries(QUESTIONS.map((q) => {
        const t = tally(test, q.key);
        return [q.key, {
          [name(0)]: t.first, [name(1)]: t.second, no_difference: t.none,
          [`share_${name(1)}_95`]: t.interval.map((v) => Math.round(v * 1000) / 1000),
          identical_pairs_told_apart: guessed(test, q.key),
        }];
      })),
    }),
    answers: test.answers.map((a) => ({
      listener: a.listener,
      pair: done ? (a.same ? 'identical' : 'different') : 'hidden',
      ...(done && { x: name(a.x), y: name(a.y) }),
      prefer: a.prefer,
      clearer: a.clearer,
      easier: a.easier,
    })),
  };
}

const cell = (v: string | number) => (/[",\n]/.test(String(v)) ? `"${String(v).replaceAll('"', '""')}"` : String(v));

export function csv(test: BlindTest): string {
  const rows = report(test).answers;
  const heads = Object.keys(rows[0] ?? { listener: 0, pair: '', prefer: '', clearer: '', easier: '' });
  return [heads, ...rows.map((r) => heads.map((h) => (r as Record<string, string | number>)[h]!))]
    .map((row) => row.map(cell).join(','))
    .join('\n') + '\n';
}

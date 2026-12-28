// The colours named in theme.css: words and edges can be told from what is under them, and the
// kinds of sound are the ones the app gives a new sound.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { COLOURS, KINDS } from '../src/project.ts';

const css = readFileSync(new URL('../src/theme.css', import.meta.url), 'utf8');
const role = (name: string): string => {
  const found = new RegExp(`--${name}: (#[0-9a-f]{6});`).exec(css);
  assert.ok(found, `--${name} is not named`);
  return found[1]!;
};

/** WCAG 2's contrast ratio. */
function contrast(a: string, b: string): number {
  const light = (hex: string) =>
    [1, 3, 5]
      .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
      .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i]!, 0);
  const [hi, lo] = [light(a), light(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}

const SURFACES = ['bg', 'panel', 'raised', 'well'];

test('words read on every surface', () => {
  for (const ink of ['text', 'muted', 'bad', 'good', 'amber'])
    for (const under of SURFACES) assert.ok(contrast(role(ink), role(under)) >= 4.5, `${ink} on ${under}: ${contrast(role(ink), role(under)).toFixed(2)}`);
  assert.ok(contrast(role('on-amber'), role('amber')) >= 4.5);
  assert.ok(contrast(role('amber'), role('chosen')) >= 4.5);
  assert.ok(contrast(role('brand-line'), role('brand-ground')) >= 4.5);
});

test('an edge that must be seen is seen', () => {
  for (const under of ['bg', 'panel', 'well']) assert.ok(contrast(role('edge'), role(under)) >= 3, `edge on ${under}: ${contrast(role('edge'), role(under)).toFixed(2)}`);
});

test('each kind of sound has its named colour, and it is seen on every surface', () => {
  assert.deepEqual(KINDS.map((kind) => role(kind)), [...COLOURS]);
  for (const kind of KINDS)
    for (const under of SURFACES) assert.ok(contrast(role(kind), role(under)) >= 3, `${kind} on ${under}: ${contrast(role(kind), role(under)).toFixed(2)}`);
});

test('no text in a screen is set under 14 px', () => {
  const small: string[] = [];
  for (const file of readdirSync(new URL('../src', import.meta.url), { recursive: true, encoding: 'utf8' })) {
    if (!/\.(svelte|ts|css)$/.test(file)) continue;
    const text = readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8');
    for (const [found] of text.matchAll(/(font-size: *|font(?: = |: )[^;\n]*?\b)(?:[0-9]|1[0-3])px/g)) small.push(`${file}: ${found}`);
  }
  assert.deepEqual(small, []);
});

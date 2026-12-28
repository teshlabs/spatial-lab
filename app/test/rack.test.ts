// What the rack promises of its eighteen: each plugin has presets, told apart by name, with
// every number inside its control's range.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EFFECTS } from '../src/effects.ts';
import { LIMIT_PRESETS, PRESETS } from '../src/presets.ts';
import { TILES } from '../src/ui/tiles.ts';

test('every plugin in the rack has six to ten presets', () => {
  assert.equal(TILES.length, 18);
  assert.ok(LIMIT_PRESETS.length >= 6 && LIMIT_PRESETS.length <= 10);
  for (const { type, name } of TILES) {
    if (type === 'limiter') continue;
    const presets = PRESETS[type] ?? [];
    assert.ok(presets.length >= 6 && presets.length <= 10, `${name} has ${presets.length}`);
    assert.equal(new Set(presets.map((p) => p.name)).size, presets.length, `${name} repeats a name`);
    const { controls } = EFFECTS[type];
    // Contour's and Harmattan's numbers are not one to a control; their own tests cover them.
    if (type === 'contour' || type === 'harmattan') continue;
    for (const preset of presets) {
      assert.ok(preset.p.length <= controls.length, `${name}, ${preset.name}: too many numbers`);
      preset.p.forEach((v, i) => {
        const { min, max, label, choices } = controls[i]!;
        const fits = choices ? choices.some((c) => c.value === v) : v >= min && v <= max;
        assert.ok(fits, `${name}, ${preset.name}: ${label} at ${v}`);
      });
    }
  }
});

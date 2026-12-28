// Adds effects to a sound, reorders them by dragging, sets their knobs by every means a knob
// has, and checks what is heard and saved.
import assert from 'node:assert/strict';
import { chain, done, newSong, pick, saved, screen, tile, transport } from './app.mjs';
import { file, tone, wav } from './wav.mjs';

/** Brings out the recording effects, which are kept out of the way until asked for. */
const more = async (page) => {
  const button = page.getByRole('button', { name: /^More/ });
  if (await button.count()) await button.click();
};

export default async function ({ page, size, shot }) {
  await newSong(page, [file('vox.wav', wav({ frames: 48000 * 12, sample: tone(440, 0.2) }))]);
  await screen(page, 'Console');
  await page.getByLabel('Add a test signal').selectOption('pink noise');
  await page.getByTestId('sound').filter({ hasText: 'pink noise' }).waitFor();
  await page.getByRole('button', { name: 'Mute pink noise' }).click();

  await screen(page, 'Rack');
  await pick(page, /Vox/);
  await chain(page);
  const add = page.getByLabel('Add effect');
  for (const type of ['reverb', 'eq', 'compressor', 'delay', 'cut', 'saturator']) await add.selectOption(type);
  assert.deepEqual(
    await add.locator('option').evaluateAll((all) => all.map((o) => o.value)),
    ['', 'contour', 'danfo', 'lagoon', 'harmattan', 'giveway', 'suya', 'palmwine', 'gangan', 'owambe', 'festac', 'gate', 'deesser'],
    'one of each at most, and none made for recording voices',
  );
  const vox = async () => (await saved(page)).sounds.find((s) => s.name === 'Vox');
  const order = async () => (await vox()).effects.map((e) => e.type);
  const effect = async (type) => (await vox()).effects.find((e) => e.type === type);
  assert.deepEqual(await order(), ['eq', 'compressor', 'cut', 'saturator', 'delay', 'reverb']);

  // Drag the saturator to the front by its handle.
  const grip = page.getByRole('button', { name: /^Move Saturation:/ });
  await grip.scrollIntoViewIfNeeded();
  const eq = page.getByRole('listitem', { name: 'Tone EQ' });
  const from = await grip.boundingBox();
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  // The list may scroll as the card moves, so look for the first card again at each step.
  for (let i = 0; i < 40; i++) {
    if ((await order())[0] === 'saturator') break;
    await eq.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    const to = await eq.boundingBox();
    await page.mouse.move(to.x + 20, Math.max(1, to.y + 2));
  }
  await page.mouse.up();
  assert.deepEqual(await order(), ['saturator', 'eq', 'compressor', 'cut', 'delay', 'reverb']);
  await grip.press('ArrowDown');
  assert.deepEqual(await order(), ['eq', 'saturator', 'compressor', 'cut', 'delay', 'reverb']);
  await done(page);

  const back = page.getByRole('button', { name: 'Back to the rack' });
  const open = async (name) => {
    await chain(page);
    await page.getByRole('dialog').getByRole('button', { name: `Open ${name}`, exact: true }).click();
  };

  // A knob by arrow keys, number pad, dragging and double-tap, and the two settings A and B.
  await open('Compressor');
  const level = page.getByRole('slider', { name: 'Level' });
  await level.press('ArrowUp');
  assert.equal((await effect('compressor')).p[0], -17.5);
  await page.getByRole('button', { name: 'Type Level' }).click();
  const pad = page.getByRole('dialog', { name: 'Set Level' });
  for (const key of ['3', '0', '±']) await pad.getByRole('button', { name: key, exact: true }).click();
  await pad.getByRole('button', { name: 'OK' }).click();
  assert.equal(await level.getAttribute('aria-valuetext'), '-30.0 dB');
  assert.equal((await effect('compressor')).p[0], -30);

  const ratio = page.getByRole('slider', { name: 'Ratio' });
  const dial = await ratio.boundingBox();
  const at = { x: dial.x + dial.width / 2, y: dial.y + dial.height / 2 };
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.mouse.move(at.x, at.y - dial.height, { steps: 10 });
  await page.mouse.up();
  assert.ok((await effect('compressor')).p[1] > 6, 'dragging up raises it');
  await page.mouse.click(at.x, at.y);
  await page.mouse.click(at.x, at.y);
  assert.equal((await effect('compressor')).p[1], 3, 'two taps reset it');
  if (size.mouse) {
    await page.mouse.wheel(0, -200);
    await page.waitForTimeout(100);
    assert.equal((await effect('compressor')).p[1], 4, 'two notches up raise it two steps');
    await page.mouse.wheel(0, 200);
  }

  const sides = page.getByRole('button', { name: /^Compare settings A and B/ });
  await sides.click();
  await level.press('Home');
  assert.equal((await effect('compressor')).p[0], -48);
  await sides.click();
  assert.equal((await effect('compressor')).p[0], -30, 'A was kept');
  await sides.click();
  assert.equal((await effect('compressor')).p[0], -48, 'and so was B');
  await sides.click();
  await page.getByRole('button', { name: 'Opto' }).click();
  assert.equal((await effect('compressor')).p[4], 2);
  await shot('face');
  await back.click();

  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await screen(page, 'Master');
  const reading = async (id) => Number(await page.getByTestId(id).innerText());
  await page.waitForTimeout(1500);
  const before = await reading('lufs');
  assert.ok(before > -40 && before < -3, `loudness ${before}`);
  assert.ok((await reading('true-peak')) > -30);
  await shot('effects-meters');

  // A high cut at 1 kHz leaves a 440 Hz tone; a low cut at 1 kHz nearly removes it.
  await screen(page, 'Rack');
  await open('Low and high cut');
  await page.getByRole('button', { name: 'Type Low cut' }).click();
  await page.keyboard.type('1000');
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: '48 dB per octave' }).click();
  assert.deepEqual((await effect('cut')).p.slice(0, 3), [1000, 20000, 48]);
  await back.click();
  await chain(page);
  for (const name of ['Tone EQ', 'Saturation', 'Compressor', 'Delay', 'Room reverb']) {
    await page.getByRole('button', { name: `${name} on` }).click();
  }
  await done(page);
  await screen(page, 'Master');
  await page.waitForTimeout(1500);
  assert.ok((await reading('lufs')) < before - 15, 'the low cut is heard');
  await screen(page, 'Rack');
  await chain(page);
  await page.getByRole('button', { name: 'Low and high cut on' }).click();
  await done(page);
  await screen(page, 'Master');
  await page.waitForTimeout(1000);
  assert.ok((await reading('lufs')) > before - 8, 'and switching it off brings the tone back');
  assert.equal(await transport(page, 'stalls'), '0');

  await screen(page, 'Rack');
  await shot('rack');
  await chain(page);
  await shot('chain');
  await page.getByRole('button', { name: 'Remove Tone EQ' }).click();
  assert.ok(!(await order()).includes('eq'));
  await done(page);
  await page.getByRole('button', { name: 'Undo' }).click();
  assert.ok((await order()).includes('eq'), 'undo brings it back');

  // Suya: heat from its knobs, the curve from its buttons, and the sound still plays.
  await tile(page, 'Multiband saturator');
  await page.getByRole('slider', { name: 'Mid heat' }).press('End');
  await page.getByRole('button', { name: 'Fold' }).click();
  await page.getByRole('slider', { name: 'Pepper' }).press('End');
  const { p } = await effect('suya');
  assert.deepEqual([p[1], p[5], p[6]], [36, 1, 3]);   // mid heat, pepper, curve
  await shot('suya-fold');
  await page.getByRole('button', { name: 'Valve' }).click();
  await page.getByRole('slider', { name: 'Pepper' }).dblclick();
  await shot('suya');
  await back.click();
  assert.equal(await transport(page, 'stalls'), '0');

  // Palmwine: a low boost, the high cut's pitch by holding its knob, and it still plays.
  await tile(page, 'Tube EQ');
  await page.getByRole('slider', { name: 'Low boost' }).press('End');
  const box = await page.getByRole('slider', { name: 'High cut' }).boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.getByRole('group', { name: 'High cut pitch' }).waitFor();
  await page.mouse.up();
  await page.getByRole('button', { name: '20 kHz', exact: true }).click();
  const palm = await effect('palmwine');
  assert.deepEqual([palm.p[0], palm.p[8]], [10, 2]);   // low boost, high cut at
  await page.getByRole('combobox', { name: 'Preset' }).selectOption('Sunday evening');
  await shot('palmwine');
  await back.click();
  assert.equal(await transport(page, 'stalls'), '0');

  // Gangan, on the other sound as this one has all its inserts. A preset, a knob, and it plays.
  await pick(page, /pink noise/);
  await tile(page, 'Transient shaper');
  await page.getByRole('combobox', { name: 'Preset' }).selectOption('Front of the band');
  await page.getByRole('slider', { name: 'Strike' }).press('ArrowUp');
  assert.equal((await saved(page)).sounds.find((s) => s.name === 'pink noise').effects.at(-1).p[0], 6.9);
  await shot('gangan');
  await back.click();
  await pick(page, /Vox/);
  assert.equal(await transport(page, 'stalls'), '0');

  // Plays or stops by the space bar, whichever way the transport was left.
  // Read from the play button, which says so at once. The frame count goes on moving for a
  // moment after a stop.
  const running = () => page.getByRole('button', { name: 'Pause', exact: true }).isVisible();
  const run = async (wanted) => {
    await page.evaluate(() => document.activeElement.blur());
    if ((await running()) !== wanted) await page.keyboard.press('Space');
  };

  // Owambe spreads a sound by pitch. It places the sound and is not an insert, so Vox takes it
  // with all six of those. A preset, a knob, and the lamp reads while it plays.
  await tile(page, 'Pitch spreader');
  await page.getByRole('combobox', { name: 'Preset' }).selectOption('Whole hall');
  await page.getByRole('slider', { name: 'Air' }).press('ArrowUp');
  assert.equal((await effect('owambe')).p[4], 172);
  await run(true);
  await page.getByRole('status').filter({ hasText: /loses \d/ }).waitFor();
  await shot('owambe');
  await run(false);
  await back.click();
  assert.equal(await transport(page, 'stalls'), '0');

  // Keke stands three moving voices round the sound. Rotary, pressed again, turns fast; its
  // wheels go round while the song plays.
  await more(page);
  await tile(page, 'Chorus and rotary');
  await shot('keke');
  const kinds = page.getByRole('group', { name: 'Kind of movement' });
  await kinds.getByRole('button', { name: 'Rotary' }).click();
  assert.equal((await effect('keke')).p[9], 1);
  const wheel = () => page.locator('.wheels g').first().getAttribute('transform');
  const stood = await wheel();
  await run(true);
  await page.waitForFunction((was) => document.querySelector('.wheels g').getAttribute('transform') !== was, stood);
  await kinds.getByRole('button', { name: 'Chorus' }).click();
  await kinds.getByRole('button', { name: 'Phaser' }).click();
  await kinds.getByRole('button', { name: 'Flanger' }).click();
  await shot('keke-playing');
  await run(false);
  assert.equal((await effect('keke')).p[0], 2);
  await back.click();
  assert.equal(await transport(page, 'stalls'), '0');

  // Festac, on the noise, since Vox has all the inserts it can take. A preset, the bias stepped
  // by a tap on its value, a speed, and the needle moves while it plays.
  await screen(page, 'Console');
  await page.getByRole('button', { name: 'Mute pink noise' }).click();
  await screen(page, 'Rack');
  await pick(page, /pink noise/);
  await tile(page, 'Tape');
  await page.getByRole('combobox', { name: 'Preset' }).selectOption('Cassette from Alaba');
  await page.getByRole('button', { name: 'Type Bias' }).click();
  await page.getByRole('group', { name: 'Speed' }).getByRole('button', { name: '30 ips' }).click();
  const noise = async () => (await saved(page)).sounds.find((s) => s.name === 'pink noise').effects.at(-1).p;
  assert.deepEqual([(await noise())[1], (await noise())[6], (await noise())[7]], [1, 2, 2]);
  await run(true);
  await page.waitForFunction(() => !document.querySelector('.meter .needle').getAttribute('transform').startsWith('rotate(-56'));
  await shot('festac');
  await run(false);
  await back.click();

  // Go Slow, on the noise too. A car is tapped, the steps are made longer, and while it plays
  // the car being passed lights and a dot runs along the curve.
  await more(page);
  await tile(page, 'Stutter');
  await page.getByRole('button', { name: 'Step 1: Go' }).click();
  await page.getByRole('combobox', { name: 'Step length' }).selectOption('2');
  const slowed = (await noise());
  assert.deepEqual([slowed[0], slowed[22], slowed.length], [1, 2, 23]);
  await run(true);
  await page.locator('.car.here').waitFor();
  await page.locator('.ground circle').waitFor();
  await shot('goslow');
  await run(false);
  await back.click();
  await pick(page, /Vox/);
  assert.equal(await transport(page, 'stalls'), '0');

  // On a desk: space plays and pauses, and the numbers change screen.
  if (size.mouse) {
    await run(true);
    // Starting takes a moment; a space before the button says so would only start it again.
    await page.getByRole('button', { name: 'Pause', exact: true }).waitFor();
    // Space on a button that has the focus presses that button.
    await page.evaluate(() => document.activeElement.blur());
    await page.keyboard.press(' ');
    await page.getByRole('button', { name: 'Play', exact: true }).waitFor();
    await page.keyboard.press('2');
    await page.getByTestId('space').waitFor();
    await page.keyboard.press('r');
    assert.equal(await page.getByRole('button', { name: 'Record' }).getAttribute('aria-pressed'), 'true');
  }
}

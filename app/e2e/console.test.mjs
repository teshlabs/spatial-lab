// The console: groups, the effects on a strip, the dial, the meters and what Dim and Mono do to
// the headphones.
import assert from 'node:assert/strict';
import { newSong, saved, screen, setLevel } from './app.mjs';
import { file, tone, wav } from './wav.mjs';

/** Keeps hold of the gain nodes the app makes, so that what leaves the headphones can be read. */
const watchGains = () => {
  const make = BaseAudioContext.prototype.createGain;
  window.gains = [];
  BaseAudioContext.prototype.createGain = function () {
    const node = make.call(this);
    window.gains.push(node);
    return node;
  };
};

export default async function ({ page, context, size, shot }) {
  await page.addInitScript(watchGains);
  await page.reload();
  await newSong(page, [
    file('kick.wav', wav({ frames: 48000 * 12, sample: tone(90, 0.3) })),
    file('snare.wav', wav({ frames: 48000 * 12, sample: tone(330, 0.1) })),
    file('vox.wav', wav({ frames: 48000 * 12, sample: tone(1000, 0.1) })),
  ]);
  await screen(page, 'Console');
  const sound = async (name) => (await saved(page)).sounds.find((s) => s.name === name);
  const groups = async () => (await saved(page)).groups;
  const strip = (name) => page.getByTestId('sound').filter({ has: page.getByRole('button', { name: `Mute ${name}`, exact: true }) });

  // Two sounds go into a new group, which stands for them until opened.
  for (const [name, to] of [['Kick', 'new'], ['Snare', { label: 'Group 1' }]]) {
    await strip(name).locator('.plate').click();
    const sheet = page.getByRole('dialog', { name: /^Sound/ });
    await sheet.getByLabel(`Group of ${name}`).selectOption(to);
    await sheet.getByRole('button', { name: 'Done' }).click();
  }
  assert.equal(await page.getByTestId('sound').count(), 1, 'the members are folded away');
  assert.equal((await groups()).length, 1);
  await setLevel(page, 'Group 1', -12);
  assert.equal((await groups())[0].gainDb, -12);
  await page.getByRole('button', { name: 'Group 1: 2 objects' }).click();
  assert.equal(await page.getByTestId('sound').count(), 3);
  await page.getByRole('button', { name: 'Mute Group 1' }).click();
  assert.equal((await groups())[0].mute, true);
  await page.getByRole('button', { name: 'Mute Group 1' }).click();

  // The effects sheet: add, reorder, switch off, replace, copy and remove.
  await page.getByRole('button', { name: /^Effects on Vox/ }).click();
  const sheet = page.getByRole('dialog', { name: 'Effects on Vox' });
  const order = async (name = 'Vox') => (await sound(name)).effects.map((e) => `${e.type}${e.on ? '' : ' off'}`);
  for (const type of ['reverb', 'eq', 'compressor']) await sheet.getByLabel('Add effect to Vox').selectOption(type);
  assert.deepEqual(await order(), ['eq', 'compressor', 'reverb']);
  await sheet.getByRole('button', { name: 'Move Compressor earlier' }).click();
  await sheet.getByRole('button', { name: 'Tone EQ on' }).click();
  assert.deepEqual(await order(), ['compressor', 'eq off', 'reverb']);
  await sheet.getByLabel('Replace Tone EQ').selectOption('saturator');
  assert.deepEqual(await order(), ['compressor', 'saturator', 'reverb']);
  await sheet.getByLabel('Copy Compressor to').selectOption({ label: '1 Kick' });
  assert.deepEqual(await order('Kick'), ['compressor']);
  await sheet.getByRole('button', { name: 'Remove Saturation' }).click();
  assert.deepEqual(await order(), ['compressor', 'reverb']);
  await shot('inserts');
  await sheet.getByRole('button', { name: 'Done' }).click();
  assert.match(await page.getByRole('button', { name: /^Effects on Vox/ }).getAttribute('aria-label'), /Compressor, Room reverb/);

  // The dial turns a sound round the head, and a tap on it goes to the Stage.
  const dial = page.getByRole('button', { name: /^Place of Vox/ });
  const box = await dial.boundingBox();
  const centre = [box.x + box.width / 2, box.y + box.height / 2];
  await page.mouse.move(centre[0], centre[1] - box.height * 0.36);
  await page.mouse.down();
  await page.mouse.move(centre[0] - box.width * 0.36, centre[1], { steps: 8 });
  await page.mouse.up();
  assert.ok(Math.abs((await sound('Vox')).azimuth - 90) <= 3, `turned to ${(await sound('Vox')).azimuth}`);
  assert.equal(await page.getByTestId('space').count(), 0, 'a drag stays on the console');

  // The headphone cap stops at unity, and both it and the level say so.
  const phones = page.getByLabel('Headphone level');
  await phones.fill('1000');
  assert.equal(await phones.inputValue(), '750');

  // Meters move while it plays, the return's with them.
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await page.waitForFunction(() => {
    const full = (key) => 100 - parseFloat(document.querySelector(`[data-meter="${key}"]`)?.style.clipPath.slice(6) ?? '100');
    return full('2') > 30 && full('return') > 5 && full('out') > 30;
  }, null, { timeout: 10000 });
  await shot('console');

  // What leaves the headphones: Vox alone, to the left, so the ears differ until Mono.
  await page.getByRole('button', { name: 'Solo Vox' }).click();
  await page.evaluate(() => {
    // The app's one gain node is the headphones'; what comes out of it is what is heard.
    const [monitor] = window.gains;
    const context = monitor.context;
    const split = context.createChannelSplitter(2);
    // As the speakers would take it: two channels, a single one going to both.
    const output = context.createGain();
    output.channelCount = 2;
    output.channelCountMode = 'explicit';
    monitor.connect(output).connect(split);
    const analyser = () => Object.assign(context.createAnalyser(), { fftSize: 4096 });
    window.ears = [analyser(), analyser(), analyser()];
    split.connect(window.ears[0], 0);
    split.connect(window.ears[1], 1);
    // Left less right, in one window: the two above are read one after the other, and the
    // audio moves on between them.
    const turned = context.createGain();
    turned.gain.value = -1;
    split.connect(window.ears[2], 0);
    split.connect(turned, 1);
    turned.connect(window.ears[2]);
  });
  const ears = async () => {
    await page.waitForTimeout(500);
    return page.evaluate(() => window.ears.map((analyser) => {
      const data = new Float32Array(analyser.fftSize);
      analyser.getFloatTimeDomainData(data);
      return 20 * Math.log10(Math.sqrt(data.reduce((sum, v) => sum + v * v, 0) / data.length) + 1e-9);
    }));
  };
  const open = await ears();
  assert.ok(open[0] - open[1] > 3, `left is louder: ${open}`);
  await page.getByRole('button', { name: 'Mono' }).click();
  const mono = await ears();
  assert.ok(open[2] > -60, `the ears differ: ${open}`);
  assert.ok(mono[0] > -60 && mono[2] < -100, `both ears the same: ${mono}`);
  await page.getByRole('button', { name: 'Mono' }).click();
  await page.getByRole('button', { name: 'Dim' }).click();
  const dim = await ears();
  assert.ok(Math.abs(open[0] - dim[0] - 20) < 1.5, `20 dB down: ${open[0]} to ${dim[0]}`);
  const fed = Number(await page.getByTestId('transport').getAttribute('data-peak'));
  assert.ok(fed > -30, 'what the engine makes is not turned down');
  await page.getByRole('button', { name: 'Dim' }).click();
  await page.getByRole('button', { name: 'Pause' }).click();

  // A group can give way to a sound outside it, set on a face of its own.
  await page.getByRole('button', { name: /^Group 1/ }).last().click();
  await page.getByRole('dialog', { name: 'Group' }).getByRole('button', { name: 'Add Ducking' }).click();
  const face = page.getByRole('region', { name: 'Ducking on Group 1' });
  await face.getByRole('img', { name: /^2 sounds give way/ }).waitFor();
  const given = (await groups())[0].giveWay;
  assert.equal(given.lead, (await saved(page)).sounds.find((s) => s.group === null).id);
  await face.getByLabel('Preset', { exact: true }).selectOption('MC takes the mic');
  assert.equal((await groups())[0].giveWay.p[3], 45);
  await shot('giveway-group');
  await face.getByRole('button', { name: 'Back to the rack' }).click();
  await screen(page, 'Console');

  // And Third Mainland holds it together: the road sinks while the song plays.
  const soloed = page.getByRole('button', { name: /^Solo / , pressed: true });
  while (await soloed.count()) await soloed.first().click();
  await page.getByRole('button', { name: /^Group 1/ }).last().click();
  await page.getByRole('dialog', { name: 'Group' }).getByRole('button', { name: 'Add Bus compressor' }).click();
  const bridge = page.getByRole('region', { name: 'Bus compressor on Group 1' });
  await bridge.getByRole('slider', { name: 'Threshold' }).press('Home');
  assert.equal((await groups())[0].glue.p[0], -40);
  await bridge.getByRole('slider', { name: 'Ratio' }).press('End');
  // A face covers the transport, so the song is played from the keyboard.
  await bridge.getByText('Holds together').click();
  await page.keyboard.press('Space');
  await bridge.getByRole('img', { name: /^The group is held down ([1-9]|\d\d)/ }).waitFor();
  await shot('mainland');
  await page.keyboard.press('Space');
  await bridge.getByLabel('Each its own').fill('1');
  assert.equal((await groups())[0].glue.p[7], 1);
  await bridge.getByRole('button', { name: 'Back to the rack' }).click();
  await screen(page, 'Console');

  // Ungrouping keeps the sounds.
  await page.getByRole('button', { name: /^Group 1/ }).last().click();
  await page.getByRole('dialog', { name: 'Group' }).getByRole('button', { name: 'Ungroup' }).click();
  assert.equal((await groups()).length, 0);
  assert.equal(await page.getByTestId('sound').count(), 3);

  // With more strips than fit, a finger swipes along them without moving a fader.
  if (!size.mouse) {
    for (let i = 0; i < 7; i++) {
      await page.getByLabel('Add a test signal').selectOption('pink noise');
      await page.getByTestId('sound').nth(3 + i).waitFor({ state: 'attached' });
    }
    const bank = page.getByRole('list', { name: 'Channels' });
    await bank.evaluate((list) => (list.scrollLeft = 0));
    const levels = () => saved(page).then((p) => p.sounds.map((s) => s.gainDb));
    const before = await levels();
    const box = await dial.boundingBox();
    const touch = await context.newCDPSession(page);
    const at = (x) => [{ x, y: box.y + box.height * 1.5 }];
    const from = size.width * 0.75;
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(from) });
    for (let i = 1; i <= 10; i++) await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(from - i * 30) });
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForFunction(() => document.querySelector('[aria-label=Channels]').scrollLeft > 100);
    assert.deepEqual(await levels(), before);
    await bank.evaluate((list) => (list.scrollLeft = 0));
  }

  await dial.click();
  await page.getByTestId('space').waitFor();
}

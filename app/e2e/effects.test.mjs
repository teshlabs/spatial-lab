// Adds effects to a sound, reorders them by dragging, and checks what is heard and saved.
import assert from 'node:assert/strict';
import { file, tone, wav } from './wav.mjs';

const saved = (page) =>
  page.evaluate(async () => {
    await new Promise((r) => setTimeout(r, 500));
    const root = await (await navigator.storage.getDirectory()).getDirectoryHandle('projects');
    for await (const [, dir] of root.entries()) {
      return JSON.parse(await (await (await dir.getFileHandle('project.json')).getFile()).text());
    }
  });

export default async function ({ page, shot }) {
  await page.getByTestId('new-song').setInputFiles([file('vox.wav', wav({ frames: 48000 * 12, sample: tone(440, 0.2) }))]);
  await page.getByRole('button', { name: 'Mix', exact: true }).click();
  await page.getByLabel('Add a test signal').selectOption('pink noise');
  await page.getByText('mono, 0:10').waitFor();
  await page.getByRole('button', { name: 'Mute pink noise' }).click();

  await page.getByRole('button', { name: 'Effects', exact: true }).click();
  await page.getByRole('button', { name: 'vox', exact: true }).click();
  const add = page.getByLabel('Add effect');
  for (const type of ['reverb', 'eq', 'compressor', 'delay', 'cut', 'saturator']) await add.selectOption(type);
  assert.equal(await add.count(), 0, 'one of each at most');
  const order = async () => (await saved(page)).sounds.find((s) => s.name === 'vox').effects.map((e) => e.type);
  assert.deepEqual(await order(), ['eq', 'compressor', 'cut', 'saturator', 'delay', 'reverb']);

  // Drag the saturator to the front by its handle.
  const grip = page.getByRole('button', { name: /^Move Saturation/ });
  await grip.scrollIntoViewIfNeeded();
  const eq = page.getByRole('region', { name: 'EQ' });
  const from = await grip.boundingBox();
  await page.mouse.move(from.x + 20, from.y + 20);
  await page.mouse.down();
  // The list scrolls as the card moves, so look for the first card again at each step.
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

  // Four or fewer controls until More.
  const card = page.getByRole('region', { name: 'Compressor' });
  assert.equal(await card.locator('input[type=range]').count(), 4);
  await card.getByRole('button', { name: 'More' }).click();
  assert.equal(await card.locator('input[type=range]').count(), 6);
  await card.getByLabel('Level').fill('-30');

  await page.getByRole('button', { name: 'Play' }).click();
  await page.getByRole('region', { name: 'Meters' }).scrollIntoViewIfNeeded();
  const reading = async (id) => Number(await page.getByTestId(id).innerText());
  await page.waitForTimeout(1500);
  const before = await reading('lufs');
  assert.ok(before > -40 && before < -3, `loudness ${before}`);
  assert.ok((await reading('true-peak')) > -30);
  await shot('effects-meters');

  // A high cut at 1 kHz leaves a 440 Hz tone; a low cut at 1 kHz nearly removes it.
  const cut = page.getByRole('region', { name: 'Low and high cut' });
  await cut.getByLabel('Low cut').fill('1000');
  await cut.getByLabel('Slope').selectOption('48');
  await cut.getByRole('button', { name: 'Low and high cut on' }).scrollIntoViewIfNeeded();
  for (const name of ['EQ', 'Saturation', 'Compressor', 'Spatial delay', 'Space reverb']) {
    await page.getByRole('button', { name: `${name} on` }).click();
  }
  await page.waitForTimeout(1500);
  assert.ok((await reading('lufs')) < before - 15, 'the low cut is heard');
  await page.getByRole('button', { name: 'Low and high cut on' }).click();
  await page.waitForTimeout(1000);
  assert.ok((await reading('lufs')) > before - 8, 'and switching it off brings the tone back');
  assert.equal(await page.getByTestId('transport').getAttribute('data-stalls'), '0');

  await page.getByRole('region', { name: 'EQ' }).scrollIntoViewIfNeeded();
  await shot('effects');
  await page.getByRole('button', { name: 'Remove EQ' }).click();
  assert.ok(!(await order()).includes('eq'));
  await page.getByRole('button', { name: 'Undo' }).click();
  assert.ok((await order()).includes('eq'), 'undo brings it back');
}

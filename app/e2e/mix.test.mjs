// Balances on the Mix screen, compares Stereo with Space at matched loudness, keeps and
// recalls mixes, and undoes.
import assert from 'node:assert/strict';
import { newSong, saved, screen, setLevel } from './app.mjs';
import { file, tone, wav } from './wav.mjs';

/** Two fingers down and up together, through the browser's own touch handling. */
async function twoFingerTap(page, a, b) {
  const session = await page.context().newCDPSession(page);
  const points = [{ ...a, id: 1 }, { ...b, id: 2 }];
  await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [points[0]] });
  await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: points });
  await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await session.detach();
}

export default async function ({ page, size, shot }) {
  await newSong(page, [
    file('vox.wav', wav({ frames: 48000 * 12, sample: tone(1000, 0.1) })),
    file('keys.wav', wav({ frames: 48000 * 12, sample: tone(400, 0.1) })),
  ]);
  const match = page.getByTestId('match');
  const measured = async () => {
    await page.waitForFunction(() => document.querySelector('[data-testid=match]')?.getAttribute('data-done') === '1', null, { timeout: 120000 });
    return { space: Number(await match.getAttribute('data-space')), stereo: Number(await match.getAttribute('data-stereo')) };
  };

  await screen(page, 'Console');
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  const peak = () => page.getByTestId('transport').getAttribute('data-peak').then(Number);

  // A stereo mix 12 dB louder than the sounds keeps its level, and Space is raised to meet it.
  await page.getByTestId('add-mix').setInputFiles([
    file('mix.wav', wav({ channels: 2, frames: 48000 * 12, sample: tone(700, 0.5) })),
  ]);
  await page.getByText('Stereo plays your stereo mix.').waitFor();
  const before = await measured();
  assert.equal(before.stereo, 0);
  assert.ok(before.space > 6 && before.space <= 12, `space trim ${before.space}`);

  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await page.getByRole('button', { name: 'Stereo', exact: true }).click();
  await page.waitForTimeout(700);
  const stereoPeak = await peak();
  // Space takes its raise when the switch is used.
  await page.getByRole('button', { name: 'Space', exact: true }).nth(0).click();
  await page.waitForTimeout(700);
  const spacePeak = await peak();
  assert.match(await match.innerText(), /matched/);
  // The mix peaks near -6 dB as it did, and Space has come up to it.
  assert.ok(stereoPeak > -8 && Math.abs(stereoPeak - spacePeak) < 8, `peaks ${spacePeak} and ${stereoPeak}`);
  await shot('stereo');
  assert.equal(await page.getByTestId('transport').getAttribute('data-stalls'), '0');

  // Snapshot A, change things, snapshot B, and go back and forth. They are kept on Master.
  const snapshot = async (name, options) => {
    await screen(page, 'Master');
    await page.getByRole('button', { name, exact: true }).click(options);
    await screen(page, 'Console');
  };
  await snapshot('Snapshot A, empty');
  await setLevel(page, 'Vox', -9);
  await page.getByRole('button', { name: 'Mute Keys' }).click();
  await page.getByLabel('Mode of Vox').selectOption('room');
  await snapshot('Snapshot B, empty');
  await shot('mix');
  await snapshot('Snapshot A');
  let vox = (await saved(page)).sounds.find((s) => s.name === 'Vox');
  assert.deepEqual([vox.gainDb, vox.mode], [0, 'near']);
  await snapshot('Snapshot B');
  vox = (await saved(page)).sounds.find((s) => s.name === 'Vox');
  assert.deepEqual([vox.gainDb, vox.mode], [-9, 'room']);

  // Holding a letter replaces what it keeps.
  await page.getByRole('button', { name: 'Solo Vox' }).click();
  await snapshot('Snapshot A', { delay: 800 });
  assert.equal((await saved(page)).snapshots[0].sounds[1].solo, true, 'held');

  // Undo steps back: the replacement, then the solo.
  await page.getByRole('button', { name: 'Undo' }).click();
  await page.getByRole('button', { name: 'Undo' }).click();
  let project = await saved(page);
  assert.equal(project.snapshots[0].sounds[1].solo, false);
  assert.ok(project.sounds.every((s) => !s.solo));

  // Two fingers undo, and the finger that lands on a button does not press it.
  await setLevel(page, 'Keys', -20);
  const keys = () => saved(page).then((p) => p.sounds.find((s) => s.name === 'Keys'));
  assert.equal((await keys()).gainDb, -20);
  if (size.mouse) await page.keyboard.press('z');
  else {
    const mute = await page.getByRole('button', { name: 'Mute Vox' }).boundingBox();
    await twoFingerTap(page, { x: mute.x + 10, y: mute.y + 10 }, { x: 30, y: size.height - 30 });
  }
  project = await saved(page);
  assert.equal(project.sounds.find((s) => s.name === 'Keys').gainDb, 0, 'the level change was undone');
  assert.equal(project.sounds.find((s) => s.name === 'Vox').mute, false, 'and nothing was pressed');

  // Say why, then save the decision file.
  await setLevel(page, 'Keys', -6);
  await page.getByRole('button', { name: 'Why did you change Keys?' }).click();
  await page.getByRole('button', { name: 'Clearer' }).click();
  await page.getByRole('button', { name: 'Space for vox' }).click();
  await page.getByRole('button', { name: 'Note', exact: true }).click();
  await page.getByLabel('Note about Keys').fill('under the voice');
  await page.getByLabel('Note about Keys').press('Enter');
  await shot('reasons');
  await page.getByRole('dialog', { name: 'Reasons' }).getByRole('button', { name: 'Done' }).click();
  await screen(page, 'Master');
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save decision file' }).click();
  const download = await downloading;
  assert.equal(download.suggestedFilename(), 'Song 1 decisions.json');
  const records = JSON.parse(await (await import('node:fs/promises')).readFile(await download.path(), 'utf8'));
  const record = records.findLast((r) => r.sound === 'Keys');
  assert.deepEqual(record.reason, ['clearer', 'space for vox']);
  assert.deepEqual([record.gain_db, record.note, record.status, record.renderer], [-6, 'under the voice', 'hunch', 'heads-d1']);
  assert.equal(records.findLast((r) => r.sound === 'Vox').gain_db, -9);

  // Render both files and save them.
  await page.getByRole('button', { name: 'Print', exact: true }).click();
  await page.getByRole('button', { name: 'Save binaural' }).waitFor({ timeout: 120000 });
  for (const kind of ['binaural', 'stereo']) {
    const saving = page.waitForEvent('download');
    await page.getByRole('button', { name: `Save ${kind}` }).click();
    const wavFile = await saving;
    assert.equal(wavFile.suggestedFilename(), `Song 1 ${kind}.wav`);
    const bytes = await (await import('node:fs/promises')).readFile(await wavFile.path());
    assert.equal(bytes.toString('ascii', 0, 4), 'RIFF');
    // 12 s of song and half a second of tail, 24-bit stereo at 48 kHz.
    assert.deepEqual([bytes.readUInt32LE(24), bytes.readUInt16LE(34), bytes.readUInt32LE(40)], [48000, 24, 48000 * 12.5 * 6]);
    let peak = 0;
    for (let at = 44; at < 44 + 48000 * 12.5 * 6; at += 3) peak = Math.max(peak, Math.abs(bytes.readIntLE(at, 3)) / 8388608);
    assert.ok(peak > 0.01 && peak < 0.87, `${kind} peaks at ${peak}`);
  }
  await shot('export');

  // Saved by itself: still there after a reload.
  await screen(page, 'Console');
  await setLevel(page, 'Vox', -200);
  await page.getByText('off', { exact: true }).waitFor();
  await saved(page);
  await page.reload();
  await page.getByText('2 sounds, 0:12').click();
  await screen(page, 'Console');
  await page.getByText('off', { exact: true }).waitFor();
}

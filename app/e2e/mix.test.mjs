// Balances on the Mix screen, compares Stereo with Space at matched loudness, keeps and
// recalls mixes, and undoes.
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

/** Two fingers down and up together, through the browser's own touch handling. */
async function twoFingerTap(page, a, b) {
  const session = await page.context().newCDPSession(page);
  const points = [{ ...a, id: 1 }, { ...b, id: 2 }];
  await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [points[0]] });
  await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: points });
  await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await session.detach();
}

export default async function ({ page, shot }) {
  await page.getByTestId('new-song').setInputFiles([
    file('vox.wav', wav({ frames: 48000 * 12, sample: tone(1000, 0.1) })),
    file('keys.wav', wav({ frames: 48000 * 12, sample: tone(400, 0.1) })),
  ]);
  const match = page.getByTestId('match');
  const measured = async () => {
    await page.waitForFunction(() => document.querySelector('[data-testid=match]')?.getAttribute('data-done') === '1', null, { timeout: 120000 });
    return { space: Number(await match.getAttribute('data-space')), stereo: Number(await match.getAttribute('data-stereo')) };
  };

  await page.getByRole('button', { name: 'Mix', exact: true }).click();
  await page.getByRole('button', { name: 'Play' }).click();
  const peak = () => page.getByTestId('transport').getAttribute('data-peak').then(Number);

  // A stereo mix 12 dB louder than the sounds is turned down to meet them.
  await page.getByTestId('add-mix').setInputFiles([
    file('mix.wav', wav({ channels: 2, frames: 48000 * 12, sample: tone(700, 0.5) })),
  ]);
  await page.getByText('Stereo plays your stereo mix.').waitFor();
  const before = await measured();
  assert.equal(before.space, 0);
  assert.ok(before.stereo < -6, `stereo trim ${before.stereo}`);

  await page.getByRole('button', { name: 'Play' }).click();
  await page.waitForTimeout(700);
  const spacePeak = await peak();
  await page.getByRole('button', { name: 'Stereo', exact: true }).click();
  await page.waitForTimeout(700);
  const stereoPeak = await peak();
  assert.match(await match.innerText(), /matched, -\d+\.\d dB/);
  // Untrimmed, the stereo mix would peak near -6 dB, far above the sounds.
  assert.ok(stereoPeak < -12 && Math.abs(stereoPeak - spacePeak) < 8, `peaks ${spacePeak} and ${stereoPeak}`);
  await shot('stereo');
  await page.getByRole('button', { name: 'Space', exact: true }).nth(0).click();
  assert.equal(await page.getByTestId('transport').getAttribute('data-stalls'), '0');

  // Snapshot A, change things, snapshot B, and go back and forth.
  await page.getByRole('button', { name: 'Snapshot A, empty' }).click();
  await page.getByLabel('Level of vox').fill('-9');
  await page.getByRole('button', { name: 'Mute keys' }).click();
  await page.getByLabel('Mode of vox').selectOption('room');
  await page.getByRole('button', { name: 'Snapshot B, empty' }).click();
  await shot('mix');
  await page.getByRole('button', { name: 'Snapshot A', exact: true }).click();
  let vox = (await saved(page)).sounds.find((s) => s.name === 'vox');
  assert.deepEqual([vox.gainDb, vox.mode], [0, 'near']);
  await page.getByRole('button', { name: 'Snapshot B', exact: true }).click();
  vox = (await saved(page)).sounds.find((s) => s.name === 'vox');
  assert.deepEqual([vox.gainDb, vox.mode], [-9, 'room']);

  // Holding a letter replaces what it keeps.
  await page.getByRole('button', { name: 'Solo vox' }).click();
  await page.getByRole('button', { name: 'Snapshot A', exact: true }).click({ delay: 800 });
  assert.equal((await saved(page)).snapshots[0].sounds[1].solo, true, 'held');

  // Undo steps back: the replacement, then the solo.
  await page.getByRole('button', { name: 'Undo' }).click();
  await page.getByRole('button', { name: 'Undo' }).click();
  let project = await saved(page);
  assert.equal(project.snapshots[0].sounds[1].solo, false);
  assert.ok(project.sounds.every((s) => !s.solo));

  // Two fingers undo, and the finger that lands on a button does not press it.
  await page.getByLabel('Level of keys').fill('-20');
  const keys = () => saved(page).then((p) => p.sounds.find((s) => s.name === 'keys'));
  assert.equal((await keys()).gainDb, -20);
  const mute = await page.getByRole('button', { name: 'Mute vox' }).boundingBox();
  await twoFingerTap(page, { x: mute.x + 10, y: mute.y + 10 }, { x: 30, y: 300 });
  project = await saved(page);
  assert.equal(project.sounds.find((s) => s.name === 'keys').gainDb, 0, 'the level change was undone');
  assert.equal(project.sounds.find((s) => s.name === 'vox').mute, false, 'and nothing was pressed');

  // Say why, then save the decision file.
  await page.getByLabel('Level of keys').fill('-6');
  await page.getByRole('button', { name: 'Clearer' }).click();
  await page.getByRole('button', { name: 'Space for vox' }).click();
  await page.getByRole('button', { name: 'Note', exact: true }).click();
  await page.getByLabel('Note about keys').fill('under the voice');
  await page.getByLabel('Note about keys').press('Enter');
  await shot('reasons');
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save decision file' }).click();
  const download = await downloading;
  assert.equal(download.suggestedFilename(), 'Song 1 decisions.json');
  const records = JSON.parse(await (await import('node:fs/promises')).readFile(await download.path(), 'utf8'));
  const record = records.findLast((r) => r.sound === 'keys');
  assert.deepEqual(record.reason, ['clearer', 'space for vox']);
  assert.deepEqual([record.gain_db, record.note, record.status, record.renderer], [-6, 'under the voice', 'hunch', 'obr-3oa-ambient']);
  assert.equal(records.findLast((r) => r.sound === 'vox').gain_db, -9);

  // Render both files and save them.
  await page.getByRole('button', { name: 'Render WAV files' }).click();
  await page.getByRole('button', { name: 'Save binaural' }).waitFor({ timeout: 120000 });
  for (const kind of ['binaural', 'stereo']) {
    const saving = page.waitForEvent('download');
    await page.getByRole('button', { name: `Save ${kind}` }).click();
    const wavFile = await saving;
    assert.equal(wavFile.suggestedFilename(), `Song 1 ${kind}.wav`);
    const bytes = await (await import('node:fs/promises')).readFile(await wavFile.path());
    assert.equal(bytes.toString('ascii', 0, 4), 'RIFF');
    // 12 s of song and half a second of tail, 24-bit stereo at 48 kHz.
    assert.deepEqual([bytes.readUInt32LE(24), bytes.readUInt16LE(34), bytes.length], [48000, 24, 44 + 48000 * 12.5 * 6]);
    let peak = 0;
    for (let at = 44; at < bytes.length; at += 3) peak = Math.max(peak, Math.abs(bytes.readIntLE(at, 3)) / 8388608);
    assert.ok(peak > 0.01 && peak < 0.87, `${kind} peaks at ${peak}`);
  }
  await shot('export');

  // Saved by itself: still there after a reload.
  await page.getByLabel('Level of vox').fill('-60');
  await page.getByText('off', { exact: true }).waitFor();
  await saved(page);
  await page.reload();
  await page.getByText('2 sounds, 0:12').click();
  await page.getByRole('button', { name: 'Mix', exact: true }).click();
  await page.getByText('off', { exact: true }).waitFor();
}

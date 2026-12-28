// The page as the Android app runs it, with a stand-in for the app's side of the bridge: it must
// keep recordings, send the engine what it needs, play by what the bridge reports and save files
// through it. The engine behind the bridge is tried by test/native.test.ts and in the emulator.
import assert from 'node:assert/strict';
import { screen, transport, renderWindow } from './app.mjs';
import { file, tone, wav } from './wav.mjs';
import { newSong } from './app.mjs';

export function stand() {
  const offer = { installed: '1.1', available: '', size: 0, done: 0, state: 'current', waiting: false, message: '' };
  const seen = (globalThis.seen = { ops: [], files: new Map(), saved: [], running: false, working: [], asked: [], offer });
  let frame = 0;
  let playing = false;
  let pieces = '';
  globalThis.SpatialNative = {
    update: () => JSON.stringify(offer),
    checkUpdate: () => seen.asked.push('check'),
    downloadUpdate: () => seen.asked.push('download'),
    installUpdate: () => seen.asked.push('install'),
    working: (working) => seen.working.push(working),
    send(piece, more) {
      pieces += atob(piece);
      if (more) return;
      const bytes = Uint8Array.from(pieces, (c) => c.charCodeAt(0));
      pieces = '';
      const view = new DataView(bytes.buffer);
      for (let at = 0; at < bytes.length; at += 8 + view.getInt32(at + 4, true)) {
        const op = view.getInt32(at, true);
        seen.ops.push(op);
        if (op === 34) playing = true;
        if (op === 35) playing = false;
      }
    },
    poll() {
      if (playing) frame += 1600;
      return JSON.stringify({
        frame, playing, waiting: false, stalls: 0, overflow: 0, lufs: -20, truePeak: 0.5, ears: [0.25, 0.25],
        levels: new Array(133).fill(0), readings: new Array(38).fill(0), load: 0, slow: 0, windows: 0,
      });
    },
    recent: () => btoa('\0'.repeat(4096 * 4)),
    drawn: () => '',
    start: () => (seen.running = true),
    stop: () => (seen.running = false),
    latency: () => 0.02,
    awake: (on) => seen.asked.push('awake ' + on),
    phone: () =>
      JSON.stringify({
        model: 'Stand in', android: '15', version: '1', cores: 8, totalMb: 6000, availableMb: 3000, appMb: 200, thermal: 0, batteryC: 30,
        stream: { open: true, xruns: 0, bufferFrames: 960, burstFrames: 192, capacityFrames: 1920, rate: 48000, lowLatency: false },
      }),
    has: (id) => seen.files.get(id) ?? -1,
    write: (id, data, first) => seen.files.set(id, (first ? 0 : seen.files.get(id)) + atob(data).length),
    keep() {},
    saveOpen: (name) => JSON.stringify({ handle: seen.saved.push({ name, bytes: 0, closed: false }) }),
    saveWrite(handle, data) {
      seen.saved[handle - 1].bytes += atob(data).length;
      return '{}';
    },
    saveClose(handle) {
      const file = seen.saved[handle - 1];
      file.closed = true;
      return JSON.stringify({ name: file.name, address: 'content://media/' + handle });
    },
    saveCancel() {},
    openSaved: () => '',
    shareSaved: (address) => (seen.asked.push('share ' + address), ''),
  };
}

export default async function ({ page }) {
  await page.addInitScript(stand);
  await page.reload();
  await newSong(page, [file('vox.wav', wav({ frames: 48000, sample: tone(220, 0.2) }))]);
  await screen(page, 'Session');
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await page.waitForFunction(() => +document.querySelector('[data-testid=transport]').dataset.frame > 48000 / 2);
  assert.equal(await transport(page, 'stalls'), '0');
  const seen = await page.evaluate(() => ({ ops: globalThis.seen.ops, files: [...globalThis.seen.files.values()], running: globalThis.seen.running }));
  // Filters, a head, the song, the master stage, the sounds and then play.
  for (const op of [1, 2, 32, 10, 3, 34]) assert.ok(seen.ops.includes(op), `no operation ${op} was sent`);
  assert.ok(seen.ops.indexOf(32) < seen.ops.indexOf(34));
  assert.deepEqual(seen.files, [48000 * 4]);
  assert.ok(seen.running);
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await page.waitForFunction(() => globalThis.seen.ops.includes(35));

  await renderWindow(page);
  await page.getByRole('button', { name: 'Render Binaural' }).click();
  // Saved whole, one file at a time, and said on screen with what can be done with it.
  await page.getByRole('dialog', { name: 'Render' }).getByText(/^Saved to Downloads: .*binaural\.wav$/).waitFor();
  const saved = await page.evaluate(() => globalThis.seen.saved);
  assert.ok(saved.every((f) => f.closed && f.bytes > 48000), JSON.stringify(saved));
  await page.getByRole('button', { name: 'Share' }).first().click();
  await page.waitForFunction(() => globalThis.seen.asked.some((a) => a.startsWith('share content://')));
}

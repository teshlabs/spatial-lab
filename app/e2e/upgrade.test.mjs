// A song saved by the first version, put straight into storage, opens, plays and is saved in
// the new form.
import assert from 'node:assert/strict';
import { details, screen } from './app.mjs';

export default async function ({ page, shot }) {
  await page.evaluate(async () => {
    const frames = 48000 * 6;
    const audio = Float32Array.from({ length: frames }, (_, i) => 0.2 * Math.sin((2 * Math.PI * 220 * i) / 48000));
    const sound = {
      id: 'a', channels: 1, frames, name: 'old vocal', role: 'spotlight', azimuth: 40, elevation: 0, distance: 1,
      width: 90, gainDb: 0, mode: 'wide', lockLevel: false, mute: false, solo: false, motion: null, effects: [],
    };
    const project = {
      version: 1, id: 'old', name: 'From before', created: '2026-01-01T00:00:00Z', session: 1, sounds: [sound],
      reference: null, layout: 'free', snapshots: [null, null, null, null], decisions: [],
      reverb: { seconds: 1.6, damping: 0.35, predelayMs: 10 }, master: { pushDb: 0, ceilingDb: -1.25, releaseMs: 100 },
      makeSpace: { mode: 'off', voice: null, amount: 1 },
    };
    const root = await (await navigator.storage.getDirectory()).getDirectoryHandle('projects', { create: true });
    const dir = await root.getDirectoryHandle('old', { create: true });
    const write = async (folder, name, data) => {
      const out = await (await folder.getFileHandle(name, { create: true })).createWritable();
      await out.write(data);
      await out.close();
    };
    await write(await dir.getDirectoryHandle('audio', { create: true }), 'a.f32', audio);
    await write(dir, 'project.json', JSON.stringify(project));
  });
  await page.reload();
  await page.getByRole('button', { name: /^From before/ }).click();
  await page.getByTestId('timeline').waitFor();
  await shot('upgraded-session');
  await screen(page, 'Stage');
  await details(page);
  assert.equal(await page.getByRole('group', { name: 'Headphone mode' }).getByRole('button', { name: 'Room' }).getAttribute('aria-pressed'), 'true');
  assert.equal(await page.getByRole('slider', { name: /Width/ }).inputValue(), '90');

  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await page.waitForFunction(() => Number(document.querySelector('[data-testid=transport]').dataset.frame) > 48000, null, { timeout: 15000 });
  const transport = page.getByTestId('transport');
  assert.ok(Number(await transport.getAttribute('data-peak')) > -40, 'it is heard');
  await shot('upgraded');

  const saved = await page.evaluate(async () => {
    const root = await (await navigator.storage.getDirectory()).getDirectoryHandle('projects');
    const file = await (await (await root.getDirectoryHandle('old')).getFileHandle('project.json')).getFile();
    return JSON.parse(await file.text());
  });
  assert.equal(saved.version, 2);
  assert.deepEqual(saved.sounds[0].clips.map((c) => [c.audio, c.start, c.length]), [['a', 0, 288000]]);
}

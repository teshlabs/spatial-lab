// Nothing already saved is lost when the page is killed while loading, editing or rendering, and a
// song can be put back as it was.
import assert from 'node:assert/strict';
import { newSong, screen } from './app.mjs';
import { file, tone, wav } from './wav.mjs';

export const sizes = [{ width: 915, height: 412 }];

const songs = (page) =>
  page.evaluate(async () => {
    const root = await (await navigator.storage.getDirectory()).getDirectoryHandle('projects');
    const out = [];
    for await (const [id, dir] of root.entries()) {
      try {
        const song = JSON.parse(await (await (await dir.getFileHandle('project.json')).getFile()).text());
        const audio = [];
        for await (const [name, handle] of (await dir.getDirectoryHandle('audio')).entries()) audio.push([name, (await handle.getFile()).size]);
        out.push({ id, name: song.name, sounds: song.sounds.map((s) => ({ name: s.name, mute: s.mute, clips: s.clips.length })), audio: audio.sort() });
      } catch {
        // A folder without a readable song file never finished being made.
      }
    }
    return out;
  });

/** Kills the page's process, as the phone does to an app it needs the memory of, and starts again. */
async function killed(context, page, url) {
  const session = await context.newCDPSession(page);
  const gone = page.waitForEvent('crash');
  session.send('Page.crash').catch(() => {});
  await gone;
  await page.close();
  const next = await context.newPage();
  await next.goto(url);
  return next;
}

export default async function ({ page: first, context, url }) {
  let page = first;
  const short = (name) => file(name, wav({ frames: 48000, sample: tone(220, 0.2) }));
  const long = (name) => file(name, wav({ frames: 48000 * 30, channels: 2, sample: tone(330, 0.2) }));
  await newSong(page, [short('vox.wav'), short('bass.wav')]);
  await page.waitForTimeout(800);
  const [kept] = await songs(page);
  assert.equal(kept.sounds.length, 2);
  const still = async (what) => {
    const found = (await songs(page)).find((s) => s.id === kept.id);
    assert.ok(found, `the song is still there after ${what}`);
    assert.deepEqual(found.audio, kept.audio, what);
    assert.equal(found.sounds.length, 2, what);
    return found;
  };
  const reopen = async () => {
    await page.locator('button.song', { hasText: kept.name }).filter({ hasText: '2 sounds' }).click();
    await page.getByTestId('timeline').waitFor();
  };

  // While another song is loading.
  page = await killed(context, page, url);
  await page.getByTestId('new-song').setInputFiles([long('a.wav'), long('b.wav'), long('c.wav'), long('d.wav')]);
  await page.locator('.load li').first().waitFor();
  page = await killed(context, page, url);
  await still('a kill during loading');

  // Just after a change, with its saving under way or just done.
  await reopen();
  await page.getByRole('button', { name: 'Mute Vox' }).click();
  await page.waitForTimeout(600);
  page = await killed(context, page, url);
  assert.equal((await still('a kill after a change')).sounds.find((s) => s.name === 'Vox').mute, true);

  // In the middle of a run of changes, so that one is likely being written.
  await reopen();
  for (let i = 0; i < 7; i++) {
    await page.getByRole('button', { name: 'Mute Vox' }).click();
    await page.waitForTimeout(290 + i * 5);
  }
  page = await killed(context, page, url);
  await still('a kill during saving');

  // During a render.
  await reopen();
  await screen(page, 'Session');
  await page.getByRole('button', { name: 'Render', exact: true }).click();
  await page.getByRole('button', { name: 'Render Stems' }).click();
  page = await killed(context, page, url);
  await still('a kill during rendering');

  // The song as it was before a sound was muted comes back from the earlier versions.
  await reopen();
  const muted = (await still('reopening')).sounds.find((s) => s.name === 'Vox').mute;
  await page.getByRole('button', { name: 'Mute Vox' }).click();
  await page.waitForTimeout(600);
  await page.getByRole('button', { name: 'Settings' }).click();
  const settings = page.getByRole('dialog', { name: 'Settings' });
  // The oldest kept is the song as it was first left: nothing muted.
  await settings.getByRole('button', { name: /^Restore the version of/ }).last().click();
  await settings.getByRole('button', { name: 'Restore it' }).click();
  await settings.waitFor({ state: 'detached' });
  await page.waitForTimeout(600);
  const restored = await still('restoring');
  assert.equal(restored.sounds.find((s) => s.name === 'Vox').mute, false, `was ${muted}`);
}

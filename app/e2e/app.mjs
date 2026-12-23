// The steps most tests share.
import { toTravel } from '../src/console/fader.ts';

export const saved = (page) =>
  page.evaluate(async () => {
    // Saving waits a moment after the last change.
    await new Promise((r) => setTimeout(r, 500));
    const root = await (await navigator.storage.getDirectory()).getDirectoryHandle('projects');
    for await (const [, dir] of root.entries()) {
      return JSON.parse(await (await (await dir.getFileHandle('project.json')).getFile()).text());
    }
  });

/** Starts a song from the files, goes through Load stems and on to the stage. */
export async function newSong(page, files) {
  await page.getByTestId('new-song').setInputFiles(files);
  await page.getByRole('button', { name: 'Open session' }).click();
  await page.getByTestId('timeline').waitFor();
  await screen(page, 'Stage');
}

/** Session, Stage, Console, Rack, or Master by way of the console. */
export async function screen(page, name) {
  const nav = page.getByRole('navigation', { name: 'Screens' });
  await nav.getByRole('button', { name: name === 'Master' ? 'Console' : name }).click();
  if (name === 'Master') await page.getByRole('button', { name: /^Master/ }).click();
}

/** Puts a console fader where it reads this level; anything very low is off. */
export const setLevel = (page, name, db) =>
  page.getByLabel(`Level of ${name}`, { exact: true }).fill(String(Math.round(toTravel(db) * 1000)));

export const pick = (page, sound) => page.getByRole('list', { name: 'Objects' }).getByRole('button', { name: sound }).click();

export const transport = (page, name) => page.getByTestId('transport').getAttribute(`data-${name}`);

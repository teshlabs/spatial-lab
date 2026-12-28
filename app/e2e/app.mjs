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
  // The home screen has an "Open session" of its own, so the new song's screen is waited for.
  // The song can be opened before every stem is in; the tests want them all.
  await page.locator('.load button.open:not([disabled])').waitFor();
  await page.locator('.load li.pending:not(.refused)').first().waitFor({ state: 'detached' });
  await page.locator('.load button.open').click();
  await page.getByTestId('timeline').waitFor();
  await screen(page, 'Stage');
}

/** Chooses Songs, Notes, Learn or Settings from the menu behind the mark. */
export async function menu(page, name) {
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await page.getByRole('group', { name: 'Menu' }).getByRole('button', { name }).click();
}

/** Session, Stage, Console, Rack, Notes, or Master by way of the console. */
export async function screen(page, name) {
  if (name === 'Notes') return menu(page, name);
  const nav = page.getByRole('navigation', { name: 'Screens' });
  await nav.getByRole('button', { name: name === 'Master' ? 'Console' : name }).click();
  if (name === 'Master') await page.getByRole('button', { name: /^Master/ }).click();
}

/** Opens the Render window from the rail. */
export async function renderWindow(page) {
  await page.getByRole('button', { name: 'Render', exact: true }).click();
  return page.getByRole('dialog', { name: 'Render' });
}

/** Brings up the controls of the sound in hand, on the Stage. */
export async function details(page) {
  const who = page.locator('.stage .who');
  if ((await who.getAttribute('aria-pressed')) !== 'true') await who.click();
}

/** Brings up the Stage's list of sounds, or puts it away. */
export async function sounds(page, open = true) {
  const button = page.getByRole('button', { name: 'Sounds', exact: true });
  if ((await button.getAttribute('aria-pressed')) !== String(open)) await button.click();
}

/** Puts a console fader where it reads this level; anything very low is off. */
export const setLevel = (page, name, db) =>
  page.getByLabel(`Level of ${name}`, { exact: true }).fill(String(Math.round(toTravel(db) * 1000)));

/** Takes a sound in hand: from the rack's menu, or the list beside the other screens. */
export async function pick(page, sound) {
  const onStage = await page.getByRole('button', { name: 'Sounds', exact: true }).count();
  if (onStage) {
    await sounds(page);
    await page.getByRole('list', { name: 'Objects' }).getByRole('button', { name: sound }).click();
    return sounds(page, false);
  }
  const menu = page.getByRole('combobox', { name: 'Add to' });
  if (!(await menu.count())) return page.getByRole('list', { name: 'Objects' }).getByRole('button', { name: sound }).click();
  const options = await menu.locator('option').evaluateAll((all) => all.map((o) => [o.value, o.textContent]));
  await menu.selectOption(options.find(([, text]) => sound.test(text))[0]);
}

/** Taps a plugin's tile in the rack, which adds it if need be and opens its face. */
export const tile = (page, name) => page.getByRole('button', { name: new RegExp(`^(Add|Open) ${name}$`) }).click();

/** Opens the sheet of the chosen sound's effects from the rack. */
export const chain = (page) => page.getByRole('button', { name: /^Effects on / }).click();

export const done = (page) => page.getByRole('dialog').getByRole('button', { name: 'Done' }).click();

/** Adds one of the older effects, which have no tile, to the chosen sound. */
export async function addOlder(page, ...types) {
  await chain(page);
  for (const type of types) await page.getByLabel('Add effect').selectOption(type);
  await done(page);
}

export const transport = (page, name) => page.getByTestId('transport').getAttribute(`data-${name}`);

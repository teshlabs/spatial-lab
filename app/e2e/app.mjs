// The steps most tests share.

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

export const pick = (page, sound) => page.getByRole('list', { name: 'Objects' }).getByRole('button', { name: sound }).click();

export const transport = (page, name) => page.getByTestId('transport').getAttribute(`data-${name}`);

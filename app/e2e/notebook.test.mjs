// The notebook and the blind test: a move is logged with its reason, its standing is set by hand
// and by ear, and a listener takes a test whose names stay hidden.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { newSong, saved, screen, setLevel } from './app.mjs';
import { file, wav } from './wav.mjs';

const tone = (i) => 0.3 * Math.sin((2 * Math.PI * 330 * i) / 48000) * (i % 24000 < 12000 ? 1 : 0.2);

export default async function ({ page, size, shot }) {
  await newSong(page, [file('keys.wav', wav({ frames: 48000 * 20, sample: tone }))]);
  const press = async (locator) => (size.mouse ? locator.click() : locator.tap());

  // A move, made on the console, with a reason given in the notebook.
  await screen(page, 'Console');
  await setLevel(page, 'Keys', -6);
  await screen(page, 'Notes');
  const changes = page.getByRole('list', { name: 'Logged changes' });
  await changes.getByText('Down 6').waitFor();
  await press(page.getByRole('button', { name: /^Why, Keys/ }));
  const dialog = page.getByRole('dialog', { name: 'Keys: why and standing' });
  await press(dialog.getByRole('button', { name: 'Softer' }));
  await press(dialog.getByRole('button', { name: 'Done' }));
  await page.getByRole('button', { name: 'Why, Keys: Softer' }).waitFor();

  // By ear: four rounds, heard both ways before a pick is allowed.
  await press(changes.getByRole('button', { name: /Keys Down/ }));
  const check = page.getByRole('region', { name: 'Check by ear' });
  await press(check.getByRole('button', { name: 'Check by ear' }));
  const prefer = check.getByRole('button', { name: 'I prefer this one' });
  for (let round = 1; round <= 4; round++) {
    await check.getByText(`Round ${round} of 4`).waitFor({ timeout: 20000 });
    assert.ok(await prefer.isDisabled());
    await press(check.getByRole('button', { name: /^X/ }));
    await press(check.getByRole('button', { name: /^Y/ }));
    if (round === 2) await shot('notebook-check');
    await press(prefer);
  }
  await check.getByText(/You chose your change \d of 4 times/).waitFor();
  let project = await saved(page);
  assert.equal(project.tests.length, 1);
  assert.equal(project.tests[0].answers.length, 4);

  // By hand.
  await press(page.getByRole('button', { name: /^Standing, Keys/ }));
  await press(dialog.getByRole('button', { name: 'Supported' }));
  await press(dialog.getByRole('button', { name: 'Done' }));
  await page.getByRole('button', { name: 'Standing, Keys: supported' }).waitFor();
  assert.ok((await changes.innerText()).includes('by hand'));
  await shot('notebook');

  const download = async (button) => {
    const [got] = await Promise.all([page.waitForEvent('download'), press(button)]);
    return readFile(await got.path(), 'utf8');
  };
  const file_ = JSON.parse(await download(page.getByRole('button', { name: 'Save file' })));
  assert.deepEqual([file_[0].status, file_[0].status_by, file_[0].reason], ['supported', 'hand', ['softer']]);

  // A test for listeners: the first one's turn.
  await press(page.getByRole('button', { name: 'Blind test', exact: true }));
  const tests = page.getByRole('dialog', { name: 'Blind test' });
  await press(tests.getByRole('button', { name: 'Old or new renderer' }));
  await press(tests.getByRole('button', { name: 'Next listener' }));
  await press(tests.getByRole('button', { name: 'Start' }));
  for (let pair = 1; pair <= 2; pair++) {
    await tests.getByText(`Pair ${pair} of 2`).waitFor({ timeout: 20000 });
    const next = tests.getByRole('button', { name: 'Next', exact: true });
    await press(tests.getByRole('button', { name: /^X tap/ }));
    await press(tests.getByRole('button', { name: /^Y tap/ }));
    assert.ok(await next.isDisabled());
    for (const group of await tests.getByRole('group').all()) await press(group.getByRole('button', { name: 'X', exact: true }));
    if (pair === 1) await shot('blind-trial');
    const text = await tests.innerText();
    assert.ok(!/renderer/i.test(text), 'nothing on a listener’s screen says which is which');
    await press(next);
  }
  await press(tests.getByRole('button', { name: 'Done' }));
  await tests.getByText('1 of 12 listeners').waitFor();
  await press(tests.getByRole('button', { name: 'So far' }));
  const report = JSON.parse(await download(tests.getByRole('button', { name: 'Save JSON' })));
  assert.equal(report.complete, false);
  assert.equal(report.answers.length, 2);
  assert.ok(!report.versions && report.answers.every((a) => a.pair === 'hidden' && !('x' in a)), 'hidden until all have answered');
  await shot('blind-so-far');

  project = await saved(page);
  assert.equal(project.tests[1].answers.length, 2);
}

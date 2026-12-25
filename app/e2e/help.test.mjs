// The guide is in the app: from the first screen and from Settings.
import assert from 'node:assert/strict';

export default async function ({ page, shot }) {
  await page.getByRole('button', { name: 'How to use' }).click();
  const help = page.getByRole('dialog', { name: 'How to use' });
  await help.getByText('Speaker names').click();
  assert.ok(await help.getByText('Left and right top front, overhead and ahead.').isVisible());
  await help.getByText('Automate volume').click();
  assert.ok((await help.innerText()).includes('Record moves and volume'));
  await shot('help');
  await help.getByRole('button', { name: 'Done' }).click();
  assert.equal(await help.count(), 0);

  await page.getByRole('button', { name: 'Settings' }).click();
  const settings = page.getByRole('dialog', { name: 'Settings' });
  await settings.getByRole('button', { name: 'How to use' }).click();
  await help.getByRole('button', { name: 'Done' }).click();
  assert.ok(await settings.isVisible(), 'back on Settings');
}

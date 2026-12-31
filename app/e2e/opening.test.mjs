// The opening plays by itself, shows the mark and gives way to the songs; a tap skips it.
export const opening = true;

export default async function ({ page, shot }) {
  await page.getByRole('button', { name: 'Skip the opening' }).waitFor();
  await page.waitForTimeout(1500);
  await shot('opening');
  // It goes by itself, without having been touched.
  await page.getByRole('button', { name: 'Skip the opening' }).waitFor({ state: 'detached', timeout: 8000 });
  await page.getByRole('button', { name: 'Choose stems' }).waitFor();
  // From then on it is short.
  await page.reload();
  await page.getByRole('button', { name: 'Skip the opening' }).waitFor();
  await page.getByRole('button', { name: 'Skip the opening' }).waitFor({ state: 'detached', timeout: 3000 });
  await page.reload();
  await page.getByRole('button', { name: 'Skip the opening' }).click();
  await page.getByRole('button', { name: 'Choose stems' }).waitFor();
}

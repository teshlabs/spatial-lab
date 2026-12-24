export default async function ({ page, shot }) {
  await page.getByRole('heading', { name: 'Tesh Labs' }).waitFor();
  await page.getByText('Import stems').waitFor();
  // The first touch lights the lens and starts the audio.
  await page.getByRole('heading', { name: 'Tesh Labs' }).click();
  await page.waitForTimeout(600);
  await shot('home');
}

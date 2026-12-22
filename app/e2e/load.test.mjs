export default async function ({ page, shot }) {
  await page.getByRole('heading', { name: 'Spatial Lab' }).waitFor();
  await page.getByText('New song').waitFor();
  await shot('home');
}

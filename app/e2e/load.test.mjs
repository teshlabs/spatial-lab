export default async function ({ page, shot }) {
  await page.getByText('Engine ready.').waitFor();
  await shot('load');
}

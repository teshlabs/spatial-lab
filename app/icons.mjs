// Draws the PNG icons from the SVG: node icons.mjs
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';

const svg = await readFile(new URL('public/icons/icon.svg', import.meta.url), 'utf8');
const browser = await chromium.launch();
// A maskable icon may be cut to a circle, so its drawing is kept to the middle.
for (const [name, size, scale] of [['192', 192, 1], ['512', 512, 1], ['maskable', 512, 0.8]]) {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  const image = `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
  await page.setContent(
    `<body style="margin:0;background:#171512"><img src="${image}" style="width:${size}px;height:${size}px;transform:scale(${scale})">`,
  );
  await page.locator('img').evaluate((img) => img.decode());
  await page.screenshot({ path: new URL(`public/icons/${name}.png`, import.meta.url).pathname });
  await page.close();
}
await browser.close();

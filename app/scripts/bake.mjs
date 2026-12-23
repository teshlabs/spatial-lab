// Renders the textures and icons that would be too slow to draw on a phone, once, into files
// the app loads. Run after changing a drawing here: npm run bake
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const out = (path) => fileURLToPath(new URL(`../${path}`, import.meta.url));

const noise = (id, frequency, seed, matrix, octaves = 2) =>
  `<filter id="${id}" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB">
     <feTurbulence type="fractalNoise" baseFrequency="${frequency}" numOctaves="${octaves}" seed="${seed}"/>
     <feColorMatrix values="${matrix}"/>
   </filter>`;

// The strip of wood the navigation sits on.
const wood = `<svg xmlns="http://www.w3.org/2000/svg" width="56" height="412">
  <defs><linearGradient id="w" x1="0" y1="0" x2="1" y2="0">
    <stop offset="0" stop-color="#4a2a17"/><stop offset=".3" stop-color="#6b3f22"/>
    <stop offset=".7" stop-color="#5a331b"/><stop offset="1" stop-color="#331c0e"/></linearGradient>
  ${noise('g', '.16 .006', 8, '0 0 0 0 .1  0 0 0 0 .05  0 0 0 0 .02  1.6 0 0 0 -.55', 4)}</defs>
  <rect width="56" height="412" fill="url(#w)"/><rect width="56" height="412" filter="url(#g)" opacity=".5"/></svg>`;

// The brushed panel of the opening screen.
const brushed = `<svg xmlns="http://www.w3.org/2000/svg" width="915" height="412">
  <defs>${noise('b', '.002 .75', 4, '0 0 0 0 1  0 0 0 0 .96  0 0 0 0 .9  0 0 0 .55 -.24')}</defs>
  <rect width="915" height="412" fill="#1a1816"/><rect width="915" height="412" filter="url(#b)" opacity=".6"/></svg>`;

// A knob cap seen from above, lit from the upper left, with its shadow. The pointer is drawn live.
const knob = `<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120">
  <defs>
    <radialGradient id="s" cx=".5" cy=".5" r=".5"><stop offset=".55" stop-color="#000" stop-opacity=".55"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient>
    <linearGradient id="rim" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#6a635a"/><stop offset=".5" stop-color="#262320"/><stop offset="1" stop-color="#0d0c0b"/></linearGradient>
    <radialGradient id="cap" cx=".38" cy=".32" r=".75"><stop offset="0" stop-color="#57514a"/><stop offset=".55" stop-color="#2b2825"/><stop offset="1" stop-color="#171513"/></radialGradient>
  </defs>
  <circle cx="68" cy="70" r="50" fill="url(#s)"/>
  <circle cx="60" cy="58" r="46" fill="url(#rim)"/>
  <circle cx="60" cy="58" r="45" fill="none" stroke="#000" stroke-opacity=".5" stroke-width="5" stroke-dasharray="2.4 3.5"/>
  <circle cx="60" cy="58" r="36" fill="url(#cap)"/>
  <circle cx="60" cy="58" r="36" fill="none" stroke="#000" stroke-opacity=".6"/>
  <path d="M33 47A29 29 0 0 1 49 31" fill="none" stroke="#fff" stroke-opacity=".22" stroke-width="2.5" stroke-linecap="round"/></svg>`;

// The same knob in cream with a brown grip, for Lagoon.
const cream = knob
  .replaceAll('#6a635a', '#8a7048').replaceAll('#262320', '#4a3a22').replaceAll('#0d0c0b', '#231a0e')
  .replaceAll('#57514a', '#f9efd6').replaceAll('#2b2825', '#dfcba0').replaceAll('#171513', '#b79c6c')
  // The grip's teeth are deeper, and stay inside the rim.
  .replace('r="45" fill="none"', 'r="41" fill="none"')
  .replace('stroke-width="5" stroke-dasharray', 'stroke-width="9" stroke-dasharray');

// Hammered green paint, lit from the upper left.
const lagoon = `<svg xmlns="http://www.w3.org/2000/svg" width="915" height="412">
  <defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#4f7d69"/><stop offset=".5" stop-color="#44705e"/><stop offset="1" stop-color="#33584a"/></linearGradient>
  <filter id="h" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB">
    <feTurbulence type="fractalNoise" baseFrequency=".045" numOctaves="2" seed="4"/>
    <feDiffuseLighting surfaceScale="3.2" lighting-color="#ffffff"><feDistantLight azimuth="235" elevation="52"/></feDiffuseLighting>
  </filter></defs>
  <rect width="915" height="412" fill="url(#g)"/>
  <rect width="915" height="412" filter="url(#h)" opacity=".55" style="mix-blend-mode: soft-light"/></svg>`;

// The yellow of the bus, weathered: streaks of rust and the grain of old paint.
const danfo = `<svg xmlns="http://www.w3.org/2000/svg" width="915" height="412">
  <defs><linearGradient id="y" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#ffcf2e"/><stop offset=".5" stop-color="#f4b50c"/><stop offset="1" stop-color="#d8930a"/></linearGradient>
  ${noise('r', '.012 .4', 11, '0 0 0 0 .3  0 0 0 0 .14  0 0 0 0 .03  0 0 0 5 -3.1', 4)}
  ${noise('s', '.9', 2, '0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 .5 -.18', 3)}</defs>
  <rect width="915" height="412" fill="url(#y)"/><rect width="915" height="412" filter="url(#r)" opacity=".3"/>
  <rect width="915" height="412" filter="url(#s)" opacity=".5"/></svg>`;

// The mark on its ground, `share` of the icon's width across.
const icon = (size, share, round) => {
  const scale = (size * share) / 98; // the rings span 98 units of the mark's 120
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}">
    <rect width="${size}" height="${size}" rx="${round * size}" fill="#0e0e0c"/>
    <g transform="translate(${size / 2} ${size / 2}) scale(${scale}) translate(-60 -60)">
      <g fill="none" stroke="#e8e6e1" stroke-width="10"><circle cx="46" cy="60" r="30"/><circle cx="74" cy="60" r="30"/></g>
      <path d="M60 33.5A30 30 0 0 1 60 86.5A30 30 0 0 1 60 33.5Z" fill="#ffb000"/></g></svg>`;
};

// Dark brown bakelite with a toothed grip, for Harmattan.
const brown = knob
  .replaceAll('#6a635a', '#6b4320').replaceAll('#262320', '#3a220e').replaceAll('#0d0c0b', '#1a0f06')
  .replaceAll('#57514a', '#8a5a30').replaceAll('#2b2825', '#5c3718').replaceAll('#171513', '#3a220e')
  .replace('r="45" fill="none"', 'r="41" fill="none"')
  .replace('stroke-width="5" stroke-dasharray', 'stroke-width="9" stroke-dasharray');

// Dust in the air with a low sun through it.
const harmattan = `<svg xmlns="http://www.w3.org/2000/svg" width="915" height="412">
  <defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#e3bd82"/><stop offset=".55" stop-color="#cfa468"/><stop offset="1" stop-color="#b08550"/></linearGradient>
  <radialGradient id="sun" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#fff0c8" stop-opacity=".9"/><stop offset="1" stop-color="#fff0c8" stop-opacity="0"/></radialGradient>
  ${noise('c', '.006 .022', 5, '0 0 0 0 1  0 0 0 0 .93  0 0 0 0 .78  0 0 0 2.2 -1', 5)}
  ${noise('s', '.85', 7, '0 0 0 0 .35  0 0 0 0 .22  0 0 0 0 .08  0 0 0 .7 -.28', 2)}</defs>
  <rect width="915" height="412" fill="url(#g)"/><rect width="915" height="412" filter="url(#c)" opacity=".55"/>
  <circle cx="770" cy="52" r="180" fill="url(#sun)"/><rect width="915" height="412" filter="url(#s)" opacity=".45"/></svg>`;

const jobs = [
  { file: 'src/assets/baked/wood.webp', svg: wood, scale: 2 },
  { file: 'src/assets/baked/brushed.webp', svg: brushed, scale: 2 },
  { file: 'src/assets/baked/knob.webp', svg: knob, scale: 2 },
  { file: 'src/assets/baked/danfo.webp', svg: danfo, scale: 1 },
  { file: 'src/assets/baked/knob-cream.webp', svg: cream, scale: 2 },
  { file: 'src/assets/baked/lagoon.webp', svg: lagoon, scale: 1 },
  { file: 'src/assets/baked/knob-brown.webp', svg: brown, scale: 2 },
  { file: 'src/assets/baked/harmattan.webp', svg: harmattan, scale: 1 },
  { file: 'public/icons/192.png', svg: icon(192, 0.72, 0.18), scale: 1 },
  { file: 'public/icons/512.png', svg: icon(512, 0.72, 0.18), scale: 1 },
  { file: 'public/icons/maskable.png', svg: icon(512, 0.58, 0), scale: 1 },
];

const browser = await chromium.launch();
for (const { file, svg, scale } of jobs) {
  const size = /width="(\d+)" height="(\d+)"/.exec(svg);
  const page = await browser.newPage({ viewport: { width: Number(size[1]), height: Number(size[2]) }, deviceScaleFactor: scale });
  await page.setContent(`<body style="margin:0;background:transparent">${svg}`);
  const png = await page.screenshot({ omitBackground: true });
  let bytes = png;
  if (file.endsWith('.webp')) {
    const url = await page.evaluate(async (data) => {
      const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob());
      const canvas = new OffscreenCanvas(image.width, image.height);
      canvas.getContext('2d').drawImage(image, 0, 0);
      const blob = await canvas.convertToBlob({ type: 'image/webp', quality: 0.82 });
      return new Uint8Array(await blob.arrayBuffer()).toBase64?.() ?? btoa(String.fromCharCode(...new Uint8Array(await blob.arrayBuffer())));
    }, png.toString('base64'));
    bytes = Buffer.from(url, 'base64');
  }
  await writeFile(out(file), bytes);
  console.log(`${file}  ${bytes.length} bytes`);
  await page.close();
}
await writeFile(out('public/icons/icon.svg'), icon(512, 0.72, 0.18).replace(/\n\s*/g, ''));
await browser.close();

// Pre-renders the wood textures once (run: npm run textures). The game view then only paints a
// static image: no SVG filters or turbulence at runtime (ADR-005).
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
const require = createRequire(import.meta.url);
let pw;
try { pw = require('playwright'); } catch { pw = require('/opt/node-tools/node_modules/playwright'); }
const { chromium } = pw;

const out = new URL('../public/tex/', import.meta.url).pathname;
mkdirSync(out, { recursive: true });

// tileable grain: stitched noise stretched along the board; dark and light streaks are cut out of
// the noise via the alpha channel, laid over a warm base colour
const layer = (id, type, freq, seed, rgb, gain, cut, octaves = 4) => `
  <filter id="${id}" x="0" y="0" width="100%" height="100%">
    <feTurbulence type="${type}" baseFrequency="${freq}" numOctaves="${octaves}" seed="${seed}" stitchTiles="stitch"/>
    <feColorMatrix values="0 0 0 0 ${rgb[0]}  0 0 0 0 ${rgb[1]}  0 0 0 0 ${rgb[2]}  ${gain} 0 0 0 ${cut}"/>
  </filter>
  <rect width="100%" height="100%" filter="url(#${id})"/>`;
// growth rings: the noise value runs through a triangle wave, so its contour lines become the
// typical figure of sawn wood (bands that curve and close around knots)
const rings = (id, freq, seed, rgb, alpha) => `
  <filter id="${id}" x="0" y="0" width="100%" height="100%">
    <feTurbulence type="fractalNoise" baseFrequency="${freq}" numOctaves="3" seed="${seed}" stitchTiles="stitch"/>
    <feComponentTransfer><feFuncR type="table" tableValues="${Array.from({ length: 15 }, (_, i) => (i % 2 ? 1 : 0)).join(' ')}"/></feComponentTransfer>
    <feColorMatrix values="0 0 0 0 ${rgb[0]}  0 0 0 0 ${rgb[1]}  0 0 0 0 ${rgb[2]}  ${alpha} 0 0 0 0"/>
  </filter>
  <rect width="100%" height="100%" filter="url(#${id})"/>`;
// broad, soft colour variation + ring figure + fine dark pores
const wood = (w, h, base, dark, light, seed) => `
<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">
  <rect width="100%" height="100%" fill="${base}"/>
  ${layer('a', 'fractalNoise', '0.002 0.03', seed, light, 1.2, -0.45, 3)}
  ${rings('r', '0.0016 0.016', seed + 7, dark, 0.38)}
  ${layer('b', 'fractalNoise', '0.012 0.5', seed + 3, dark, 2.6, -1.3, 2)}
</svg>`;

const jobs = [
  // table: warm medium oak
  ['wood.webp', wood(512, 512, '#9a5f30', [0.36, 0.19, 0.08], [0.85, 0.6, 0.38], 11)],
  // rack: darker walnut
  ['walnut.webp', wood(512, 256, '#5e3219', [0.2, 0.09, 0.035], [0.62, 0.38, 0.22], 5)],
];

const browser = await chromium.launch();
const page = await browser.newPage({ deviceScaleFactor: 1 });
for (const [file, svg] of jobs) {
  const data = await page.evaluate(async (src) => {
    const img = new Image();
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(src)}`;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.width;
    c.height = img.height;
    c.getContext('2d').drawImage(img, 0, 0);
    return c.toDataURL('image/webp', 0.82);
  }, svg);
  writeFileSync(out + file, Buffer.from(data.split(',')[1], 'base64'));
}
await browser.close();
console.log('textures written');

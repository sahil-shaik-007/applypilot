#!/usr/bin/env node
// Builds every raster brand asset from the SVG sources in assets/brand/.
//   node assets/brand/build-icons.js                 (from the repo root)
//   node assets/brand/build-icons.js --no-platforms  (skip the PWA / Android / iOS step)
// Outputs:
//   assets/brand/png/*.png          — icon/mark/foreground/background at all sizes
//   build/icon.png, build/icon.ico   — desktop app, installer, tray (multi-size ICO, 16–256 px)
//   src/assets/mark.svg             — desktop UI mark
//   extension/icons/*               — browser extension toolbar icons + popup/options mark
//   web/client/public/brand/*       — PWA / mobile UI brand files
//   assets/brand/wordmark.png       — README / store header (dark), wordmark-light.png (light)
//   assets/brand/brand-sheet.png    — one-page overview embedded in docs/BRAND.md
// Then it re-runs the platform generators that derive from these files:
//   web/client/scripts/gen-icons.mjs   — PWA icons (web/client/public/icons)
//   web/client/android/scripts/icons.mjs, web/client/ios/scripts/icons.mjs — launcher icons + splash
//   (these two need web/client/node_modules; they are skipped with a note when it isn't installed).
// Rendering uses Playwright with Microsoft Edge, else Google Chrome, else Playwright's own Chromium.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');
const { execFileSync } = require('child_process');
const { chromium } = require('playwright-core');

const ROOT = path.join(__dirname, '..', '..');
const B = __dirname;
const OUT = path.join(B, 'png');
fs.mkdirSync(OUT, { recursive: true });
const url = (f) => pathToFileURL(f).href;

async function launch() {
  for (const opts of [{ channel: 'msedge' }, { channel: 'chrome' }, {}]) {
    try {
      const browser = await chromium.launch({ ...opts, headless: true });
      console.log(`rendering with ${opts.channel || 'Playwright Chromium'}`);
      return browser;
    } catch { /* try the next browser */ }
  }
  throw new Error('No browser found: install Microsoft Edge or Google Chrome, or run `npx playwright install chromium`.');
}

async function shoot(page, html, out, clip) {
  const tmp = path.join(os.tmpdir(), `og-render-${process.pid}-${Math.random().toString(36).slice(2)}.html`);
  fs.writeFileSync(tmp, html);
  await page.goto(url(tmp), { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.evaluate(() => Promise.all([document.fonts.ready, ...[...document.images].map((img) => (img.complete ? null : new Promise((r) => { img.onload = r; img.onerror = r; })))]));
  await page.waitForTimeout(80);
  const box = typeof clip === 'string' ? await page.locator(clip).boundingBox() : clip;
  await page.screenshot({ path: out, omitBackground: true, clip: box });
  fs.unlinkSync(tmp);
}

async function render(page, svgFile, size, out) {
  await page.setViewportSize({ width: size, height: size });
  const html = `<!doctype html><html><body style="margin:0;background:transparent"><img src="${url(path.join(B, svgFile))}" style="width:${size}px;height:${size}px;display:block"></body></html>`;
  await shoot(page, html, out, { x: 0, y: 0, width: size, height: size });
}

// Windows ICO with one PNG-compressed entry per size (supported since Windows Vista).
function writeIco(pngFiles, out) {
  const imgs = pngFiles.map((f) => fs.readFileSync(f));
  const header = Buffer.alloc(6);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(imgs.length, 4);
  const dir = Buffer.alloc(16 * imgs.length);
  let offset = header.length + dir.length;
  imgs.forEach((png, i) => {
    const w = png.readUInt32BE(16); const h = png.readUInt32BE(20); const o = i * 16;
    dir[o] = w >= 256 ? 0 : w; dir[o + 1] = h >= 256 ? 0 : h;
    dir.writeUInt16LE(1, o + 4); dir.writeUInt16LE(32, o + 6);
    dir.writeUInt32LE(png.length, o + 8); dir.writeUInt32LE(offset, o + 12);
    offset += png.length;
  });
  fs.writeFileSync(out, Buffer.concat([header, dir, ...imgs]));
}

(async () => {
  const browser = await launch();
  const page = await browser.newPage({ deviceScaleFactor: 1 });
  const sizes = [16, 20, 24, 32, 40, 48, 64, 96, 128, 180, 192, 256, 512, 1024];
  for (const s of sizes) await render(page, 'offerglide-icon.svg', s, path.join(OUT, `icon-${s}.png`));
  for (const s of [64, 128, 256, 512]) await render(page, 'offerglide-mark.svg', s, path.join(OUT, `mark-${s}.png`));
  await render(page, 'offerglide-foreground.svg', 1024, path.join(OUT, 'foreground-1024.png'));
  await render(page, 'offerglide-background.svg', 1024, path.join(OUT, 'background-1024.png'));

  // Wordmark (tile icon + name) in the bundled Inconsolata; "glide" carries the accent.
  const font = url(path.join(ROOT, 'node_modules/@fontsource/inconsolata/files/inconsolata-latin-700-normal.woff2'));
  const icon = url(path.join(B, 'offerglide-icon.svg'));
  const mark = url(path.join(B, 'offerglide-mark.svg'));
  const wordmark = (color, accent) => `<!doctype html><html><head><style>@font-face{font-family:I;src:url(${font})}body{margin:0;background:transparent}
    .w{display:flex;align-items:center;gap:28px;padding:20px 36px 20px 20px;font:700 112px/1 I,monospace;color:${color};letter-spacing:-2px}
    .w span b{color:${accent};font-weight:700}</style></head><body><div class="w" id="w"><img src="${icon}" width="150" height="150"><span>Offer<b>glide</b></span></div></body></html>`;
  await page.setViewportSize({ width: 900, height: 200 });
  await shoot(page, wordmark('#fafafa', '#8b9cff'), path.join(B, 'wordmark.png'), '#w');
  // Light-background variant (dark text) for GitHub light theme, documents, stores.
  await shoot(page, wordmark('#0a0a0a', '#4f46e5'), path.join(B, 'wordmark-light.png'), '#w');

  // Brand sheet: the mark and the tile at 256/64/32/16 px on dark and light, both wordmarks, colours.
  const sz = (src, list) => list.map((s) => `<img src="${src}" width="${s}" height="${s}">`).join('');
  const swatch = (hex, name) => `<div class="sw"><i style="background:${hex}"></i><b>${name}</b><span>${hex}</span></div>`;
  const sheet = `<!doctype html><html><head><style>@font-face{font-family:I;src:url(${font})}
    body{margin:0;background:#18181b;font:700 15px/1.4 I,monospace;color:#a1a1aa}
    #s{width:1520px;padding:40px;display:grid;grid-template-columns:1fr 1fr;gap:20px}
    .p{border-radius:20px;padding:28px;display:flex;align-items:flex-end;gap:22px;position:relative;padding-top:52px}
    .p>span{position:absolute;top:20px;left:28px;font-size:14px;letter-spacing:.04em;text-transform:uppercase;color:#71717a}
    .d{background:#0a0a0a}.l{background:#f4f4f5}
    .wm{justify-content:center;align-items:center;padding:40px 20px 30px}.wm img{width:600px}
    h1{grid-column:1/-1;margin:0;color:#fafafa;font-size:34px}h1 b{color:#8b9cff}h1 small{font-size:18px;color:#71717a;margin-left:16px}
    .pal{grid-column:1/-1;display:flex;gap:14px;background:#0a0a0a;border-radius:20px;padding:22px 28px}
    .sw{display:flex;flex-direction:column;gap:4px;width:170px;color:#d4d4d8;font-size:13px}.sw span{color:#71717a}
    .sw i{display:block;height:44px;border-radius:10px;border:1px solid #27272a}</style></head><body><div id="s">
    <h1>Offer<b>glide</b><small>Glide to your next offer.</small></h1>
    <div class="p d"><span>Mark · dark UI</span>${sz(mark, [256, 64, 32, 16])}</div>
    <div class="p l"><span>App icon · light</span>${sz(icon, [256, 64, 32, 16])}</div>
    <div class="p d"><span>App icon · dark</span>${sz(icon, [256, 64, 32, 16])}</div>
    <div class="p l"><span>Mark on light: use the app icon instead</span>${sz(mark, [256, 64, 32, 16])}</div>
    <div class="p d wm"><span>wordmark.png</span><img src="${url(path.join(B, 'wordmark.png'))}"></div>
    <div class="p l wm"><span>wordmark-light.png</span><img src="${url(path.join(B, 'wordmark-light.png'))}"></div>
    <div class="pal">${swatch('#0a0a0a', 'Ink')}${swatch('#6366f1', 'Indigo 500')}${swatch('#8b9cff', 'Indigo 400')}${swatch('#7ce8ff', 'Cyan glow')}${swatch('#3730a3', 'Indigo 800')}${swatch('#1e1b4b', 'Indigo 950')}${swatch('#e0e7ff', 'Mist')}</div>
    </div></body></html>`;
  await page.setViewportSize({ width: 1600, height: 1200 });
  await shoot(page, sheet, path.join(B, 'brand-sheet.png'), '#s');
  await browser.close();

  // Desktop app: build/icon.png (512) and a multi-size ICO.
  fs.copyFileSync(path.join(OUT, 'icon-512.png'), path.join(ROOT, 'build', 'icon.png'));
  writeIco([16, 20, 24, 32, 40, 48, 64, 96, 128, 256].map((s) => path.join(OUT, `icon-${s}.png`)), path.join(ROOT, 'build', 'icon.ico'));

  // UI copies.
  fs.mkdirSync(path.join(ROOT, 'src', 'assets'), { recursive: true });
  fs.copyFileSync(path.join(B, 'offerglide-mark.svg'), path.join(ROOT, 'src', 'assets', 'mark.svg'));
  const ext = path.join(ROOT, 'extension', 'icons');
  fs.copyFileSync(path.join(B, 'offerglide-mark.svg'), path.join(ext, 'mark.svg'));
  for (const s of [16, 32, 48, 128]) fs.copyFileSync(path.join(OUT, `icon-${s}.png`), path.join(ext, `icon-${s}.png`));
  const pub = path.join(ROOT, 'web', 'client', 'public', 'brand');
  fs.mkdirSync(pub, { recursive: true });
  for (const f of ['offerglide-mark.svg', 'offerglide-icon.svg']) fs.copyFileSync(path.join(B, f), path.join(pub, f));
  console.log('brand assets built');

  // Platform icons derived from the files above.
  if (process.argv.includes('--no-platforms')) return;
  const client = path.join(ROOT, 'web', 'client');
  const run = (script) => { console.log(`> web/client: node ${script}`); execFileSync(process.execPath, [script], { cwd: client, stdio: 'inherit' }); };
  run('scripts/gen-icons.mjs');
  if (fs.existsSync(path.join(client, 'node_modules', 'sharp'))) {
    run('android/scripts/icons.mjs');
    run('ios/scripts/icons.mjs');
  } else console.log('web/client/node_modules is not installed: skipped the Android and iOS icons (npm install in web/client, then re-run).');
})().catch((e) => { console.error(e); process.exit(1); });

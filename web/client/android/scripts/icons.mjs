// Regenerates the Android launcher icons (legacy + round + adaptive) and splash screens from the
// Offerglide brand renders in assets/brand/png (made by `node assets/brand/build-icons.js`).
//
//   cd web/client && npm run icons:android        (or: node android/scripts/icons.mjs)
//
//   icon-1024.png        tile icon                          -> mipmap-*/ic_launcher.png (legacy square)
//   foreground-1024.png  mark in the 66% safe zone, clear   -> mipmap-*/ic_launcher_foreground.png (108dp)
//   background-1024.png  full-bleed indigo                  -> mipmap-*/ic_launcher_background.png (108dp)
//   foreground over background, visible 72dp, circle mask  -> mipmap-*/ic_launcher_round.png
//   tile icon centred on #0a0a0a at 30% of the width       -> drawable*/splash.png (same sizes as today)
// The adaptive icon XML uses the 108dp layers as they are (no inset), so the mark keeps its safe zone
// in every launcher mask and the Android 12+ splash (windowSplashScreenAnimatedIcon) shows it whole.
// Uses sharp (ships with @capacitor/assets). Env: ICON_BG (splash background), SPLASH_SCALE (default 0.3).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const here = path.dirname(fileURLToPath(import.meta.url));
const clientDir = path.resolve(here, '../..');                    // web/client
const brand = (f) => path.resolve(clientDir, '../../assets/brand/png', f);
const res = path.join(clientDir, 'android/app/src/main/res');
const sharp = createRequire(path.join(clientDir, 'package.json'))('sharp');
const BG = process.env.ICON_BG || '#0a0a0a';
const SPLASH_SCALE = Number(process.env.SPLASH_SCALE || 0.3);

for (const f of ['icon-1024.png', 'foreground-1024.png', 'background-1024.png']) {
  if (!fs.existsSync(brand(f))) { console.error(`[icons:android] missing ${brand(f)}: run node assets/brand/build-icons.js first`); process.exit(1); }
}
const density = { ldpi: 0.75, mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
const png = (img) => img.png({ compressionLevel: 9 });

// Foreground over background, cropped to the visible 72dp of the 108dp canvas (for the round icon).
const full = await sharp(brand('background-1024.png')).composite([{ input: brand('foreground-1024.png') }]).png().toBuffer();
const view = Math.round(1024 * 72 / 108);
const visible = await sharp(full).extract({ left: (1024 - view) >> 1, top: (1024 - view) >> 1, width: view, height: view }).png().toBuffer();

for (const [d, k] of Object.entries(density)) {
  const dir = path.join(res, `mipmap-${d}`);
  fs.mkdirSync(dir, { recursive: true });
  const legacy = Math.round(48 * k); const layer = Math.round(108 * k);
  await png(sharp(brand('icon-1024.png')).resize(legacy, legacy)).toFile(path.join(dir, 'ic_launcher.png'));
  const circle = Buffer.from(`<svg width="${legacy}" height="${legacy}"><circle cx="${legacy / 2}" cy="${legacy / 2}" r="${legacy / 2}" fill="#fff"/></svg>`);
  const round = await sharp(visible).resize(legacy, legacy).toBuffer();
  await png(sharp(round).composite([{ input: circle, blend: 'dest-in' }])).toFile(path.join(dir, 'ic_launcher_round.png'));
  await png(sharp(brand('foreground-1024.png')).resize(layer, layer)).toFile(path.join(dir, 'ic_launcher_foreground.png'));
  await png(sharp(brand('background-1024.png')).resize(layer, layer)).toFile(path.join(dir, 'ic_launcher_background.png'));
}

const adaptive = `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@mipmap/ic_launcher_background" />
    <foreground android:drawable="@mipmap/ic_launcher_foreground" />
</adaptive-icon>
`;
fs.mkdirSync(path.join(res, 'mipmap-anydpi-v26'), { recursive: true });
for (const f of ['ic_launcher.xml', 'ic_launcher_round.xml']) fs.writeFileSync(path.join(res, 'mipmap-anydpi-v26', f), adaptive);

// Splash screens: regenerate every existing drawable*/splash.png at its current size.
let splashes = 0;
for (const d of fs.readdirSync(res).filter((n) => n.startsWith('drawable'))) {
  const file = path.join(res, d, 'splash.png');
  if (!fs.existsSync(file)) continue;
  const { width, height } = await sharp(file).metadata();
  let logo = Math.floor(width * SPLASH_SCALE);
  if (logo > height) logo = Math.floor(Math.min(width, height) * SPLASH_SCALE);
  const icon = await sharp(brand('icon-1024.png')).resize(logo, logo).png().toBuffer();
  await png(sharp({ create: { width, height, channels: 4, background: BG } }).composite([{ input: icon, gravity: 'center' }])).toFile(file);
  splashes++;
}
console.log(`[icons:android] launcher icons (6 densities), adaptive XML and ${splashes} splash screens written (splash bg ${BG})`);

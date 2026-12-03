# Offerglide brand

<p><img src="../assets/brand/brand-sheet.png" alt="Offerglide brand sheet: the mark and the app icon at 256, 64, 32 and 16 px on dark and light, both wordmarks and the colours"></p>

## The mark: "glide O"

The logo is a **bold O arriving on a glide trail**: one tapered stroke sweeps in from the left and flows into the base of the ring.

- **The O:** the offer, and the first letter of Offerglide.
- **The trail:** the glide. Searching, applying and following up stay smooth, and they end at the offer: "Glide to your next offer."
- **The forward counter:** the hole sits slightly up and to the right, so the ring leans into the motion.

It's built from two flat shapes, a ring and a trail, with no arrowhead. That keeps it crisp at 16 px, where it reads as a clean "o", and the trail shows from 32 px up. A soft gradient and glow make it feel rich rather than flat.

The exploration is in `assets/brand/concepts.html`: a paper plane breaking out of an O, a paper dart with an O window, a flying ring, and this mark. A ring with an arrow leaving its upper right reads as the male symbol (♂) at small sizes, so the motion lives in the trail instead.

## Files (`assets/brand/`)

| File | Use |
|---|---|
| `offerglide-icon.svg` | **App icon**: indigo tile with a light mark. Windows (taskbar, Start, installer), macOS, extension, favicon, app stores |
| `offerglide-mark.svg` | **Mark only**, transparent, indigo→cyan with a glow. Inside the dark UI (desktop sidebar and onboarding, extension popup, phone app header) |
| `offerglide-foreground.svg` + `offerglide-background.svg` | Android adaptive icon, PWA maskable icon and iOS app icon (mark inside the 66% safe zone over a full-bleed gradient) |
| `wordmark.png` / `wordmark-light.png` | Mark + name for dark / light backgrounds (README, store headers, website) |
| `brand-sheet.png` | The mark, icon, wordmarks and colours on one page (above) |
| `concepts.html` | The logo exploration: four concepts at 256, 64, 32 and 16 px on dark and light |
| `png/` | Rendered sizes 16–1024 |

Regenerate everything with `node assets/brand/build-icons.js` from the repo root. It renders the SVGs with Playwright (Edge, else Chrome, else Playwright's own Chromium) and writes `assets/brand/png/*`, the wordmarks, the brand sheet, `build/icon.png`, `build/icon.ico` (16–256 px), `src/assets/mark.svg`, `extension/icons/*` and `web/client/public/brand/*`. Then it runs the platform generators that build on those files: `web/client/scripts/gen-icons.mjs` (PWA icons), `web/client/android/scripts/icons.mjs` (launcher icons, adaptive layers, splash screens) and `web/client/ios/scripts/icons.mjs` (app icon, launch image). The Android and iOS steps need `npm install` in `web/client`; `--no-platforms` skips this step.

## Colours

| Token | Hex | Use |
|---|---|---|
| Ink | `#0a0a0a` | App background, splash screens |
| Indigo 500 | `#6366f1` | Primary accent, the trail and base of the mark |
| Indigo 400 | `#818cf8` / `#8b9cff` | Highlights, the "glide" in the wordmark |
| Cyan glow | `#7ce8ff` | Leading edge of the ring |
| Indigo 800–950 | `#3730a3` → `#1e1b4b` | Icon tile gradient |
| Mist | `#e0e7ff` | Light mark on the tile |

On light backgrounds the "glide" in the wordmark is Indigo 600 `#4f46e5`.

Type: **Inconsolata** (bundled; UI and wordmark) and **Geist Pixel** (accent headlines).

## Usage

- Keep clear space of at least a quarter of the icon's width around it.
- Keep the trail coming in from the left. Don't flip or rotate the mark, recolour the ring, add an arrowhead, or add outlines.
- On light backgrounds use the tile icon or `wordmark-light.png`. Never put the glowing mark on white.
- Write the name as one word with only the O capitalised: Offerglide.

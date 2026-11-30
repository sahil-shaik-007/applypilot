# Working on ApplyPilot

## Setup

```bash
npm install
```

```bash
npm run dev
```

`npm run dev` starts Vite (hot reload) and Electron together. If Electron's binary didn't download (npm 11 blocks install scripts by default): `node node_modules/electron/install.js`.

Requirements: Node 24+, Windows 10/11 or macOS, and Microsoft Edge or Google Chrome installed. The Windows installer (`npm run dist`) must be built on Windows; everything else, including the E2E suite, also runs on macOS.

## Conventions

- **Main process = CommonJS**, no new dependencies unless unavoidable. **Renderer = ESM/React**.
- All renderer ↔ main communication goes through `window.api.call(channel, …)` (promise, throws readable errors) and `window.api.on(fn)` (live events). Add handlers with `handle('area:action', fn)` in `electron/main.js`.
- Keep the UI consistent with the design tokens in `src/styles.css`; reuse primitives from `src/components/ui.jsx`.
- Safety rules in [ARCHITECTURE.md](docs/ARCHITECTURE.md#safety-guarantees-by-design) are non-negotiable: do not add auto-submit for sites outside the allow-list, CAPTCHA solving, or automated logins.

## Common tasks

| Task | How |
|---|---|
| Add a job source | New file in `electron/connectors/` (see contract in ARCHITECTURE.md), then `node scripts/test-connectors.js --only <id>` |
| Add company boards | Edit `scripts/company-candidates.js`, run `node scripts/verify-companies.js` |
| Add a job platform to the directory | Edit `electron/data/platforms.json` (and `docs/JOB_PLATFORMS.md`) |
| Add a profile field | Edit `electron/data/profile-schema.json` — the form renders from it; teach `electron/apply/answers.js` how to use it |
| Support a new ATS | New adapter in `electron/apply/adapters/` + register in `engine.js`; test with `scripts/apply-dryrun.js --url=…` |
| Change plan limits or prices | `PLANS` in `electron/license.js`, `PRICING` and checkout links in `src/config.js` |

## Testing against real sites — be a good citizen

- Use `scripts/apply-dryrun.js` (never submits). Do not submit test applications to real employers.
- Respect job-source rate limits; connectors already cache and throttle.
- Use an isolated profile so you never touch real user data: `APPLYPILOT_USER_DATA=C:\tmp\ap-test` on Windows, `APPLYPILOT_USER_DATA=/tmp/ap-test` on macOS.

## Release checklist (every change)

1. `node scripts/e2e.js` — all checks green. Add checks for anything new: every add must have a matching remove/edit on every screen where it appears, including onboarding.
2. `npm run dist`, then `node scripts/e2e.js --exe release/win-unpacked/ApplyPilot.exe --screenshots`.
3. Update the installed app by running the new installer **over** the existing install: `release\ApplyPilot-Setup-<ver>.exe /S`. Don't run the uninstaller first: a full uninstall unpins ApplyPilot from the taskbar, while an in-place update keeps pins, shortcuts and user data.
4. Update `CHANGELOG.md`, docs and screenshots; commit and push.

## Building and releasing

```bash
npm run dist
```

See [docs/SELLING.md](docs/SELLING.md) for signing, auto-update, Microsoft Store and licensing. **Never commit `keys/`** (the license signing key) — it is git-ignored.

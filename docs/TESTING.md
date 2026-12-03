# Testing Offerglide

Offerglide ships with several layers of automated tests, listed below. Run them before every release. The release workflow is: test → fix → rebuild → reinstall → commit/push with docs and screenshots.

All suites need Node.js 24 or newer. They run on Windows and on macOS (from source); the browser-driven suites use Microsoft Edge or Google Chrome, whichever is installed. Branded Chrome can no longer load unpacked extensions, so without Edge the extension suites use Playwright's Chromium: run `npx playwright-core install chromium` once (override with `OFFERGLIDE_BROWSER`, or `AP_E2E_CHANNEL` for the `web/client/e2e` suites).

| Layer | Command | What it covers | Network |
|---|---|---|---|
| **End-to-end UI** | `node scripts/e2e.js` | 76 checks through the real Electron UI (includes Career pages, the "Graduate Engineer Trainee in India" search with no failing source, the 800+ platform directory, and nothing under the macOS or Windows window controls on any page). See the list below. | Live job sources |
| E2E on the installer build | `node scripts/e2e.js --exe release/win-unpacked/Offerglide.exe` | The same checks against the packaged Windows app (asar, unpacked modules, bundled icon) | Live |
| **Phone ↔ desktop sync** | `node scripts/cloud-sync.e2e.js [--exe …]` | Starts the real cloud server, plays the phone with the shared crypto, drives the desktop app: link, encrypted push/pull, outbox → Review queue, phone edits flowing back, tamper rejection, device revocation, and **"server DB contains no readable personal data"** (13 checks) | Local server |
| **Cloud server** | `cd web && npm test` | 112 tests (1 live test skipped without `LIVE=1`): auth (Google ID token, dev-login gating), sessions, CSRF/Origin, vault, items/versions/tombstones, blobs/quotas, device link/revoke, export, delete account, rate limits, headers, and an E2E crypto test proving only ciphertext is stored | None (`LIVE=1` adds a live search) |
| Mobile PWA | `node web/client/e2e/mobile.e2e.mjs` | Phone-sized (390×844) walkthrough: sign-in, vault create/lock/unlock, profile, resume upload, search, swipe triage, quick-fill, send to laptop, devices, delete account; no horizontal overflow at 360 px | Local server |
| Browser helper (PWA ↔ extension) | `node web/client/e2e/browser-helper.e2e.mjs` | The web app driving the extension: pairing, apply-in-browser runs, results flowing back | Local server |
| **Extension** | `node scripts/test-extension.js` · `node scripts/test-extension-web.js` | The unpacked extension in a real browser: popup autofill on local ATS fixtures, desktop bridge, and web-app apply runs | None |
| **Feature units** | `node scripts/features.test.js` | 36 checks (including the one-time ApplyPilot → Offerglide data-folder move): country, date/month/time windows (hours, custom periods), current-employer rule, plain-English company and role matching, local AI model calls (mock server), and ATS detection by hostname (spoofed URLs, non-web links) | None |
| **Core safety units** | `node scripts/core.test.js` | 12 checks: per-run company cap and same-title dedupe, double-send guard, cap and daily-limit re-check on approve, interrupted-application recovery, campaign resume over the plan limit, AI allowance persistence, safe external URLs and file paths | None |
| Phone/in-page autofill | `node web/mobile-autofill/test.mjs --no-live` | 22 checks of the bundled form filler on local ATS fixtures, including auto-submit refused on spoofed hosts and shared-hosting sites | None |
| Apply engine self-test | `node scripts/apply-selftest.js` | 9 checks against a **local** page: submit path, a spoofed ATS host is never auto-submitted, dry-run guard, review hand-off, abort, missing-answer safety, cancel-window Hold, cancel window elapsing, and the watchdog (a slow fill is never submitted) | None |
| Apply dry-run on real postings | `node scripts/apply-dryrun.js [greenhouse\|lever\|ashby] [--url=…]` | Fills real application forms and **never submits** | Live |
| Connectors | `node scripts/test-connectors.js` · `node scripts/test-ats.js` | Every job source returns well-formed jobs | Live |

Useful flags for `e2e.js`:
- `--screenshots` refreshes `docs/screenshots/*.png`.
- `--quick` skips the slow live campaign and applying checks (about 1 minute).

## How the E2E suite works

- Launches Electron via Playwright with an **isolated, throwaway profile** (`offerglide-e2e-<timestamp>` in the system temp folder), so it never touches your real data.
- Builds its own test resumes in `offerglide-e2e-fixtures` in the system temp folder. They need Python 3 (`python` or `python3`) with `reportlab` and `python-docx`: run `pip3 install reportlab python-docx` once.
- Uploads resumes by **real drag-and-drop** on the dropzone, which exercises the sandboxed `webUtils.getPathForFile` path. Other actions go through the UI or IPC.
- Runs the apply browser hidden (`OFFERGLIDE_HEADLESS=1`) and **only in review mode**. Every opened form is cancelled at the end, so nothing is ever submitted to an employer.
- Exits with code 1 if any check fails. Per-check results go to `offerglide-e2e-results.json` in the system temp folder.

## The desktop checks

**Onboarding & uploads**
- A 7-day trial is active from first launch.
- The welcome screen shows.
- Drag-and-drop uploads a PDF and a DOCX.
- A resume chip can be removed with ×, and Cancel keeps it.
- Duplicates are rejected, including the same file under a new name.
- Unsupported files are rejected without blocking the rest of the batch.
- A word-positioned PDF is parsed with real spaces and skills.
- An image-only PDF is flagged as unreadable.
- Name and email are pre-filled from the resume, and both are required.
- Tags, chips and Yes/No controls work.
- Finishing setup creates the first campaign.

**Window & small screens**
- An oversized window is pulled back above the taskbar.
- A maximized window that covers the taskbar is corrected.
- Restoring from the tray keeps the window maximized.
- The minimum size fits a 1366×768 laptop.
- Every page fits and stays reachable at 1280×672, 1366×728, 1024×600 and 960×560.

**Referrals, imports, eligibility**
- LinkedIn connections power "You know N people at …".
- A Teal CSV imports with statuses mapped and duplicates skipped.
- The "Only jobs I can take" and "Sponsors visa" filters work.
- **A likely scam is blocked before any browser opens.**
- The cancel-window setting exists.
- The Network and Phone & web tabs work.

**Profile & resumes**
- Edits autosave.
- A Yes/No answer can be cleared.
- Work history items can be added and removed.
- A resume can be renamed, role-tagged, made default and re-read.
- A role tag can be removed.

**Campaigns (live)**
- Campaigns can be created and edited in the editor, each with its own resume.
- Three campaigns run in parallel, each queuing at most 50 jobs.
- Queued jobs use the campaign's pinned resume.
- Pause works.
- Re-running doesn't re-queue or re-count jobs.

**Review & apply (live, never submits)**
- The queue filters by campaign; select + skip removes jobs.
- **Six applications fill in parallel** (peak concurrency is checked) and are handed to the user.
- Unknown questions go to the Answer bank.
- Cancelling closes the tabs.

**Answer bank** — add, answer and delete a question.

**Applications**
- The drawer offers Apply and a resume switcher; delete asks for confirmation.
- Status can be changed.
- "Clear closed" works.

**Find jobs (live)**
- A multi-source search returns ranked results.
- Save and unsave work.
- Filters narrow the list.

**Platforms & AI studio**
- 800+ platforms load in batches of 120 and filter by region and category (India government boards).
- AI studio renders and blocks AI actions when no key is set.

**Settings & licensing**
- An API key can be saved (masked) and removed.
- A source can be toggled off and on.
- A company board URL is added under the right ATS, and can be removed.
- AI shows a no-key message.
- An offline Lifetime key activates and can be removed.
- An expired trial resolves to Free.

**Stress & limits**
- The Dashboard, Applications and Review queue each render 3,000 applications in under 2 s, with the table paged.
- Free-plan limits are enforced: a 2nd campaign and a 3rd resume are blocked with upgrade messages.

**Packaging & hygiene**
- The icon loads in the bundle.
- The PDF engine works inside the bundle.
- No renderer errors occur during the run.

**Privacy** — "Delete everything" wipes all data and restarts.

## Latest results (v1.11.0, macOS 27, Chromium)

Run on 3 Dec 2026 on macOS (Apple silicon, Node 24.22.3), from source. Browser suites used Google Chrome for the apply engine and Playwright's Chromium for the extension (no Edge on that machine). The Windows installer was not rebuilt or tested in this round.

| Suite | Result |
|---|---|
| Desktop E2E (dev build) | 76/76 (the offline-licence check skips without `keys/license-private.pem`) · `--quick` 66/66 |
| Phone ↔ desktop sync E2E | 13/13 |
| Core safety units | 12/12 |
| Apply engine self-test | 9/9 |
| Cloud server + vault crypto | 112/112 (1 live test skipped) |
| Mobile PWA E2E | 36/36, no overflow on 30 screens at 360 px, nothing under simulated status / navigation bars |
| Browser helper E2E | 12/12 |
| Feature units | 36/36 |
| Extension | 76/76 (`test-extension.js`) · 44/44 (`test-extension-web.js`) |
| Phone/in-page autofill | 22/22 |

Older results are in [CHANGELOG.md](../CHANGELOG.md).

## Bugs found by this suite and fixed in 1.1.0

See [CHANGELOG.md](../CHANGELOG.md#110--2026-10-04). In brief:
- Resumes couldn't be removed during onboarding.
- PDF words were glued together.
- Greenhouse redirects led to 0 fields filled.
- The tray icon was missing in installed builds.
- New users hit the Free-plan limit during onboarding.
- Deleting a resume broke pinned campaigns.
- The "found" stat re-counted the same jobs, and the queue had no total cap.
- A Lever URL could be filed under the wrong ATS.
- Role-phrased experience questions went unanswered.
- The Review queue was slow with hundreds of rows.
- "Delete all data" was promised in the privacy policy but missing.

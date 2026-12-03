# Changelog

All notable changes to Offerglide. Format based on [Keep a Changelog](https://keepachangelog.com/).

## [Unreleased]

### Added
- **`--restart`** for the launcher: closes every running copy of the app (this folder, other checkouts, the installed Offerglide.app / Offerglide.exe / AppImage, old ApplyPilot builds; never the test suites' copies), waits up to 10 s for each to quit and save, forces any that don't, then opens one fresh window. `--stop` and `--status` now cover all those copies too.
- **Web app on your own computer with one command:** `start-web.cmd` (Windows) / `start-web.command` (macOS, Linux) installs Node.js if needed and only the web app's packages, builds it when its code changed, starts the server in a new local mode and opens the browser; run again, it just opens the tab. Local mode (`OFFERGLIDE_LOCAL=1`) listens on `127.0.0.1` only (refuses any other address and production), signs in by email ("Offerglide on this computer"), and keeps the database in the user's data folder. `--restart`, `--stop`, `--status`, `--rebuild`, `--no-browser`, and an `offerglide-web` command via `--install-command`. Server tests cover the local-mode rules; the mobile E2E (36/36) passes against a local-mode server, and a fresh clone with no desktop packages starts it.
- **`--install-command`** / `--uninstall-command`: an `offerglide` command that works from any folder (`~/.local/bin` on macOS/Linux, `%LOCALAPPDATA%\Microsoft\WindowsApps` on Windows); it notices when the project folder has moved.

## [1.11.0] — 2026-12-03

ApplyPilot is now **Offerglide** — "Glide to your next offer."

### Changed
- **New name and logo** on the desktop app, the Windows installer, the tray icon, the phone/web app, the Android and iOS app and the browser extension.
- **Your data moves automatically.** On first start the desktop data folder is moved from ApplyPilot to Offerglide; there is nothing to do.
- **macOS: re-enter your API keys once.** The Keychain item is tied to the app name, so saved keys don't carry over.
- **Update the browser extension (1.2.0) together with the desktop app.** The two identify each other by name, so an old extension won't pair with the new app.

### For developers
- Renamed IDs: `com.offerglide.desktop`, `com.offerglide.app`, `offerglide://` links, `offerglide-cloud` deploy names, `OFFERGLIDE_*` environment variables, `@offerglide/*` packages and `offerglide-extension.zip`.
- The cloud default URL is now `https://app.offerglide.com`.
- Gradle signing properties are now `offerglide.*` (the old `applypilot.*` names are still accepted).

## [1.10.2] — 2026-12-02

Job search that actually finds jobs: "Graduate Engineer Trainee" in India went from 1 result to about 70 from 9 sources, and no source shows a red error.

### Fixed
- **Multi-word searches threw away most real postings.** A title had to contain every word typed, so "Graduate Engineer Trainee" missed "Engineer Trainee", "Trainee Engineer", "GET - Production" and "Junior Engineer". Entry-level words (graduate, trainee, fresher, junior, intern, apprentice, campus, GET/PGET, "Engineer I", University hires) now match each other, and word stems match ("engineering" ↔ "Engineer").
- **14 company-board sources searched nothing.** Workday, Eightfold, Oracle, Keka, Freshteam, Zoho Recruit, Personio, Teamtailor, BambooHR, JazzHR, Pinpoint, Rippling, Breezy and Darwinbox read their companies from `electron/data/boards-extra.json`, which was never shipped, so they returned 0 instantly while counting as sources. The file now holds 37 live-verified companies (Microsoft, Qualcomm, PayPal, JPMorganChase, Salesforce, Philips, Novartis, Shell, PwC, Cars24, Wingify, Bharat Forge, BharatPe, upGrad, Zetwerk, Zoho and more). Adding a custom company to one of these ATSs no longer hides the bundled ones.
- **Red sources:** jobdata (403: anonymous requests now accept a one-word title only; it sends the most specific word and filters locally), The Muse (removed: its API is behind a Cloudflare bot challenge), Rise (its server answers 504).
- Rate limits, outages and timeouts are shown as an amber "busy" badge, not a red error; red now means a real problem. Workday reports "busy" when every board is rate-limited instead of a silent 0.
- Sources with nothing to search (a board source with no companies, Career pages with none added) are no longer searched, counted or listed in Settings.

- **macOS: the window buttons (close / minimize / zoom) covered the Offerglide logo.** The window has no title bar, so the OS draws its controls over the page; the layout only made room for the Windows controls (top-right). The traffic lights now sit at a fixed spot (16, 13) and the sidebar starts below them; drawers and dialogs start below the 40px title-bar strip on every OS, so the Windows overlay can't cover a drawer's close button either. The interface knows the OS (`data-platform`) and keeps a clear zone for each.
- **Android: the phone app's header and tab bar could sit under the status and navigation bars.** Android 15+ draws apps edge to edge, and Capacitor reports the bar sizes as `--safe-area-inset-*` variables that the styles ignored (only iOS's `env()` was read). Both are used now, and the wide-screen rail and logo respect them too.
- **Regression guards:** the desktop E2E now fails if any text, button, link or icon sits under the macOS or Windows/Linux window controls, on every page at four window sizes plus onboarding, a drawer and a dialog, and checks where macOS really draws the traffic lights. The mobile E2E fails if fixed chrome sits under a 48px status bar / notch or a 34px navigation bar on phone and wide layouts.
- The desktop app dropped every bundled Workday company (they're identified by URL, not slug) when merging them with your custom companies, so Workday searched nothing.

### Added
- **Job platforms directory: 252 → 838 sites.** 586 portals from the worldwide job-portal list (`scripts/data/job-portals-worldwide.json`, 832 rows from `job_portals_worldwide_1.xlsx`), each checked reachable before adding (about 70 dead or misconfigured sites left out; a wrong `/careers` path falls back to the homepage). India now has 403 sites: central and state government boards, PSUs that hire Graduate Engineer Trainees (many through GATE), state PSCs, banks, defence, campus and fresher sites, healthcare, pharma and engineering employers, and the careers sites of large employers. New categories: Company careers, Engineering & manufacturing, Education & research. The Platforms page renders 120 cards at a time with "Show more", and category names read naturally. `node scripts/import-portals.js` re-imports; `node scripts/build-platforms-doc.js` regenerates `docs/JOB_PLATFORMS.md` from the data.
- **4 new free sources:** Amazon Jobs (every Amazon/AWS role worldwide; 15 entry-level engineering roles in India on the day of release), Bundesagentur für Arbeit (Germany's federal job board, `pc/v6` API), JobTech / Arbetsförmedlingen (Sweden) and Landing.jobs (Europe). 46 sources in total.
- Settings → Job sources shows how many companies each board source covers.
- `scripts/verify-boards.js` + `scripts/board-candidates-extra.js`: verify candidate companies for the extra ATSs live and write `boards-extra.json` (`--only`, `--add`, `--dry-run`).
- Tests: feature units 33 (entry-level matching, stems, unconfigured sources), desktop E2E adds the "Graduate Engineer Trainee in India" search (≥ 5 jobs, no red source) and the Job sources company counts.
- **One-step launcher:** `start.command` (macOS/Linux) and `start.cmd` (Windows). It identifies the machine, installs Node.js 24 if needed (checksum-verified, per user), installs dependencies and rebuilds the interface only when something changed or the folder was set up on another OS or processor, then starts Offerglide in the background. It never opens a second copy: a running app is brought to the front, and simultaneous launches start one app. Options: `--status`, `--stop`, `--foreground`, `--rebuild`.

## [1.10.1] — 2026-11-30

A safety and reliability release from a full audit of the desktop app, UI, extension, cloud server and docs. It also runs from source on macOS.

### Fixed — safety (the auto-submit and apply rules)
- **Auto-submit is decided by the page that is actually open.** An ATS name anywhere in a URL (for example `https://x.com/apply?r=lever.co/`), or a stored `job.ats` tag on a job whose page is really a company careers site, could unlock auto-submit on a site outside the six allow-listed ATSs. ATS detection now matches the parsed hostname, and auto-submit requires the live page to be on that ATS's own domain, in the desktop engine, the extension, the phone/in-page engine and the local bridge. Otherwise the form is filled and handed to you.
- **The 2-applications-per-company limit held only across runs.** One campaign run could queue five roles at the same company. The cap and the duplicate guard now apply within a run and again when you approve from the Review queue; manual approvals also respect your daily limit and the campaign's.
- **The same job could be applied to twice** by double-clicking Retry or Apply. Buttons show a busy state, and an application already in progress or applied is never re-run.
- **Your own Submit click could be blocked after the extension filled a form** when the form's tab was in the background (its release timer was throttled). Your trusted click or submit now always goes through once filling is done.
- **Bulk "Apply to selected" defaulted to Autopilot on trial/paid plans**; it now defaults to review ("Fill, I submit") unless you chose auto.
- **Clearing a salary or notice-period field saved `0`, which was then sent to employers.** Empty stays empty.
- Links from job feeds open only if they are `http`, `https` or `mailto`; non-web job URLs are dropped. Files open only from the app's own data folder. The renderer can change only the settings the UI uses.
- The extension no longer trusts local development addresses in release builds, ignores synthetic page `submit` events for the answer bank, and treats each `*.github.io` / `*.vercel.app`-style site separately.

### Fixed — reliability
- **macOS:** auto-apply uses Chrome when Edge isn't installed (and vice versa); closing the window no longer leaves the app unreachable from the Dock; start-at-login hidden works.
- One campaign over the plan limit no longer stops the others from resuming. Applications interrupted by a crash return to "failed" so they can be retried.
- Online licences are re-validated daily instead of only at launch. The daily AI allowance survives restarts. API keys are never stored unencrypted when no OS keychain is available.
- The "Today" counters use your local day instead of UTC. Background lookups no longer show error toasts. The start-up error screen has "Try again".
- **Web app:** editing an imported contact in the referral finder opened with an empty name, so Save never enabled.
- **Cloud:** the Docker image could not build (missing profile schema), and the extension download returned an HTML page; missing files now return 404. Vault documents with absurd KDF parameters are refused. Production CORS no longer allows `http://localhost`. Each `npm install` no longer adds a duplicate line to the Android `build.gradle`.
- The Claude test model is Haiku 5.5.

### Accessibility
- Apply-mode cards, campaign metrics, tracker cards and rows, and research chips work with the keyboard; icon-only buttons and checkboxes have labels.

### Docs
- Correct source counts (43 sources: 13 free, 21 ATS/career-page, 9 with your key), Node.js 24+, macOS from source, OS keychain wording, refreshed screenshots and a Phone & web gallery.

### Tests
- New `scripts/core.test.js` (12): per-run company cap, double-send guard, cap re-check on approve, recovery, URL and path safety. Feature units 30/30, engine self-test 9/9 (adds a spoofed-host check), mobile autofill 22/22 (host spoofing, shared hosting).
- The browser suites pick Edge, else Playwright's Chromium (`npx playwright-core install chromium`), so they run on Chrome-only Macs. The licence E2E check is skipped when the git-ignored signing key isn't present.

## [1.10.0] — 2026-10-21

The web app can now apply from a desktop browser. Found by using the web app end to end in Edge with a real resume (fresher, ECE graduate) on real job boards.

### Added
- **Apply in browser (web app + extension).** A web page cannot fill another site's form, so on a laptop the web app could only copy fields or send the job to the Windows app. The Offerglide extension is now the web app's native layer: **Apply in browser** opens the job in a new tab, fills it from your profile, answers and resume, asks the web app for answers it does not know, and reports back. You review and press Submit. Protocol and safety rules: [docs/WEB-BRIDGE.md](docs/WEB-BRIDGE.md). Settings → **Browser helper** shows whether it is connected and has the download and steps.
- **Profile from resume (web).** Uploading a resume fills the empty profile fields (name, email, phone, date of birth, nationality, languages, state, education, skills). **Fill from resume** on the Profile page does the same on demand. Nothing you typed is overwritten.
- **Suggested searches** under the job search: your target titles, and for beginners "Graduate trainee", "Trainee engineer", "Junior engineer", "Associate engineer", "Apprentice", "Intern", "Fresher".
- Extension 1.1.0 (web-app mode, Options → Web app address).

### Fixed
- **The web app froze for seconds on every save while search results were open.** All 500 results were re-scored after every tracker write (an apply took 52 s of mostly waiting, now 3 s).
- **Yes/No buttons were pressed by tapping the question text** (the question was a `<label>` around the buttons, so a tap selected Yes).
- **YES/NO groups built from `role="radio"` (Workable) were reported as filled but never selected** in the phone/in-page engine. The state is read back now and the label / Space key fallbacks are tried, as in the desktop engine.
- **"Applying…" stayed forever** after the page was reloaded during a run; such runs return to "waiting for you". With the extension the result is reported as soon as the form is filled (the tab stays open), and a later confirmed submission marks the application as applied.
- **A beginner was shown Senior / Staff / Principal / Lead roles.** For 0-1 years of experience those titles are hidden (trainee / junior / graduate titles stay). Switch off per campaign with `skipExperienceGap: false`.
- **Cover letter said "With 0 years of experience in…"**; it now says "As a recent graduate skilled in…".
- The home greeting used the sign-in name instead of the name you chose; the resume upload text said "on this phone".
- The resume reader takes labelled personal details only (date of birth, nationality, languages known, state).

### Tests
- New: `scripts/test-extension-web.js` (44), `web/client/e2e/browser-helper.e2e.mjs` (12), feature units 25/25, extension pairing 76/76 (two stale assertions fixed), server 110/110.

## [1.9.0] — 2026-10-21

Found by applying for real, with a real resume, on real job boards (fill-only; nothing was submitted without a person pressing Submit).

### Fixed
- **Resume uploaded under an unreadable name.** Stored resumes are named by id on disk, so the form showed `c179fc7e-….pdf`, an employer would have received that name, and the "resume attached?" check failed. The resume is now uploaded under its original file name (`sahul_Resume.pdf`); a cover letter keeps its own name.
- **Hidden helper fields were filled** (Workable's `city`, `country`, `postcode`) by the desktop engine. They are now skipped.
- **Workable address**: "city, region, country" without street fragments or a repeated name.
- **A fresher was shown as having 26 years of experience.** The resume extractor counted the date of birth and school years. Only the work-experience section counts now. That wrong number also made Ashby answer "5 plus" years of experience.
- **Beginner guard.** Jobs asking for three or more years beyond your experience are no longer queued (turn off per campaign with `skipExperienceGap`). Before, 4-10 year roles ranked as top matches for a fresher.
- **Education is read from the resume** (degree, branch, college, years); School/Degree/Discipline were blank on forms. Grades are never guessed.
- **Sites that block automated visitors** (SmartRecruiters showed "Access is temporarily restricted") are now named in the message. Offerglide does not try to get around such walls.

### Tests
- Feature units 23/23 (new: experience, bot wall, education, resume path repair).

## [1.8.0] — 2026-10-15

### Added
- **Automatic backups** (Windows app). Your data files and resume files are copied to `backups` at start-up, every
  6 hours and on demand; the newest 10 are kept and the richest one is always kept. An empty profile is never
  backed up over a good one. Settings → Data & privacy lists them with **Restore**, **Back up now** and
  **Open folder**. "Delete all my data" removes them too.
- **Overwrite guard.** Before a much smaller data file replaces a real one, a copy is kept next to it
  (`*.bak-<time>`).
- **Resume paths repair themselves.** If a resume record points to a file somewhere else, the app uses its own copy
  in its resumes folder, so moved or restored data keeps working.

### Fixed (browser extension, found by running it live on a Workable form)
- Address was corrupted ("Hyderabad, India, Pune, India"): Workable's hidden helper fields (city, country,
  postcode) were being filled. Hidden decoy fields are now skipped.
- YES/NO groups built from `role="radio"` elements were never selected, yet reported as done. They are now
  selected and the result is read back from the page.
- Verified on the live form with a throwaway identity: names, email, national phone number with the +91 picker,
  address, both YES/NO questions and the resume. Nothing was submitted.

### Phone apps
- The background job check was never included in the app bundle; it is now.
- A job link shared into the Android app is saved as a job in Applications.
- Applying in the app asks for missing name/email/phone/location before opening a page, and a deleted profile no
  longer falls back to another person's details.
- Android build script is executable in git (Android CI was failing with exit code 126).
- App version is now 1.8.0 on Android and iOS; docs/MOBILE.md has a release checklist.

### Privacy
- docs/PRIVACY.md now covers the phone and web portal, what the server can see, and backups.

### Tests
- Desktop e2e (new: automatic backups). Feature units, apply self-test and the phone-to-desktop sync check are
  unchanged and pass.

## [1.7.0] — 2026-10-15

### Added
- **Browser extension connection (Windows app).** The local bridge now starts with the app, and Settings has a
  **Browser extension** tab: connection status, a six-digit pairing code (renewable), a list of paired browsers
  with Unpair, and install steps. The installer ships the extension folder. See docs/EXTENSION.md.
  Before this, the extension had nothing to connect to.
- **Complete your details before applying.** When an application starts (Review queue, job drawer, application
  drawer) and the profile used is missing a name, email, phone, city or country, a dialog asks only for what is
  missing and saves it to that profile. Cancelling starts nothing.

### Changed
- Profile changes made in one screen show immediately in the others.

### Tests
- Desktop e2e 72/72 (new: extension tab and pairing code; details dialog appears for a missing field, asks only
  for it, and cancelling starts nothing).

## [1.6.0] — 2026-10-14

### Added
- **Answers belong to a profile.** The answer bank is scoped per profile (or shared with all). A profile uses its own answers first, then shared ones, never another person's. Saving an answer from a job's questions saves it for that application's profile, with a "use for all profiles" switch. Available on the phone/web and the desktop.
- **Pending jobs.** A job that couldn't be filled stays under "Needs you" with the missing questions. Answer them, press "Review and apply", confirm in the check sheet, and the job goes back to your PC to apply. The Queue shows how many jobs are waiting for answers.
- **Retry from the PC.** A job sent again for a profile whose application is waiting, failed or queued restarts that application instead of being ignored.
- **Profiles on the desktop.** Switch, add, rename and delete profiles; pick the profile for a campaign, a manual apply and each resume. Per-profile "applied today" counts on the dashboard.
- **Browser state is not shared between profiles.** Before an application form opens for a different profile than the last one, Offerglide clears that site's saved data (storage and cookies for that site only). Your logins on LinkedIn, Indeed, Naukri and similar sites are kept.
- **Bridge and extension** return only the current profile's answers, and answers typed in the extension are saved for that profile.

### Changed
- When campaigns run for several profiles, each profile gets an even share of the plan's daily limit. The plan limit itself is unchanged.
- Deleting a profile keeps its resumes and applications (open applications keep a copy of its details); its campaigns fall back to the main profile.

### Tests
- Desktop e2e 71/71; phone-to-desktop sync 13/13 (new: a second profile's job keeps its own details); feature units 18/18; apply self-test 8/8; web server tests 110.

## [1.5.0] — 2026-10-11

### Added
- **Several profiles** (for example "Me" and a family member). Each profile has its own details and resumes. Campaigns and applications belong to one profile, and campaigns for different profiles run in parallel. Duplicate checks are per profile, so two people can apply to the same job.
- **Resume per profile.** A resume belongs to one profile or is shared with all. Pick the owner on the Resumes page.
- **Check before applying** (phone and web). Before "Send to my PC", the sheet shows what will be filled from the chosen profile, asks for anything missing and saves it to that profile, lets you choose the resume, and sends only after you confirm.
- **Browser extension fills from your profile.** The page check lists what will be filled and what is missing. It fills only after you confirm, never submits, and attaches the resume only when you ask for it. The desktop bridge returns the profile of the tracked application for the job's URL.

### Changed
- Job actions depend on the device. In the phone app: "Apply in app" and "Send to my PC". In a browser: "Send to my PC" and "Open job page". "Apply on this phone" no longer appears on a laptop.
- The desktop applies each queued job with the profile and resume that were sent with it.
- Review queue: the "Needs you" list shows the first 100 items.

### Fixed
- Workable open/closed check and company-name handling (see 1.4.2).

### Tests
- Desktop e2e 71/71 (after the stress test's Needs-you cap and the Answer-bank delete locator update).
- Feature units 18/18, web server tests 110 passing (1 live test skipped).

## [1.4.2] — 2026-10-11

### Fixed
- **Wrong company name for career pages.** Adding a careers page took the company from the page title, so a job page such as "Graduate Engineer Trainee - Exponent Energy" made the job title the company (every job from that board showed "Graduate Engineer Trainee"). The company now comes from the site name, then the company part of a job-page title, then "Careers at X" titles, then the board slug.
- **Workable open/closed check.** Workable postings are now checked against Workable's single-job endpoint, so a filled posting is skipped instead of being treated as unknown.
- **Workable application form:**
  - Name, email, phone and address come from your profile, or from the resume when the profile is empty. A draft the browser restored (an old name, email or phone) is overwritten. The field is never left with a value that isn't yours.
  - The resume you selected is attached, even if an older draft file is still on the form. The app checks the attachment by its original file name.
  - Phone numbers are typed in national format, so the country code isn't doubled.
- **YES / NO questions on Workable** (role="radio" groups) are detected, answered and verified. Before, they were skipped without any message.
- **Values already on a form are reported.** A pre-filled answer that isn't from your profile is kept for review and listed as unanswered, instead of being submitted silently.

### Known limits
- The name on a resume is split into first and last names by a guess. If the form shows the wrong split, set first and last name in Profile.
- A resume file restored as a draft on other ATS forms can still be kept; this release fixes Workable only.
- Tests were not run for this release, at your request.

## [1.4.1] — 2026-10-11

### Added
- **Choose any time period.** "Posted within" (campaigns and Find jobs) and "Found within" (Find jobs) use one picker:
  - presets: any time, last hour, 6 hours, 12 hours, 24 hours, 2, 3 or 7 days, 14 days, 30 days
  - **Custom period…**: any amount of hours, days, weeks or months (up to one year)
  - campaigns that used the old day-based setting keep working
  - a campaign card shows its period, for example "posted last 2 weeks"

### Changed
- Reinstalled Offerglide: uninstalled 1.4.0 and installed 1.4.1 fresh. Your saved data folder is kept by the uninstaller.

## [1.4.0] — 2026-10-11

### Added
- **Plain-English job search** (Find jobs → "Describe what you want"). For example: *"List data analyst roles at Stripe and Notion that sponsor visas in India."*
  - The AI (your Claude key or a local model) turns the request into a plan: companies, role words, visa requirement and countries.
  - Offerglide then reads the named companies' job boards (Greenhouse, Lever, Ashby, Workable, SmartRecruiters, Recruitee, Workday and the other ATS connectors) and your career pages. Only real postings from those boards are returned; a company with nothing open is reported as "none open".
  - Results are normal jobs, so they can be applied for like any other job. The closed-job check still runs before anything is sent.
  - A suggested careers URL is used only if that page really loads and lists jobs.
- **Local AI models** (Settings → AI → Local model on your PC). Works with Ollama and LM Studio (any OpenAI-compatible server). Find models, pick one, and cover letters, resume tailoring, answers, interview prep and plain-English search use it. Your data only goes to the address you enter. See docs/LOCAL_AI.md.
- **Country filter**: on the Find jobs page, and per campaign ("Countries"). Detected from the job's location text; postings with no clear location are left out of a country filter rather than guessed.
- **Date and month filters**:
  - "Posted within": last 24 hours, 3, 7 or 30 days (campaigns and Find jobs)
  - "Only in these months" (campaigns)
  - "Found within": last hour, 6 hours or 24 hours (Find jobs), based on when Offerglide first saw the job. Job boards don't report a reliable time of day, so this is the honest "time" filter.
- **Where applications came from**:
  - Clicking *Found*, *Applied* or *Queued* on a campaign opens its details.
  - The *Sources* tab shows, per job board, how many jobs it returned in the last run, how many were applied for and how many are queued, and any errors.
  - The *Applied* and *Queued* tabs list each application with its source.
  - The review queue has a Source column.
- **Never apply at your current employer.** Companies you work for today are skipped, from your profile's current company and open-ended work history. Manual Apply is blocked there too, with a message. Former employers are not blocked.
- **Closed postings are removed from your queue.** Queued jobs are re-checked (up to 20 per run, each at most every 6 hours). A posting that has been taken down is moved to skipped with a note, so you never review a job that's no longer open.
- New module `electron/jobFilters.js` (country, dates, employer), `electron/discover.js` (plain-English search) and local model support in `electron/ai.js`.

### Changed
- Settings → AI has a provider switch: *Claude (cloud, your key)* or *Local model (on your PC)*. Both count against your plan's daily AI allowance.

### Known limits
- Visa sponsorship is read from the posting's text. Offerglide can't verify an employer's visa policy beyond what the posting says.
- Plain-English search quality depends on the model. Small local models can miss company names or role words; check the summary (it lists the companies it searched).
- The e2e run uses a mock local model for the plan and the live sources for the search. Live discovery took about 20 seconds for two companies in testing.

### Tests
- Desktop e2e: 71/71 (new checks: campaign filters, Sources drill-down, local AI settings, Find jobs filters).
- New `scripts/features.test.js`: 17/17 (country, date, month and time windows; current-employer rule; company and role matching; local model calls against a mock server).
- Apply self-test 8/8, cloud sync 12/12, cloud server 110 passing (1 live test skipped).

## [1.3.0] — 2026-10-11

### Added
- **Watch any company's careers page** (Settings → Career pages). Paste a careers link, Offerglide works out how the page lists its jobs and previews them before you add it:
  - Greenhouse, Lever, Ashby, Workable, SmartRecruiters and Recruitee boards are read from their public APIs, so those jobs are auto-apply capable
  - Workday sites are read through Workday's public job endpoint
  - pages with schema.org JobPosting data are read directly
  - as a last resort, job-looking links on the page are used
  - watched pages are included in every search and campaign; each page can be refreshed, switched off or removed
  - new modules: `electron/careerPages.js` and the `careerpages` connector. Verified live against Lever, Ashby, Greenhouse, Workday and plain-HTML pages.
- **Interview calendar export**: "Add to calendar" writes an .ics file with a one-hour reminder (Applications drawer).
- **Diagnostics and update check** (Settings → Data & privacy): "Export diagnostics" saves versions, settings (no keys), counts and recent errors, with no profile, resume or application contents. "Check for updates" reports the installed version.
- **Local log file** at `%APPDATA%\Offerglide\logs\offerglide.log` (rotating, 2 MB) for engine, cloud and crash messages.
- **New logo: "check-plane"**, a check mark whose long stroke is a paper plane. See docs/BRAND.md.
- **Mobile projects** (see docs/MOBILE.md, docs/IOS.md, docs/ANDROID.md):
  - Capacitor 8 wraps the web app as `web/client/android` and `web/client/ios`
  - the iOS project builds and launches in the Simulator on GitHub's macOS runners (`.github/workflows/ios.yml`, branch `ci/ios-build`)
  - the Android debug APK builds locally
- **Offerglide Cloud (server)**:
  - native sign-in tokens for the mobile apps (`POST /api/auth/google` with `client:'native'`), with per-session separation from browser cookies
  - a cloud watchlist: saved searches the server re-runs hourly, with a consent step and privacy text; new matches are queued for the app
  - ghost-job signal: `firstSeen`, repost detection and job history per id, with no user data
  - web and mobile push (Web Push, FCM, APNs) that never carries job content; each push target is removed with its session
  - 110 server tests pass (1 live test skipped)

### Changed
- Settings → "Company boards" is now **Career pages**. The ATS-slug adder stays below it.
- The window minimum, taskbar fit and version are unchanged from 1.2.0.

### Not finished in 1.3.0 (tracked in docs/STATUS.md)
- The browser extension and desktop bridge exist as files but are not connected to the app yet (no pairing screen, no `startBridge` in the main process).
- The Workday, Recruitee and other new ATS connectors are not registered as standalone sources; Workday is used only by the career-pages reader.
- The Android and iOS apps are not published (no store listings, no signing secrets set, no Sign in with Apple yet). Mobile e2e was not run for this release.

## [1.2.0] — 2026-10-06

### Fixed
- **Window could extend under the Windows taskbar** (bottom of the app unreachable), e.g. after display, resolution or scaling changes, and on small laptops where the old 1080×700 minimum size exceeded the usable area. New `electron/windowFit.js`:
  - re-validates the window against the display's work area on show/restore/maximize/resize/move and on display changes
  - the page reports back if it's ever taller than the screen
  - minimum size is now 960×560, the window size and position are remembered and validated, and restoring from the tray keeps the maximized state
  - compact layout for short screens, plus an icon-rail sidebar below 1080 px wide
  - covered by new E2E checks at 1280×672, 1366×728, 1024×600 and 960×560
- **Apply engine watchdog**: a stuck page could hold a browser slot forever. Filling is now capped at 3 min; a timed-out form is handed to you and is **never** auto-submitted.

### Added (from the competitive analysis of 37 products: docs/COMPETITIVE_ANALYSIS.md)
- **Truthful tailored resume PDF per job.** Claude rewrites your real resume for the job; a verifier removes any skill, employer, school, certification or claim not in your original; an ATS-friendly PDF is generated and uploaded for that application. It can run per job (AI tools) or for every job in a campaign ("AI-tailor").
- **Eligibility checks** before any personal data leaves the PC:
  - scam detection (fees, WhatsApp/Telegram recruiting, shorteners/generic forms, too-good earnings, requests for ID/bank details)
  - posting-language detection against the languages you speak
  - remote-region restrictions ("US only", "EMEA") against your country
  - Jobs filter "Only jobs I can take" (on by default)
- **Visa sponsorship detection**: badge and "Sponsors visa" filter; "no sponsorship" jobs are skipped automatically if your profile says you need a visa.
- **Cancel window before every auto-submit** (default 30 s, configurable) with Hold / Submit now in the Review queue and a desktop notification.
- **Still-open check** right before applying (Greenhouse, Lever, Ashby, SmartRecruiters public APIs); closed jobs are skipped.
- **Referral finder**: import LinkedIn Connections.csv (stays local); every job shows who you know there.
- **Research links** on every job: people, company page, Glassdoor/AmbitionBox reviews, interview questions, news. AI **referral request** and **follow-up email** writers.
- **Market pay**: 25th–75th percentile salary for similar roles, computed locally.
- **Morning digest** notification (new matches, forms to submit, follow-ups due, questions to answer).
- **Tracker import** from Teal, Huntr, Simplify or any spreadsheet CSV (auto-detects columns, maps statuses, skips duplicates), and a **work-search log** export.
- **Phone & web companion (Offerglide Cloud)** — see docs/CLOUD.md and web/README.md:
  - mobile-first PWA with Google sign-in, job search, swipe triage, a quick-fill sheet for applying from the phone, and "send to my laptop"
  - **zero-knowledge, end-to-end encrypted** sync: AES-256-GCM, PBKDF2-SHA256 600k, recovery key, AAD-bound records, non-extractable keys, auto-lock
  - hardened server: hashed session/device tokens, CSRF double-submit + Origin checks, strict CSP, HSTS, rate limits, quotas, hard-delete account
  - desktop **Settings → Phone & web** links this PC with a one-time code and syncs every 60 s
- Tests:
  - `scripts/cloud-sync.e2e.js`: phone ↔ desktop, 10 checks, including "the server DB contains no readable personal data"
  - E2E grew to 65 checks
  - engine self-test grew to 8 checks (cancel-window Hold, watchdog never submits)
  - server: 64 tests

## [1.1.0] — 2026-10-04

Quality release driven by a new 51-check end-to-end test suite (`scripts/e2e.js`), run against both the dev build and the packaged installer.

### Fixed
- **Onboarding: uploaded resumes can now be removed** (× on each chip, with confirmation). Previously there was no way to undo an upload during setup.
- **PDF resumes with no space characters** (common with Canva/Word/LaTeX exports) were read as glued-together words ("ProficientinPythonandSQL"), so no skills were detected. PDFs are now read with Mozilla pdf.js, rebuilding word spacing from glyph positions (legacy parser kept as fallback). Existing resumes are re-read automatically on first launch; each resume also has a **Re-read** button.
- **Greenhouse applications filled 0 fields** when a company redirected its Greenhouse job page to its own careers site (e.g. HelloFresh). The engine now opens Greenhouse's embeddable application form, which cannot be redirected (0 → 17–21 fields filled).
- The engine no longer reports "Form filled" when nothing was filled; it tells the user to apply in the opened tab instead.
- **Deleting a resume** that a campaign or queued job was pinned to made those applications fail; they now fall back to automatic resume selection.
- **Duplicate resumes**: the same file (even renamed) is now rejected with a clear message; unsupported files (e.g. images) are rejected while the rest of a multi-file upload still imports.
- **Tray icon missing in the installed app** (icon file wasn't bundled), so closing the window with running campaigns hid the app with no way back. Icon is now bundled and loaded as a NativeImage for window, tray and notifications.
- **New users were on the Free plan during onboarding** (2-resume limit could block setup). The 7-day Pro trial now starts on first launch.
- "Found" stat re-counted the same jobs on every hourly run; queue mode had no total cap. Now only genuinely new jobs are counted and each campaign keeps at most 50 jobs waiting.
- Company boards: pasting a careers URL now detects the ATS from the domain (a Lever URL was saved under the selected "greenhouse").
- Experience questions phrased "minimum of N years of experience *as a* <role>" are now answered from total experience.
- Unknown optional one-word fields ("Twitter", "Other") no longer clutter the Answer bank.

### Added
- **Delete all my data** (Settings → Data & privacy) — wipes profile, resumes, applications, keys, license and browser profile, then restarts (the privacy policy already promised this).
- In-app confirmation dialogs (replacing native `confirm()` popups) for every destructive action.
- Applications drawer: **Apply now / Fill, I submit** and resume switching for saved, failed, skipped and needs-you applications; delete now asks for confirmation.
- Jobs drawer: **Unsave / Un-skip**.
- Applications board: **Clear closed** (bulk remove rejected/failed/skipped), per-column "Show more", table paging (200 rows at a time).
- Review queue: **filter by campaign**, paging (100 rows at a time), **Answer** shortcut on items with open questions, tooltips on icon buttons.
- Dashboard: **Clear** activity feed. Profile: Yes/No answers can be cleared by clicking the selected option again.
- Onboarding: separate GitHub and portfolio fields; larger removable resume chips.
- Skill dictionary expanded beyond tech (finance & accounting, HR, sales & marketing, operations & supply chain, mechanical/civil/electrical engineering, healthcare, education) with proper display names (AutoCAD, SAP FICO, VLOOKUP, GD&T…).
- `scripts/e2e.js` end-to-end suite and `docs/TESTING.md`; screenshots in `docs/screenshots/`.

### Changed
- Installer trimmed to ~115 MB by excluding pdf.js viewer assets and its optional native canvas renderer (not needed for text extraction).

## [1.0.0] — 2026-10-04

First release.

### Added
- **Job search** across 19 free sources in parallel, plus 9 keyed sources (JSearch ×2, Adzuna, Jooble, Reed, USAJOBS, Careerjet, SerpApi, Findwork) and 729 verified company career boards on Greenhouse, Lever, Ashby, Workable, SmartRecruiters and Recruitee. Cross-source de-duplication and location aliases (Bengaluru ↔ Bangalore, NYC, NCR…).
- **Directory of 252 job platforms** with deep-linked searches (India, US, UK, EU, remote, freelance, government, "hidden job" Google ATS searches).
- **Parallel campaigns**: one per role, each with its own resume, filters, schedule, minimum match score and daily cap; modes *Review queue*, *Fill, I submit* and *Full autopilot*.
- **Multiple resumes** with role tags, automatic best-resume selection per job, and per-resume interview-rate analytics.
- **Match scoring** with title/skills/experience/location/freshness breakdown, matched and missing skills, ghost-job and scam flags.
- **Auto-apply engine** (Playwright driving the user's own Edge/Chrome): Greenhouse, Lever, Ashby, Workable, SmartRecruiters, Recruitee adapters plus a generic form filler; assisted-only mode for LinkedIn/Indeed/Naukri/Glassdoor/Workday.
- **13-section profile** and a deterministic answerer for screening questions; **Answer bank** memory; unknown questions are never guessed.
- **AI studio** (bring-your-own Anthropic key): ATS score and tailoring, cover letters, interview prep, recruiter outreach, resume → profile parsing.
- **Application tracker**: drag-and-drop board, table, notes, follow-up reminders, proof screenshots, CSV and JSON export.
- **Licensing**: Free / 7-day trial / Pro / Sprint / Lifetime; offline Ed25519 keys and Dodo Payments online activation with offline grace.
- **Onboarding wizard**, system tray (campaigns keep running when the window is closed), Windows notifications, start-with-Windows option.
- NSIS installer via electron-builder; auto-update wiring via electron-updater.

### Safety
- Review-first defaults, daily caps, ≤ 2 applications per company per 30 days, no CAPTCHA solving, no automated login, dry-run mode that cannot submit.

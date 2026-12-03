# Offerglide — status (v1.11.0)

**Desktop app:** Windows installer (~115 MB, per-user NSIS install), built with `npm run dist` on Windows. The product was renamed from ApplyPilot to Offerglide in 1.11.0 and the installer has not been rebuilt since: the last build is still `release/ApplyPilot-Setup-1.10.2.exe`, and the next `npm run dist` on Windows produces `release/Offerglide-Setup-1.11.0.exe`. It also runs from source on macOS (`npm start`, Node.js 24+); there is no packaged macOS build.

**Automated tests (3 Dec 2026, macOS, v1.11.0):** desktop E2E 76/76, phone↔desktop sync 13/13, core 12/12, feature units 36/36, engine self-test 9/9, cloud server and vault crypto 112/112, mobile PWA 36/36, browser helper 12/12, extension 76/76 + 44/44, phone autofill 22/22. See [TESTING.md](TESTING.md).

**Cloud (phone & web):** built and tested locally. It isn't deployed yet: you need a host, a domain and a Google OAuth client ID. Steps are in [web/README.md](../web/README.md).

**Browser extension:** v1.2.0, shipped with the desktop app. It autofills in your own Chrome or Edge, pairs with the desktop app, and powers "Apply in browser" for the web app ([EXTENSION.md](EXTENSION.md), [WEB-BRIDGE.md](WEB-BRIDGE.md)).

## Verified working (tested end-to-end in the real app)
- Onboarding wizard → resume import (name, email, phone, links, years, skills) → profile → first campaign → 7-day Pro trial.
- Live search across 46 connectors: 16 free sources, 21 ATS/career-page connectors (766 verified company boards) and 9 optional keyed sources. Searches run in parallel, duplicates are removed across sources, and every job gets an explainable match score.
- Entry-level searches: "Graduate Engineer Trainee" in India returns about 70 unique jobs from 9 sources (Amazon, Greenhouse, Workable, Ashby, Lever, SmartRecruiters, Eightfold, jobdata, We Work Remotely) with no source errors (2 Dec 2026). Before 1.10.2 the same search returned 1 job.
- Campaign in review-queue mode: search → score → up to 50 ranked matches queued with the right resume.
- Auto-apply engine on real Greenhouse, Lever and Ashby forms, several applications in parallel:
  - Resume uploaded and fields filled per form.
  - Unknown questions saved to the Answer bank.
  - Each job handed to the user as "Needs you" without blocking the campaign.
  - Nothing was submitted during testing.
- Web app "Apply in browser" through the extension, with review before submit.
- Licensing:
  - Offline Ed25519 keys activate; tampered keys are rejected.
  - A bogus key sent to the live Dodo Payments API returns "License key not found."
  - Removing a key falls back to the trial or Free plan.
- AI request path for all models; errors map to clear messages. A real call still needs the user's own Anthropic key.
- The packaged Windows `.exe` boots for a fresh user, finds Edge, loads all connectors, 766 company boards and 838 platforms, and runs live searches.

## Before you sell
1. Create Dodo Payments products and paste the checkout links into `src/config.js` (see [SELLING.md](SELLING.md)).
2. Back up `keys/license-private.pem` somewhere safe (git-ignored, never shipped).
3. Optional: a code-signing certificate, or publish via the Microsoft Store, to avoid the SmartScreen warning.
4. Optional: add a GitHub `publish` block for auto-updates.

## Before launch (created by the rename to Offerglide)
1. Register `offerglide.com`, plus `app.offerglide.com` for the cloud server.
2. Set up the `support@offerglide.com` mailbox (used in the privacy policy, terms and store listings).
3. Create the Google OAuth client for the Android app `com.offerglide.app` (and the iOS bundle ID).
4. Name the Dodo Payments products "Offerglide …" so receipts and checkout match the brand.
5. Reserve the name "Offerglide" on the Microsoft Store, Chrome Web Store, Google Play and the App Store.
6. Run a trademark search before launch: IP India (classes 9 and 42) and, if you sell abroad, USPTO and WIPO.

## Known limitations
- Real AI output was not tested here (no API key on the test machine).
- Auto-submit is limited to Greenhouse, Lever, Ashby, Workable, SmartRecruiters and Recruitee. The other ATS connectors (Workday, BambooHR, Personio and others) are search plus assisted filling.
- SmartRecruiters forms are often behind DataDome bot protection, so they're handed to the user.
- Multi-page wizards (Workday) are pre-filled one page at a time.
- Free sources' coverage varies by query. Remotive's public API now returns very few jobs; jobdata's free tier is about 10 requests/hour and one-word titles. Rise's API currently answers 504 (shown as "busy").
- Workday throttles bursts per data centre; a search right after many others may show Workday as "busy" for a few minutes. Darwinbox and Breezy portals block automated requests, so they have no bundled companies.
- Most Indian graduate-engineer-trainee hiring (L&T, Tata, Mahindra and other manufacturers) happens on SAP SuccessFactors, Taleo or the company's own site, which Offerglide doesn't search. For those and for Naukri, LinkedIn and Indeed listings, add the free Adzuna, Jooble, Careerjet or JSearch keys (Settings → Job sources), or use the Job platforms directory.
- LinkedIn, Indeed and Naukri are assisted-only by design (their terms forbid bots). For LinkedIn and Indeed listings, add a JSearch key.
- Some India unicorns (PhonePe, Zepto, Flipkart, Dream11) use their own career sites, not a supported ATS.
- macOS: runs from source only; the Android build script is Windows-only.

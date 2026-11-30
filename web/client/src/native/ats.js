// ATS detection and application-URL resolution, shared by the native layer (src/native/inapp.js)
// and the injected auto-fill engine (web/mobile-autofill builds it into autofill.bundle.js).
// Ported from electron/apply/engine.js (pickAdapter) and electron/apply/adapters/*.js (resolveUrl).
//
// Keep this file free of imports and DOM access: web/mobile-autofill/build.mjs concatenates it
// into the in-page script with the `export` keywords stripped.

/** ATSs where autopilot may submit (after the cancel window, all required answered, no CAPTCHA). */
export const AUTO_SUBMIT_ATS = ['greenhouse', 'lever', 'ashby', 'workable', 'smartrecruiters', 'recruitee'];
/** Sites we only ever pre-fill: the user always submits. */
export const ASSISTED_ATS = ['linkedin', 'indeed', 'naukri', 'glassdoor', 'workday'];
/** Every ATS the in-page engine has specific handling for. */
export const KNOWN_ATS = [...AUTO_SUBMIT_ATS, 'teamtailor'];

// Matched against the parsed hostname (exact host or a subdomain of it), never a substring of the whole URL,
// so "https://evil.example/apply?r=lever.co/" is not Lever. A pattern ending in '.' matches any public suffix
// ("indeed." -> indeed.com, indeed.co.in, in.indeed.com).
const ATS_HOSTS = [
  ['greenhouse', ['greenhouse.io']],
  ['lever', ['lever.co']],
  ['ashby', ['ashbyhq.com']],
  ['workable', ['workable.com']],
  ['smartrecruiters', ['smartrecruiters.com']],
  ['recruitee', ['recruitee.com']],
  ['teamtailor', ['teamtailor.com']],
  ['workday', ['myworkdayjobs.com', 'workday.com']],
  ['linkedin', ['linkedin.com']],
  ['indeed', ['indeed.']],
  ['naukri', ['naukri.com']],
  ['glassdoor', ['glassdoor.']],
];

export function isHttpUrl(u) { return typeof u === 'string' && /^https?:\/\/[^\s]+$/i.test(u); }

function hostOfUrl(u) {
  try { const p = new URL(String(u || '')); return /^https?:$/.test(p.protocol) ? p.hostname.toLowerCase().replace(/\.$/, '') : ''; } catch { return ''; }
}
function hostIs(host, pat) {
  if (!host) return false;
  if (pat.endsWith('.')) {
    const labels = host.split('.');
    const i = labels.lastIndexOf(pat.slice(0, -1));
    return i >= 0 && labels.length - i >= 2 && labels.length - i <= 3;
  }
  return host === pat || host.endsWith(`.${pat}`);
}

/** The ATS that actually serves a page, from its URL's hostname alone (job data is never consulted). */
export function atsOfPage(url) {
  const host = hostOfUrl(url);
  for (const [id, pats] of ATS_HOSTS) if (pats.some((p) => hostIs(host, p))) return id;
  return 'generic';
}

/** Same precedence as the desktop pickAdapter: a known job.ats wins, then the URL's host. Picks the filling adapter only. */
export function detectAts(job, url) {
  const ats = job && job.ats ? String(job.ats).toLowerCase() : '';
  if (ats && (KNOWN_ATS.includes(ats) || ASSISTED_ATS.includes(ats))) return ats;
  const u = String(url || (job && (job.applyUrl || job.url)) || '');
  const byHost = atsOfPage(u);
  if (byHost !== 'generic') return byHost;
  if (/[?&]gh_jid=/i.test(u)) return 'greenhouse';
  return 'generic';
}

export function canAutoSubmit(ats) { return AUTO_SUBMIT_ATS.includes(ats) && !ASSISTED_ATS.includes(ats); }

/** Auto-submit only when the page really is that allow-listed ATS, decided from the page's own URL. */
export function canAutoSubmitOn(ats, pageUrl) { return canAutoSubmit(ats) && atsOfPage(pageUrl) === ats; }

// ---------------------------------------------------------------- Greenhouse
export function parseGreenhouse(url, job) {
  const meta = (job && job.atsMeta) || {};
  let token = meta.boardToken || meta.board || meta.token || meta.company || null;
  let id = meta.jobId || meta.id || null;
  try {
    const u = new URL(url);
    let m = /^\/([^/]+)\/jobs\/(\d+)/.exec(u.pathname);
    if (/greenhouse\.io$/.test(u.hostname) && m && m[1] !== 'embed') { token = m[1]; id = m[2]; }
    if (/greenhouse\.io$/.test(u.hostname) && /\/embed\/job_app/.test(u.pathname)) {
      token = u.searchParams.get('for') || token; id = u.searchParams.get('token') || id;
    }
    if (u.searchParams.get('gh_jid')) id = u.searchParams.get('gh_jid');
    m = /\/v1\/boards\/([^/]+)\/jobs\/(\d+)/.exec(u.pathname);
    if (m) { token = m[1]; id = m[2]; }
  } catch { /* not a URL */ }
  if (!id && job && /^\d+$/.test(String(job.externalId || ''))) id = String(job.externalId);
  return { token, id };
}

/** The Greenhouse-hosted embeddable form: never redirects away to a company careers site. */
export function greenhouseFormUrl(token, id, job) {
  const host = job && job.atsMeta && job.atsMeta.region === 'eu' ? 'job-boards.eu.greenhouse.io' : 'job-boards.greenhouse.io';
  return `https://${host}/embed/job_app?for=${encodeURIComponent(token)}&token=${encodeURIComponent(id)}`;
}

// ---------------------------------------------------------------- per-ATS form URLs
const RESOLVERS = {
  greenhouse(job, url) {
    const { token, id } = parseGreenhouse(url, job);
    return token && id ? greenhouseFormUrl(token, id, job) : url;
  },
  lever(job, url) {
    const m = /^(https?:\/\/jobs\.(?:eu\.)?lever\.co\/[^/?#]+\/[0-9a-f-]{36})/i.exec(url);
    return m ? `${m[1]}/apply` : url;
  },
  ashby(job, url) {
    const m = /^(https?:\/\/jobs\.ashbyhq\.com\/[^/?#]+\/[0-9a-f-]{36})/i.exec(url);
    return m ? `${m[1]}/application` : url;
  },
  workable(job, url) {
    let m = /^https?:\/\/apply\.workable\.com\/j\/([A-Z0-9]+)/i.exec(url);
    if (m) return `https://apply.workable.com/j/${m[1]}/apply`;
    m = /^https?:\/\/apply\.workable\.com\/([^/?#]+)\/j\/([A-Z0-9]+)/i.exec(url);
    if (m) return `https://apply.workable.com/${m[1]}/j/${m[2]}/apply/`;
    m = /^https?:\/\/([^.]+)\.workable\.com\/j(?:obs)?\/([A-Z0-9]+)/i.exec(url);
    if (m && m[1] !== 'apply' && m[1] !== 'www') return `https://apply.workable.com/${m[1]}/j/${m[2]}/apply/`;
    return url;
  },
  smartrecruiters(job, url) {
    const meta = (job && job.atsMeta) || {};
    const company = meta.company || meta.companyIdentifier || (/smartrecruiters\.com\/([^/?#]+)\//i.exec(url) || [])[1];
    const uuid = meta.uuid || meta.publicationId || null;
    if (company && uuid && !/oneclick-ui/.test(url)) return `https://jobs.smartrecruiters.com/oneclick-ui/company/${company}/publication/${uuid}?dcr_ci=${company}`;
    return url;
  },
  recruitee(job, url) {
    const m = /^(https?:\/\/[^/]+\/o\/[^/?#]+)\/?(?:[?#].*)?$/i.exec(url);
    return m ? `${m[1]}/c/new` : url;
  },
};

/** The URL the in-app browser should open for a job (the form itself where we know where it lives). */
export function resolveApplyUrl(job) {
  const url = (job && (job.applyUrl || job.url)) || '';
  const ats = detectAts(job, url);
  const r = RESOLVERS[ats];
  try { return r ? r(job || {}, url) : url; } catch { return url; }
}

// Every customer gets a subdomain here, so the full hostname is the "site": one company's github.io
// page never makes another company's github.io page trusted.
const SHARED_HOSTING = ['github.io', 'vercel.app', 'netlify.app', 'herokuapp.com', 'myshopify.com', 'pages.dev', 'web.app', 'firebaseapp.com'];

/** Approximate registrable domain ("boards.greenhouse.io" -> "greenhouse.io", "x.co.uk" -> "x.co.uk"). */
export function siteOf(hostOrUrl) {
  let h = String(hostOrUrl || '').toLowerCase();
  try { if (/^https?:/.test(h)) h = new URL(h).hostname; } catch { return ''; }
  h = h.replace(/\.$/, '');
  if (SHARED_HOSTING.some((s) => h.endsWith(`.${s}`))) return h;
  const parts = h.split('.').filter(Boolean);
  if (parts.length <= 2) return parts.join('.');
  const sld = parts[parts.length - 2];
  const two = /^(co|com|org|net|ac|gov|edu)$/.test(sld) && parts[parts.length - 1].length === 2;
  return parts.slice(two ? -3 : -2).join('.');
}

/** Sites an application may legitimately pass through (the engine only injects data on these). */
export const ATS_SITES = ['greenhouse.io', 'lever.co', 'ashbyhq.com', 'workable.com', 'smartrecruiters.com', 'recruitee.com',
  'teamtailor.com', 'myworkdayjobs.com', 'workday.com', 'linkedin.com', 'indeed.com', 'naukri.com', 'glassdoor.com',
  'icims.com', 'jobvite.com', 'bamboohr.com', 'breezy.hr', 'jazzhr.com', 'applytojob.com', 'personio.de', 'personio.com',
  'successfactors.com', 'taleo.net', 'oraclecloud.com', 'rippling.com', 'dover.com', 'wellfound.com'];

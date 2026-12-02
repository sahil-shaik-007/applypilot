// Shared helpers for job-source connectors.
//
// Every connector module exports:
//   { id, name, kind: 'api' | 'ats' | 'feed', requiresKeys: [settingKey...], homepage,
//     async search({ query, location, remote, limit }, ctx) -> Job[] }
// ctx = { keys: { [settingKey]: string }, companies: {...}, log: (msg) => void }
//
// Normalized Job shape (use makeJob to build one):
// { id, source, externalId, title, company, companyLogo, location, remote, employmentType,
//   salaryMin, salaryMax, salaryCurrency, salaryText, description, url, applyUrl,
//   ats, atsMeta, tags, postedAt }

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36 ApplyPilot/1.0';

async function fetchJson(url, opts = {}) {
  const res = await fetch(url, {
    ...opts,
    headers: { 'User-Agent': UA, Accept: 'application/json', ...(opts.headers || {}) },
    signal: opts.signal || AbortSignal.timeout(opts.timeout || 20000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url.split('?')[0]}`);
  return res.json();
}

async function fetchText(url, opts = {}) {
  const res = await fetch(url, {
    ...opts,
    headers: { 'User-Agent': UA, ...(opts.headers || {}) },
    signal: opts.signal || AbortSignal.timeout(opts.timeout || 20000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url.split('?')[0]}`);
  return res.text();
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" };

function htmlToText(html) {
  if (!html) return '';
  return String(html)
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&')
    .replace(/<\s*(br|\/p|\/div|\/li|\/h\d)\s*\/?>/gi, '\n')
    .replace(/<li[^>]*>/gi, '• ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&(#?\w+);/g, (m, e) => ENTITIES[e] ?? (e[0] === '#' ? String.fromCharCode(parseInt(e.slice(1), 10)) : m))
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n\n')
    .trim();
}

// Query words that only say "entry level". Employers word it many ways ("Graduate Engineer Trainee",
// "Engineer Trainee", "GET - Mechanical", "Junior Engineer"), so these words match each other
// instead of all being required.
const ENTRY_WORDS = new Set(['graduate', 'graduates', 'grad', 'grads', 'newgrad', 'trainee', 'trainees', 'fresher', 'freshers',
  'entry', 'junior', 'jr', 'intern', 'interns', 'internship', 'internships', 'apprentice', 'apprentices', 'apprenticeship',
  'campus', 'get', 'gets', 'pget', 'gt', 'nqt', 'beginner']);
const ENTRY_TITLE = /\b(graduates?|grads?|trainees?|freshers?|entry[\s-]*level|junior|jr\.?|interns?|internships?|apprentices?|apprenticeship|campus|university|early[\s-]*careers?|new[\s-]*grads?|nqt|beginners?|0\s*[-–]\s*[12]\s*(?:years?|yrs))\b/i;
// Case-sensitive: "GET" (Graduate Engineer Trainee), not "get"; and the level-one titles large
// employers use for new graduates ("Software Dev Engineer I", "Data Analyst 1", "SDE-1").
const ENTRY_ACRONYM = /\b(GETs?|PGETs?|GTs?)\b|\b(?:Engineer|Developer|Analyst|Scientist|Associate|Technician|Consultant)\s+(?:I|1)\b(?![IV\d.])|\bSDE[\s-]?(?:I|1)\b(?![IV\d])/;
const QUERY_STOP = new Set(['and', 'or', 'the', 'an', 'in', 'at', 'for', 'of', 'with', 'to', 'on', 'job', 'jobs', 'role', 'roles',
  'position', 'positions', 'opening', 'openings', 'vacancy', 'vacancies', 'hiring', 'level', 'career', 'careers', 'early', 'new', 'program', 'programme']);

/** Splits a search into role words (all must match) and entry-level words (any synonym matches). */
function queryTerms(query) {
  const words = String(query || '').toLowerCase().split(/[^a-z0-9+#.]+/).filter((w) => w.length > 1);
  const entry = words.filter((w) => ENTRY_WORDS.has(w));
  const role = words.filter((w) => !ENTRY_WORDS.has(w) && !QUERY_STOP.has(w));
  // One word for APIs that only accept a single keyword: the most specific one.
  const anchor = role.slice().sort((a, b) => b.length - a.length)[0] || entry.find((w) => /trainee|graduate|intern|apprentice|fresher/.test(w)) || entry[0] || '';
  return { words, role, entry, anchor, roleQuery: role.join(' ') };
}

function wordIn(text, w) {
  if (text.includes(w)) return true;
  // "engineering" in the query also matches "Engineer" in the title
  return w.length >= 6 && text.split(/[^a-z0-9+#.]+/).some((t) => t.length >= 5 && w.startsWith(t));
}

function isEntryLevel(job) {
  const t = `${job.title || ''} ${(job.tags || []).join(' ')}`;
  return ENTRY_TITLE.test(t) || ENTRY_ACRONYM.test(job.title || '');
}

// Relevance test: every role word of the query must appear in the title (or in title + tags), and
// when the query asks for an entry-level role, the posting must be one by any of its usual names.
function matchesQuery(job, query) {
  if (!query) return true;
  const { words, role, entry } = queryTerms(query);
  if (!words.length) return true;
  if (entry.length && !isEntryLevel(job)) return false;
  if (!role.length) return entry.length > 0;
  // "GET" / "PGET" are Graduate / Post-Graduate Engineer Trainee
  const title = `${job.title || ''}${/\bP?GETs?\b/.test(job.title || '') ? ' graduate engineer trainee' : ''}`.toLowerCase();
  if (role.every((w) => wordIn(title, w))) return true;
  const hay = `${title} ${(job.tags || []).join(' ')}`.toLowerCase();
  return role.every((w) => wordIn(hay, w));
}

// City / region aliases so "Bengaluru" also matches "Bangalore", "NYC" matches "New York", etc.
const LOC_ALIASES = [
  ['bengaluru', 'bangalore', 'blr'], ['mumbai', 'bombay', 'navi mumbai'], ['gurugram', 'gurgaon'], ['chennai', 'madras'], ['kolkata', 'calcutta'],
  ['delhi', 'new delhi', 'ncr', 'noida', 'gurugram', 'gurgaon'], ['hyderabad', 'secunderabad'], ['pune', 'poona'], ['kochi', 'cochin'], ['thiruvananthapuram', 'trivandrum'],
  ['india', 'in', 'ind'], ['new york', 'nyc', 'ny'], ['san francisco', 'sf', 'bay area'], ['los angeles', 'la'], ['united states', 'usa', 'us', 'america'],
  ['united kingdom', 'uk', 'england', 'london'], ['germany', 'deutschland', 'berlin', 'munich'], ['uae', 'dubai', 'united arab emirates', 'abu dhabi'],
  ['singapore', 'sg'], ['netherlands', 'amsterdam'], ['canada', 'toronto', 'vancouver'],
];
function expandLocation(p) {
  const out = new Set([p]);
  for (const group of LOC_ALIASES) if (group.includes(p)) group.forEach((g) => out.add(g));
  return [...out];
}
function locIncludes(hay, term) {
  const esc = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^a-z])${esc}([^a-z]|$)`).test(hay);
}

function matchesLocation(job, location, remote) {
  if (remote === 'remote' && !job.remote) return false;
  if (remote === 'onsite' && job.remote) return false;
  if (!location) return true;
  const loc = location.toLowerCase().trim();
  if (['anywhere', 'worldwide', 'any'].includes(loc)) return true;
  const jl = (job.location || '').toLowerCase();
  if (!jl) return !!job.remote;
  if (/^remote$/.test(loc)) return !!job.remote;
  return loc.split(/[,/]/).map((s) => s.trim()).filter(Boolean).some((p) => expandLocation(p).some((t) => locIncludes(jl, t))) ||
    (job.remote && /anywhere|worldwide|global/.test(jl));
}

function httpUrl(u) {
  if (typeof u !== 'string' || !u) return '';
  try {
    const p = new URL(u.trim());
    return p.protocol === 'http:' || p.protocol === 'https:' ? u.trim() : '';
  } catch { return ''; }
}

function makeJob(source, j) {
  const externalId = String(j.externalId ?? j.url ?? Math.random());
  j = { ...j, url: httpUrl(j.url), applyUrl: httpUrl(j.applyUrl) };
  return {
    id: `${source}:${externalId}`,
    source,
    externalId,
    title: (j.title || '').trim(),
    company: (j.company || '').trim(),
    companyLogo: j.companyLogo || null,
    location: (j.location || '').trim(),
    remote: !!j.remote || /remote|anywhere|worldwide/i.test(j.location || ''),
    employmentType: j.employmentType || null,
    salaryMin: j.salaryMin ?? null,
    salaryMax: j.salaryMax ?? null,
    salaryCurrency: j.salaryCurrency || null,
    salaryText: j.salaryText || null,
    description: (j.description || '').slice(0, 12000),
    url: j.url || j.applyUrl || '',
    applyUrl: j.applyUrl || j.url || '',
    ats: j.ats || detectAts(j.applyUrl || j.url || ''),
    atsMeta: j.atsMeta || null,
    tags: j.tags || [],
    postedAt: j.postedAt ? new Date(j.postedAt).toISOString() : null,
  };
}

// Matched against the parsed hostname only, so an ATS name in a path or query string never counts.
const ATS_HOSTS = {
  greenhouse: ['greenhouse.io'],
  lever: ['lever.co'],
  ashby: ['ashbyhq.com'],
  workable: ['workable.com'],
  smartrecruiters: ['smartrecruiters.com'],
  recruitee: ['recruitee.com'],
  workday: ['myworkdayjobs.com', 'myworkdaysite.com'],
  linkedin: ['linkedin.com'],
  naukri: ['naukri.com'],
};

function hostOf(url) {
  try {
    const p = new URL(String(url || ''));
    return p.protocol === 'http:' || p.protocol === 'https:' ? p.hostname.toLowerCase() : '';
  } catch { return ''; }
}

function hostOnAts(ats, url) {
  const host = hostOf(url);
  if (!host) return false;
  if (ats === 'indeed') return /(^|\.)indeed\.(com|co\.[a-z]{2}|com\.[a-z]{2}|[a-z]{2})$/.test(host);
  return (ATS_HOSTS[ats] || []).some((d) => host === d || host.endsWith('.' + d));
}

function detectAts(url) {
  for (const ats of [...Object.keys(ATS_HOSTS), 'indeed']) {
    if (hostOnAts(ats, url)) return ats;
  }
  return null;
}

// Run async fn over items with bounded concurrency; failures are swallowed per item.
async function pool(items, concurrency, fn) {
  const out = [];
  let i = 0;
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (i < items.length) {
      const idx = i++;
      try { out[idx] = await fn(items[idx], idx); } catch { out[idx] = null; }
    }
  });
  await Promise.all(workers);
  return out;
}

module.exports = { UA, fetchJson, fetchText, htmlToText, matchesQuery, queryTerms, isEntryLevel, matchesLocation, makeJob, detectAts, hostOnAts, httpUrl, ATS_HOSTS, pool };

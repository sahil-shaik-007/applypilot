#!/usr/bin/env node
// Merges the worldwide job-portal list (scripts/data/job-portals-worldwide.json, converted from
// job_portals_worldwide_1.xlsx) into electron/data/platforms.json, the in-app Job platforms directory.
//   node scripts/import-portals.js            # check each new site is reachable, then add it
//   node scripts/import-portals.js --dry-run  # report only
// Sites already in the directory (same host) are left as they are. A new site is added unless its
// homepage is gone (404/410, DNS or TLS failure); bot walls (403/429/503) count as alive.
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'electron', 'data', 'platforms.json');
const SRC = path.join(__dirname, 'data', 'job-portals-worldwide.json');
const DRY = process.argv.includes('--dry-run');
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';

const hostOf = (u) => { try { return new URL(/^https?:/i.test(u) ? u : `https://${u}`).hostname.replace(/^www\d?\./, '').toLowerCase(); } catch { return ''; } };
const slug = (s) => String(s).toLowerCase().normalize('NFKD').replace(/[^\w\s-]/g, '').replace(/[\s_-]+/g, '-').replace(/^-|-$/g, '').slice(0, 48) || 'site';

function regionOf(p) {
  if (p.sheet === 'India') return 'india';
  const c = String(p.country || '').toLowerCase();
  switch (p.region) {
    case 'Global': return 'global';
    case 'India': return 'india';
    case 'North America': return /canada/.test(c) ? 'canada' : 'us';
    case 'UK & Ireland': return 'uk';
    case 'Europe': return 'europe';
    case 'Middle East': return 'middle-east';
    case 'Africa': return 'africa';
    case 'Latin America': return 'latam';
    case 'Oceania': return 'australia';
    case 'Asia-Pacific': return /australia|new zealand/.test(c) ? 'australia' : 'asia';
    default: return 'asia';
  }
}

const CATEGORY = {
  General: 'general', Aggregator: 'aggregator', Tech: 'tech', Startup: 'startup', Campus: 'fresher-internship', Remote: 'remote',
  Freelance: 'freelance', NGO: 'nonprofit', Women: 'diversity', Executive: 'executive', Management: 'executive',
  Govt: 'government', PSU: 'government', 'State PSC': 'government', 'State Govt': 'government', Defence: 'government',
  'Government Research': 'government', Exams: 'government',
  Healthcare: 'healthcare', Pharma: 'healthcare', Pharmacy: 'healthcare', Nursing: 'healthcare', Diagnostics: 'healthcare',
  'Clinical Research': 'healthcare', 'Medical Devices': 'healthcare',
  Banking: 'finance', Finance: 'finance', Insurance: 'finance', Fintech: 'finance',
  'Company Careers': 'company-careers',
  Engineering: 'engineering', Mechanical: 'engineering', Electrical: 'engineering', Civil: 'engineering', Construction: 'engineering',
  Automotive: 'engineering', Power: 'engineering', Chemicals: 'engineering', 'Skilled Trades': 'engineering',
  Academia: 'education', Education: 'education',
};

function tipOf(p, name) {
  const where = p.country && !/^global$/i.test(p.country) ? `${p.country}: ` : '';
  const t = p.type;
  let tip;
  if (t === 'Company Careers') tip = `${name}'s own careers site; look for graduate, trainee and campus programmes there.`;
  else if (t === 'PSU') tip = `${where}public-sector recruitment, including Graduate / Management Trainee (GET, MT) intakes, often through GATE.`;
  else if (t === 'State PSC') tip = `${where}state public service commission exams and recruitment notices.`;
  else if (/Govt|Government|Exams/.test(t)) tip = `${where}government recruitment notices; apply on the official portal only.`;
  else if (t === 'Defence') tip = `${where}defence recruitment (officer and technical entries).`;
  else if (t === 'Campus') tip = `${where}campus, fresher and internship openings.`;
  else if (CATEGORY[t] === 'engineering') tip = `${where}${t.toLowerCase()} and engineering jobs, including graduate trainee roles.`;
  else if (CATEGORY[t] === 'healthcare') tip = `${where}${t.toLowerCase()} jobs.`;
  else if (CATEGORY[t] === 'finance') tip = `${where}${t.toLowerCase()} and financial-services jobs.`;
  else tip = `${where}${String(t || 'general').toLowerCase()} job site.`;
  if (p.bestFor === 'Freshers') tip += ' Good for freshers and recent graduates.';
  if (p.bestFor === 'Experienced') tip += ' Mostly experienced roles.';
  return tip.charAt(0).toUpperCase() + tip.slice(1);
}

// Browsers fetch missing intermediate certificates themselves (Node doesn't), and slow government
// servers time out from abroad; neither means the site is gone.
const BROWSER_OK = /UNABLE_TO_VERIFY_LEAF_SIGNATURE|UNABLE_TO_GET_ISSUER_CERT|SELF_SIGNED_CERT_IN_CHAIN|CONNECT_TIMEOUT|TimeoutError|AbortError|HEADERS_TIMEOUT/;

async function probe(url) {
  for (const method of ['HEAD', 'GET']) {
    try {
      const res = await fetch(url, { method, redirect: 'follow', headers: { 'User-Agent': UA, Accept: 'text/html,*/*' }, signal: AbortSignal.timeout(20000) });
      if (res.status === 404 || res.status === 410) return { ok: false, why: `HTTP ${res.status}` };
      if (method === 'HEAD' && (res.status === 405 || res.status === 501)) continue;
      return { ok: true, status: res.status };
    } catch (e) {
      const why = (e.cause && e.cause.code) || e.name || e.message;
      if (method === 'GET') return BROWSER_OK.test(why) ? { ok: true, why } : { ok: false, why };
    }
  }
  return { ok: true };
}

// A wrong careers path (404) on a live company site falls back to the site's homepage.
async function alive(url) {
  const r = await probe(url);
  if (r.ok || !/HTTP 40[4]|HTTP 410/.test(r.why)) return r;
  const home = new URL(url).origin;
  if (home === url.replace(/\/$/, '')) return r;
  const h = await probe(home);
  return h.ok ? { ok: true, url: home } : r;
}

async function pool(items, n, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const k = i++; await fn(items[k], k); } }));
}

(async () => {
  const platforms = JSON.parse(fs.readFileSync(OUT, 'utf8'));
  const src = JSON.parse(fs.readFileSync(SRC, 'utf8'));
  const hosts = new Set(platforms.map((p) => hostOf(p.url)));
  const ids = new Set(platforms.map((p) => p.id));
  const fresh = [];
  for (const p of src) {
    const h = hostOf(p.url);
    if (!h || hosts.has(h)) continue;
    hosts.add(h);
    const name = String(p.portal).replace(/^Company Careers:\s*/i, '').trim();
    let id = slug(name);
    while (ids.has(id)) id = `${id}-${p.sheet === 'India' ? 'in' : slug(p.country || 'x').slice(0, 6)}`;
    ids.add(id);
    const url = /^https?:/i.test(p.url) ? p.url : `https://${p.url}`;
    fresh.push({
      id, name, url, searchUrl: null, remoteSearchUrl: null,
      region: regionOf(p), category: CATEGORY[p.type] || 'other',
      applyStyle: 'external', free: true,
      popularity: p.type === 'Aggregator' || (p.region === 'Global' && p.type === 'General') ? 3 : 2,
      notes: tipOf(p, name),
    });
  }
  const dropped = [];
  const kept = [];
  let done = 0;
  await pool(fresh, 12, async (p) => {
    const r = await alive(p.url);
    if (r.ok && r.url) { p.url = r.url; p.notes += ' (Careers link is on the homepage.)'; }
    if (r.ok) kept.push(p); else dropped.push(`${p.name} (${p.url}): ${r.why}`);
    if (++done % 100 === 0) console.log(`  checked ${done}/${fresh.length}`);
  });
  console.log(`${src.length} rows · ${fresh.length} new sites · ${kept.length} reachable · ${dropped.length} dropped`);
  if (dropped.length) console.log(`Dropped (gone or unreachable):\n  ${dropped.join('\n  ')}`);
  if (DRY) return console.log('Dry run: platforms.json not written.');
  const order = new Map(fresh.map((p, i) => [p.id, i]));
  kept.sort((a, b) => order.get(a.id) - order.get(b.id));
  fs.writeFileSync(OUT, `${JSON.stringify([...platforms, ...kept], null, 2)}\n`);
  console.log(`Wrote ${path.relative(ROOT, OUT)}: ${platforms.length} → ${platforms.length + kept.length} platforms`);
})();

#!/usr/bin/env node
// Rebuilds docs/JOB_PLATFORMS.md from electron/data/platforms.json, so the doc always matches the
// directory shipped in the app.   node scripts/build-platforms-doc.js
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const platforms = require(path.join(ROOT, 'electron', 'data', 'platforms.json'));
const OUT = path.join(ROOT, 'docs', 'JOB_PLATFORMS.md');

const REGIONS = [
  ['global', 'Global', 'London'], ['india', 'India', 'Bangalore'], ['us', 'United States', 'New York'], ['uk', 'United Kingdom', 'London'],
  ['europe', 'Europe', 'Berlin'], ['canada', 'Canada', 'Toronto'], ['australia', 'Australia & New Zealand', 'Sydney'],
  ['middle-east', 'Middle East & North Africa', 'Dubai'], ['asia', 'Asia', 'Singapore'], ['latam', 'Latin America', 'Mexico City'], ['africa', 'Africa', 'Nairobi'],
];
const CATEGORIES = [
  ['general', 'General'], ['aggregator', 'Aggregator'], ['tech', 'Tech'], ['remote', 'Remote'], ['startup', 'Startup'], ['freelance', 'Freelance'],
  ['fresher-internship', 'Freshers & Internships'], ['government', 'Government'], ['company-careers', 'Company careers'],
  ['engineering', 'Engineering & manufacturing'], ['healthcare', 'Healthcare & pharma'], ['finance', 'Finance & banking'],
  ['education', 'Education & research'], ['executive', 'Executive'], ['design', 'Design'], ['ai-ml', 'AI / ML'], ['web3', 'Web3'],
  ['nonprofit', 'Non-profit'], ['diversity', 'Diversity'], ['ats-search', 'ATS search trick'], ['other', 'Other'],
];
const APPLY = { 'easy-apply': 'Easy apply', external: 'External', mixed: 'Mixed' };
const anchor = (s) => s.toLowerCase().replace(/[^\w\s-]/g, '').trim().replace(/\s/g, '-');
const cell = (s) => String(s || '').replace(/\|/g, '\\|').replace(/\n/g, ' ');
const fill = (tpl, loc) => tpl.replace('{q}', encodeURIComponent('data analyst')).replace('{loc}', encodeURIComponent(loc));

const withSearch = platforms.filter((p) => p.searchUrl).length;
const withRemote = platforms.filter((p) => p.remoteSearchUrl).length;
const used = REGIONS.filter(([id]) => platforms.some((p) => p.region === id));
const lines = [
  '# Job Search Platforms Directory',
  '',
  "The full list of job sites Offerglide can open for you. Type a role (for example *data analyst*) and a location once, and Offerglide opens the same search on every site you pick and keeps track of which ones you've used.",
  '',
  `**${platforms.length} platforms** in ${used.length} regions. **${withSearch}** support one-click deep-link search, and **${withRemote}** also have a remote-only search. The India section includes central and state government boards, PSUs (many recruit Graduate Engineer Trainees through GATE), state public service commissions, campus and fresher sites, and the careers sites of large employers.`,
  '',
  '*This file is generated from `electron/data/platforms.json` by `node scripts/build-platforms-doc.js`. To add sites from a spreadsheet, see `scripts/import-portals.js`.*',
  '',
  '## How to read this table',
  '',
  "- **Search**: a sample search for *data analyst* in a typical city for that region. A dash means the site has no public search link (login required, or the URL can't be built from plain text), so Offerglide opens the site's job page instead.",
  "- **Apply**: *Easy apply* means you apply on the platform with a saved profile. *External* means you're sent to the employer's site. *Mixed* means both happen.",
  '- **Free**: whether job seekers can use it without paying. Some free sites also sell optional premium plans.',
  '- **Popularity**: 1 to 5 stars, a rough guide to how many listings and users the site has in its region or niche.',
  '',
  "> **Hidden-job tip:** the *ATS search trick* entries run Google searches limited to the hiring systems companies use for their own career pages (Greenhouse, Lever, Ashby, Workday and others). Many of these jobs never show up on the big boards, so fewer people apply to them. Use Google's *Tools > Past week* filter to see only fresh postings.",
  '',
  '## Contents',
  '',
  ...used.map(([id, name]) => `- [${name}](#${anchor(name)}) (${platforms.filter((p) => p.region === id).length})`),
  '',
];
for (const [id, name, loc] of used) {
  lines.push(`## ${name}`, '');
  const inRegion = platforms.filter((p) => p.region === id);
  const cats = [...CATEGORIES, ...[...new Set(inRegion.map((p) => p.category))].filter((c) => !CATEGORIES.some(([k]) => k === c)).map((c) => [c, c])];
  for (const [cat, label] of cats) {
    const rows = inRegion.filter((p) => p.category === cat)
      .sort((a, b) => (b.popularity || 0) - (a.popularity || 0) || a.name.localeCompare(b.name));
    if (!rows.length) continue;
    lines.push(`### ${label}`, '', '| Platform | Search | Apply | Free | Popularity | Tip |', '|---|---|---|---|---|---|');
    for (const p of rows) {
      const stars = '★'.repeat(p.popularity || 0) + '☆'.repeat(5 - (p.popularity || 0));
      lines.push(`| [${cell(p.name)}](${p.url}) | ${p.searchUrl ? `[try it](${fill(p.searchUrl, loc)})` : '-'} | ${APPLY[p.applyStyle] || 'External'} | ${p.free === false ? 'No' : 'Yes'} | ${stars} | ${cell(p.notes)} |`);
    }
    lines.push('');
  }
}
lines.push(
  '## Staying safe',
  '',
  '- Real employers never charge you for applications, interviews, training or visa processing. If a listing asks for money, leave.',
  "- Don't share bank details or ID documents until you have a written offer you've checked yourself.",
  '- Government and PSU recruitment is announced only on the official site and in the Employment News; ignore "agents" who promise a government job for a fee.',
  '- Sites that look like scams, or links that stop working, can be reported from the Offerglide feedback menu.',
  '',
  `*Last checked: ${new Date().toLocaleString('en-GB', { month: 'long', year: 'numeric' })}. Job sites change their URLs from time to time; Offerglide updates this list with each release.*`,
  '',
);
fs.writeFileSync(OUT, lines.join('\n'));
console.log(`Wrote ${path.relative(ROOT, OUT)}: ${platforms.length} platforms, ${used.length} regions`);

#!/usr/bin/env node
// Verifies the candidate boards in scripts/board-candidates-extra.js against the live ATS, through the
// connector itself, and writes the boards that answer with open jobs to electron/data/boards-extra.json.
//   node scripts/verify-boards.js                 # all ATSs
//   node scripts/verify-boards.js --only workday,keka
//   node scripts/verify-boards.js --dry-run       # report only
//   node scripts/verify-boards.js --only workday --add   # keep current boards, add newly verified ones
// ATSs not re-checked keep their current entries. Requests are paced, since several ATSs rate-limit.
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'electron', 'data', 'boards-extra.json');
const candidates = require('./board-candidates-extra');
const only = ((process.argv[process.argv.indexOf('--only') + 1] || '').startsWith('-') || !process.argv.includes('--only') ? '' : process.argv[process.argv.indexOf('--only') + 1]).split(',').filter(Boolean);
const DRY = process.argv.includes('--dry-run');
// --add keeps the current entries and only adds newly verified boards (useful when a host rate-limits).
const ADD = process.argv.includes('--add');
// Hosts behind Cloudflare / strict rate limits get one request at a time.
const CONCURRENCY = { workday: 1, eightfold: 1, darwinbox: 2, oracle: 1 };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function check(ats, board) {
  const connector = require(path.join(ROOT, 'electron', 'connectors', `${ats}.js`));
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const jobs = await Promise.race([
        connector.search({ query: '', location: '', remote: 'any', limit: 3 }, { keys: {}, companies: { [ats]: [board] }, careerPages: [], log: () => {} }),
        new Promise((_, rej) => setTimeout(() => rej(new Error('timed out')), 60000)),
      ]);
      if (jobs && jobs.length) {
        // Keep the name the ATS itself reports when the candidate had none.
        return { ok: true, board: { ...board, name: board.name || jobs[0].company || board.slug }, sample: jobs[0].title };
      }
      return { ok: false, why: 'no open jobs / not a tenant' };
    } catch (e) {
      if (/429|rate|try again/i.test(e.message) && attempt === 0) { await sleep(15000); continue; }
      return { ok: false, why: e.message.slice(0, 80) };
    }
  }
  return { ok: false, why: 'rate limited' };
}

(async () => {
  let current = {};
  try { current = JSON.parse(fs.readFileSync(OUT, 'utf8')); } catch {}
  const out = { ...current };
  for (const [ats, list] of Object.entries(candidates)) {
    if (only.length && !only.includes(ats)) continue;
    const kept = ADD ? [...(current[ats] || [])] : [];
    const seen = new Set(kept.map((b) => JSON.stringify(b.url || b.host || b.slug).toLowerCase()));
    let i = 0;
    const n = CONCURRENCY[ats] || 6;
    await Promise.all(Array.from({ length: n }, async () => {
      while (i < list.length) {
        const board = list[i++];
        const r = await check(ats, board);
        const label = board.url || board.host || board.slug;
        if (r.ok) {
          const key = JSON.stringify(r.board.url || r.board.host || r.board.slug).toLowerCase();
          if (!seen.has(key)) { seen.add(key); kept.push(r.board); }
          console.log(`  ✔ ${ats.padEnd(12)} ${label}  (${r.sample})`);
        } else if (process.argv.includes('-v')) console.log(`  · ${ats.padEnd(12)} ${label}  ${r.why}`);
        if (n <= 2) await sleep(n === 1 ? 3000 : 1200);
      }
    }));
    kept.sort((a, b) => String(a.name || a.slug).localeCompare(String(b.name || b.slug)));
    out[ats] = kept;
    console.log(`${ats}: ${kept.length}/${list.length} verified`);
  }
  if (DRY) return console.log('Dry run: boards-extra.json not written.');
  fs.writeFileSync(OUT, `${JSON.stringify(out, null, 1)}\n`);
  console.log(`Wrote ${path.relative(ROOT, OUT)} (${Object.entries(out).map(([k, v]) => `${k} ${v.length}`).join(', ')})`);
})();

// Bundesagentur für Arbeit "Jobsuche" — Germany's federal job board (hundreds of thousands of
// openings, many trainee and graduate roles). Keyless: the header value is the public client id the
// agency's own web app uses. https://jobsuche.api.bund.dev
//   GET https://rest.arbeitsagentur.de/jobboerse/jobsuche-service/pc/v6/jobs?was=...&wo=...&size=100&page=N
//   (v4 now answers 403; v6 is current)
const { fetchJson, matchesQuery, matchesLocation, queryTerms, makeJob } = require('./_util');
const { detectCountry, isCountryOnly } = require('./_helpers');

const id = 'arbeitsagentur';
const BASE = 'https://rest.arbeitsagentur.de/jobboerse/jobsuche-service/pc/v6/jobs';
const HEADERS = { 'X-API-Key': 'jobboerse-jobsuche' };

module.exports = {
  id,
  name: 'Bundesagentur für Arbeit (Germany)',
  kind: 'api',
  requiresKeys: [],
  homepage: 'https://www.arbeitsagentur.de/jobsuche',
  regions: ['germany', 'europe'],
  description: "Germany's federal job board: openings across every industry, including many trainee and graduate (Trainee, Berufseinsteiger) roles. Public, no key.",

  async search({ query = '', location = '', remote = 'any', limit = 50 } = {}) {
    const cc = detectCountry(location);
    // Only German (or unspecified / remote) searches can match these postings.
    if (location && cc && cc !== 'de') return [];
    const { role, entry } = queryTerms(query);
    // German postings say "Trainee" and "Ingenieur"; the term search is OR-ish, results are filtered locally.
    const was = [...role, ...(entry.some((w) => /trainee|graduate|fresher|junior|apprentice/.test(w)) ? ['Trainee'] : [])].join(' ') || query;
    const out = [];
    for (let page = 1; page <= 3 && out.length < limit; page++) {
      const params = new URLSearchParams({ size: '100', page: String(page) });
      if (was) params.set('was', was);
      if (location && !(cc && isCountryOnly(location)) && !/^(anywhere|worldwide|any|remote)$/i.test(location.trim())) params.set('wo', location);
      if (remote === 'remote') params.set('arbeitszeit', 'ho'); // home office
      const data = await fetchJson(`${BASE}?${params}`, { headers: HEADERS });
      const rows = Array.isArray(data && data.ergebnisliste) ? data.ergebnisliste : [];
      for (const r of rows) {
        const loc = (r.stellenlokationen || []).map((s) => s.adresse && [s.adresse.ort, s.adresse.region && s.adresse.region.replace(/_/g, ' ').toLowerCase().replace(/\b\w/g, (m) => m.toUpperCase())].filter(Boolean).join(', ')).filter(Boolean);
        const ref = r.referenznummer || r.refnr;
        const job = makeJob(id, {
          externalId: ref,
          title: r.stellenangebotsTitel || r.titel || r.hauptberuf,
          company: r.firma || r.arbeitgeber,
          location: `${loc.slice(0, 3).join('; ') || 'Germany'}, Germany`,
          remote: !!r.homeofficemoeglich,
          employmentType: r.arbeitszeitVollzeit ? 'full-time' : null,
          description: [r.hauptberuf && `Occupation: ${r.hauptberuf}`, (r.alleBerufe || []).length ? `Fields: ${r.alleBerufe.join(', ')}` : '', 'Full description on arbeitsagentur.de (German).'].filter(Boolean).join('\n'),
          url: ref ? `https://www.arbeitsagentur.de/jobsuche/jobdetail/${encodeURIComponent(ref)}` : '',
          tags: [r.stellenangebotsart === 'PRAKTIKUM_TRAINEE' ? 'Trainee' : null, r.hauptberuf, ...(r.alleBerufe || [])].filter(Boolean),
          postedAt: r.datumErsteVeroeffentlichung || (r.veroeffentlichungszeitraum && r.veroeffentlichungszeitraum.von) || null,
        });
        if (!matchesQuery(job, query) || !matchesLocation(job, cc === 'de' && isCountryOnly(location) ? '' : location, remote)) continue;
        out.push(job);
        if (out.length >= limit) break;
      }
      if (rows.length < 100) break;
    }
    return out;
  },
};

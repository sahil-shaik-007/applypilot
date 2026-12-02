// Landing.jobs — curated tech jobs in Portugal and across Europe (many remote), public API. Keyless.
//   GET https://landing.jobs/api/v1/jobs?limit=50&offset=N   (newest first; no server-side search)
const { fetchJson, htmlToText, matchesQuery, matchesLocation, makeJob } = require('./_util');

const id = 'landingjobs';
const COUNTRY = { PT: 'Portugal', ES: 'Spain', DE: 'Germany', NL: 'Netherlands', GB: 'United Kingdom', FR: 'France', IE: 'Ireland', BE: 'Belgium', LU: 'Luxembourg', CH: 'Switzerland', PL: 'Poland', IT: 'Italy', SE: 'Sweden', DK: 'Denmark' };

module.exports = {
  id,
  name: 'Landing.jobs',
  kind: 'api',
  requiresKeys: [],
  homepage: 'https://landing.jobs',
  regions: ['europe', 'remote'],
  description: 'Curated tech jobs in Portugal and the rest of Europe, many remote, with salary ranges. Public API, no key.',

  async search({ query = '', location = '', remote = 'any', limit = 50 } = {}) {
    const out = [];
    for (let offset = 0; offset < 500 && out.length < limit; offset += 50) {
      const rows = await fetchJson(`https://landing.jobs/api/v1/jobs?limit=50&offset=${offset}`);
      if (!Array.isArray(rows) || !rows.length) break;
      for (const r of rows) {
        const company = (/landing\.jobs\/at\/([^/]+)\//.exec(r.url || '') || [])[1];
        const locs = (r.locations || []).map((l) => [l.city, COUNTRY[l.country_code] || l.country_code].filter(Boolean).join(', '));
        const job = makeJob(id, {
          externalId: r.id,
          title: r.title,
          company: company ? company.replace(/-/g, ' ').replace(/\b\w/g, (m) => m.toUpperCase()) : '',
          location: r.remote ? `${locs.join('; ')}${locs.length ? ' / ' : ''}Remote` : locs.join('; '),
          remote: !!r.remote,
          employmentType: r.type || null,
          salaryMin: r.gross_salary_low || null,
          salaryMax: r.gross_salary_high || null,
          salaryCurrency: r.gross_salary_low || r.gross_salary_high ? r.currency_code || 'EUR' : null,
          salaryText: r.gross_salary_low || r.gross_salary_high ? `${r.currency_code || 'EUR'} ${r.gross_salary_low || '?'} - ${r.gross_salary_high || '?'} / year` : null,
          description: htmlToText([r.role_description, r.main_requirements && `Requirements:${r.main_requirements}`, r.nice_to_have && `Nice to have:${r.nice_to_have}`].filter(Boolean).join('\n')),
          url: r.url,
          tags: r.tags || [],
          postedAt: r.published_at || r.created_at || null,
        });
        if (!matchesQuery(job, query) || !matchesLocation(job, location, remote)) continue;
        out.push(job);
        if (out.length >= limit) break;
      }
      if (rows.length < 50) break;
    }
    return out;
  },
};

// Amazon Jobs — every Amazon/AWS opening worldwide (India included), through the public JSON the
// amazon.jobs search page itself loads. Keyless.
//   GET https://www.amazon.jobs/en/search.json?base_query=...&normalized_country_code[]=IND&result_limit=100&offset=N&sort=recent
// base_query is a broad full-text search, so results are filtered locally with the usual matcher.
// Applying needs an Amazon candidate account, so these jobs are assisted-only.
const { fetchJson, htmlToText, matchesQuery, matchesLocation, queryTerms, makeJob } = require('./_util');
const { detectCountry, isCountryOnly } = require('./_helpers');

const id = 'amazon';
const ISO3 = { in: 'IND', gb: 'GBR', us: 'USA', ca: 'CAN', au: 'AUS', nz: 'NZL', de: 'DEU', fr: 'FRA', nl: 'NLD', es: 'ESP', it: 'ITA', pl: 'POL', at: 'AUT', ch: 'CHE', be: 'BEL', ie: 'IRL', pt: 'PRT', sg: 'SGP', ae: 'ARE', za: 'ZAF', br: 'BRA', mx: 'MEX', jp: 'JPN', ph: 'PHL', my: 'MYS', se: 'SWE' };

module.exports = {
  id,
  name: 'Amazon Jobs',
  kind: 'api',
  requiresKeys: [],
  homepage: 'https://www.amazon.jobs',
  regions: ['global', 'india'],
  description: 'All Amazon and AWS openings worldwide, including graduate, intern and student programmes in India. Public, no key.',

  async search({ query = '', location = '', remote = 'any', limit = 50 } = {}) {
    if (remote === 'remote') return []; // Amazon roles are office- or site-based
    const cc = detectCountry(location);
    const iso3 = cc && ISO3[cc];
    const { role, entry } = queryTerms(query);
    // Amazon words entry level as "Engineer I" / "University", not "trainee", so the server search uses
    // the role words only and the entry-level condition is applied locally.
    const base = role.join(' ') || entry.find((w) => /graduate|intern|trainee|apprentice/.test(w)) || entry[0] || query;
    const out = [];
    for (let offset = 0; offset < 300 && out.length < limit; offset += 100) {
      const params = new URLSearchParams({ base_query: base, result_limit: '100', offset: String(offset), sort: 'recent' });
      if (iso3) params.append('normalized_country_code[]', iso3);
      else if (location && !/^(anywhere|worldwide|any)$/i.test(location.trim())) params.set('loc_query', location);
      const data = await fetchJson(`https://www.amazon.jobs/en/search.json?${params}`);
      const rows = Array.isArray(data && data.jobs) ? data.jobs : [];
      for (const r of rows) {
        const posted = Date.parse(r.posted_date);
        const job = makeJob(id, {
          externalId: r.id_icims || r.id,
          title: r.title,
          company: /amazon|aws/i.test(r.company_name || '') || !r.company_name ? 'Amazon' : `Amazon (${r.company_name})`,
          location: r.normalized_location || r.location || '',
          remote: false,
          employmentType: r.job_schedule_type || null,
          description: htmlToText([r.description, r.basic_qualifications && `Basic qualifications:\n${r.basic_qualifications}`, r.preferred_qualifications && `Preferred qualifications:\n${r.preferred_qualifications}`].filter(Boolean).join('\n\n')),
          url: r.job_path ? `https://www.amazon.jobs${r.job_path}` : '',
          applyUrl: r.url_next_step || '',
          tags: [r.job_category, r.job_family, r.business_category === 'studentprograms' ? 'Graduate / student programme' : null].filter(Boolean),
          postedAt: Number.isNaN(posted) ? null : new Date(posted).toISOString(),
        });
        if (!matchesQuery(job, query) || !matchesLocation(job, iso3 && isCountryOnly(location) ? '' : location, remote)) continue;
        out.push(job);
        if (out.length >= limit) break;
      }
      if (rows.length < 100) break;
    }
    return out;
  },
};

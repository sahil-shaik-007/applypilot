// JobTech JobSearch — Sweden's public employment service (Arbetsförmedlingen / Platsbanken), open data.
// Keyless. https://jobsearch.api.jobtechdev.se
//   GET https://jobsearch.api.jobtechdev.se/search?q=...&limit=100&offset=N
const { fetchJson, matchesQuery, matchesLocation, queryTerms, makeJob } = require('./_util');
const { detectCountry, isCountryOnly } = require('./_helpers');

const id = 'jobtech';

module.exports = {
  id,
  name: 'Arbetsförmedlingen (Sweden)',
  kind: 'api',
  requiresKeys: [],
  homepage: 'https://arbetsformedlingen.se/platsbanken',
  regions: ['sweden', 'europe'],
  description: "Sweden's public job board (Platsbanken) through the JobTech open-data API: all industries, including trainee roles. Public, no key.",

  async search({ query = '', location = '', remote = 'any', limit = 50 } = {}) {
    const cc = detectCountry(location);
    if (location && cc && cc !== 'se') return [];
    const { role, entry } = queryTerms(query);
    const q = [...role, ...(entry.length ? ['trainee'] : [])].join(' ') || query;
    const out = [];
    for (let offset = 0; offset < 300 && out.length < limit; offset += 100) {
      const params = new URLSearchParams({ limit: '100', offset: String(offset) });
      if (q) params.set('q', q);
      if (remote === 'remote') params.set('remote', 'true');
      const data = await fetchJson(`https://jobsearch.api.jobtechdev.se/search?${params}`);
      const rows = Array.isArray(data && data.hits) ? data.hits : [];
      for (const r of rows) {
        const a = r.workplace_address || {};
        const job = makeJob(id, {
          externalId: r.id,
          title: r.headline,
          company: r.employer && (r.employer.name || r.employer.workplace),
          companyLogo: r.logo_url || null,
          location: [a.city || a.municipality, a.region, 'Sweden'].filter(Boolean).join(', '),
          remote: !!(r.remote_work || (r.workplace_model && /remote|distans/i.test(JSON.stringify(r.workplace_model)))),
          employmentType: r.employment_type && r.employment_type.label,
          description: (r.description && (r.description.text || r.description.text_formatted)) || '',
          url: r.webpage_url,
          applyUrl: (r.application_details && r.application_details.url) || r.webpage_url,
          tags: [r.occupation && r.occupation.label, r.occupation_field && r.occupation_field.label].filter(Boolean),
          postedAt: r.publication_date ? `${r.publication_date}${/Z|[+-]\d\d:?\d\d$/.test(r.publication_date) ? '' : 'Z'}` : null,
        });
        if (!matchesQuery(job, query) || !matchesLocation(job, cc === 'se' && isCountryOnly(location) ? '' : location, remote)) continue;
        out.push(job);
        if (out.length >= limit) break;
      }
      if (rows.length < 100) break;
    }
    return out;
  },
};

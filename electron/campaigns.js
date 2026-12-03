// Campaign runner: every campaign (one per target role) runs its own independent loop in parallel:
//   search all sources -> filter & score -> queue / apply with the campaign's resume -> sleep -> repeat.
// Browser work is bounded globally by the ApplyEngine's own semaphore.
const crypto = require('crypto');
const { searchAll } = require('./connectors');
const { scoreJob, isExcluded } = require('./match');
const fs = require('fs');
const { pickResume } = require('./resume');
const tailoredResume = require('./tailoredResume');
const { isCurrentEmployer, matchesWindow } = require('./jobFilters');

// Calendar day on this computer's clock (YYYY-MM-DD). Daily limits reset at local midnight, not UTC midnight.
const localDay = (d = new Date()) => {
  const x = d instanceof Date ? d : new Date(d);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
};
const today = () => localDay();
const onDay = (iso, day) => !!iso && !Number.isNaN(new Date(iso).getTime()) && localDay(new Date(iso)) === day;
// Statuses that mean the application already went (or is going) out: never run them again unless forced.
const SENT_OR_RUNNING = new Set(['in-progress', 'applied', 'interview', 'offer']);
const companyOf = (job) => String((job && job.company) || '').toLowerCase().trim();
const sleep = (ms, signal) => new Promise((resolve) => {
  const t = setTimeout(resolve, ms);
  signal && signal.addEventListener('abort', () => { clearTimeout(t); resolve(); }, { once: true });
});

function fillTemplate(tpl, job, profile) {
  let t = tpl || '';
  // The stock sentence "With 0 years of experience in X" is untrue-sounding for a beginner: they get a true one instead.
  const yrs = Number(profile.totalYearsExperience);
  if (profile.totalYearsExperience !== undefined && profile.totalYearsExperience !== '' && yrs < 1) {
    t = t.split('With {years} years of experience in {skills}').join((profile.skills || []).length ? 'As a recent graduate skilled in {skills}' : 'As a recent graduate');
  }
  return t.replace(/\{(\w+)\}/g, (m, k) => ({
    company: job.company, title: job.title, firstName: profile.firstName, lastName: profile.lastName,
    skills: (profile.skills || []).slice(0, 5).join(', '), years: profile.totalYearsExperience,
  }[k] ?? m));
}

function tokens(s) { return new Set((s || '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter((w) => w.length > 2)); }
// Compact per-source record stored on the campaign: where this run's jobs came from.
function sourceStats(stats = []) {
  return stats.map((x) => ({ id: x.id, name: x.name, count: x.count || 0, error: x.error || null, ms: x.ms || 0 }));
}
function similarity(a, b) {
  const A = tokens(a); const B = tokens(b);
  if (!A.size || !B.size) return 0;
  let inter = 0; A.forEach((w) => B.has(w) && inter++);
  return inter / (A.size + B.size - inter);
}

class CampaignManager {
  constructor({ store, getEngine, ai, getPlan, emit, notify, companies, tailoredDir }) {
    Object.assign(this, { store, getEngine, ai, getPlan, emit, notify, companies, tailoredDir });
    this.careerPages = () => (this.store.careerPages ? this.store.careerPages.get().items : []);
    this.runners = new Map(); // campaignId -> AbortController
    this.applying = new Map(); // applicationId -> AbortController
    this.pendingSubmits = new Map(); // applicationId -> resolve(boolean) during the cancel window
  }

  // The plan's daily AI allowance survives restarts: the counter lives in settings (not editable from the UI).
  get aiUsage() {
    const u = this.store.settings.get().aiUsage;
    return u && u.day === today() ? u : { day: today(), count: 0 };
  }
  set aiUsage(v) { this.store.settings.update((s) => { s.aiUsage = { day: v.day, count: v.count }; }); }

  // ---------- helpers ----------
  profile() { return this.store.profile.get().values || {}; }
  // Values of the profile an application or campaign belongs to (no id = the main profile).
  profileValues(profileId) { return this.store.resolveProfile(profileId).values || {}; }
  // Resume for an application. A resume the user picked (even one tagged for another profile) always wins;
  // otherwise choose among the resumes shared with, or tagged for, this profile.
  resumeFor(profileId, { resumeId, job } = {}) {
    if (resumeId && resumeId !== 'auto' && this.store.resumes.get().items.some((r) => r.id === resumeId)) return pickResume(this.store, { resumeId, job });
    const items = this.store.resumesFor(profileId);
    return pickResume({ resumes: { get: () => ({ items }) } }, { job });
  }
  settings() { return this.store.settings.get(); }
  campaign(id) { return this.store.campaigns.get().items.find((c) => c.id === id); }
  patchCampaign(id, patch) {
    let out = null;
    this.store.campaigns.update((d) => {
      const c = d.items.find((x) => x.id === id);
      if (c) { Object.assign(c, typeof patch === 'function' ? patch(c) : patch); out = c; }
    });
    if (out) this.emit('campaign:update', out);
    return out;
  }
  log(type, message, data = {}) {
    const entry = { id: crypto.randomUUID(), t: new Date().toISOString(), type, message, ...data };
    this.store.activity.update((d) => { d.items.unshift(entry); d.items.length = Math.min(d.items.length, 800); });
    this.emit('activity', entry);
  }
  patchApp(id, patch, event) {
    let out = null;
    this.store.applications.update((d) => {
      const a = d.items.find((x) => x.id === id);
      if (!a) return;
      Object.assign(a, patch, { updatedAt: new Date().toISOString() });
      if (event) { a.events = a.events || []; a.events.push({ t: new Date().toISOString(), ...event }); if (a.events.length > 60) a.events.shift(); }
      out = a;
    });
    if (out) this.emit('application:update', out);
    return out;
  }
  // The profile an application belongs to: its own, else its campaign's, else main.
  appProfileId(a) {
    if (a.profileId) return a.profileId;
    const c = a.campaignId ? this.campaign(a.campaignId) : null;
    return (c && c.profileId) || 'main';
  }
  // Application attempts made today (local day), optionally for one campaign and/or one profile.
  attemptsToday(campaignId, profileId) {
    const d = today();
    const pid = profileId ? String(profileId) : null;
    return this.store.applications.get().items.filter((a) => onDay(a.attemptedAt, d)
      && (!campaignId || a.campaignId === campaignId) && (!pid || this.appProfileId(a) === pid)).length;
  }
  // { profileId: attempts today } over every application, for the daily-limit messages.
  attemptsByProfile() {
    const d = today();
    const out = {};
    for (const a of this.store.applications.get().items) {
      if (!onDay(a.attemptedAt, d)) continue;
      const id = this.appProfileId(a);
      out[id] = (out[id] || 0) + 1;
    }
    return out;
  }
  // Same numbers as text: "Main profile 30, Brother 10".
  attemptsSummary() {
    return Object.entries(this.attemptsByProfile()).map(([id, n]) => `${this.store.resolveProfile(id).label} ${n}`).join(', ');
  }
  // Profiles that currently have a running campaign (always includes `include`).
  activeProfiles(include) {
    const set = new Set();
    for (const id of this.runners.keys()) {
      const c = this.campaign(id);
      if (c) set.add(this.store.resolveProfile(c.profileId).id);
    }
    if (include) set.add(include);
    return set;
  }
  // Duplicate guard + per-company cap (max 2 applications to one company per 30 days) so parallel
  // campaigns never spam the same recruiter.
  // Each profile applies on its own behalf, so the guard only looks at that profile's applications.
  // `extra` = applications to the same company already picked earlier in this run (not stored yet);
  // `excludeAppId` = the application being checked itself.
  alreadyHandled(job, profileId, { extra = 0, excludeAppId = null } = {}) {
    const pid = profileId || 'main';
    const co = companyOf(job);
    const key = `${co}|${(job.title || '').toLowerCase()}`;
    const since = Date.now() - 30 * 86400000;
    let sameCompany = co ? extra : 0;
    for (const a of this.store.applications.get().items) {
      if (a.id === excludeAppId) continue;
      if ((a.profileId || 'main') !== pid) continue;
      const aco = (a.job.company || '').toLowerCase().trim();
      if (a.jobId === job.id || `${aco}|${(a.job.title || '').toLowerCase()}` === key) return true;
      if (co && aco === co && a.status !== 'skipped' && new Date(a.createdAt).getTime() > since) sameCompany++;
    }
    return sameCompany >= 2;
  }
  // Cloud (Anthropic key) or a local model server; both count against the plan's daily AI allowance.
  aiReady() {
    const s = this.settings();
    return s.aiProvider === 'local' ? !!(s.localAi && s.localAi.model) : !!s.keys.anthropic;
  }
  canUseAi() {
    if (!this.aiReady()) return false;
    return this.aiUsage.count < this.getPlan().aiPerDay;
  }
  aiArgs() {
    const s = this.settings();
    const u = this.aiUsage;
    this.aiUsage = { day: u.day, count: u.count + 1 };
    if (s.aiProvider === 'local') return { provider: 'local', localBaseUrl: s.localAi.baseUrl, localModel: s.localAi.model };
    return { provider: 'anthropic', apiKey: s.keys.anthropic, model: s.aiModel };
  }

  // ---------- lifecycle ----------
  // An application still "in-progress" from a previous session was cut off when the app closed: mark it failed so
  // it can be retried (the double-send guard in applyApplication refuses in-progress ones).
  recoverInterrupted() {
    let n = 0;
    for (const a of this.store.applications.get().items) {
      if (a.status === 'in-progress' && !this.applying.has(a.id)) {
        this.patchApp(a.id, { status: 'failed', pendingSubmitUntil: null }, { type: 'error', message: 'Interrupted when Offerglide closed — retry it when you are ready' });
        n++;
      }
    }
    return n;
  }
  resumeAll() {
    for (const c of this.store.campaigns.get().items) {
      if (c.status !== 'running') continue;
      // One campaign over the plan limit (e.g. after a trial ends) must not stop the others from resuming.
      try { this.start(c.id); } catch (e) {
        this.patchCampaign(c.id, { status: 'paused', phase: 'idle', nextRunAt: null, lastError: e.message });
        this.log('limit', `"${c.name}" was paused: ${e.message}`, { campaignId: c.id });
      }
    }
  }
  start(id) {
    if (this.runners.has(id)) return;
    const plan = this.getPlan();
    const running = [...this.runners.keys()].length;
    if (running >= plan.campaigns) throw new Error(`Your ${plan.label} plan allows ${plan.campaigns} active campaign(s). Upgrade to run more in parallel.`);
    const ac = new AbortController();
    this.runners.set(id, ac);
    this.patchCampaign(id, { status: 'running' });
    this.loop(id, ac.signal).finally(() => {
      this.runners.delete(id);
      const c = this.campaign(id);
      if (c && c.status === 'running') this.patchCampaign(id, { status: 'paused', phase: 'idle' });
    });
  }
  stop(id) {
    const ac = this.runners.get(id);
    this.patchCampaign(id, { status: 'paused', phase: 'idle', nextRunAt: null });
    if (ac) ac.abort();
  }
  stopAll() { [...this.runners.keys()].forEach((id) => this.stop(id)); this.applying.forEach((ac) => ac.abort()); }

  async loop(id, signal) {
    while (!signal.aborted) {
      const c = this.campaign(id);
      if (!c) return;
      try {
        await this.runOnce(c, signal);
      } catch (e) {
        this.log('error', `Campaign "${c.name}" error: ${e.message}`, { campaignId: id });
        this.patchCampaign(id, { lastError: e.message });
      }
      if (signal.aborted) return;
      const mins = Math.max(15, Number(c.intervalMinutes) || 60);
      this.patchCampaign(id, { phase: 'sleeping', nextRunAt: new Date(Date.now() + mins * 60000).toISOString() });
      await sleep(mins * 60000, signal);
    }
  }

  // ---------- one pass ----------
  async search(c, onProgress) {
    const s = this.settings();
    // A campaign for a specific profile falls back to that profile's target titles and preferred locations when it has none of its own.
    const own = c.profileId ? this.profileValues(c.profileId) : {};
    let roles = (c.roles || []).filter(Boolean);
    if (!roles.length && c.profileId) roles = (own.desiredTitles || []).filter(Boolean);
    let locs = c.locations && c.locations.length ? c.locations : null;
    if (!locs && c.profileId && (own.preferredLocations || []).length) locs = own.preferredLocations;
    const locations = (locs || ['']).slice(0, 3);
    const merged = new Map();
    const stats = [];
    for (const role of roles) {
      for (const loc of locations) {
        const { jobs, stats: st } = await searchAll(
          { query: role, location: loc, remote: c.remote || 'any', limit: 80 },
          { sources: c.sources && c.sources.length ? c.sources : s.enabledSources, keys: s.keys, companies: this.companies(), careerPages: this.careerPages(), onProgress },
        );
        jobs.forEach((j) => merged.set(j.id, j));
        stats.push(...st);
      }
    }
    return { jobs: [...merged.values()], stats };
  }

  async runOnce(c, signal) {
    const profile = this.profileValues(c.profileId);
    this.patchCampaign(c.id, { phase: 'searching', lastRunAt: new Date().toISOString(), lastError: null, progress: { sources: 0, found: 0 } });
    let srcDone = 0; let foundSoFar = 0;
    const { jobs, stats } = await this.search(c, (p) => {
      srcDone++; foundSoFar += p.count;
      this.patchCampaign(c.id, { progress: { sources: srcDone, found: foundSoFar } });
    });
    if (signal.aborted) return;

    this.patchCampaign(c.id, { phase: 'scoring', lastSourceStats: sourceStats(stats), lastSourcesAt: new Date().toISOString() });
    const fresh = [];
    let skipped = 0;
    let employerSkipped = 0;
    await this.sweepClosed(c, signal).catch(() => {});
    const include = (c.includeKeywords || []).map((k) => k.toLowerCase());
    for (const job of jobs) {
      if (this.alreadyHandled(job, c.profileId)) continue;
      // Never apply at the company you work for today.
      if (isCurrentEmployer(job, profile)) { skipped++; employerSkipped++; continue; }
      // Country / posted-date / month filters chosen on the campaign.
      if (!matchesWindow(job, { countries: c.countries, postedWithinHours: c.postedWithinHours, postedWithinDays: c.postedWithinDays, postedMonths: c.postedMonths })) { skipped++; continue; }
      const excluded = isExcluded(job, { profile, campaign: c });
      if (excluded) { skipped++; continue; }
      if (include.length && !include.some((k) => `${job.title} ${job.description}`.toLowerCase().includes(k))) { skipped++; continue; }
      const resume = this.resumeFor(c.profileId, { resumeId: c.resumeId, job });
      const match = scoreJob(job, { resumeText: resume ? resume.text : '', profile, campaign: c });
      fresh.push({ job, match, resume });
    }
    // Only jobs this campaign has never seen before count toward its "found" stat.
    const known = this.store.jobs.get().items;
    const brandNew = fresh.filter(({ job }) => !(known[job.id] && (known[job.id].campaignIds || []).includes(c.id)));
    // Persist discovered jobs so they show up in the Jobs tab.
    this.store.jobs.update((d) => {
      for (const { job, match } of fresh) {
        const prev = d.items[job.id];
        d.items[job.id] = { ...job, match, firstSeen: prev ? prev.firstSeen : new Date().toISOString(), campaignIds: [...new Set([...(prev?.campaignIds || []), c.id])] };
      }
      // keep the cache bounded
      const ids = Object.keys(d.items);
      if (ids.length > 6000) ids.sort((a, b) => (d.items[a].firstSeen < d.items[b].firstSeen ? -1 : 1)).slice(0, ids.length - 6000).forEach((id) => delete d.items[id]);
    });

    const minScore = Number(c.minScore ?? this.settings().minMatchScore ?? 55);
    // Best matches first, then the same guards across this run: one copy per company+title (searches for several
    // roles/locations can return it twice) and at most 2 per company counting what is already stored.
    const runCompany = new Map();
    const runKeys = new Set();
    const good = fresh.filter((x) => x.match.score >= minScore && !x.match.flags.some((f) => /scam/i.test(f)))
      .sort((a, b) => b.match.score - a.match.score)
      .filter(({ job }) => {
        const co = companyOf(job);
        const key = `${co}|${(job.title || '').toLowerCase()}`;
        if (runKeys.has(key)) return false;
        const n = runCompany.get(co) || 0;
        if (this.alreadyHandled(job, c.profileId, { extra: n })) return false;
        runKeys.add(key);
        if (co) runCompany.set(co, n + 1);
        return true;
      });
    this.patchCampaign(c.id, (cur) => ({ stats: { ...(cur.stats || {}), found: (cur.stats?.found || 0) + brandNew.length, skipped: (cur.stats?.skipped || 0) + brandNew.filter((x) => x.match.score < minScore).length, currentEmployerSkipped: (cur.stats?.currentEmployerSkipped || 0) + employerSkipped } }));
    this.log('search', `"${c.name}": ${jobs.length} jobs found, ${good.length} new matches ≥ ${minScore}%`, { campaignId: c.id });

    if (!good.length) return;
    const plan = this.getPlan();
    const cap = this.dailyCap();
    const globalLeft = cap - this.attemptsToday();
    const campLeft = (Number(c.dailyLimit) || 25) - this.attemptsToday(c.id);
    // With campaigns running for several profiles, the plan's daily allowance is shared evenly between them so one
    // profile's campaigns cannot use it all up before the others get a turn. (The plan's total is unchanged.)
    const owner = this.store.resolveProfile(c.profileId).id;
    const active = this.activeProfiles(owner);
    const shareLeft = active.size > 1 ? Math.ceil(cap / active.size) - this.attemptsToday(null, owner) : Infinity;
    const budget = Math.max(0, Math.min(globalLeft, campLeft, shareLeft));

    // Queue mode keeps at most 50 jobs waiting per campaign so the review queue stays manageable.
    const waiting = this.store.applications.get().items.filter((a) => a.campaignId === c.id && a.status === 'queued').length;
    const toQueue = c.mode === 'queue' ? good.slice(0, Math.max(0, 50 - waiting)) : good.slice(0, budget);
    const created = toQueue.map(({ job, match, resume }) => this.createApplication({ job, match, resume, campaign: c, status: 'queued' }));
    if (c.mode === 'queue') {
      if (created.length) {
        this.log('queue', `"${c.name}": ${created.length} new jobs waiting in your Review queue`, { campaignId: c.id });
        this.notify('Jobs ready for review', `${created.length} new matches for ${c.name}`);
      }
      return;
    }
    if (!budget) {
      const why = globalLeft <= 0 ? `the daily limit of ${cap} is used up (today: ${this.attemptsSummary() || 'none yet'})`
        : campLeft <= 0 ? `this campaign reached its own limit of ${Number(c.dailyLimit) || 25} a day`
          : `${this.store.resolveProfile(c.profileId).label} used its even share of today's ${cap} (${active.size} profiles are running campaigns)`;
      this.log('limit', `"${c.name}" will continue tomorrow: ${why}.`, { campaignId: c.id });
      return;
    }
    this.patchCampaign(c.id, { phase: 'applying' });
    // Two applications per campaign at a time; the engine caps total browser tabs across campaigns.
    let i = 0;
    const worker = async () => {
      while (i < created.length && !signal.aborted) {
        const app = created[i++];
        await this.applyApplication(app.id, { mode: c.mode, signal });
      }
    };
    await Promise.all([worker(), worker()]);
  }

  // Queued jobs can be taken down before you act on them. Re-check a few at a time (each at most every
  // 6 hours) and move closed postings out of the queue, so you never review a job that is no longer open.
  async sweepClosed(c, signal) {
    const cutoff = Date.now() - 6 * 3600000;
    const due = this.store.applications.get().items
      .filter((a) => a.campaignId === c.id && a.status === 'queued' && (!a.openCheckedAt || new Date(a.openCheckedAt).getTime() < cutoff))
      .slice(0, 20);
    let closed = 0;
    for (const a of due) {
      if (signal && signal.aborted) break;
      const open = await require('./liveness').isStillOpen({ ...a.job, id: a.jobId }).catch(() => null);
      const now = new Date().toISOString();
      if (open === false) {
        this.patchApp(a.id, { status: 'skipped', openCheckedAt: now }, { type: 'closed', message: 'This posting was closed before you applied — removed from your queue' });
        closed++;
      } else {
        this.store.applications.update((d) => { const x = d.items.find((i) => i.id === a.id); if (x) x.openCheckedAt = now; });
      }
    }
    if (closed) this.log('closed', `"${c.name}": ${closed} queued job(s) were already closed and were removed`, { campaignId: c.id });
    return closed;
  }

  // profile (optional) is a snapshot { label, values } that the application uses instead of the synced profile.
  createApplication({ job, match, resume, campaign, status = 'queued', profileId, profile }) {
    const app = {
      id: crypto.randomUUID(),
      jobId: job.id,
      job: { title: job.title, company: job.company, companyLogo: job.companyLogo, location: job.location, remote: job.remote, url: job.url, applyUrl: job.applyUrl, source: job.source, ats: job.ats, atsMeta: job.atsMeta, salaryText: job.salaryText, salaryMin: job.salaryMin, salaryMax: job.salaryMax, salaryCurrency: job.salaryCurrency, description: (job.description || '').slice(0, 6000), postedAt: job.postedAt },
      campaignId: campaign ? campaign.id : null,
      campaignName: campaign ? campaign.name : 'Manual',
      profileId: profileId || (campaign && campaign.profileId) || null,
      ...(profile ? { profile } : {}),
      resumeId: resume ? resume.id : null,
      resumeName: resume ? resume.name : null,
      score: match ? match.score : null,
      match,
      status,
      notes: '',
      events: [{ t: new Date().toISOString(), type: 'created', message: status === 'saved' ? 'Saved' : 'Queued' }],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    this.store.applications.update((d) => { d.items.unshift(app); });
    this.emit('application:update', app);
    return app;
  }

  async buildCoverLetter(app, job, resume, profile, style) {
    if (style === 'none') return '';
    if (style !== 'template' && this.canUseAi()) {
      try {
        return await this.ai.coverLetter({ ...this.aiArgs(), job, profile, resumeText: resume ? resume.text : '' });
      } catch (e) {
        this.patchApp(app.id, {}, { type: 'warn', message: `AI cover letter failed (${this.ai.errMessage(e)}), using template` });
      }
    }
    const tpl = profile.coverLetterTemplate || `Dear {company} team,\n\nI'm excited to apply for the {title} role. With {years} years of experience in {skills}, I'm confident I can contribute from day one.\n\nThank you for your consideration.\n\n{firstName} {lastName}`;
    return fillTemplate(tpl, job, profile);
  }

  // Q&A memory first, then AI, otherwise remember the question so the user can answer it once for next time.
  async answerQuestion(question, info, ctx) {
    // Answers are per profile: this profile's own records first, then the ones shared with every profile
    // (no profileId), never another profile's. AI answers and open questions are tagged with the asking profile.
    const pid = (ctx && ctx.profileId) || 'main';
    const visible = this.store.qaFor(pid);
    const bestOf = (list) => {
      let best = null; let bestSim = 0;
      for (const q of list) {
        if (!q.answer) continue;
        const sim = similarity(q.question, question);
        if (sim > bestSim) { best = q; bestSim = sim; }
      }
      return { best, sim: bestSim };
    };
    const own = bestOf(visible.filter((q) => q.profileId === pid));
    const shared = bestOf(visible.filter((q) => !q.profileId));
    const hit = own.best && own.sim >= 0.72 ? own.best : shared.best && shared.sim >= 0.72 ? shared.best : null;
    if (hit) {
      this.store.qa.update((d) => { const q = d.items.find((x) => x.id === hit.id); if (q) q.uses = (q.uses || 0) + 1; });
      return hit.answer;
    }
    const s = this.settings();
    if (s.aiAnswerQuestions && this.canUseAi()) {
      try {
        const ans = await this.ai.answerQuestion({ ...this.aiArgs(), question, options: info.options, type: info.type, job: ctx.job, profile: ctx.profile, resumeText: ctx.resume ? ctx.resume.text : '' });
        if (ans) {
          if (!info.options || !info.options.length) {
            this.store.qa.update((d) => { d.items.unshift({ id: crypto.randomUUID(), question, answer: Array.isArray(ans) ? ans.join(', ') : ans, source: 'ai', profileId: pid, uses: 1, updatedAt: new Date().toISOString() }); });
          }
          return ans;
        }
      } catch { /* fall through */ }
    }
    // Remember real screening questions for the user to answer once — but not empty optional
    // one-word fields like "Twitter" or "Other website".
    const worthAsking = info.required || question.trim().split(/\s+/).length >= 4;
    if (worthAsking && !visible.some((q) => similarity(q.question, question) >= 0.85)) {
      this.store.qa.update((d) => { d.items.unshift({ id: crypto.randomUUID(), question, answer: '', options: info.options || [], source: 'pending', profileId: pid, uses: 0, updatedAt: new Date().toISOString() }); });
      this.emit('qa:pending', { question });
    }
    return null;
  }

  // Every question an application is left with goes into the Answer bank too (once), so the bank's
  // "Needs answer" list and the Review queue card agree. File fields are not text questions, so they are skipped.
  // Each one is tagged with the profile whose application left it open, so it is answered (and reused) for that
  // profile; the Answer bank lets the user share an answer with every profile afterwards.
  rememberOpenQuestions(list = [], profileId = 'main') {
    const pid = profileId || 'main';
    const items = this.store.qaFor(pid);
    const fresh = [];
    for (const u of list || []) {
      const question = String((u && u.question) || '').trim();
      if (!question || /\b(resume|cv|cover letter|upload|attach)\b/i.test(question)) continue;
      if (!(u.required || question.split(/\s+/).length >= 4)) continue;
      const dup = (q) => similarity(q.question, question) >= 0.85;
      if (items.some(dup) || fresh.some(dup)) continue;
      fresh.push({ id: crypto.randomUUID(), question, answer: '', options: [], source: 'pending', profileId: pid, uses: 0, updatedAt: new Date().toISOString() });
    }
    if (!fresh.length) return 0;
    this.store.qa.update((d) => { d.items.unshift(...fresh); });
    this.emit('qa:pending', { count: fresh.length });
    return fresh.length;
  }

  // Applications a day: the plan's allowance, lowered by the user's own limit in Settings.
  dailyCap() {
    const plan = this.getPlan();
    return Math.min(plan.dailyApplies, Number(this.settings().dailyApplyLimit) || plan.dailyApplies);
  }

  async applyApplication(appId, { mode, signal, force = false } = {}) {
    const app = this.store.applications.get().items.find((a) => a.id === appId);
    if (!app) throw new Error('Application not found');
    // A double click, a retry or a second device must never send (or re-open) the same application twice.
    if (SENT_OR_RUNNING.has(app.status) && !force) return;
    const engine = this.getEngine();
    if (!engine) { this.patchApp(appId, { status: 'failed' }, { type: 'error', message: 'Auto-apply engine unavailable' }); return; }
    const plan = this.getPlan();
    const cap = this.dailyCap();
    if (this.attemptsToday() >= cap) {
      const split = this.attemptsSummary();
      const why = cap < plan.dailyApplies ? `your daily limit of ${cap}` : `the ${plan.label} plan's daily limit of ${cap}`;
      this.patchApp(appId, {}, { type: 'limit', message: `Not sent: ${why} is reached${split ? ` (today: ${split})` : ''}. It stays here for tomorrow.` });
      return;
    }
    const campaign = app.campaignId ? this.campaign(app.campaignId) : null;
    if (campaign && this.attemptsToday(campaign.id) >= (Number(campaign.dailyLimit) || 25)) {
      this.patchApp(appId, {}, { type: 'limit', message: `Not sent: "${campaign.name}" reached its own limit of ${Number(campaign.dailyLimit) || 25} a day. It stays here for tomorrow.` });
      return;
    }
    // Same duplicate guard and per-company cap as the campaign search, re-checked at the moment of applying
    // (the review queue can hold several roles at one company).
    if (!force && this.alreadyHandled({ ...app.job, id: app.jobId }, app.profileId || (campaign && campaign.profileId), { excludeAppId: appId })) {
      this.patchApp(appId, { status: 'skipped' }, { type: 'limit', message: `Skipped: you already applied to this job, or to ${app.job.company || 'this company'} twice in the last 30 days.` });
      return;
    }
    // This application's own profile: the snapshot a phone job carried, else the profile it was queued for (main by default).
    const owned = app.profile && app.profile.values
      ? { id: app.profileId || 'main', label: app.profile.label || 'Profile', values: app.profile.values }
      : this.store.resolveProfile(app.profileId || (campaign && campaign.profileId));
    const profile = owned.values;
    const job = { ...(this.store.jobs.get().items[app.jobId] || {}), ...app.job, id: app.jobId };
    const resume = this.resumeFor(owned.id, { resumeId: app.resumeId || (campaign && campaign.resumeId), job });
    if (!resume) { this.patchApp(appId, { status: 'failed' }, { type: 'error', message: 'Upload a resume first' }); return; }
    // Don't waste an application on a posting that has already closed.
    const open = await require('./liveness').isStillOpen(job).catch(() => null);
    if (open === false) {
      this.patchApp(appId, { status: 'skipped' }, { type: 'closed', message: 'This job is no longer accepting applications — skipped' });
      return;
    }
    const { scamSignals } = require('./eligibility');
    const scam = scamSignals(job);
    if (scam.length && !force) {
      this.patchApp(appId, { status: 'skipped' }, { type: 'blocked', message: `Blocked before sending any data — looks like a scam (${scam.join(', ')}). Open the posting yourself if you trust it.` });
      this.log('error', `Blocked likely scam: ${job.title} at ${job.company}`, { applicationId: appId });
      return;
    }
    const ac = new AbortController();
    const onCampaignAbort = () => ac.abort();
    if (signal) signal.addEventListener('abort', onCampaignAbort, { once: true });
    this.applying.set(appId, ac);
    this.patchApp(appId, { status: 'in-progress', attemptedAt: new Date().toISOString(), resumeId: resume.id, resumeName: resume.name }, { type: 'step', message: owned.id !== 'main' ? `Preparing application for ${owned.label}` : 'Preparing application' });

    const finalize = (result) => {
      const cur = this.store.applications.get().items.find((a) => a.id === appId);
      if (!cur || ['skipped', 'applied', 'interview', 'offer', 'rejected'].includes(cur.status) && result.status !== 'submitted') return; // user already decided
      const status = { submitted: 'applied', 'filled-awaiting-user': 'awaiting-you', 'needs-attention': 'awaiting-you', failed: 'failed' }[result.status] || 'awaiting-you';
      const wasAwaiting = cur.status === 'awaiting-you';
      this.patchApp(appId, {
        status,
        appliedAt: status === 'applied' ? new Date().toISOString() : cur.appliedAt || null,
        followUpAt: status === 'applied' ? new Date(Date.now() + 7 * 86400000).toISOString() : null,
        unanswered: result.unanswered || cur.unanswered || [],
        screenshotPath: result.screenshotPath || cur.screenshotPath || null,
      }, { type: result.status, message: result.message || result.status });
      if (status === 'applied') {
        this.bumpStats(campaign, resume, 'applied');
        this.log('applied', `Applied: ${job.title} at ${job.company}`, { applicationId: appId, campaignId: app.campaignId });
        this.notify('Application submitted', `${job.title} at ${job.company}`);
      } else if (status === 'awaiting-you') {
        this.rememberOpenQuestions(result.unanswered || cur.unanswered || [], owned.id);
        if (!wasAwaiting) {
          this.log('review', `Needs you: ${job.title} at ${job.company} — ${result.message || 'review & submit'}`, { applicationId: appId });
          this.notify('Application needs your review', `${job.title} at ${job.company}`);
        }
      } else {
        this.bumpStats(campaign, null, 'failed');
        this.log('error', `Failed: ${job.title} at ${job.company} — ${result.message}`, { applicationId: appId });
      }
    };

    try {
      const coverLetterText = app.coverLetter || await this.buildCoverLetter(app, job, resume, profile, campaign ? campaign.coverLetter : 'ai');
      if (coverLetterText) this.patchApp(appId, { coverLetter: coverLetterText });
      let effectiveMode = mode || (campaign && campaign.mode !== 'queue' ? campaign.mode : this.settings().defaultApplyMode) || 'review';
      if (effectiveMode === 'auto' && !plan.autoSubmit) effectiveMode = 'review'; // Free plan: you click submit.

      // Once the form is handed to the user, stop blocking the campaign: the engine keeps watching the tab
      // for a confirmation in the background and finalize() records the outcome whenever it arrives.
      let handOff;
      const handedOff = new Promise((resolve) => { handOff = resolve; });
      // Use (or create) an AI-tailored, verified resume for this job when available.
      let upload = { path: resume.path, fileName: resume.fileName, text: resume.text };
      const cur = this.store.applications.get().items.find((x) => x.id === appId) || app;
      if (cur.tailored && cur.tailored.path && fs.existsSync(cur.tailored.path)) {
        upload = { path: cur.tailored.path, fileName: cur.tailored.fileName, text: cur.tailored.text };
      } else if (campaign && campaign.tailorResume && this.canUseAi() && this.tailoredDir) {
        try {
          this.patchApp(appId, {}, { type: 'step', message: 'Tailoring your resume for this job' });
          const t = await tailoredResume.generate({ ai: this.ai, aiArgs: this.aiArgs(), job, profile, resume, outDir: this.tailoredDir });
          this.patchApp(appId, { tailored: { ...t, baseResumeId: resume.id } }, { type: 'step', message: `Tailored resume ready${t.removed.length ? ` (${t.removed.length} unsupported claim(s) removed)` : ''}` });
          upload = { path: t.path, fileName: t.fileName, text: t.text };
        } catch (e) {
          this.patchApp(appId, {}, { type: 'warn', message: `Couldn't tailor the resume (${this.ai.errMessage(e)}); using "${resume.name}"` });
        }
      }
      const done = engine.applyToJob({
        job,
        profile,
        profileKey: owned.id, // browser state left by another profile is cleared before the form opens
        resume: upload,
        coverLetterText,
        mode: effectiveMode,
        signal: ac.signal,
        answerQuestion: (q, info) => this.answerQuestion(q, info || {}, { job, profile, resume, profileId: owned.id }),
        beforeSubmit: () => this.cancelWindow(appId, job),
        onEvent: (ev) => {
          if (ev.type === 'needs-user') {
            if (signal) signal.removeEventListener('abort', onCampaignAbort); // pausing a campaign never closes your tab
            const cur = this.store.applications.get().items.find((a) => a.id === appId);
            const open = (ev.data && ev.data.unanswered) || (cur && cur.unanswered) || [];
            this.patchApp(appId, { status: 'awaiting-you', unanswered: open }, { type: ev.type, message: ev.message });
            this.rememberOpenQuestions(open, owned.id);
            this.log('review', `Needs you: ${job.title} at ${job.company} — ${ev.message}`, { applicationId: appId });
            this.notify('Application ready for your review', `${job.title} at ${job.company}`);
            handOff();
          } else {
            this.patchApp(appId, {}, { type: ev.type, message: ev.message });
          }
        },
      }).then(finalize, (e) => finalize({ status: 'failed', message: e.message }))
        .finally(() => this.applying.delete(appId));
      await Promise.race([done, handedOff]);
    } catch (e) {
      this.patchApp(appId, { status: 'failed' }, { type: 'error', message: e.message });
      this.bumpStats(campaign, null, 'failed');
      this.applying.delete(appId);
    }
  }

  // Cancel window before every auto-submit: the user can hold (turn into a review) or submit now.
  cancelWindow(appId, job) {
    const secs = Math.max(0, Number(this.settings().submitDelaySeconds ?? 30));
    if (!secs) return Promise.resolve(true);
    const until = new Date(Date.now() + secs * 1000).toISOString();
    this.patchApp(appId, { pendingSubmitUntil: until }, { type: 'step', message: `Submitting in ${secs}s — you can hold it` });
    this.notify('About to submit an application', `${job.title} at ${job.company} in ${secs}s — open Offerglide to hold it`);
    return new Promise((resolve) => {
      const done = (ok) => { clearTimeout(t); this.pendingSubmits.delete(appId); this.patchApp(appId, { pendingSubmitUntil: null }); resolve(ok); };
      const t = setTimeout(() => done(true), secs * 1000);
      this.pendingSubmits.set(appId, done);
    });
  }

  resolvePendingSubmit(appId, ok) {
    const done = this.pendingSubmits.get(appId);
    if (done) { done(ok); this.patchApp(appId, {}, { type: 'step', message: ok ? 'Submitting now' : 'Held — you will review it' }); }
    return !!done;
  }

  bumpStats(campaign, resume, key) {
    if (campaign) this.patchCampaign(campaign.id, (c) => ({ stats: { ...(c.stats || {}), [key]: (c.stats?.[key] || 0) + 1 } }));
    if (resume && key === 'applied') this.store.resumes.update((d) => { const r = d.items.find((x) => x.id === resume.id); if (r) r.stats = { ...(r.stats || {}), applied: (r.stats?.applied || 0) + 1 }; });
  }

  cancelApplication(appId) {
    const ac = this.applying.get(appId);
    if (ac) ac.abort();
    this.patchApp(appId, { status: 'skipped' }, { type: 'cancelled', message: 'Cancelled by you' });
  }
}

module.exports = { CampaignManager, sourceStats, localDay };

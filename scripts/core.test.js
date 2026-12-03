// Unit checks for the desktop core safety rules (no Electron, no network). Run: node scripts/core.test.js
const assert = require('assert');
const { CampaignManager, localDay } = require('../electron/campaigns');
const { isSafeExternalUrl, isInside } = require('../electron/safety');

let passed = 0; let failed = 0;
async function check(name, fn) {
  try { await fn(); passed++; console.log(`  ✔ ${name}`); } catch (e) { failed++; console.log(`  ✖ ${name}\n    ${e && e.message}`); }
}

function collection(init) {
  let data = JSON.parse(JSON.stringify(init));
  return { get: () => data, update: (fn) => { const r = fn(data); return r; }, set: (v) => { data = v; } };
}
function fakeStore({ applications = [], settings = {} } = {}) {
  const store = {
    settings: collection({ dailyApplyLimit: 40, minMatchScore: 0, keys: {}, ...settings }),
    profile: collection({ values: { firstName: 'Ada', skills: ['javascript'] } }),
    resumes: collection({ items: [] }),
    campaigns: collection({ items: [] }),
    jobs: collection({ items: {} }),
    applications: collection({ items: applications }),
    qa: collection({ items: [] }),
    activity: collection({ items: [] }),
    profiles: collection({ items: [] }),
    careerPages: collection({ items: [] }),
  };
  store.resolveProfile = () => ({ id: 'main', label: 'Main profile', values: store.profile.get().values });
  store.resumesFor = () => store.resumes.get().items;
  store.qaFor = () => store.qa.get().items;
  return store;
}
function manager(store, extra = {}) {
  return new CampaignManager({
    store, getEngine: () => null, ai: {}, emit: () => {}, notify: () => {}, companies: () => ({}),
    getPlan: () => ({ label: 'Pro', campaigns: 3, dailyApplies: 100, autoSubmit: true, aiPerDay: 5 }), ...extra,
  });
}
const job = (i, company = 'Acme') => ({ id: `j${i}`, title: `Engineer ${i}`, company, location: 'Remote', description: 'javascript role', url: `https://boards.greenhouse.io/acme/jobs/${i}` });

(async () => {
  console.log('Desktop core safety checks');

  await check('localDay uses the local calendar day', () => {
    const d = new Date(2026, 10, 30, 0, 30);
    assert.strictEqual(localDay(d), '2026-11-30');
  });

  await check('one run never picks more than 2 jobs at one company', async () => {
    const store = fakeStore();
    const c = { id: 'c1', name: 'Test', mode: 'queue', roles: ['engineer'], minScore: 0 };
    store.campaigns.get().items.push(c);
    const m = manager(store);
    m.search = async () => ({ jobs: [1, 2, 3, 4, 5].map((i) => job(i)), stats: [] });
    await m.runOnce(c, new AbortController().signal);
    const acme = store.applications.get().items.filter((a) => a.job.company === 'Acme');
    assert.ok(acme.length <= 2, `expected ≤ 2, got ${acme.length}`);
  });

  await check('the same company+title from two searches is queued once', async () => {
    const store = fakeStore();
    const c = { id: 'c1', name: 'Test', mode: 'queue', roles: ['engineer'], minScore: 0 };
    store.campaigns.get().items.push(c);
    const m = manager(store);
    m.search = async () => ({ jobs: [{ ...job(1), id: 'a' }, { ...job(1), id: 'b' }], stats: [] });
    await m.runOnce(c, new AbortController().signal);
    assert.strictEqual(store.applications.get().items.length, 1);
  });

  await check('an application already applied to is never sent again', async () => {
    let engineAsked = 0;
    const store = fakeStore({ applications: [{ id: 'x', jobId: 'j1', job: job(1), status: 'applied', createdAt: new Date().toISOString() }] });
    const m = manager(store, { getEngine: () => { engineAsked++; return null; } });
    await m.applyApplication('x', { mode: 'auto' });
    await m.applyApplication('x', { mode: 'auto' });
    assert.strictEqual(engineAsked, 0);
    assert.strictEqual(store.applications.get().items[0].status, 'applied');
  });

  await check('an in-progress application is not started twice', async () => {
    let engineAsked = 0;
    const store = fakeStore({ applications: [{ id: 'x', jobId: 'j1', job: job(1), status: 'in-progress', createdAt: new Date().toISOString() }] });
    const m = manager(store, { getEngine: () => { engineAsked++; return null; } });
    await m.applyApplication('x', {});
    assert.strictEqual(engineAsked, 0);
  });

  await check('approving a queued job re-checks the per-company cap', async () => {
    const now = new Date().toISOString();
    const store = fakeStore({ applications: [
      { id: 'a1', jobId: 'j1', job: job(1), status: 'applied', createdAt: now },
      { id: 'a2', jobId: 'j2', job: job(2), status: 'applied', createdAt: now },
      { id: 'q', jobId: 'j3', job: job(3), status: 'queued', createdAt: now },
    ] });
    const m = manager(store, { getEngine: () => ({}) });
    await m.applyApplication('q', { mode: 'review' });
    assert.strictEqual(store.applications.get().items.find((a) => a.id === 'q').status, 'skipped');
  });

  await check("the user's own daily limit applies to manual approvals", async () => {
    const now = new Date().toISOString();
    const store = fakeStore({ settings: { dailyApplyLimit: 1 }, applications: [
      { id: 'a1', jobId: 'j1', job: job(1, 'Other'), status: 'applied', createdAt: now, attemptedAt: now },
      { id: 'q', jobId: 'j3', job: job(3), status: 'queued', createdAt: now },
    ] });
    const m = manager(store, { getEngine: () => ({}) });
    await m.applyApplication('q', { mode: 'review' });
    const q = store.applications.get().items.find((a) => a.id === 'q');
    assert.strictEqual(q.status, 'queued');
    assert.ok(q.events.some((e) => e.type === 'limit'));
  });

  await check('an interrupted application can be retried after a restart', () => {
    const store = fakeStore({ applications: [{ id: 'x', jobId: 'j1', job: job(1), status: 'in-progress', createdAt: new Date().toISOString() }] });
    const m = manager(store);
    assert.strictEqual(m.recoverInterrupted(), 1);
    assert.strictEqual(store.applications.get().items[0].status, 'failed');
  });

  await check('resuming campaigns survives one that is over the plan limit', () => {
    const store = fakeStore();
    store.campaigns.get().items.push({ id: 'c1', name: 'A', status: 'running' }, { id: 'c2', name: 'B', status: 'running' });
    const m = manager(store, { getPlan: () => ({ label: 'Free', campaigns: 0, dailyApplies: 5 }) });
    m.resumeAll();
    assert.ok(store.campaigns.get().items.every((c) => c.status === 'paused' && c.lastError));
  });

  await check('the daily AI allowance is kept in settings (survives a restart)', () => {
    const store = fakeStore({ settings: { aiProvider: 'local', localAi: { model: 'm', baseUrl: 'http://localhost:1' } } });
    manager(store).aiArgs();
    assert.strictEqual(manager(store).aiUsage.count, 1);
  });

  await check('only http, https and mailto links may be opened', () => {
    assert.ok(isSafeExternalUrl('https://example.com/jobs/1'));
    assert.ok(isSafeExternalUrl('mailto:hr@example.com'));
    for (const bad of ['file:///etc/hosts', 'smb://server/share', 'javascript:alert(1)', 'ms-settings:', 'not a url', '']) assert.ok(!isSafeExternalUrl(bad), bad);
  });

  await check('only files inside the data folder may be opened', () => {
    assert.ok(isInside('/data/Offerglide', '/data/Offerglide/resumes/cv.pdf'));
    assert.ok(!isInside('/data/Offerglide', '/data/Offerglide/../secret.txt'));
    assert.ok(!isInside('/data/Offerglide', '/etc/hosts'));
    assert.ok(!isInside('/data/Offerglide', '/data/Offerglide'));
  });

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();

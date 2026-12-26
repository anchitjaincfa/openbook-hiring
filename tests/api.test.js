import test from 'node:test';
import assert from 'node:assert/strict';
import { createHandler } from '../api/index.js';
import { templateDraft } from '../lib/generator.js';

const jd = 'Build reliable checkout services, investigate production failures, communicate incidents, and review system changes with engineering colleagues.';
const draft = templateDraft({ roleTitle: 'Software engineer', jd, roleFamily: 'engineering', skills: ['debugging'] });

function harness() {
  process.env.CREATOR_KEY = 'test-secret';
  process.env.PUBLIC_BASE_URL = 'https://example.test';
  const records = new Map();
  let now = Date.parse('2026-12-25T12:00:00Z');
  let sequence = 0;
  const store = {
    async read(path) { return records.has(path) ? structuredClone(records.get(path)) : null; },
    async write(path, value) {
      if (records.has(path)) throw Error('record exists');
      records.set(path, structuredClone(value));
    },
    async scan(prefix) {
      return [...records.entries()].filter(([path]) => path.startsWith(prefix)).map(([, value]) => structuredClone(value));
    },
    async latest(prefix) {
      const first = [...records.entries()].filter(([path]) => path.startsWith(prefix)).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)[0];
      return first ? structuredClone(first[1]) : null;
    }
  };
  const random = {
    id: () => 'id-' + (++sequence),
    token: () => String(++sequence).padStart(43, 'a')
  };
  const handler = createHandler({ store, clock: () => now, random, generate: async () => draft });
  async function call(body, token) {
    const req = {
      method: 'POST',
      body: body ? structuredClone(body) : { action: 'view', token },
      query: {},
      headers: { host: 'example.test' }
    };
    const headers = {};
    const res = {
      statusCode: 200,
      setHeader(name, value) { headers[name.toLowerCase()] = value; },
      end(value) { this.body = JSON.parse(value); }
    };
    await handler(req, res);
    return { status: res.statusCode, body: res.body, headers };
  }
  return { call, advance: ms => { now += ms; }, records };
}

function tokenFrom(url) {
  return new URL(url).hash.replace('#token=', '');
}

test('published assessment is frozen and candidate view hides reviewer guidance', async () => {
  const { call } = harness();
  const editableDraft = structuredClone(draft);
  const publication = await call({ action: 'publish', draft: editableDraft, creatorKey: 'test-secret' });
  assert.equal(publication.status, 200);
  assert.equal(publication.headers['cache-control'], 'no-store');
  const managerToken = publication.body.managerToken;
  editableDraft.task = 'Changed after publication';
  const managerView = await call(null, managerToken);
  assert.equal(managerView.body.assessment.task, draft.task);
  assert.equal(managerView.body.assessment.version, 1);

  const invitation = await call({ action: 'invite', token: managerToken, candidateName: 'Sample candidate', reviewerNames: ['Ari', 'Bea'] });
  assert.equal(invitation.status, 200);
  const candidateToken = tokenFrom(invitation.body.candidateUrl);
  const candidateView = await call(null, candidateToken);
  assert.equal(candidateView.body.role, 'candidate');
  assert.deepEqual(Object.keys(candidateView.body.assessment).sort(), ['id', 'roleTitle']);
  assert.equal(candidateView.body.assessment.task, undefined);
  assert.equal((await call({ action: 'start', token: candidateToken })).status, 200);
  const startedView = await call(null, candidateToken);
  assert.equal(startedView.body.assessment.task, draft.task);
  assert.equal(startedView.body.assessment.plantedIssue, undefined);
  assert.equal(startedView.body.assessment.reviewerNotes, undefined);
  assert.equal(startedView.body.assessment.rubric, undefined);
  assert.equal(startedView.body.assessment.followUpQuestions, undefined);
  assert.equal(JSON.stringify(startedView.body).includes(draft.plantedIssue), false);
});

test('capabilities enforce role boundaries and expiry', async () => {
  const { call, advance } = harness();
  const managerToken = (await call({ action: 'publish', draft, creatorKey: 'test-secret' })).body.managerToken;
  const invitation = (await call({ action: 'invite', token: managerToken, candidateName: 'Sample candidate', reviewerNames: ['Ari'] })).body;
  const candidateToken = tokenFrom(invitation.candidateUrl);
  const reviewerToken = tokenFrom(invitation.reviewerUrls[0].url);
  assert.equal((await call({ action: 'start', token: managerToken })).status, 403);
  assert.equal((await call({ action: 'score', token: candidateToken, scores: [] })).status, 403);
  assert.equal((await call({ action: 'invite', token: reviewerToken, candidateName: 'Other', reviewerNames: ['Pat'] })).status, 403);
  assert.equal((await call({ action: 'start', token: candidateToken })).status, 200);
  assert.equal((await call({ action: 'submit', token: candidateToken, response: 'I would investigate the checkout failures, verify the health checks, and validate retry behavior.' })).status, 200);
  advance(15 * 24 * 60 * 60 * 1000);
  assert.equal((await call(null, candidateToken)).status, 404);
  assert.equal((await call(null, reviewerToken)).status, 200);
  assert.equal((await call(null, managerToken)).status, 200);
});

test('server clock controls deadline and duplicate submission is rejected', async () => {
  const { call, advance } = harness();
  const managerToken = (await call({ action: 'publish', draft, creatorKey: 'test-secret' })).body.managerToken;
  const invitation = (await call({ action: 'invite', token: managerToken, candidateName: 'Sample candidate', reviewerNames: ['Ari'] })).body;
  const candidateToken = tokenFrom(invitation.candidateUrl);
  const response = 'I would investigate checkout failures, question the green health check, and verify retry and idempotency behavior.';
  assert.equal((await call({ action: 'submit', token: candidateToken, response })).status, 409);
  const first = await call({ action: 'start', token: candidateToken });
  assert.equal(first.status, 200);
  advance(10 * 60 * 1000);
  const second = await call({ action: 'start', token: candidateToken });
  assert.equal(second.status, 200);
  assert.equal(second.body.deadline, first.body.deadline);
  assert.equal((await call({ action: 'submit', token: candidateToken, response, promptLog: [{ tool: 'ChatGPT', prompt: 'Asked AI for hypotheses' }], caughtIssues: ['Health check omits checkout'] })).status, 200);
  assert.equal((await call({ action: 'submit', token: candidateToken, response, promptLog: [{ tool: 'ChatGPT', prompt: 'Asked AI for hypotheses' }], caughtIssues: ['Health check omits checkout'] })).status, 200);
  assert.equal((await call({ action: 'submit', token: candidateToken, response: response + ' A different final answer.' })).status, 409);

  const laterInvite = (await call({ action: 'invite', token: managerToken, candidateName: 'Later candidate', reviewerNames: ['Ari'] })).body;
  const laterToken = tokenFrom(laterInvite.candidateUrl);
  assert.equal((await call({ action: 'start', token: laterToken })).status, 200);
  advance(46 * 60 * 1000 + 1);
  assert.equal((await call({ action: 'submit', token: laterToken, response })).status, 409);
});

test('reviewers score independently and manager sees both scores and disagreement', async () => {
  const { call } = harness();
  const managerToken = (await call({ action: 'publish', draft, creatorKey: 'test-secret' })).body.managerToken;
  const invitation = (await call({ action: 'invite', token: managerToken, candidateName: 'Sample candidate', reviewerNames: ['Ari', 'Bea'] })).body;
  const candidateToken = tokenFrom(invitation.candidateUrl);
  const [ari, bea] = invitation.reviewerUrls.map(item => tokenFrom(item.url));
  const response = 'I would investigate checkout failures, question the green health check, and verify retry and idempotency behavior.';
  await call({ action: 'start', token: candidateToken });
  await call({ action: 'submit', token: candidateToken, response, promptLog: [], caughtIssues: [] });
  const before = await call(null, bea);
  assert.equal(before.body.scorecard, null);
  assert.equal(before.body.assessment.plantedIssue !== undefined, true);

  const score = (n, marker = '') => draft.rubric.map(item => ({ criterionId: item.id, score: n, evidence: 'Candidate cited concrete evidence and checks. ' + marker }));
  assert.equal((await call({ action: 'score', token: ari, scores: score(2, 'ARI_ONLY_EVIDENCE') })).status, 200);
  const beaView = await call(null, bea);
  assert.equal(beaView.body.scorecard, null);
  assert.equal(JSON.stringify(beaView.body).includes('ARI_ONLY_EVIDENCE'), false);
  assert.equal(JSON.stringify((await call(null, candidateToken)).body).includes('ARI_ONLY_EVIDENCE'), false);
  assert.equal((await call({ action: 'score', token: bea, scores: score(4) })).status, 200);
  assert.equal((await call({ action: 'score', token: ari, scores: score(3) })).status, 409);
  const manager = await call(null, managerToken);
  const candidate = manager.body.candidates[0];
  assert.equal(candidate.scorecards.length, 2);
  assert.equal(candidate.aggregate[0].average, 3);
  assert.equal(candidate.aggregate[0].spread, 2);
});

test('concurrent duplicate writes produce one winner and one conflict', async () => {
  const { call } = harness();
  const publication = await call({ action: 'publish', draft, creatorKey: 'test-secret' });
  assert.equal(publication.status, 200);
  const invitation = await call({ action: 'invite', token: publication.body.managerToken, candidateName: 'Sample candidate', reviewerNames: ['Ari'] });
  assert.equal(invitation.status, 200);
  const candidateToken = tokenFrom(invitation.body.candidateUrl);
  const reviewerToken = tokenFrom(invitation.body.reviewerUrls[0].url);
  assert.equal((await call({ action: 'start', token: candidateToken })).status, 200);
  const payload = { action: 'submit', token: candidateToken, response: 'I would investigate checkout failures, question the green health check, and verify retries.' };
  const submissions = await Promise.all([call(payload), call({ ...payload, response: payload.response + ' Different final answer.' })]);
  assert.deepEqual(submissions.map(result => result.status).sort(), [200, 409]);
  const scores = draft.rubric.map(item => ({ criterionId: item.id, score: 3, evidence: 'Candidate cited a concrete observation and check.' }));
  const reviews = await Promise.all([call({ action: 'score', token: reviewerToken, scores }), call({ action: 'score', token: reviewerToken, scores: scores.map(item => ({ ...item, score: 4 })) })]);
  assert.deepEqual(reviews.map(result => result.status).sort(), [200, 409]);
});

test('autosave is time bounded and finalize uses the latest pre-deadline snapshot', async () => {
  const { call, advance, records } = harness();
  const publication = await call({ action: 'publish', draft, creatorKey: 'test-secret' });
  assert.equal(publication.status, 200);
  const invited = await call({ action: 'invite', token: publication.body.managerToken, candidateName: 'Sample candidate', reviewerNames: ['Ari'] });
  assert.equal(invited.status, 200);
  const candidateToken = tokenFrom(invited.body.candidateUrl);
  const first = 'First draft: I would inspect the checkout failures and health check scope.';
  const latest = 'Latest draft: I would also verify retry behavior and idempotency.';
  const boundary = 'Deadline draft: I would verify health check scope, retries, and idempotency.';
  assert.equal((await call({ action: 'autosave', token: candidateToken, response: first, revision: 1, expectedPreviousRevision: 0 })).status, 409);
  assert.equal((await call({ action: 'start', token: candidateToken })).status, 200);
  advance(60_000);
  assert.equal((await call({ action: 'autosave', token: candidateToken, response: first, revision: 1, expectedPreviousRevision: 0 })).status, 200);
  advance(60_000);
  assert.equal((await call({ action: 'autosave', token: candidateToken, response: latest, revision: 2, expectedPreviousRevision: 1 })).status, 200);
  const inProgress = await call(null, candidateToken);
  assert.equal(inProgress.body.candidate.draft.response, latest);
  assert.equal([...records.keys()].filter(path => path.startsWith('drafts/')).length, 2);
  advance(43 * 60_000);
  assert.equal((await call({ action: 'autosave', token: candidateToken, response: boundary, revision: 3, expectedPreviousRevision: 2 })).status, 200);
  advance(1);
  assert.equal((await call({ action: 'autosave', token: candidateToken, response: 'After deadline', revision: 4, expectedPreviousRevision: 3 })).status, 409);
  assert.equal((await call({ action: 'finalize', token: candidateToken })).status, 409);
  advance(119_998);
  assert.equal((await call({ action: 'finalize', token: candidateToken })).status, 409);
  advance(2);
  const finalized = await call({ action: 'finalize', token: candidateToken, response: 'Forged late response' });
  assert.equal(finalized.status, 200);
  assert.equal(finalized.body.source, 'autosave');
  const candidateView = await call(null, candidateToken);
  assert.equal(candidateView.body.candidate.response, boundary);
  assert.notEqual(candidateView.body.candidate.response, first);
  assert.notEqual(candidateView.body.candidate.response, latest);
  assert.notEqual(candidateView.body.candidate.response, 'Forged late response');
  const submissionPath = [...records.keys()].find(path => path.startsWith('submissions/'));
  const persisted = structuredClone(records.get(submissionPath));
  advance(30_000);
  const retry = await call({ action: 'finalize', token: candidateToken, response: 'Different forged response' });
  assert.equal(retry.status, 200);
  assert.equal(retry.body.submittedAt, finalized.body.submittedAt);
  assert.deepEqual(records.get(submissionPath), persisted);
  assert.equal([...records.keys()].filter(path => path.startsWith('submissions/')).length, 1);
});

test('manager and reviewer views auto-finalize eligible saved work', async () => {
  for (const trigger of ['manager', 'reviewer']) {
    const { call, advance, records } = harness();
    const publication = await call({ action: 'publish', draft, creatorKey: 'test-secret' });
    assert.equal(publication.status, 200);
    const invited = await call({ action: 'invite', token: publication.body.managerToken, candidateName: 'Sample candidate', reviewerNames: ['Ari'] });
    assert.equal(invited.status, 200);
    const candidateToken = tokenFrom(invited.body.candidateUrl);
    const reviewerToken = tokenFrom(invited.body.reviewerUrls[0].url);
    const saved = 'Saved work: I would question the green checkout health check and inspect retry behavior.';
    assert.equal((await call({ action: 'start', token: candidateToken })).status, 200);
    assert.equal((await call({ action: 'autosave', token: candidateToken, response: saved, revision: 1, expectedPreviousRevision: 0 })).status, 200);
    advance(47 * 60_000 - 1);
    const premature = await call(null, trigger === 'manager' ? publication.body.managerToken : reviewerToken);
    assert.equal(premature.status, trigger === 'manager' ? 200 : 409);
    assert.equal([...records.keys()].filter(path => path.startsWith('submissions/')).length, 0);
    advance(2);
    const viewed = await call(null, trigger === 'manager' ? publication.body.managerToken : reviewerToken);
    assert.equal(viewed.status, 200);
    const persisted = [...records.entries()].filter(([path]) => path.startsWith('submissions/'));
    assert.equal(persisted.length, 1);
    assert.equal(persisted[0][1].response, saved);
    assert.equal(persisted[0][1].source, 'autosave');
    const response = trigger === 'manager' ? viewed.body.candidates[0].response : viewed.body.candidate.response;
    assert.equal(response, saved);
    const candidateView = await call(null, candidateToken);
    assert.equal(candidateView.body.candidate.submissionSource, 'autosave');
    assert.equal(candidateView.body.candidate.response, saved);
  }
});

test('an empty latest autosave never revives older deleted work', async () => {
  const { call, advance, records } = harness();
  const publication = await call({ action: 'publish', draft, creatorKey: 'test-secret' });
  assert.equal(publication.status, 200);
  const invited = await call({ action: 'invite', token: publication.body.managerToken, candidateName: 'Sample candidate', reviewerNames: ['Ari'] });
  assert.equal(invited.status, 200);
  const token = tokenFrom(invited.body.candidateUrl);
  assert.equal((await call({ action: 'start', token })).status, 200);
  const older = 'Older draft: I would investigate checkout retries and idempotency.';
  assert.equal((await call({ action: 'autosave', token, response: older, revision: 1, expectedPreviousRevision: 0 })).status, 200);
  advance(1);
  assert.equal((await call({ action: 'autosave', token, response: '', revision: 2, expectedPreviousRevision: 1 })).status, 200);
  assert.equal((await call(null, token)).body.candidate.draft.response, '');
  advance(47 * 60_000);
  const finalized = await call({ action: 'finalize', token });
  assert.equal(finalized.status, 200);
  assert.equal(finalized.body.source, 'autosave');
  const submissions = [...records.entries()].filter(([path]) => path.startsWith('submissions/'));
  assert.equal(submissions.length, 1);
  assert.equal(submissions[0][1].response, '');
  assert.notEqual(submissions[0][1].response, older);
});

test('stale cross-tab autosave cannot supersede newer work', async () => {
  const { call, advance, records } = harness();
  const publication = await call({ action: 'publish', draft, creatorKey: 'test-secret' });
  assert.equal(publication.status, 200);
  const invited = await call({ action: 'invite', token: publication.body.managerToken, candidateName: 'Sample candidate', reviewerNames: ['Ari'] });
  assert.equal(invited.status, 200);
  const token = tokenFrom(invited.body.candidateUrl);
  assert.equal((await call({ action: 'start', token })).status, 200);

  const initial = await call({ action: 'autosave', token, revision: 1, expectedPreviousRevision: 0, response: 'Initial candidate work after checking the first observation.' });
  assert.equal(initial.status, 200);
  const tabA = { action: 'autosave', token, revision: 2, expectedPreviousRevision: 1, response: 'Tab A current work with more detailed checkout checks.' };
  const tabB = { action: 'autosave', token, revision: 2, expectedPreviousRevision: 1, response: 'Tab B stale work with a conflicting conclusion.' };
  const results = await Promise.all([call(tabA), call(tabB)]);
  assert.deepEqual(results.map(result => result.status).sort(), [200, 409]);

  const winner = results[0].status === 200 ? tabA : tabB;
  const loser = results[0].status === 200 ? tabB : tabA;
  assert.equal((await call(loser)).status, 409);
  advance(1);
  const retry = await call(winner);
  assert.equal(retry.status, 200);
  assert.equal(retry.body.savedAt, results.find(result => result.status === 200).body.savedAt);

  const newer = { action: 'autosave', token, revision: 3, expectedPreviousRevision: 2, response: 'Newer current work with verified checkout and retry checks.' };
  assert.equal((await call(newer)).status, 200);
  assert.equal((await call(loser)).status, 409);
  assert.equal((await call(winner)).status, 200);
  assert.equal((await call({ action: 'autosave', token, revision: 4, response: 'Missing compare-and-save precondition.' })).status, 400);
  const staleHigh = await call({ action: 'autosave', token, revision: 99, expectedPreviousRevision: 1, response: 'Stale tab tries a high revision to overwrite current work.' });
  assert.equal(staleHigh.status, 400);
  const forgedFuture = await call({ action: 'autosave', token, revision: 99, expectedPreviousRevision: 98, response: 'Future revision tries to skip the current snapshot.' });
  assert.equal(forgedFuture.status, 409);
  const current = await call(null, token);
  assert.equal(current.status, 200);
  assert.equal(current.body.candidate.draft.response, newer.response);
  assert.equal(current.body.candidate.draft.revision, 3);
  assert.equal([...records.keys()].filter(path => path.startsWith('drafts/')).length, 3);
});

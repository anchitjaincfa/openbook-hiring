import test from 'node:test';
import assert from 'node:assert/strict';
import { createHandler } from '../api/index.js';
import { templateDraft } from '../lib/generator.js';

const jd = 'Build reliable checkout services, investigate production failures, communicate incidents, and review system changes with engineering colleagues.';
const draft = templateDraft({ roleTitle: 'Software engineer', jd, roleFamily: 'engineering', skills: ['debugging'] });

function harness() {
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
    }
  };
  const random = {
    id: () => 'id-' + (++sequence),
    token: () => String(++sequence).padStart(43, 'a')
  };
  const handler = createHandler({ store, clock: () => now, random, generate: async () => draft });
  async function call(body, token) {
    const req = {
      method: body ? 'POST' : 'GET',
      body,
      query: { token },
      headers: { host: 'example.test' }
    };
    const headers = {};
    const res = {
      statusCode: 200,
      setHeader(name, value) { headers[name] = value; },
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
  const publication = await call({ action: 'publish', draft: editableDraft });
  assert.equal(publication.status, 200);
  assert.equal(publication.headers['cache-control'], 'no-store');
  const managerToken = publication.body.managerToken;
  editableDraft.task = 'Changed after publication';
  const managerView = await call(null, managerToken);
  assert.notEqual(managerView.body.assessment.task, 'Changed after publication');
  assert.equal(managerView.body.assessment.version, 1);

  const invitation = await call({ action: 'invite', token: managerToken, candidateName: 'Sample candidate', reviewerNames: ['Ari', 'Bea'] });
  assert.equal(invitation.status, 200);
  const candidateToken = tokenFrom(invitation.body.candidateUrl);
  const candidateView = await call(null, candidateToken);
  assert.equal(candidateView.body.role, 'candidate');
  assert.equal(candidateView.body.assessment.plantedIssue, undefined);
  assert.equal(candidateView.body.assessment.reviewerNotes, undefined);
  assert.equal(candidateView.body.assessment.rubric, undefined);
  assert.equal(candidateView.body.assessment.followUpQuestions, undefined);
});

test('capabilities enforce role boundaries and expiry', async () => {
  const { call, advance } = harness();
  const managerToken = (await call({ action: 'publish', draft })).body.managerToken;
  const invitation = (await call({ action: 'invite', token: managerToken, candidateName: 'Sample candidate', reviewerNames: ['Ari'] })).body;
  const candidateToken = tokenFrom(invitation.candidateUrl);
  const reviewerToken = tokenFrom(invitation.reviewerUrls[0].url);
  assert.equal((await call({ action: 'start', token: managerToken })).status, 403);
  assert.equal((await call({ action: 'score', token: candidateToken, scores: [] })).status, 403);
  assert.equal((await call({ action: 'invite', token: reviewerToken, candidateName: 'Other', reviewerNames: ['Pat'] })).status, 403);
  advance(15 * 24 * 60 * 60 * 1000);
  assert.equal((await call(null, candidateToken)).status, 404);
  assert.equal((await call(null, reviewerToken)).status, 404);
  assert.equal((await call(null, managerToken)).status, 200);
});

test('server clock controls deadline and duplicate submission is rejected', async () => {
  const { call, advance } = harness();
  const managerToken = (await call({ action: 'publish', draft })).body.managerToken;
  const invitation = (await call({ action: 'invite', token: managerToken, candidateName: 'Sample candidate', reviewerNames: ['Ari'] })).body;
  const candidateToken = tokenFrom(invitation.candidateUrl);
  const response = 'I would investigate checkout failures, question the green health check, and verify retry and idempotency behavior.';
  assert.equal((await call({ action: 'submit', token: candidateToken, response })).status, 409);
  const first = await call({ action: 'start', token: candidateToken });
  const second = await call({ action: 'start', token: candidateToken });
  assert.equal(first.body.deadline, second.body.deadline);
  assert.equal((await call({ action: 'submit', token: candidateToken, response, promptLog: ['Asked AI for hypotheses'], caughtIssues: ['Health check omits checkout'] })).status, 200);
  assert.equal((await call({ action: 'submit', token: candidateToken, response })).status, 409);

  const laterInvite = (await call({ action: 'invite', token: managerToken, candidateName: 'Later candidate', reviewerNames: ['Ari'] })).body;
  const laterToken = tokenFrom(laterInvite.candidateUrl);
  await call({ action: 'start', token: laterToken });
  advance(45 * 60 * 1000 + 1);
  assert.equal((await call({ action: 'submit', token: laterToken, response })).status, 409);
});

test('reviewers score independently and manager sees both scores and disagreement', async () => {
  const { call } = harness();
  const managerToken = (await call({ action: 'publish', draft })).body.managerToken;
  const invitation = (await call({ action: 'invite', token: managerToken, candidateName: 'Sample candidate', reviewerNames: ['Ari', 'Bea'] })).body;
  const candidateToken = tokenFrom(invitation.candidateUrl);
  const [ari, bea] = invitation.reviewerUrls.map(item => tokenFrom(item.url));
  const response = 'I would investigate checkout failures, question the green health check, and verify retry and idempotency behavior.';
  await call({ action: 'start', token: candidateToken });
  await call({ action: 'submit', token: candidateToken, response, promptLog: [], caughtIssues: [] });
  const before = await call(null, bea);
  assert.equal(before.body.scorecard, null);
  assert.equal(before.body.assessment.plantedIssue !== undefined, true);

  const score = n => draft.rubric.map(item => ({ criterionId: item.id, score: n, evidence: 'Candidate cited concrete evidence and checks.' }));
  assert.equal((await call({ action: 'score', token: ari, scores: score(2) })).status, 200);
  const beaView = await call(null, bea);
  assert.equal(beaView.body.scorecard, null);
  assert.equal((await call({ action: 'score', token: bea, scores: score(4) })).status, 200);
  assert.equal((await call({ action: 'score', token: ari, scores: score(3) })).status, 409);
  const manager = await call(null, managerToken);
  const candidate = manager.body.candidates[0];
  assert.equal(candidate.scorecards.length, 2);
  assert.equal(candidate.aggregate[0].average, 3);
  assert.equal(candidate.aggregate[0].spread, 2);
});

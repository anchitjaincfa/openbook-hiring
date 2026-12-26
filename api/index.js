import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { createBlobStore } from '../lib/storage.js';
import { generateDraft } from '../lib/generator.js';
import { InputError, text, stringList, validateDraft, validateInput, validateScores, validateSubmission } from '../lib/validation.js';

const durationMs = 45 * 60 * 1000;
const dayMs = 24 * 60 * 60 * 1000;
const defaultRandom = {
  id: () => randomUUID(),
  token: () => randomBytes(32).toString('base64url')
};

const assessmentPath = id => 'assessments/' + id + '.json';
const invitePath = (assessmentId, candidateId) => 'invites/' + assessmentId + '/' + candidateId + '.json';
const sessionPath = candidateId => 'sessions/' + candidateId + '.json';
const submissionPath = candidateId => 'submissions/' + candidateId + '.json';
const scorePath = (candidateId, reviewerId) => 'scorecards/' + candidateId + '/' + reviewerId + '.json';
const capPath = token => 'capabilities/' + createHash('sha256').update(token).digest('hex') + '.json';

function send(res, status, data) {
  res.statusCode = status;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('cache-control', 'no-store');
  res.setHeader('referrer-policy', 'no-referrer');
  res.end(JSON.stringify(data));
}

function urlFor(req, token) {
  const base = process.env.PUBLIC_BASE_URL || (process.env.VERCEL_URL ? 'https://' + process.env.VERCEL_URL : 'https://' + req.headers.host);
  return base.replace(/\/$/, '') + '/#token=' + encodeURIComponent(token);
}

function publicAssessment(a, includeQuestions = false) {
  const out = {
    id: a.id,
    roleTitle: a.roleTitle,
    task: a.task,
    context: a.context,
    deliverables: a.deliverables,
    generationMode: a.generationMode,
    publishedAt: a.publishedAt
  };
  if (includeQuestions) out.followUpQuestions = a.followUpQuestions;
  return out;
}

function aggregate(scores, rubric) {
  return rubric.map(item => {
    const values = scores.map(s => s.scores.find(v => v.criterionId === item.id)?.score).filter(Number.isInteger);
    const average = values.length ? Math.round(values.reduce((a, b) => a + b, 0) / values.length * 10) / 10 : null;
    return { criterionId: item.id, name: item.name, average, spread: values.length ? Math.max(...values) - Math.min(...values) : null, count: values.length };
  });
}

function parseBody(req) {
  if (typeof req.body === 'string') {
    if (req.body.length > 40000) throw new InputError('Request too large.', 413);
    try { return JSON.parse(req.body); } catch { throw new InputError('Invalid JSON.'); }
  }
  if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) throw new InputError('JSON object required.');
  if (JSON.stringify(req.body).length > 40000) throw new InputError('Request too large.', 413);
  return req.body;
}

export function createHandler({ store = createBlobStore(), clock = () => Date.now(), random = defaultRandom, generate = generateDraft } = {}) {
  async function authorize(token, role) {
    if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(token)) throw new InputError('Invalid or expired link.', 404);
    const cap = await store.read(capPath(token));
    if (!cap || cap.expiresAt <= clock()) throw new InputError('Invalid or expired link.', 404);
    if (role && cap.role !== role) throw new InputError('This link cannot perform that action.', 403);
    return cap;
  }

  async function view(token) {
    const cap = await authorize(token);
    const assessment = await store.read(assessmentPath(cap.assessmentId));
    if (!assessment) throw new InputError('Assessment not found.', 404);
    const serverTime = new Date(clock()).toISOString();

    if (cap.role === 'manager') {
      const invites = await store.scan('invites/' + assessment.id + '/');
      const candidates = await Promise.all(invites.map(async invite => {
        const session = await store.read(sessionPath(invite.candidateId));
        const submission = await store.read(submissionPath(invite.candidateId));
        const scorecards = await store.scan('scorecards/' + invite.candidateId + '/');
        return {
          id: invite.candidateId, name: invite.candidateName,
          startedAt: session?.startedAt || null, deadline: session?.deadline || null,
          submittedAt: submission?.submittedAt || null,
          response: submission?.response || null,
          promptLog: submission?.promptLog || [],
          caughtIssues: submission?.caughtIssues || [],
          promptCount: submission?.promptLog.length || 0,
          errorCatchCount: submission?.caughtIssues.length || 0,
          scorecards: scorecards.map(s => ({ reviewerName: s.reviewerName, scores: s.scores, submittedAt: s.submittedAt })),
          aggregate: aggregate(scorecards, assessment.rubric)
        };
      }));
      return { role: 'manager', assessment, candidates, serverTime };
    }

    const invite = await store.read(invitePath(cap.assessmentId, cap.candidateId));
    if (!invite) throw new InputError('Invitation not found.', 404);
    const session = await store.read(sessionPath(cap.candidateId));
    const submission = await store.read(submissionPath(cap.candidateId));

    if (cap.role === 'candidate') {
      return {
        role: 'candidate',
        assessment: session ? publicAssessment(assessment, Boolean(submission)) : { id: assessment.id, roleTitle: assessment.roleTitle, generationMode: assessment.generationMode },
        candidate: {
          name: invite.candidateName,
          startedAt: session?.startedAt || null,
          deadline: session?.deadline || null,
          submittedAt: submission?.submittedAt || null,
          response: submission?.response || null,
          promptLog: submission?.promptLog || [],
          caughtIssues: submission?.caughtIssues || []
        },
        serverTime
      };
    }

    if (cap.role === 'reviewer') {
      if (!submission) throw new InputError('Candidate has not submitted yet.', 409);
      const scorecard = await store.read(scorePath(cap.candidateId, cap.reviewerId));
      return {
        role: 'reviewer',
        assessment: { ...publicAssessment(assessment, true), rubric: assessment.rubric, reviewerNotes: assessment.reviewerNotes, plantedIssue: assessment.plantedIssue },
        candidate: { id: cap.candidateId, name: invite.candidateName, response: submission.response, promptLog: submission.promptLog, caughtIssues: submission.caughtIssues, submittedAt: submission.submittedAt },
        reviewerName: cap.reviewerName,
        scorecard: scorecard || null,
        serverTime
      };
    }
    throw new InputError('Unknown link role.', 403);
  }

  async function action(body, req) {
    switch (body.action) {
      case 'draft': {
        const input = validateInput(body);
        return { draft: await generate(input) };
      }
      case 'publish': {
        const draft = validateDraft(body.draft);
        const id = random.id();
        const token = random.token();
        const assessment = { ...draft, id, publishedAt: new Date(clock()).toISOString(), version: 1 };
        await store.write(assessmentPath(id), assessment);
        await store.write(capPath(token), { role: 'manager', assessmentId: id, expiresAt: clock() + 30 * dayMs });
        return { managerToken: token, managerUrl: urlFor(req, token) };
      }
      case 'invite': {
        const cap = await authorize(body.token, 'manager');
        const candidateName = text(body.candidateName, 'Candidate name', 2, 100);
        const reviewerNames = stringList(body.reviewerNames, 'Reviewer names', 6, 100);
        if (!reviewerNames.length) throw new InputError('Add at least one reviewer.');
        const candidateId = random.id();
        const candidateToken = random.token();
        const reviewers = reviewerNames.map(name => ({ id: random.id(), name, token: random.token() }));
        await store.write(invitePath(cap.assessmentId, candidateId), {
          assessmentId: cap.assessmentId, candidateId, candidateName,
          reviewerNames, createdAt: new Date(clock()).toISOString()
        });
        const expiresAt = clock() + 14 * dayMs;
        await store.write(capPath(candidateToken), { role: 'candidate', assessmentId: cap.assessmentId, candidateId, expiresAt });
        await Promise.all(reviewers.map(r => store.write(capPath(r.token), {
          role: 'reviewer', assessmentId: cap.assessmentId, candidateId,
          reviewerId: r.id, reviewerName: r.name, expiresAt
        })));
        return { candidateUrl: urlFor(req, candidateToken), reviewerUrls: reviewers.map(r => ({ name: r.name, url: urlFor(req, r.token) })) };
      }
      case 'start': {
        const cap = await authorize(body.token, 'candidate');
        let session = await store.read(sessionPath(cap.candidateId));
        if (!session) {
          const startedAt = new Date(clock()).toISOString();
          const deadline = new Date(clock() + durationMs).toISOString();
          session = { candidateId: cap.candidateId, startedAt, deadline };
          try { await store.write(sessionPath(cap.candidateId), session); }
          catch (error) {
            const existing = await store.read(sessionPath(cap.candidateId));
            if (!existing) throw error;
            session = existing;
          }
        }
        return { startedAt: session.startedAt, deadline: session.deadline, serverTime: new Date(clock()).toISOString() };
      }
      case 'submit': {
        const cap = await authorize(body.token, 'candidate');
        const session = await store.read(sessionPath(cap.candidateId));
        if (!session) throw new InputError('Start the assessment first.', 409);
        if (clock() > Date.parse(session.deadline)) throw new InputError('The 45-minute window has ended.', 409);
        if (await store.read(submissionPath(cap.candidateId))) throw new InputError('Response already submitted.', 409);
        const submission = { candidateId: cap.candidateId, ...validateSubmission(body), submittedAt: new Date(clock()).toISOString() };
        try { await store.write(submissionPath(cap.candidateId), submission); }
        catch (error) {
          if (await store.read(submissionPath(cap.candidateId))) throw new InputError('Response already submitted.', 409);
          throw error;
        }
        return { submittedAt: submission.submittedAt };
      }
      case 'score': {
        const cap = await authorize(body.token, 'reviewer');
        const submission = await store.read(submissionPath(cap.candidateId));
        if (!submission) throw new InputError('Candidate has not submitted yet.', 409);
        if (await store.read(scorePath(cap.candidateId, cap.reviewerId))) throw new InputError('Scorecard already submitted.', 409);
        const assessment = await store.read(assessmentPath(cap.assessmentId));
        const scores = validateScores(body.scores, assessment.rubric);
        const scorecard = {
          assessmentId: cap.assessmentId, candidateId: cap.candidateId,
          reviewerId: cap.reviewerId, reviewerName: cap.reviewerName,
          scores, submittedAt: new Date(clock()).toISOString()
        };
        try { await store.write(scorePath(cap.candidateId, cap.reviewerId), scorecard); }
        catch (error) {
          if (await store.read(scorePath(cap.candidateId, cap.reviewerId))) throw new InputError('Scorecard already submitted.', 409);
          throw error;
        }
        return { submittedAt: scorecard.submittedAt };
      }
      case 'view': return view(body.token);
      default: throw new InputError('Unknown action.');
    }
  }

  return async function handler(req, res) {
    try {
      if (req.method !== 'POST') {
        res.setHeader('allow', 'POST');
        throw new InputError('Method not allowed.', 405);
      }
      const body = parseBody(req);
      return send(res, 200, await action(body, req));
    } catch (error) {
      if (error instanceof InputError) return send(res, error.status, { error: error.message });
      console.error('API error:', error?.name || 'unknown');
      return send(res, 500, { error: 'Temporary server error. Please try again.' });
    }
  };
}

export default createHandler();

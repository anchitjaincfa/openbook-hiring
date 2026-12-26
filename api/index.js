import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { createBlobStore } from '../lib/storage.js';
import { generateDraft } from '../lib/generator.js';
import { InputError, text, stringList, validateDraft, validateInput, validateScores, validateSubmission } from '../lib/validation.js';

export const config = { maxDuration: 60 };
const durationMs = 45 * 60 * 1000;
const finalizationDelayMs = 120 * 1000;
const dayMs = 24 * 60 * 60 * 1000;
const defaultRandom = {
  id: () => randomUUID(),
  token: () => randomBytes(32).toString('base64url')
};

const assessmentPath = id => 'assessments/' + id + '.json';
const invitePath = (assessmentId, candidateId) => 'invites/' + assessmentId + '/' + candidateId + '.json';
const sessionPath = candidateId => 'sessions/' + candidateId + '.json';
const submissionPath = candidateId => 'submissions/' + candidateId + '.json';
const draftPrefix = candidateId => 'drafts/' + candidateId + '/';
const scorePath = (candidateId, reviewerId) => 'scorecards/' + candidateId + '/' + reviewerId + '.json';
const capPath = token => 'capabilities/' + createHash('sha256').update(token).digest('hex') + '.json';

function send(res, status, data) {
  res.statusCode = status;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('cache-control', 'no-store');
  res.setHeader('referrer-policy', 'no-referrer');
  res.end(JSON.stringify(data));
}

function urlFor(token) {
  const host = process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL;
  const base = process.env.PUBLIC_BASE_URL || (host && 'https://' + host);
  if (!base) throw new Error('PUBLIC_BASE_URL is not configured.');
  return base.replace(/\/$/, '') + '/#token=' + encodeURIComponent(token);
}

function requireCreator(key) {
  const expected = process.env.CREATOR_KEY;
  if (!expected) throw new Error('CREATOR_KEY is not configured.');
  const digest = value => createHash('sha256').update(String(value ?? '')).digest();
  if (!timingSafeEqual(digest(key), digest(expected))) throw new InputError('Invalid manager access code.', 401);
}

function fingerprint(value) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

function publicAssessment(a, includeQuestions = false) {
  const out = {
    id: a.id,
    roleTitle: a.roleTitle,
    task: a.task,
    context: a.context,
    deliverables: a.deliverables,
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
  let body;
  try { body = req.body; } catch { throw new InputError('Invalid JSON.'); }
  const raw = typeof body === 'string' ? body : JSON.stringify(body ?? null);
  if (Buffer.byteLength(raw, 'utf8') > 128 * 1024) throw new InputError('Request too large.', 413);
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch { throw new InputError('Invalid JSON.'); }
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new InputError('JSON object required.');
  return body;
}

export function createHandler({ store = createBlobStore(), clock = () => Date.now(), random = defaultRandom, generate = generateDraft } = {}) {
  async function authorize(token, role) {
    if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(token)) throw new InputError('Invalid or expired link.', 404);
    const cap = await store.read(capPath(token));
    if (!cap || cap.expiresAt <= clock()) throw new InputError('Invalid or expired link.', 404);
    if (role && cap.role !== role) throw new InputError('This link cannot perform that action.', 403);
    return cap;
  }

  async function latestDraft(candidateId) {
    if (typeof store.latest === 'function') return store.latest(draftPrefix(candidateId));
    const drafts = await store.scan(draftPrefix(candidateId));
    drafts.sort((a, b) => b.revision - a.revision);
    return drafts[0] || null;
  }

  async function finalizeExpired(candidateId, session, required = false) {
    const existing = await store.read(submissionPath(candidateId));
    if (existing) return existing;
    if (!session) {
      if (required) throw new InputError('Start the assessment first.', 409);
      return null;
    }
    if (clock() < Date.parse(session.deadline) + finalizationDelayMs) {
      if (required) throw new InputError('Finalization is not ready yet.', 409);
      return null;
    }
    const draft = await latestDraft(candidateId);
    if (!draft || draft.savedAtMs > Date.parse(session.deadline)) {
      if (required) throw new InputError('No pre-deadline saved work is available.', 409);
      return null;
    }
    const work = { response: draft.response, promptLog: draft.promptLog, caughtIssues: draft.caughtIssues };
    const submission = {
      candidateId, ...work, fingerprint: fingerprint(work),
      submittedAt: session.deadline, finalizedAt: new Date(clock()).toISOString(), source: 'autosave', savedAt: draft.savedAt
    };
    try { await store.write(submissionPath(candidateId), submission); }
    catch (error) {
      const saved = await store.read(submissionPath(candidateId));
      if (saved) return saved;
      throw error;
    }
    return submission;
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
        let submission;
        let finalizationPending = false;
        try { submission = await finalizeExpired(invite.candidateId, session); }
        catch { finalizationPending = true; submission = null; }
        const scorecards = await store.scan('scorecards/' + invite.candidateId + '/');
        return {
          id: invite.candidateId, name: invite.candidateName,
          startedAt: session?.startedAt || null, deadline: session?.deadline || null,
          submittedAt: submission?.submittedAt || null,
          finalizationPending,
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
    const submission = await finalizeExpired(cap.candidateId, session);

    if (cap.role === 'candidate') {
      const draft = session && !submission ? await latestDraft(cap.candidateId) : null;
      return {
        role: 'candidate',
        assessment: session ? publicAssessment(assessment, Boolean(submission)) : { id: assessment.id, roleTitle: assessment.roleTitle },
        candidate: {
          name: invite.candidateName,
          startedAt: session?.startedAt || null,
          deadline: session?.deadline || null,
          submittedAt: submission?.submittedAt || null,
          response: submission?.response || null,
          promptLog: submission?.promptLog || [],
          caughtIssues: submission?.caughtIssues || [],
          submissionSource: submission?.source || null,
          lastSavedAt: draft?.savedAt || submission?.savedAt || null,
          draft: draft ? { response: draft.response, promptLog: draft.promptLog, caughtIssues: draft.caughtIssues, savedAt: draft.savedAt, revision: draft.revision } : null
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
        requireCreator(body.creatorKey);
        const input = validateInput(body);
        return { draft: await generate(input) };
      }
      case 'publish': {
        requireCreator(body.creatorKey);
        const draft = validateDraft(body.draft);
        const id = random.id();
        const token = random.token();
        const assessment = { ...draft, id, publishedAt: new Date(clock()).toISOString(), version: 1 };
        await store.write(assessmentPath(id), assessment);
        await store.write(capPath(token), { role: 'manager', assessmentId: id, expiresAt: clock() + 90 * dayMs });
        return { managerToken: token, managerUrl: urlFor(token) };
      }
      case 'invite': {
        const cap = await authorize(body.token, 'manager');
        const candidateName = text(body.candidateName, 'Candidate name', 2, 100);
        const reviewerNames = stringList(body.reviewerNames, 'Reviewer names', 6, 100);
        if (!reviewerNames.length) throw new InputError('Add at least one reviewer.');
        if (cap.expiresAt - clock() < 30 * dayMs) throw new InputError('Assessment is closing; publish a new one.', 409);
        const invites = await store.scan('invites/' + cap.assessmentId + '/');
        if (invites.length >= 50) throw new InputError('This assessment has reached its 50-candidate limit.', 409);
        const candidateId = random.id();
        const candidateToken = random.token();
        const reviewers = reviewerNames.map(name => ({ id: random.id(), name, token: random.token() }));
        const candidateExpiresAt = clock() + 14 * dayMs;
        const reviewerExpiresAt = clock() + 30 * dayMs;
        await store.write(capPath(candidateToken), { role: 'candidate', assessmentId: cap.assessmentId, candidateId, expiresAt: candidateExpiresAt });
        await Promise.all(reviewers.map(r => store.write(capPath(r.token), {
          role: 'reviewer', assessmentId: cap.assessmentId, candidateId,
          reviewerId: r.id, reviewerName: r.name, expiresAt: reviewerExpiresAt
        })));
        await store.write(invitePath(cap.assessmentId, candidateId), {
          assessmentId: cap.assessmentId, candidateId, candidateName,
          reviewerNames, createdAt: new Date(clock()).toISOString()
        });
        return { candidateUrl: urlFor(candidateToken), reviewerUrls: reviewers.map(r => ({ name: r.name, url: urlFor(r.token) })) };
      }
      case 'start': {
        const cap = await authorize(body.token, 'candidate');
        let session = await store.read(sessionPath(cap.candidateId));
        if (!session) {
          if (cap.expiresAt <= clock() + durationMs + finalizationDelayMs) throw new InputError('This link expires too soon to start.', 409);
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
      case 'autosave': {
        const cap = await authorize(body.token, 'candidate');
        const session = await store.read(sessionPath(cap.candidateId));
        if (!session) throw new InputError('Start the assessment first.', 409);
        if (!Number.isInteger(body.revision) || body.revision < 1 || body.revision > 300 ||
            !Number.isInteger(body.expectedPreviousRevision) ||
            body.expectedPreviousRevision !== body.revision - 1) {
          throw new InputError('Autosave revision must follow the previous saved revision.');
        }
        const work = validateSubmission(body, { autosave: true });
        const path = draftPrefix(cap.candidateId) + String(999999 - body.revision).padStart(6, '0') + '.json';
        const workFingerprint = fingerprint(work);
        const existingAtRevision = await store.read(path);
        if (existingAtRevision) {
          if (existingAtRevision.fingerprint !== workFingerprint) throw new InputError('Autosave revision already used.', 409);
          return { savedAt: existingAtRevision.savedAt, deadline: session.deadline, revision: existingAtRevision.revision };
        }
        if (await store.read(submissionPath(cap.candidateId))) throw new InputError('Response already submitted.', 409);
        const now = clock();
        if (now > Date.parse(session.deadline)) throw new InputError('The 45-minute window has ended.', 409);
        const latest = await latestDraft(cap.candidateId);
        if ((latest?.revision || 0) !== body.expectedPreviousRevision) {
          throw new InputError('Saved work changed in another tab. Reload before saving.', 409);
        }
        const savedAt = new Date(now).toISOString();
        const snapshot = { candidateId: cap.candidateId, revision: body.revision, savedAtMs: now, savedAt, ...work, fingerprint: workFingerprint };
        try { await store.write(path, snapshot); }
        catch (error) {
          const saved = await store.read(path);
          if (saved?.fingerprint === workFingerprint) return { savedAt: saved.savedAt, deadline: session.deadline, revision: saved.revision };
          if (saved) throw new InputError('Autosave revision already used.', 409);
          throw error;
        }
        return { savedAt, deadline: session.deadline, revision: body.revision };
      }
      case 'finalize': {
        const cap = await authorize(body.token, 'candidate');
        const session = await store.read(sessionPath(cap.candidateId));
        const submission = await finalizeExpired(cap.candidateId, session, true);
        return { submittedAt: submission.submittedAt, source: submission.source || 'submitted' };
      }
      case 'submit': {
        const cap = await authorize(body.token, 'candidate');
        const session = await store.read(sessionPath(cap.candidateId));
        if (!session) throw new InputError('Start the assessment first.', 409);
        const validated = validateSubmission(body);
        const existing = await store.read(submissionPath(cap.candidateId));
        const submissionFingerprint = fingerprint(validated);
        if (existing) {
          if (existing.fingerprint === submissionFingerprint) return { submittedAt: existing.submittedAt, source: existing.source || 'submitted' };
          throw new InputError('Response already submitted.', 409);
        }
        if (clock() > Date.parse(session.deadline)) throw new InputError('The 45-minute window has ended. Saved work will be finalized after the in-flight buffer.', 409);
        const submission = { candidateId: cap.candidateId, ...validated, fingerprint: submissionFingerprint, submittedAt: new Date(clock()).toISOString(), source: 'submitted' };
        try { await store.write(submissionPath(cap.candidateId), submission); }
        catch (error) {
          const saved = await store.read(submissionPath(cap.candidateId));
          if (saved?.fingerprint === submissionFingerprint) return { submittedAt: saved.submittedAt, source: saved.source || 'submitted' };
          if (saved) throw new InputError('Response already submitted.', 409);
          throw error;
        }
        return { submittedAt: submission.submittedAt, source: submission.source };
      }
      case 'score': {
        const cap = await authorize(body.token, 'reviewer');
        const session = await store.read(sessionPath(cap.candidateId));
        const submission = await finalizeExpired(cap.candidateId, session);
        if (!submission) throw new InputError('Candidate has not submitted yet.', 409);
        const assessment = await store.read(assessmentPath(cap.assessmentId));
        const scores = validateScores(body.scores, assessment.rubric);
        const scoreFingerprint = fingerprint(scores);
        const existing = await store.read(scorePath(cap.candidateId, cap.reviewerId));
        if (existing) {
          if (existing.fingerprint === scoreFingerprint) return { submittedAt: existing.submittedAt };
          throw new InputError('Scorecard already submitted.', 409);
        }
        const scorecard = {
          assessmentId: cap.assessmentId, candidateId: cap.candidateId,
          reviewerId: cap.reviewerId, reviewerName: cap.reviewerName,
          scores, fingerprint: scoreFingerprint, submittedAt: new Date(clock()).toISOString()
        };
        try { await store.write(scorePath(cap.candidateId, cap.reviewerId), scorecard); }
        catch (error) {
          const saved = await store.read(scorePath(cap.candidateId, cap.reviewerId));
          if (saved?.fingerprint === scoreFingerprint) return { submittedAt: saved.submittedAt };
          if (saved) throw new InputError('Scorecard already submitted.', 409);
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

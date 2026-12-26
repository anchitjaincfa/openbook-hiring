import test from 'node:test';
import assert from 'node:assert/strict';
import { InputError, validateDraft, validateInput, validateScores, validateSubmission } from '../lib/validation.js';
import { templateDraft } from '../lib/generator.js';

const input = {
  roleTitle: 'Product manager',
  jd: 'Own product discovery and delivery. Work with design and engineering to improve activation, assess evidence, and communicate tradeoffs to the team.',
  roleFamily: 'product',
  skills: ['research', 'prioritization']
};

test('job description and role family are bounded', () => {
  assert.throws(() => validateInput({ ...input, jd: 'short' }), InputError);
  assert.throws(() => validateInput({ ...input, jd: 'x'.repeat(6001) }), InputError);
  assert.throws(() => validateInput({ ...input, roleFamily: 'unknown' }), InputError);
  assert.deepEqual(validateInput(input).skills, ['research', 'prioritization']);
});

test('published draft validation strips unexpected fields and requires unique rubric IDs', () => {
  const draft = templateDraft(input);
  const normalized = validateDraft({ ...draft, injectedAnswer: 'hidden' });
  assert.equal(normalized.injectedAnswer, undefined);
  assert.equal(normalized.rubric.length, 5);
  assert.equal(normalized.followUpQuestions.length >= 2, true);
  assert.throws(() => validateDraft({
    ...draft,
    rubric: draft.rubric.map((item, i) => i === 1 ? { ...item, id: draft.rubric[0].id } : item)
  }), InputError);
});

test('candidate submission bounds response, prompt, and caught issue logs', () => {
  const submitted = validateSubmission({
    response: 'I would test activation against a fresh cohort and check the biased survey sample.',
    promptLog: [{ tool: 'ChatGPT', prompt: 'Asked AI for alternatives' }],
    caughtIssues: ['Survey respondents are not representative']
  });
  assert.equal(submitted.promptLog.length, 1);
  assert.throws(() => validateSubmission({ response: 'x'.repeat(20001), promptLog: [], caughtIssues: [] }), InputError);
  assert.throws(() => validateSubmission({ response: submitted.response, promptLog: Array(21).fill({ tool: 'ChatGPT', prompt: 'prompt' }), caughtIssues: [] }), InputError);
  assert.throws(() => validateSubmission({ response: submitted.response, promptLog: [], caughtIssues: Array(11).fill('issue') }), InputError);
  assert.throws(() => validateSubmission({ response: submitted.response, promptLog: [{ tool: 'ChatGPT', prompt: 'x'.repeat(1001) }], caughtIssues: [] }), InputError);
});

test('review scores require integer anchors and independent evidence', () => {
  const rubric = templateDraft(input).rubric;
  const scores = rubric.map(item => ({ criterionId: item.id, score: 3, evidence: 'The candidate cited a specific observation.' }));
  assert.equal(validateScores(scores, rubric).length, 5);
  assert.throws(() => validateScores(scores.map((item, i) => i === 1 ? { ...item, criterionId: scores[0].criterionId } : item), rubric), InputError);
  assert.throws(() => validateScores(scores.map((item, i) => i === 1 ? { ...item, evidence: 'vague' } : item), rubric), InputError);
  for (const invalid of [0, 5, 2.5, '3', NaN]) {
    assert.throws(() => validateScores(scores.map((item, i) => i === 1 ? { ...item, score: invalid } : item), rubric), InputError);
  }
});

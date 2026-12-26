import test from 'node:test';
import assert from 'node:assert/strict';
import { templateDraft, generateDraft } from '../lib/generator.js';
import { validateDraft } from '../lib/validation.js';

const base = {
  roleTitle: 'Software engineer',
  jd: 'Build and operate reliable checkout services, investigate production failures, communicate incidents, and review system changes with colleagues.',
  roleFamily: 'engineering',
  skills: ['debugging']
};

test('curated template creates a checkable scenario and valid rubric', () => {
  const draft = templateDraft(base);
  assert.equal(draft.generationMode, 'template');
  assert.match(draft.task, /checkout/i);
  assert.match(draft.context, /health check/i);
  assert.match(draft.plantedIssue, /checkout/i);
  assert.equal(draft.deliverables.length >= 2, true);
  assert.equal(draft.followUpQuestions.length >= 2, true);
  assert.equal(draft.rubric.length, 5);
  for (const item of draft.rubric) {
    for (const level of [1, 2, 3, 4]) assert.ok(item.anchors[level]);
  }
});

test('each role family has a publishable scenario', () => {
  const scenarios = ['engineering', 'product', 'design', 'operations', 'general']
    .map(roleFamily => validateDraft(templateDraft({ ...base, roleFamily })));
  assert.equal(scenarios.length, 5);
  assert.equal(new Set(scenarios.map(draft => draft.task)).size, 5);
  assert.ok(scenarios.every(draft => draft.rubric.length === 5));
  const unknown = templateDraft({ ...base, roleFamily: 'not-a-family' });
  assert.match(unknown.context, /12 vocal users/);
});

test('generator makes no AI request when unconfigured', async () => {
  const model = process.env.AI_GATEWAY_MODEL;
  const oidc = process.env.VERCEL_OIDC_TOKEN;
  const key = process.env.AI_GATEWAY_API_KEY;
  try {
    delete process.env.AI_GATEWAY_MODEL;
    delete process.env.VERCEL_OIDC_TOKEN;
    delete process.env.AI_GATEWAY_API_KEY;
    let calls = 0;
    const result = await generateDraft(base, async () => { calls++; throw Error('unexpected AI call'); });
    assert.equal(calls, 0);
    assert.equal(result.generationMode, 'template');
  } finally {
    if (model === undefined) delete process.env.AI_GATEWAY_MODEL; else process.env.AI_GATEWAY_MODEL = model;
    if (oidc === undefined) delete process.env.VERCEL_OIDC_TOKEN; else process.env.VERCEL_OIDC_TOKEN = oidc;
    if (key === undefined) delete process.env.AI_GATEWAY_API_KEY; else process.env.AI_GATEWAY_API_KEY = key;
  }
});

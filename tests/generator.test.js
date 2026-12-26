import test from 'node:test';
import assert from 'node:assert/strict';
import { templateDraft, generateDraft } from '../lib/generator.js';

const base = {
  roleTitle: 'Software engineer',
  jd: 'Build and operate reliable checkout services, investigate production failures, communicate incidents, and review system changes with colleagues.',
  roleFamily: 'engineering',
  skills: ['debugging']
};

test('curated template creates a 45-minute-friendly, checkable scenario', () => {
  const draft = templateDraft(base);
  assert.equal(draft.generationMode, 'template');
  assert.match(draft.task, /checkout/i);
  assert.match(draft.context, /health check/i);
  assert.match(draft.plantedIssue, /checkout/i);
  assert.equal(draft.deliverables.length >= 2, true);
  assert.equal(draft.followUpQuestions.length >= 2, true);
  for (const item of draft.rubric) {
    for (const level of [1, 2, 3, 4]) assert.ok(item.anchors[level]);
  }
});

test('role families have distinct scenarios and unknown values use general template', () => {
  const engineering = templateDraft(base);
  const product = templateDraft({ ...base, roleFamily: 'product' });
  const general = templateDraft({ ...base, roleFamily: 'not-a-family' });
  assert.notEqual(engineering.task, product.task);
  assert.match(general.context, /12 vocal users/);
});

test('generator uses a labeled template when AI is unconfigured', async () => {
  const model = process.env.AI_GATEWAY_MODEL;
  const oidc = process.env.VERCEL_OIDC_TOKEN;
  const key = process.env.AI_GATEWAY_API_KEY;
  try {
    delete process.env.AI_GATEWAY_MODEL;
    delete process.env.VERCEL_OIDC_TOKEN;
    delete process.env.AI_GATEWAY_API_KEY;
    const result = await generateDraft(base, () => { throw Error('must not call AI'); });
    assert.equal(result.generationMode, 'template');
  } finally {
    if (model === undefined) delete process.env.AI_GATEWAY_MODEL; else process.env.AI_GATEWAY_MODEL = model;
    if (oidc === undefined) delete process.env.VERCEL_OIDC_TOKEN; else process.env.VERCEL_OIDC_TOKEN = oidc;
    if (key === undefined) delete process.env.AI_GATEWAY_API_KEY; else process.env.AI_GATEWAY_API_KEY = key;
  }
});

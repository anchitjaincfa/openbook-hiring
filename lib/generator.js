import { validateDraft } from './validation.js';
import { getVercelOidcToken } from '@vercel/oidc';

const rubric = [
  ['problem-framing', 'Problem framing', 'Identifies the real decision, constraints, and unknowns.'],
  ['reasoning', 'Reasoning', 'Uses evidence and makes tradeoffs explicit.'],
  ['ai-use', 'AI use and verification', 'Uses AI transparently and checks outputs before trusting them.'],
  ['execution', 'Execution', 'Produces a useful, concrete artifact within the timebox.'],
  ['communication', 'Communication', 'Explains a recommendation clearly and acknowledges limits.']
].map(([id, name, description]) => ({
  id, name, description,
  anchors: {
    1: 'Missing or unsupported work; little usable evidence.',
    2: 'Partial work with important gaps or weak evidence.',
    3: 'Clear, useful work supported by relevant evidence.',
    4: 'Excellent work with explicit checks, tradeoffs, and next steps.'
  }
}));

const scenarios = {
  engineering: {
    task: 'Diagnose a checkout failure spike and write an incident response memo. Recommend one immediate mitigation, one permanent fix, and a verification plan. You may use AI tools, but show what you checked yourself.',
    context: 'A checkout service changed at 09:00. Error rate rose from 0.4% to 7.2% by 09:20. A dashboard labels the 09:00 deploy as healthy, but its health check covers only the landing page. Retry traffic rose 4x; the payment provider status page is green. Customer reports mention duplicate authorization attempts.',
    issue: 'The deploy health check omits checkout; a candidate should challenge its green status and investigate retry/idempotency behavior.',
    deliverables: ['A one-page incident diagnosis with confidence levels', 'An immediate mitigation and rollback decision', 'A short verification and monitoring plan'],
    questions: ['Which observation would most change your diagnosis?', 'How would you test whether retries caused duplicate authorizations?', 'What did AI suggest that you rejected or verified?']
  },
  product: {
    task: 'Prioritize a retention experiment for a subscription product. Write a decision memo with a chosen experiment, metric, guardrail, and first-week plan. AI use is allowed; show your checks.',
    context: 'Monthly churn rose from 4.1% to 5.0%. Support tickets rose 18%, concentrated among new users. A survey says 74% of respondents love the onboarding flow, but only 12% of new users answered it. Trial activation fell from 61% to 49%. Engineering can ship one experiment this week.',
    issue: 'The survey has severe response bias; activation decline is a stronger signal than positive survey sentiment.',
    deliverables: ['A prioritized experiment with hypothesis', 'Primary metric and safety guardrail', 'A one-week execution and learning plan'],
    questions: ['What would make you stop the experiment early?', 'How did you account for survey selection bias?', 'Which AI-generated idea did you discard, and why?']
  },
  design: {
    task: 'Redesign the first-run flow for a scheduling app. Provide a concise flow, microcopy for the key screen, and a usability test plan. AI use is allowed; explain validation.',
    context: 'The signup flow has four screens. 42% of users exit on a screen asking for calendar permissions before they have seen a scheduling example. Five interviewees said they were unsure why full access was needed. A team slide claims “users trust us” based on a survey of 8 existing power users.',
    issue: 'The trust claim rests on a tiny, biased sample and conflicts with first-run evidence.',
    deliverables: ['A revised flow with rationale', 'Microcopy for the permission request', 'A quick usability test with success criteria'],
    questions: ['What would you test before shipping?', 'Where might the new flow fail for accessibility?', 'What AI suggestion did you verify with user evidence?']
  },
  operations: {
    task: 'Design a response to a support backlog spike. Produce a triage policy, a two-day action plan, and metrics to watch. AI use is allowed; disclose checks.',
    context: 'The queue has 430 open tickets, up from 190. A report calls 80% low priority, but 60 tickets have no priority field. Median first reply is 18 hours; enterprise tickets average 34 hours. Two agents are available today and four tomorrow.',
    issue: 'The 80% low-priority statistic ignores unclassified tickets; enterprise delays need explicit attention.',
    deliverables: ['A triage policy with escalation rules', 'A two-day staffing and action plan', 'Metrics and an update cadence'],
    questions: ['How would you handle the 60 unclassified tickets?', 'What would you automate first and how would you check it?', 'What did AI miss about customer impact?']
  },
  general: {
    task: 'Make a practical decision memo for the role described. Analyze the supplied scenario, recommend a course of action, and explain what you would validate next. AI use is allowed; disclose how you checked its outputs.',
    context: 'A team must choose between improving a slow existing workflow and launching a requested new feature. The feature request comes from 12 vocal users, while workflow data covers 1,200 users. A summary claims the new feature will save 20% of time, but no baseline time study exists.',
    issue: 'The projected 20% time saving has no baseline and should not be treated as measured impact.',
    deliverables: ['A concise decision memo', 'A 48-hour validation plan', 'Risks, assumptions, and success measures'],
    questions: ['What evidence would reverse your recommendation?', 'How would you check the 20% savings claim?', 'What AI output did you find unreliable?']
  }
};

export function templateDraft(input) {
  const s = scenarios[input.roleFamily] || scenarios.general;
  return validateDraft({
    ...input,
    task: s.task,
    context: s.context,
    deliverables: s.deliverables,
    plantedIssue: s.issue,
    followUpQuestions: s.questions,
    reviewerNotes: 'Use the same published task and core questions for all candidates. Seek concrete evidence of reasoning, verification, and clear decisions. The planted issue is a probe, not a pass/fail shortcut.',
    rubric,
    generationMode: 'template'
  });
}

export async function generateDraft(input, fetchImpl = fetch) {
  const fallback = templateDraft(input);
  const model = process.env.AI_GATEWAY_MODEL;
  if (!model) return fallback;
  try {
    const credential = process.env.AI_GATEWAY_API_KEY || await getVercelOidcToken();
    if (!credential) return fallback;
    const response = await fetchImpl('https://ai-gateway.vercel.sh/v1/chat/completions', {
        method: 'POST',
        signal: AbortSignal.timeout(40000),
        headers: { 'content-type': 'application/json', authorization: 'Bearer ' + credential },
        body: JSON.stringify({
          model,
          temperature: 0.3,
          response_format: { type: 'json_object' },
          messages: [
            { role: 'system', content: 'Create a fair 45-minute AI-allowed work sample. Return only a JSON object with task (40-6000 chars), context (40-6000 chars), deliverables (1-8 strings under 300 chars), plantedIssue (reviewer only, 10-1000 chars), followUpQuestions (2-8 strings under 400 chars), reviewerNotes (20-3000 chars), and rubric (exactly five objects each with a unique lowercase kebab-case id, name, description, and anchors 1..4 each 5-250 chars). Use a realistic scenario, embed a checkable flaw in context, and keep fixed questions fair across candidates. Avoid protected-class traits and personal data.' },
            { role: 'user', content: JSON.stringify(input) }
          ]
        })
      });
    if (!response.ok) {
      console.warn('AI generation fallback: gateway status ' + response.status);
      return fallback;
    }
    const data = await response.json();
    const content = data?.choices?.[0]?.message?.content;
    const output = JSON.parse(content);
    return validateDraft({ ...output, ...input, generationMode: 'ai' });
  } catch (error) {
    console.warn('AI generation fallback: ' + (error?.name || 'unknown'));
    return fallback;
  }
}

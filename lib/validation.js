export class InputError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.name = 'InputError';
    this.status = status;
  }
}

export function text(value, label, min, max) {
  if (typeof value !== 'string') throw new InputError(label + ' must be text.');
  const clean = value.trim();
  if (clean.length < min || clean.length > max) {
    throw new InputError(label + ' must be ' + min + '–' + max + ' characters.');
  }
  return clean;
}

export function stringList(value, label, maxItems, maxLength) {
  if (!Array.isArray(value) || value.length > maxItems || value.some(v => typeof v !== 'string' || !v.trim() || v.length > maxLength)) {
    throw new InputError(label + ' must be a list of up to ' + maxItems + ' short text items.');
  }
  return value.map(v => v.trim());
}

export function validateInput(body) {
  const roleTitle = text(body.roleTitle, 'Role title', 2, 100);
  const jd = text(body.jd, 'Job description', 80, 6000);
  const roleFamily = text(body.roleFamily || 'general', 'Role family', 2, 40).toLowerCase();
  if (!['engineering', 'product', 'design', 'operations', 'general'].includes(roleFamily)) throw new InputError('Unknown role family.');
  const skills = stringList(body.skills || [], 'Skills', 8, 80);
  return { roleTitle, jd, roleFamily, skills };
}

export function validateDraft(value) {
  if (!value || typeof value !== 'object') throw new InputError('Draft is missing.');
  const base = validateInput(value);
  const task = text(value.task, 'Task', 40, 6000);
  const context = text(value.context, 'Context', 40, 6000);
  const deliverables = stringList(value.deliverables, 'Deliverables', 8, 300);
  if (!deliverables.length) throw new InputError('Add at least one deliverable.');
  const plantedIssue = text(value.plantedIssue, 'Reviewer issue note', 10, 1000);
  const followUpQuestions = stringList(value.followUpQuestions, 'Follow-up questions', 8, 400);
  if (followUpQuestions.length < 2) throw new InputError('Add at least two follow-up questions.');
  const reviewerNotes = text(value.reviewerNotes, 'Reviewer notes', 20, 3000);
  if (!Array.isArray(value.rubric) || value.rubric.length !== 5) throw new InputError('Rubric must have five criteria.');
  const ids = new Set();
  const rubric = value.rubric.map((item, i) => {
    if (!item || typeof item !== 'object') throw new InputError('Invalid rubric criterion.');
    const id = text(item.id, 'Criterion ID', 2, 50);
    if (!/^[a-z0-9-]+$/.test(id) || ids.has(id)) throw new InputError('Criterion IDs must be unique slugs.');
    ids.add(id);
    const anchors = {};
    for (const score of [1, 2, 3, 4]) anchors[score] = text(item.anchors?.[score], 'Score anchor', 5, 250);
    return { id, name: text(item.name, 'Criterion name', 2, 80), description: text(item.description, 'Criterion description', 10, 400), anchors };
  });
  return { ...base, task, context, deliverables, plantedIssue, followUpQuestions, reviewerNotes, rubric, generationMode: value.generationMode === 'ai' ? 'ai' : 'template' };
}

export function validateSubmission(body, { autosave = false } = {}) {
  const response = text(body.response, 'Response', autosave ? 0 : 20, 20000);
  const logs = body.promptLog || [];
  if (!Array.isArray(logs) || logs.length > 20) throw new InputError('Prompt log must have at most 20 entries.');
  const promptLog = logs.map(entry => {
    if (!entry || typeof entry !== 'object') throw new InputError('Invalid prompt log entry.');
    return { tool: text(entry.tool, 'AI tool', autosave ? 0 : 2, 80), prompt: text(entry.prompt, 'AI prompt', autosave ? 0 : 2, 1000) };
  });
  const caughtIssues = autosave
    ? (() => {
        const issues = body.caughtIssues || [];
        if (!Array.isArray(issues) || issues.length > 10) throw new InputError('Caught issues must have at most 10 entries.');
        return issues.map(issue => text(issue, 'Caught issue', 0, 500));
      })()
    : stringList(body.caughtIssues || [], 'Caught issues', 10, 500);
  return { response, promptLog, caughtIssues };
}

export function validateScores(value, rubric) {
  if (!Array.isArray(value) || value.length !== rubric.length) throw new InputError('Score each rubric criterion.');
  const ids = new Set(rubric.map(item => item.id));
  const seen = new Set();
  const scores = value.map(item => {
    if (!item || !ids.has(item.criterionId) || seen.has(item.criterionId) || !Number.isInteger(item.score) || item.score < 1 || item.score > 4) throw new InputError('Invalid criterion score.');
    seen.add(item.criterionId);
    return { criterionId: item.criterionId, score: item.score, evidence: text(item.evidence, 'Score evidence', 10, 2000) };
  });
  return scores;
}

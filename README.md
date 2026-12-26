# OpenBook Hiring

A prototype for designing fair, AI-allowed hiring work samples. It turns a job description into a manager-reviewed 45-minute assessment, captures candidate-reported AI use and caught issues, and brings independent reviewer scores into one team view.

The verified source brief is the latest IdeaBrowser email dated December 25, 2026. The linked IdeaBrowser idea page was unavailable during implementation. See [PLAN.md](PLAN.md) for scope, sequence, and release limits.

## Roles and flow

1. **Manager:** paste a job description, review and edit a generated or template draft, then publish a frozen assessment.
2. **Candidate:** open an expiring invitation link, start the server-timed work sample, submit an answer, and optionally record prompts, AI tools, and issues caught.
3. **Reviewers:** open separate invitation links, score the same submission against anchored criteria, and cite evidence.
4. **Team:** open the manager link to compare individual scores, averages, spread, and disagreement.

Prompt and error-catch statistics are **candidate-reported**. This app does not inspect external AI tools.

## Development and deployment

The repository uses a static frontend and Vercel Node functions. Data is held in private Vercel Blob stores. Node.js 22 is required.

Connect this private repository to a Vercel project. Create a private Blob store for Preview and another for Production. Scope each store's `BLOB_READ_WRITE_TOKEN` to its respective Vercel environment, and verify Preview cannot access Production data. Never commit credentials. Set a strong \`CREATOR_KEY\` environment variable for manager draft and publication actions. The owner can view or rotate it in Vercel project **openbook-hiring → Settings → Environment Variables → CREATOR_KEY**. Do not put the value in the repository, a URL, or chat. The public sample view works without this code. AI-assisted draft generation is optional; when it is unavailable, the app labels drafts from curated templates.

Run `npm install --ignore-scripts --no-audit` and `npm test` in a disposable cloud environment. GitHub Actions runs the same checks on pull requests. No local checkout is required. Package versions should be pinned until a lockfile is committed.

## Security and release limits

Capability links are secrets. Share them only with their intended manager, candidate, or reviewer. Backend checks scope, role, and expiry on every action. The browser must never receive private Blob URLs. Candidate-facing API responses must exclude the planted issue, answer key, and reviewer guidance. Reviewers cannot see another reviewer's scores or notes until they submit their own; candidates never see them.

Use synthetic candidate data in previews. Before using this with real applicants, complete a privacy/retention policy, accessibility review, and legal review of employment use. Confirm the hosting plan permits the intended commercial use.

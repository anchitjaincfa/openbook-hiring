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

The repository uses a static frontend and Vercel Node functions. Data is held in a private Vercel Blob store. Node.js 22 is required.

Set up a Vercel project connected to this private repository and connect a **private** Vercel Blob store to the project. The store connection injects `BLOB_READ_WRITE_TOKEN` into Vercel environments. Keep preview and production stores separate. AI-assisted draft generation is optional; when it is unavailable, the app labels drafts from curated templates. Never commit credentials.

Run `npm ci` and `npm test` in a disposable cloud environment. GitHub Actions runs the same checks on pull requests. No local checkout is required.

## Security and release limits

Capability links are secrets. Share them only with their intended manager, candidate, or reviewer. Backend checks scope, role, and expiry on every action. The browser must never receive private Blob URLs, answer keys on candidate routes, or reviewer notes before submission.

Use synthetic candidate data in previews. Before using this with real applicants, complete a privacy/retention policy, accessibility review, and legal review of employment use. Confirm the hosting plan permits the intended commercial use.

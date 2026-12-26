# OpenBook Hiring — build plan

## Verified brief
The latest IdeaBrowser email (2026-12-25) features an AI-friendly hiring evaluation. Paste a job description; produce a 45-minute, AI-allowed/open-book work sample and exact live follow-up questions. Its mockup adds candidate prompt/error-catch stats and a shared team rubric. The linked idea page was inaccessible.

## Product
1. Manager inputs title, job description, role family, skills. A generated draft includes task, context/data, deliverables, planted issue, fixed live questions, reviewer notes, and a five-criterion anchored rubric. Manager edits and publishes.
2. Publication freezes a version. All candidates on that version see the same 45-minute task. Reviewer notes and answer key never reach candidate routes.
3. Candidate uses an expiring capability link, starts a server-timed session, submits a response, and logs AI prompts/tools and caught issues. These statistics are labeled candidate-reported. In-progress work is saved as immutable, server-timestamped snapshots ordered by revision (maximum 300). New content is accepted through the exact 45-minute deadline. If final submit is missed, the server finalizes the latest pre-deadline snapshot after a two-minute transport window. Submission is final.
4. Named reviewers use distinct links and submit independent scorecards with evidence. Team view shows averages, spread, evidence, and disagreements.
5. Role-specific random links, server-side authorization, expiry, input validation, and text-only rendering protect data.

## Architecture
Vanilla HTML/CSS/JS plus Vercel Node functions. A private Vercel Blob store holds immutable assessment versions, invitations, candidate sessions, autosave snapshots, submissions, and individual scorecards. Each record is separate to avoid concurrent update loss. Capability token hashes map to scoped records. A server-side `CREATOR_KEY` gates manager draft and publication actions. Generation uses a configured Vercel AI Gateway model when available; curated role-family templates provide a clearly labeled fallback. GitHub Actions builds/tests in the cloud. GitHub PRs and Claude reviews gate stages. Vercel deploys from GitHub. No local checkout or local build.

## Stages
1. Plan and security model; Claude review.
2. Repo foundation, UI shell, shared validation; Claude review and CI.
3. Assessment generation, editing, publication; Claude review and tests.
4. Candidate timer, prompt log, error catches, immutable autosave, and finalization; Claude review and tests.
5. Independent reviewer scoring and team aggregates; Claude review and tests.
6. Cloud CI, synthetic end-to-end flow, Vercel preview, final Claude review.

## Release boundary
Prototype with synthetic data. The current Vercel project connects one private Blob store to all environments; isolate Preview and Production stores before real candidate use. Real hiring needs privacy/retention, accessibility, and employment-law review. Confirm Vercel Hobby terms and available AI/storage capacity before commercial use.

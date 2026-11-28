# Time Tracking Tool

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Time tracking tool for freelancers: track working time per customer and project, generate monthly PDF reports. It stores its data persistently, runs on a local Kubernetes cluster with the option of a remote database, and is available in German and English. React/Vite/Tailwind frontend in `frontend/`, Node.js/Express/`pg` backend in `backend/` (`src/routes`, `src/controllers`, `src/models`), PostgreSQL 15 with the schema in `backend/migrations/*.sql`, manifests in `k8s/`, Docker Compose for local development.

## Where things are

- `README.md`: setup, Docker Compose, Kubernetes deployment, tests. `CONTRIBUTING.md`: how to contribute. `k8s/README.md`: the cluster in detail.
- `documentation/` (index: `documentation/README.md`): feature details, endpoints and known gaps, per feature, split into UI and backend. `docs/` is separate: local reports only, not in git.
- `.claude/rules/`: the conventions for frontend, backend, tests, migrations and Kubernetes. They load when you work on matching files; read the matching one before changing code in an area you have not touched yet.
- Workflows are skills: `/pr-process` (branch to merge) and `/deploy` (to the local cluster). The agents `test-engineer` and `code-reviewer` are in `.claude/agents/`.

## Things worth knowing

- Use the in-cluster (local) Postgres for now. Keep the remote database option working, but it is not in use. Target cluster: Docker Desktop Kubernetes (kube context `docker-desktop`).
- Everything is written in English: README.md, k8s/README.md, `documentation/`, code comments and the changelog. The repo is meant to be public. Credentials in the repo (`password`) are local placeholders only.
- Translations: LinguiJS 6 (gettext `.po` files). English is the source language in the code, German comes from `de/messages.po`, and switching the language never reloads the page. After adding or changing texts run `npm run extract` in `frontend/` and `backend/` and fill in the German `msgstr`.
- Authentication: one user, server-side sessions, `requireAuth` guards every `/api` route except `/api/auth/login` and `/health` (`documentation/backend/authentication.md`).
- Use Node 22.22.2+ locally (the Docker images use Node 24). There is no linter configured. `npm audit` in `frontend/` reports vulnerabilities in dev tools only (`braces` via `@lingui/cli`); `npm audit --omit=dev` finds none in either package. `backend/` lists more dev-tool findings (Jest and its dependencies).

## Rules

### Working style

- Plan first and ask before changing code. Don't refactor without permission. Don't commit or push without being asked
- Data is stored persistently. The tool runs on a local Kubernetes cluster with the option of a remote database. It is available in German and English with a gettext-style translation tool, and switching the language never reloads the page
- Be lean in the code: avoid duplicated code and tight coupling
- Add test cases for everything we implement
- The UI has to be accessible and adhere to W3C and WAI standards (target: WCAG 2.2 level AA)
- Document every feature in Markdown files in `documentation/`, in dedicated chapters, split into UI (`documentation/ui/`) and Backend (`documentation/backend/`)
- Every feature, fix or removal adds an entry to `Unreleased` in `CHANGELOG.md` in the same branch, written for the app's user; the `code-reviewer` checks it (`documentation/backend/changelog.md`)

### Tests and data

- During development, only run new tests and the tests affected by the changed code (single-file commands are in the test rules), not the entire suite
- Before every push of a branch, run the entire test suite (backend and frontend); push only when it passes. A fix pushed later, for example after a red check on GitHub, needs the entire suite again first
- Tests and sample data never stay in the real database (the cluster's). Tests use pg-mem; if a browser review, a manual check or a seed put customers, projects, entries or other rows into the real database, remove them right after, before reporting it as done. Look at what you delete first (name, creation time) and never touch the user's own data
- A test that documents a known bug (one the user decided to fix later) is marked `test.failing` (Jest) / `it.fails` (Vitest) with a `// BUG:` comment until the bug is fixed

### Branches and pull requests

Every code change (fix, new feature, refactoring) goes into its own branch and reaches `main` through a pull request; docs and rules changes too. `main` is protected by the ruleset "Protect main" (`documentation/backend/repository.md`). Never push to `main` directly, not even though the admin bypass would allow it.

Every new feature is shown in the browser first (`documentation/backend/browser-review.md`); change requests from that review are done on the branch first. After the user approves, follow `/pr-process`: `test-engineer`, then `code-reviewer` (once), extract the catalogs, run the entire suite, and push and open the pull request only when the user asks. Merge only when the user says so, and never enable auto-merge unless asked.

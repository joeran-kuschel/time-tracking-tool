---
paths:
  - "backend/tests/**"
---

# Backend tests

- Backend tests live in `backend/tests/` and use Jest.
- **Model tests** run real SQL against the migrations in pg-mem (`createTestPool()` from `tests/helpers/testDb.js`). pg-mem ignores some details (e.g. `DECIMAL` precision, and it returns decimals as numbers); say so when a test can't cover one.
- **Controller tests** mock the model and use a fake `res`. **Route tests** use the real app with the real models on pg-mem and `fetch`.
- Tests that call `createApp` must mock `models/Session` (see `tests/app.test.js`).
- `js-yaml` checks the k8s manifests; the shell scripts in `k8s/` are tested against a fake `kubectl` / `launchctl` on the `PATH`.
- Lingui 6 is ESM-only: Jest transforms it (`transformIgnorePatterns` in `backend/package.json`). `tests/i18n.test.js` fails when a backend text has no German translation.
- A test that documents a known bug (one the user decided to fix later) is marked `test.failing` with a `// BUG:` comment until the bug is fixed.
- Run a single file or test: `cd backend && npx jest tests/timeEntry.model.test.js -t "keeps the description"`.
- The run ends with a timing report ([test timing](../../documentation/backend/test-timing.md)).

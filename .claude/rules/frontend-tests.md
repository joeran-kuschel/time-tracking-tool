---
paths:
  - "frontend/tests/**"
---

# Frontend tests

- Tests live in `frontend/tests/`, mirroring `src/` (`tests/components/Foo.test.jsx` tests `src/components/Foo.jsx`; source is imported via the `@/` alias). They use Vitest, React Testing Library and vitest-axe. Import `axe` from `tests/support/axe.js`.
- Import `render` / `renderHook` from `tests/support/render.jsx`, which adds the `I18nProvider`. Tests run in German by default. Component tests that contain links use `renderWithRouter` from the same file.
- `tests/locales/catalogs.test.js` fails when a text is not extracted or a German translation is missing.
- axe runs in jsdom, where color contrast can't be checked: check contrast in a real browser. jsdom also lacks `showModal()`; `tests/support/setup.js` stubs it, so check modal behavior in a browser.
- A test that documents a known bug (one the user decided to fix later) is marked `it.fails` with a `// BUG:` comment until the bug is fixed.
- Run a single file or test: `cd frontend && NODE_OPTIONS=--no-experimental-webstorage npx vitest run tests/App.test.jsx -t "resumes"`. The `npm test` script sets that flag; without it every test that touches `localStorage` fails (Node 22+ has its own `localStorage` global).
- The run ends with a timing report ([test timing](../../documentation/backend/test-timing.md)).

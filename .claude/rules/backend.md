---
paths:
  - "backend/src/**"
---

# Backend conventions

Endpoints and behavior are documented in `documentation/backend/`; this file holds the conventions to follow when changing `backend/src/`.

- **Layers:** `routes → controllers → models`. Models query the shared `pg` pool from `config/database.js` directly. Business rules live in the controllers (e.g. only one running timer: `POST /api/time-entries` answers `409`); SQL stays in the models. The API setup is in `app.js`; `server.js` only starts it. Controllers catch errors and answer with a status code.
- **Authentication:** one user, server-side sessions ([authentication](../../documentation/backend/authentication.md)). `requireAuth` guards every `/api` route except `/api/auth/login` and `/health`. The cookie `session` holds a random token whose SHA-256 hash is stored in `sessions`; passwords are `scrypt` hashes (`utils/password.js`). The cookie is `Secure` when `NODE_ENV=production`.
- **Time zones:** the backend runs in UTC (`process.env.TZ` in `server.js`): times are stored as UTC and `pg` reads `TIMESTAMP` as local time. Month limits for reports follow the browser's time zone (`tz` query parameter, `monthRange` and `dayRange` in `utils/period.js`).
- **Translation:** one shared Lingui instance, used for the PDF report and the CSV. Call `activateLocale()` from `src/i18n.js` and translate synchronously right after it (see `utils/pdfGenerator.js`), so concurrent requests can't mix languages. Messages need a fixed id and `i18n` imported from `@lingui/core` (`i18n._({ id, message })`), otherwise `lingui extract` doesn't find them. After adding texts run `npm run extract` in `backend/` and fill in the German `msgstr`.
- Lingui 6 is ESM-only: the CommonJS backend loads it with `require()` (Node 22+).
- SQL always uses `$1` parameters, never string building with user input.
- Credentials in the repo (`password`) are local placeholders only.

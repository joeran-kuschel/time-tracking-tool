---
paths:
  - "frontend/src/**"
---

# Frontend conventions

Feature behavior is documented in `documentation/ui/`; this file holds the conventions to follow when changing `frontend/src/`. Dev server: `cd frontend && npm run dev` (the `frontend-dev` entry of `.claude/launch.json` with `preview_start`); production build: `npm run build`.

## Pages, addresses and state

- React Router (declarative mode); `main.jsx` wraps `AuthGate` in `<BrowserRouter>`. `src/routes.js` is the route table; no path may start with `/api` or `/health`. `App` renders the navigation and the `<Routes>` from it.
- The selected customer, project and month are in the address (`/time-tracking/:customerId/:projectId`, `/reports/:customerId/:yearMonth`). Pages read them with `useParams`, choosing one calls `navigate`, and other pages open a selection with a `Link` to `trackingPath(...)` / `reportPath(...)`. An address for a record that doesn't exist shows `MissingRecord`. `usePageTitle` and `useFocusOnPageChange` set the title and move focus on a page change ([navigation](../../documentation/ui/navigation.md)).
- `App` owns the customer list and the running timer (`useActiveEntry`), so both survive switching pages and are reloaded from the backend after a page reload. Pages get the timer as one `timer` prop. `components/Timer.jsx` only displays and makes no API calls.
- Tabs use `components/Tabs.jsx` (WAI-ARIA pattern).

## API calls and errors

- `api.js` sends everything through `request()`, which throws `ApiError` with the HTTP status (`0` = server unreachable) and sends `credentials: 'include'`. A `401` calls the handler from `onSessionEnded` and `components/AuthGate.jsx` shows `pages/Login.jsx`, so components never handle it.
- Components run calls through the `useAction` hook, which returns the result or `undefined` and keeps the error for `ErrorMessage` (`role="alert"`). Use this chain for new calls instead of your own `try/catch`. (Extra information that must never break a page, like the budget figures, may catch on purpose and say so in a comment.)

## Editing in place and dialogs

- The selected customer and project use `EditableRecord`; entry rows use the same `useEditable` hook (view / edit / confirm-delete state, errors, returning focus). Forms are `RecordForm` (visible labels, `validate`, Escape cancels, field types include `checkbox`); the entry form is `EntryForm`.
- Adding customers, projects and entries happens in `Modal` (native `<dialog>` with `showModal()`). It focuses the first field itself, so forms inside must not use `autoFocus`, and it must not be rendered inside a Tailwind `space-y-*` container, whose margins pull it off center.
- Deleting anything that contains the running timer answers `409` in the backend.

## Translation

- Texts are English Lingui macros (`<Trans>`, `t` from `useLingui()`, `msg`). Messages shown later, like errors, are passed as lazy `msg` descriptors and translated when rendering, so visible ones follow a language switch.
- `i18n.js` loads both catalogs and switches the language; `format.js` formats hours and rates for the active language. After adding or changing texts run `npm run extract` in `frontend/` and fill in the German `msgstr` in `src/locales/de/messages.po`.
- Lingui 6 is ESM-only: the frontend uses its native macro transform (`lingui({ macroTransform: true })` in `vite.config.js`).

## Styling

- Colors and fonts are Tailwind theme names (`tailwind.config.js`: `paper`, `ink`, `muted`, `accent`, `danger`, `on-fill`, …), never hex values in components.
- The names point to CSS variables in `index.css`, set for a light and a dark theme (`data-theme` on `<html>`, `theme.js`). Use `text-on-fill`, not `text-white`, on `accent`/`danger` fills.
- Class strings that repeat live in `src/ui.js`. Fonts are self-hosted via `@fontsource` ([design](../../documentation/ui/design.md)).
- Accessibility target is WCAG 2.2 AA: visible labels, `aria-disabled` rather than `disabled` where focus must stay, errors with `role="alert"`, focus returned after closing or deleting.

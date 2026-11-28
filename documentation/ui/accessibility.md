# Accessibility

The UI has to meet WCAG 2.2 level AA (see `CLAUDE.md` and `.claude/rules/frontend.md`). This chapter lists what is in place and what is still missing.

## In place

- **Landmarks:** header, navigation (`<nav>`, *Main*), main content (`<main>`), the customer sidebar (`<aside>`) and
  the running timer (a region named *Running timer*). Each page has one `<h1>`: *Dashboard* on the Dashboard, the customer's name on the Time tracking page
  (visually hidden *Time tracking* without a customer), a visually hidden *Reports* on the Reports page.
- **Navigation:** the items are links (`<a href>`); the current page is marked with `aria-current="page"` and an
  underline, not only by color.
- **Page change:** every page has its own address and a title (*\<Page\> · Time Tracking*, in the current language).
  When the page changes, focus moves to the new page's `<h1>` (or `<main>` without one), but not on the first load or
  when the same page stays open. There is no skip link yet. See [Navigation and addresses](navigation.md).
- **Language:** `<html lang>` follows the current language; the language buttons carry their own `lang`. See
  [Languages](languages.md).
- **Keyboard:** all controls are buttons, inputs or selects in a logical tab order, with one visible focus ring
  (2 px `accent`, 7.0:1 on the page background). Focus stays on the timer button when the timer starts or stops;
  stopping from the header moves focus to the page content. See [Timer](timer.md).
- **Status and errors:** starting and stopping the timer is announced once through a status region; errors use
  `role="alert"`. On the Reports page, the month name is a polite live region, so the arrow buttons announce the new
  month. See [Error messages](error-messages.md).
- **Dashboard:** the *Track time* tabs follow the WAI-ARIA tabs pattern (arrow keys, Home, End); the chart is one tab
  stop whose bars are read with the arrow keys into a polite live region, and a visually hidden table lists the same
  values; **Preview PDF** links say that they open a new tab. See [Dashboard](dashboard.md).
- **Entries page:** the filters are a `<form role="search">` named *Filter entries*. Its heading *Filters* contains a
  disclosure button (`aria-expanded`, `aria-controls`; Enter and Space; focus stays on it) that hides the fields; the
  active filters stay visible as removable chips. The status line (*12 entries, 31:30 h*) is a local polite live
  region that changes once per answer, not per keystroke. See [Entries](entries.md).
- **Labels:** all fields have visible labels (`RecordForm`, the timer, the Reports page); edit forms are grouped with a
  legend such as *Edit customer*. The month buttons on the Reports page are a group named *Month*; its option *Show
  hourly rate and amounts* is a native checkbox with a visible label and a 2.75 rem touch target, and toggling it keeps
  focus on it (the report below just changes).
  Validation errors mark their field with `aria-invalid` and are linked with `aria-describedby`.
- **Selection:** the selected customer and project are marked with `aria-pressed`, not only by color. The customer of
  the running timer has a red dot and *, timer running* in its button name.
- **Editing and deleting:** forms and confirmations open in place and take focus; closing them returns focus to the
  button that opened them; Escape cancels.
- **Dialogs:** adding uses modal dialogs on the native `<dialog>` element. The browser keeps focus inside and makes the
  page behind inert; the dialog is named by its heading (`aria-labelledby`). Opening focuses the first field, closing
  (Save, Cancel, Escape) returns focus to the opening button. The backdrop doesn't close it, so no input is lost by a
  stray click. Tab past the last button moves focus to the browser's toolbar, not to the page, as with every native
  modal dialog.
- **Icon buttons:** edit and delete show only an icon, which is hidden from screen readers (`aria-hidden`). The button's
  `title` names the record, e.g. *Edit Muster GmbH*: it is the tooltip and the accessible name. There is deliberately no
  `aria-label` as well, so the title isn't exposed a second time as a description. The buttons are 32 × 32 px (at least
  24 × 24 px, WCAG 2.5.8); the month arrows use the same `title` pattern and are 44 px wide.
- **Contrast**, measured in the browser from the theme colors in [Design](design.md), light / dark:
  text on cards 17.0 / 13.8:1; `muted` text 6.9 / 6.6:1 on cards and 6.1 / 7.2:1 on the page background; text on
  `accent` (Start, Save, selected project, Download PDF) 7.8 / 7.9:1; links 7.8 / 6.7:1; the selected customer
  9.3 / 8.4:1; text on `danger` (Stop, Delete) 6.6 / 5.8:1; red text (errors, *running*) 6.6 / 5.0:1 on cards and
  5.8 / 4.6:1 inside a delete confirmation; borders of inputs and buttons 3.7 / 3.4:1 (at least 3:1, WCAG 1.4.11);
  the focus ring 7.0 / 7.4:1. Hover colors keep at least 7.4:1 in both themes.
- **Bars with a share of the total:** the project bars in the month summary and the customer bars on the Dashboard
  are decorative (`aria-hidden`). Next to the hours a visually hidden text gives the share of the total, e.g. *3.50 h,
  70 % of total* (`ShareOfTotal`, `formatShare` in `format.js`; 0 % when the total is 0).
- **Select chevron:** the chevron of a select (`ui.select`) is the ink color on the field background (about 15:1, well
  above the 3:1 of WCAG 1.4.11). In forced-colors mode (Windows High Contrast) the native arrow returns instead of the
  background image. The focus ring is the global one.
- **Theme switch:** a group named *Theme* with three icon buttons named by their `title` (*Light*, *Dark*, *Like the
  system*); the active one is marked with `aria-pressed`. The dark theme sets `color-scheme: dark`, so native controls
  stay readable.

## Testing

- Component tests run automatic checks with axe (`vitest-axe`, `frontend/tests/support/axe.js`). jsdom can't render colors,
  so contrast is checked by hand in a real browser.
- New UI parts are checked with the keyboard in the browser before they are committed.

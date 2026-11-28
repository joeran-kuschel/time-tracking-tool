# Time tracking

The selected customer and project are in the address (`/time-tracking/3/7`), so a reload or a bookmark keeps them; see
[Navigation and addresses](navigation.md#selections-in-the-address) for history, unknown records and the running timer.

The Time tracking page manages customers, projects and entries; the app opens on the [Dashboard](dashboard.md), which
can open this page with a customer (and project) selected. Customers are listed in a sidebar. The main area shows the selected customer, its
project filter, the timer, a summary of the current month and the customer's entries, grouped by project. On narrow
screens the sidebar sits above the main area (see [Design](design.md)).

![The Time tracking page with the customer list, the selected customer and project, the timer, the month summary and the entries](images/time-tracking.png)

## Customers

- The sidebar lists all customers, sorted by name. Selecting one opens it in the main area; the selected one is marked
  with `aria-pressed`. The customer of the running timer has a red dot, and its button name ends in *, Timer läuft*
  (*, timer running*).
- **+** (*New customer*) next to the heading opens a dialog with name, optional email, **Rounding**, **Smallest billable unit**, **Report language** and the optional **Address for invoices** and **Tax ID** (see below). The
  new customer is added to the list but not selected.
- The main area shows the customer's name as the page heading (`<h1>`) and its email. Next to it:
  - The pencil icon (**Edit**) replaces the heading with a form (*Edit customer*: name, email, **Rounding**, **Smallest billable unit**, **Report language**, **Address for invoices**, **Tax ID**); **Save**,
    **Cancel** or Escape close it.
  - The trash icon (**Delete**) asks in place first (*Delete Muster GmbH and all its projects and time entries?*). This
    can't be undone. While the running timer belongs to the customer, deleting fails with *Stop the running timer
    first.* After deleting, focus moves to the customer list.
- The box icon (**Archive**, German *Archivieren*) between edit and delete takes a customer that is no longer worked on out
  of the lists ([Archiving](#archiving)).
- **Rounding** (German: *Rundung*) is one select in the customer form: **Use the global setting** (default),
  **No rounding**, or a step (**5 minutes**, **10 minutes**, **Quarter hour (15 minutes)**, **Half hour (30 minutes)**,
  **Hour (60 minutes)**) with **Up** or **To the nearest** (for example *Quarter hour (15 minutes), Up*). The labels are those
  of the [settings](settings.md); the list of steps comes from there, so a new step appears here too. A customer with
  its own rule shows it under the name (*Rounding: Quarter hour (15 minutes), Up*); a customer on the global setting
  shows nothing. The rule applies to the customer's reports, the Dashboard and the month summary; the entries below stay
  exact. Details: [Customers API](../backend/customers.md#rounding-rule).
- **Smallest billable unit** (German: *Kleinste abrechenbare Einheit*) is a select after **Rounding**: **Use the global setting** (default), **No minimum**, **Half hour (0.5 hours)** or **1 hour**. The customer's choice wins over the [setting](settings.md), so one customer can be billed in full hours while another one is billed exactly, and **No minimum** switches the unit off for this customer. A customer with its own unit shows it under the name (*Billable unit: 1 hour*, German: *Abrechenbare Einheit: 1 Stunde*). It applies to the customer's [reports](reports.md#billable-unit), PDF and CSV and to the list of reports; invoices, the Dashboard's billing figures and the month summary use it too. Details: [Customers API](../backend/customers.md#billable-unit).
- **Report language** (German: *Berichtssprache*) is a second select in the customer form: **Same as the app** (default;
  German: *Wie die App*), **German** or **English**. It sets the language of the customer's PDF and CSV files, so a
  freelancer with German and English customers does not have to switch the app before each download; the app and the
  report on screen do not change. The [Reports page](reports.md#language-of-the-downloads) says which language a download
  will use. Details: [Customers API](../backend/customers.md#report-language).
- **Address for invoices (optional)** (German: *Adresse für Rechnungen (optional)*) and **Tax ID (optional)** (*Steuernummer
  (optional)*) are the last two fields of the customer form: the address has up to 4 visible rows, 300 characters and at
  most 6 lines (*Use at most 6 lines.* next to the field otherwise, nothing is saved), the tax ID one line of up to 30
  characters. Typed text is trimmed, and empty or spaces only is saved as *not set*. A customer that has them shows the address (with its
  lines) and *Tax ID: …* under the email. They are stored for the invoice, which comes later; reports do not print them.
  Details: [Customers API](../backend/customers.md#details-for-invoices).
- Without a selected customer, the main area says *Select a customer* and only shows the timer.
- Switching to another customer clears the previous customer's projects and entries at once, and answers that arrive
  late for a customer that is no longer selected are ignored. So clicking quickly through customers never shows one
  customer's entries under another's name, and **Start** waits until the new customer's projects are loaded.

## Projects

- Below the customer name, the projects are a row of toggle buttons (`aria-pressed`), each with its hourly rate, for
  example `80,00 €/h` in German and `€80.00/h` in English. **All projects** comes first.
- Selecting a customer selects no project (**All projects**), so the entries show all its projects. Only the project of
  a running timer is selected, e.g. after a reload, so **Stop** sits next to the right project.
- Selecting a project narrows the entries to it and lets the timer start for it. Selecting it again, or **All
  projects**, shows all projects again. After adding, editing or deleting a project, the selection stays if the
  project still exists.
- **Edit** (name, hourly rate, **A changed rate applies from**) and **Delete** (with its time entries) appear at the end of the row for the selected
  project and work like for customers. After deleting, focus moves to the project row.
- **Archive** works for the selected project like for customers ([Archiving](#archiving)).
- **Rate history** (German: *Satzverlauf*): a rate applies from a **month**, so raising it does not change the amounts of earlier reports. In the edit form, **A changed rate applies from** (German: *Ein geänderter Satz gilt ab*) is a select of months, a year back and a year ahead, and starts with the current month; it is used only when you change the **Hourly rate**. Saving adds the rate from that month on; the months before keep theirs, and a rate that starts later (set earlier) stays as it is, so a rate chosen for an earlier month does not become the current one. If the change reaches reports that are already **sent**, a notice below the project says so (*Already sent reports now show different amounts:*, German: *Bereits versendete Berichte zeigen jetzt andere Beträge:*) and lists the months, each a link to that report; it is announced politely, stays until you select another project or customer or save again, and nothing is blocked. To undo a change, save the old rate again from the same month. A project whose rate changed has a collapsed **Rate history** (a native disclosure, opened with Enter or Space) below its name, which lists (*From December 2026: €100.00/h*, *Before November 2026: €95.00/h*, newest first). Entries are priced with the rate of the month they start in, in your time zone, so the reports, the Dashboard, the month summary and the invoices agree. An invoice over a period with a rate change has one line for each rate. Details: [Projects API](../backend/projects.md#rate-history).
- **Budget** (German: *Budget*): see [Budget](#budget) below.
- **New project** (dashed button at the end of the row) opens a dialog with name and hourly rate. The rate starts with the
  **Default hourly rate for new projects** of the [Settings](settings.md) if there is one (empty otherwise) and stays
  editable; the default is read each time the dialog opens and is not stored on the project until it is saved. The new project is
  added but not selected.


## Budget

A project can have a budget for its whole life, in hours or in euros. The form of a new project and the edit form have two optional number fields, **Budget in hours (optional)** (*Budget in Stunden*) and **Budget in € (optional)** (*Budget in €*); fill in one of them, or neither for no budget. Both together are refused with *Enter a budget in hours or in €, not both.* next to the field (`role="alert"`, linked by `aria-describedby`), and the fields take 0.01 or more. Emptying a field and saving removes the budget; a project without a budget looks and works as before.

- **Selected project:** with a budget, a line below the projects says how much is used, in words and numbers: *Budget: 2:30 h of 10:00 h used (25 %)* (an amount budget: *Budget: 160.00 € of 500.00 € used (32 %)*). The percent is rounded down, so 79.9 % never reads as 80 %.
- **Warnings:** a line below it, a polite live region (`role="status"`) that is always there, so a change is announced, says *Nearly used up: 83 % of the budget is used.* from 80 %, *The budget is fully used.* at 100 % and *The budget is exceeded by 0:45 h.* above it. It is red and bold, but the words carry the message.
- **In the project row:** a project from 80 % on has the text *83 % of budget*, and a used-up one *Budget used up*, so the warning is seen without selecting the project.
- **What counts:** the **billed** figures, as the reports have them: each customer's rounding rule and smallest billable unit apply, the amount uses the rate of each entry's month, and the whole life of the project counts, not one month. A running timer counts when it is stopped. The figures come from the server ([Projects API](../backend/projects.md#budget)) and are loaded with the entries, so they follow adding, editing, deleting and stopping. If they cannot be loaded, the budget line and warnings are left out, not shown as unused.

## Archiving

A customer or project that is no longer worked on can be archived instead of deleted: it leaves the daily lists, while its entries, reports and invoices stay. (Deleting is still there and still warns that it cannot be undone.)

- The box icon next to edit and delete is **Archive** (German: *Archivieren*), named for the record (*Archive Muster GmbH*). It needs no confirmation, because it can be undone. It fails with *Stop the running timer first.* while the running timer belongs to the record.
- Archived customers and projects are hidden from the customer list and the project filter. **Show archived** (*Archivierte anzeigen*), a checkbox above the customer list that only exists while something is archived, shows them again with the label **Archived** (*Archiviert*) in text. A record you opened by its address stays visible while it is selected.
- For an archived record the button says **Restore** (*Wiederherstellen*) and the page says *This customer is archived. Restore it to track time again.* (or *project*). Archiving a customer hides its projects with it and restoring it brings them back as they were; a project that was archived on its own stays archived.
- **Time cannot be added** to archived work: the timer's **Start** is disabled with *This project or its customer is archived. Restore it to start the timer.*, **New project** and **Add time** are gone for an archived customer and offers only the active projects otherwise, the edit form of an entry does not offer an archived project to move it to, and **Resume** on an entry of archived work is disabled (*This project is archived. Restore it first.*). The server refuses it too (`422`). Existing entries of archived work stay in the list, the Entries page and the reports, and can still be edited or deleted.
- After archiving a record that leaves the list, focus moves to the customer list or the project filter; with **Show archived** on it stays on the button, which now restores.
- The customer selects on the Reports page, the list of reports, the Invoices page and the Entries filters list archived customers in a group **Archived**, so old reports and invoices stay reachable; the Entries project filter does the same for projects. The Dashboard's **Track time** choices leave archived work out, while its figures, chart and recent entries still include it.
- Details: [Customers API](../backend/customers.md#archiving), [Projects API](../backend/projects.md#archiving), [Time entries](../backend/time-entries.md#archived-work).

## Month summary

Next to the timer, a card sums up the selected customer's current month (e.g. *September 2026*):

- **Hours this month**, **Billable amount** (time × hourly rate of each entry's project, rounded to cents per entry like the report) and the number of
  **Entries**. Only finished entries count; a running timer is added once it stops.
- One bar per project with its hours, in the order of the projects. Projects without hours this month are left out.
  The bar is decorative; screen readers read each project's share of the month's hours after the hours (*70 % of total*).
- *No time recorded this month yet.* when there is nothing to sum up.
- **Open report** (a link) opens the Reports page for this customer and the current month.

The summary is calculated in the browser from the entries the Time tracking page already loaded (`summary.js`), so it needs no
extra request. It always covers all projects, also while one project is selected.

With a rounding rule ([Settings](settings.md): *Round time entries*) the summary counts the **rounded hours** of the report
(the server gives each entry `billed_hours`, `billed_amount` and `billed_rule`), so its hours and amounts equal the report of
the month, and a note under the month names the rule the entries were rounded with (*Hours rounded up to quarter
hours.*), so it always matches the figures. The entries below stay exact: their
times, hours and totals are the tracked time. Without a rounding rule nothing changes.

With a **smallest billable unit** ([Settings](settings.md), or the customer's own, see [Customers](#customers)) the summary also includes what the unit adds to the hours of each project in the month, so its hours and amount equal the [report](reports.md#billable-unit), and a note under the month names the unit (*Monthly hours of each project rounded up to full hours.*). The page asks the server for it next to the entries (`GET /api/time-entries/customer/:id/billing`, see [Time entries API](../backend/time-entries.md)) and loads it again whenever it reloads the entries. The entries below stay exact.

## Add dialogs

Adding a customer, a project or a time entry happens in a modal dialog (native `<dialog>`, `components/Modal.jsx`):

- Opening moves focus to the first field; the page behind it can't be used until the dialog closes.
- **Save** adds the record and closes the dialog. If saving fails, the dialog stays open with the typed values and the
  error.
- **Cancel** or Escape close it and discard the input. Clicking the dimmed background does not close it.
- On closing, focus returns to the button that opened the dialog. Each opening starts with an empty form.

## Editing and deleting in general

- Edit and delete are icon buttons (Heroicons `PencilSquareIcon` and `TrashIcon`, `components/RecordActions.jsx`).
  Their tooltip names the record, e.g. *Edit Muster GmbH*.
- Editing opens a form in place and moves focus to its first field. Closing it returns focus to the button that opened
  it.
- The delete confirmation starts on **Cancel**, the safe choice.
- Renaming a customer or project keeps it selected and shows the new name right away.

## Timer

See [Timer](timer.md).

## Task

Besides the description, an entry can have a **task** (*Aufgabe*): the name that entries of one activity share, for example when a call for another task interrupts it. The description stays for the details of one block. Reports and invoices can then sum the hours per day and task, see [Reports](reports.md#sum-hours-per-day-and-task). The **Task (optional)** field is in the timer, in *Add time* and in the edit form of an entry; it offers the earlier tasks of the project as suggestions (taken from the entries already loaded) and takes up to 100 characters. The entry rows show the task in bold before the description. Old entries have none; set it with **Edit**, or for many at once, see below.

### Setting the task of several entries

Every finished entry in the list has a checkbox (*Auswählen: Website, Di., 22. Sept., Fehler gefunden*), the heading of each project's table has one that selects all of its entries (*Alle von Website auswählen*, mixed while some are selected), and a running entry has none. With something selected, a bar above the list says *3 Einträge ausgewählt* and has **Set task** (*Aufgabe setzen*) and **Clear selection** (*Auswahl aufheben*). **Set task** asks in place: the **Task** field (with the customer's tasks as suggestions, focused), what changes (*Die Aufgabe von 3 Einträgen wird geändert. Beschreibungen, Zeiten und Projekte bleiben, wie sie sind.*), **Apply** (*Übernehmen*) and **Cancel**; Escape cancels. An empty field removes the task. A failed request shows an error (*role=alert*) and keeps the selection and what you typed; when a timer runs for one of the entries or one is gone, the message says so. After a success the selection is cleared, the entries load again, a polite status line says *Aufgabe für 3 Einträge geändert.* and takes the focus. The selection is also gone when another customer or project opens. Backend: [Time entries API](../backend/time-entries.md#setting-the-task-of-several-entries). Code: `useSelection`, `useBulkTask`, `SetTaskBar`, `SelectCheckbox` and `EntrySelect`.

## Entries

- Shown once a customer is selected. The heading reads *Entries for Muster GmbH*, or *Entries for Website* while a
  project is selected.
- Entries are grouped by project, in the order of the project list; projects without entries are left out. Each group
  has a heading with the project name and its total time (*Website · 12:30 h gesamt*, see
  [Durations](durations.md)) and its own table (named by that heading): date, time, hours, task and description (*Aufgabe und Beschreibung*), newest first. A running entry counts `0` hours in the total, as
  in its row.
- With a project selected, only its group is shown.
- The date is short with the weekday (`Mo., 21. Sept.` / `Mon, Sep 21`), the time is start and end (`09:00 – 12:30`).
- A running entry has a light red row and shows *läuft* (*running*) as its end and `0:00 h`. It appears as
  soon as the timer starts, also when it is started or stopped from the header. It can't be edited or deleted; stop
  the timer first.

### Exporting a free period

**Export CSV** (German: **CSV exportieren**), next to **Add time** in the heading of the entries, opens a dialog with two date fields, **From** (*Von*) and **To (included)** (*Bis (einschließlich)*), set to the first day of this month and today. A sentence names what is exported: the selected project (*Entries for Website, starting on these days.*) or all projects of the customer. **Download CSV** loads the file in the language of the app (the customer's report language wins, see the [Reports API](../backend/reports.md#free-period-and-one-project)) and closes the dialog; **Cancel** or Escape close it without a download.

- The labels are visible, the fields are native date inputs and the dialog is keyboard operable; focus returns to the button when it closes.
- A first day after the last day is refused before any request, with *The first day must not be after the last day.* (`role="alert"`, linked to the **To** field by `aria-describedby`). A single day is fine.
- A failed download shows *CSV could not be downloaded.* in the dialog (`role="alert"`) and keeps it open; for a period without entries it adds *There are no entries in this period.*, for dates the server refuses *Check the dates.* The error is gone when the dialog is opened again.
- The month report on the [Reports page](reports.md) is unchanged; this export has no amounts and no "sum per day and task" choice.

### Time that is not billed

An entry can be **not billable** (German: *Nicht abrechenbar*): tracked, but not billed. The checkbox is in the timer, in **Add time** and in the edit form of an entry; a new entry is billable. A not billable entry says *Not billable* in words after its task and description (a bordered label, never colour or an icon alone) in the lists of this page, the Entries page and the Dashboard's recent entries. It counts 0 in everything that is billed: the month summary and the Dashboard's billing figures, amounts, the [budget](#budget), reports, invoices. The tracked time (the entry lists, *This week*, *This month*) stays exact. It is not in a customer's report, its PDF and CSV, or on an invoice, so a month with only such entries has no report. Resuming keeps the flag. Details: [Time entries API](../backend/time-entries.md#billable).

### Resuming an entry

**Resume** (*Fortsetzen*), the play button before **Edit** on a finished entry, runs that entry on again as the
running timer. The time since its end counts as work time. It is disabled while a timer runs. Details: [Timer](timer.md#resuming-an-activity).

### Adding time manually

**Add time** (*Zeit nachtragen*) opens a dialog: project, date, start, end and an optional description. The date starts
as today, the project as the selected one, or the first project when none is selected. The button is hidden while the
customer has no projects. The end must be after the start, so an entry can't cross midnight;
otherwise the form says *End must be after start.* next to the end field. Overlapping entries are allowed.

### Editing and deleting entries

- **Edit** turns a finished entry's row into the same form, filled with its values. The project dropdown offers the
  projects of the same customer, so an entry booked on the wrong project can be moved.
- An entry the timer recorded past midnight keeps its day offset; its end field then reads *End (next day)*. An old entry that ends before it starts (see [Time entries](../backend/time-entries.md#entries-that-end-before-they-start)) opens as ending on the day of its start, so changing the end time is enough to correct it.
- **Delete** asks *Delete the entry from 21.09.2026, 10:00?* first. After deleting, focus moves to the entries.

## Errors

Loading or saving failures are shown next to the part they belong to. See [Error messages](error-messages.md).

## Code

- `frontend/src/pages/TimeTracking.jsx`: layout, selection (kept as ids), loading and saving
- `components/EditableRecord.jsx`: the selected customer and project, edited or deleted in place
- `components/MonthSummary.jsx`, `summary.js`: the month summary and its calculation; `customerRounding.js`: the choices of
  the customer's rounding select and their conversion to the API fields
- `components/RecordForm.jsx`: forms with visible labels, for creating and editing
- `components/Modal.jsx`: the add dialogs
- `components/EntryForm.jsx`, `entryTime.js`: the time entry form and its local date/time conversion
- `components/ExportForm.jsx`: the dates of the CSV export for a free period (`api.downloadPeriodCSV`)
- `components/EntriesList.jsx`, `components/ConfirmDelete.jsx`, `hooks/useEditable.js`: editing and deleting in place
- Tests: `frontend/tests/App.test.jsx` and a test file per component, hook and module in `frontend/tests/`, mirroring `src/`

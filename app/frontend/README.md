# Project designer frontend (MVC)

A no-build client under `app/frontend/`: `src/models` owns project data, GraphQL documents, and the pure planning math; `src/controllers/editor_controller.js` coordinates user actions; `src/views` renders the palette, canvas, properties panel, and timeline. `src/designer.js` wires them together. It talks to the Rails backend through same-origin proxy routes.

Run `npm start` from this directory, then open `http://localhost:4173`. The port and backend address come from `config/server.json`; the `PORT` and `BACKEND_URL` environment variables override them.

## What the designer does

- **Components.** The palette is grouped as in the static demo (Quanta, Greenhouse, AI services, Human resources, Generic). AI services are LLM agents, vision models, and speech services. Human roles include customer service agents, trainers, facilities managers, IT technicians, traffic engineers, civil contractors, electricians, and procurement officers. Each component is *agentic*, *human*, or an *annotation*. Quanta components carry a **Standard** cost published by an administrator and read-only in projects; Greenhouse tools and human roles carry an **Editable** cost set per project (human roles default to per hour). Annotations (text, logos, visuals) are never costed. Hover a component for its description and current standard cost.
- **Projects.** Create, open, and save projects with a name, description, and planned window. Projects persist on the server; reloading the page keeps you signed in.
- **Graph.** Click or drag components onto the canvas. Drag a node to move it, drag from its right-hand port to another node to connect them, click a connection to retype or delete it (the demo's eight connection types), and press Delete to remove the selection. Drag the background to pan, scroll to zoom, or use −/Fit/+.
- **Planning.** For each element set planned start/end dates, effort (hours, tokens, or uses), and its cost. People are charged per hour or a fixed fee for the project. Elements planned outside the project window are flagged.
- **Materials.** Add material resources to any costed element: a title, description, quantity, and unit cost. The element card shows how many it has and what they cost; the properties panel lists, edits, and removes them; they are added to the estimates.
- **Timing.** Each connection either *must finish first* (the next element cannot start until it ends) or *runs concurrently*. Connections whose dates break that timing are marked ⚠ on the canvas, in the properties panel, and in the timeline's dependency list.
- **Timeline.** A Gantt of scheduled elements (agentic in blue, human in orange) with the project window shaded, a list of unscheduled elements, and the estimated cost by month or week split into agentic, human, and materials, with a table view. The cost schedule is computed on the server.
- **Import/Export.** Import the static demo's workflow JSON (its compact layout is spread out to fit the richer cards) or a file exported here; export writes the same format plus planning fields, editable costs, and connection timing. Imports are all-or-nothing: if any part of the file is invalid nothing is saved, and a dialog lists every problem.
- **Examples.** The **Examples** list loads a ready-made project as a new project:
  - a customer support center where agents work with LLM agents (it has one deliberate scheduling conflict to find);
  - a smart intersection with cameras and an LLM signal-timing advisor;
  - service hubs in Madrid, Tokyo, and Mexico City, costed in EUR, JPY, and MXN and budgeted in USD at planning exchange rates.

  The files are in `public/examples/`.
- **Languages.** The interface is in English and Spanish:
  - Pick one from the language list in the header; it is remembered in `localStorage` (`qg_locale`).
  - `?lang=es` forces one.
  - Otherwise the browser's preferred languages decide.
- **Currencies.** Prices and materials can be in any active ISO 4217 currency; every currency field suggests the 156 codes and refuses anything else.
  - **Display:** amounts show each currency's own precision (0 decimals for JPY, 3 for KWD) with its code.
  - **Mixed currencies:** a project with costs in several currencies keeps their totals apart.
  - **Exchange rates:** the project panel lists every other currency in use with its exchange rate into the project's currency, and rates can be edited there. Once every currency has one, the summary bar, the project panel, and the timeline show one total in the project's currency; until then the page names the missing rate.
  - **Changing the project currency:** this re-expresses the rates.
- **Task details and tags.** Each element is also a task: the properties panel sets its status, priority, assignee (anyone who can open the project), notes, and tags, typed as a comma-separated list with suggestions from the workspace. Cards show the status, a high or urgent priority, the assignee's initials, and up to three tags. The project panel lists the workspace's tags with a color for each.
- **Tasks across projects.** The **Tasks** tab lists every element of every project you can open, most pressing first, filtered by text, status, tags, "Assigned to me", or the open project, 50 at a time. Choosing one opens its project and selects it.
- **Teams.** **Teams** in the header creates teams and, for their owners, adds people by email as owners, editors, or viewers, changes their roles, or removes them. A project's owner shares it with a team from the project panel, which also lists who can open it and the recent activity. A viewer sees everything read-only: the palette and every form are disabled, and cards cannot be moved or connected.
- **Editing together.** While a project is open the designer checks every 4 seconds (when the tab is visible) for teammates' changes and applies them in place, keeping your selection. It says who changed what, and leaves alone an element whose own edit is still saving. A teammate's import reloads the project.
- **Large projects.** Above 150 elements, the canvas draws only the cards and connections in view, and says how many that is. Zoomed far out, cards show only their titles. A long Gantt scrolls in its own box and draws only the rows in view. See `docs/scaling-assessment.md`.
- **Admin.** Administrators publish new standard cost versions. Existing elements keep their pinned version until someone clicks "Use latest standard cost".

## Internationalization

- **The module:** `src/i18n/i18n.js` is the only place text is looked up and formatted.
  - `t(key, params)` and `tn(key, count)` handle plurals, using `Intl.PluralRules`.
  - `formatMoney`, `formatNumber`, `formatDate`, and `formatMonth` use `Intl` for the current locale.
  - Every API request sends the locale as `Accept-Language`, so server messages and catalog labels match.
- **Catalogs:** `src/i18n/locales/en.json` and `es.json` are flat and sorted. Static HTML is marked with `data-i18n`, `data-i18n-placeholder`, `data-i18n-aria-label`, and `data-i18n-title`. User or server content is marked `data-content` and left alone.
- **The pseudo-locale:** `?lang=qps` renders every string accented and bracketed (`Test` becomes `⟦Ţéšţ⟧`) and brackets formatted dates. Any plain English left on the page was never translated; the e2e suite sweeps for exactly that.
- **Adding a language:**
  1. Add its code to `SUPPORTED_LOCALES` and `LANGUAGE_NAMES`.
  2. Copy `en.json` and translate it.
  3. Import it in `i18n.js`.
  4. Add the backend locale (see the backend README).
- **Checks:** `test/i18n_catalog.test.js` fails on a missing or unused key, or on mismatched parameters.

## Performance

`node bench/designer.bench.js` (servers running; `SIZES=50,250,1000` by default, up to the 5,000-element import limit) imports synthetic projects through the UI. It measures:
- the first render;
- the page size and cards drawn;
- panning;
- selecting and renaming an element;
- opening and scrolling the timeline.

It writes `bench/designer-results.json`. What keeps large projects fast:
- only what is in view is drawn;
- unchanged cards and edges are reused;
- an edit's reply carries the project's totals and its element's connection timings, so an edit is one request, and only the last of overlapping edits applies them (otherwise one refresh is fetched);
- the cost schedule is fetched only while the timeline is open;
- changes to one element are saved in order.

See `docs/scaling-assessment.md`.

## Tests

- `npm test` runs the Node unit tests (models, controllers, server) with no dependencies.
- `npm run test:e2e` drives the real app in Chromium through Playwright. It needs both servers running and a seeded admin: start Rails with a database seeded using `ADMIN_EMAIL=admin@example.test ADMIN_PASSWORD=admin-password bin/rails db:seed` (or set `E2E_ADMIN_EMAIL`/`E2E_ADMIN_PASSWORD` to match yours), run `npm start`, then `npm install` and `npx playwright install chromium` once. `E2E_BASE_URL` overrides the default `http://127.0.0.1:4173`. The suite includes `e2e/i18n.e2e.js` (Spanish browser, switching language, Spanish formats and server messages, pseudo-locale sweep, chat in Spanish), `e2e/scenarios.e2e.js` (the example projects), `e2e/currencies.e2e.js` (mixed currencies, exchange rates, ISO codes), `e2e/teams.e2e.js` (two people sharing a project through a team: live updates both ways, task details and tags, the task list, a viewer's read-only view), and `e2e/large_project.e2e.js` (drawing only what is in view, on a 400-element project).

The static demonstration at `../../docs/index.html` remains independent.

## Team chat

`http://localhost:4173/chat` serves the PrismQuanta team chat, migrated from the former React app in `frontend/`. It follows the same MVC layout: `src/models/chat_api_client.js` and `src/models/chat_session.js` (bearer token kept in `localStorage` under `pq_user`), `src/controllers/chat_controller.js`, and `src/views/chat_view.js`, wired together in `src/chat.js`. Users sign in with a user code or register with the registration token (the backend's `CHAT_REGISTRATION_TOKEN`; sign-up is closed while it is unset). They can switch rooms, search, and post, edit, or delete their own messages. Messages refresh every 3 seconds. Requests to `/api/*` are proxied to Rails.

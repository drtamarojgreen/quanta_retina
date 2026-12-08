# Rails GraphQL backend

This application owns persistence, authorization, rate versioning, estimates, and usage accounting. It is isolated under `app/backend/`. The MVC designer lives under `app/frontend/`; the existing `docs/index.html` remains a standalone demo.

## Requirements and startup

- Ruby 3.2 and Bundler
- PostgreSQL 14 or newer
- Node.js 20 or newer for the frontend static server

From the repository root:

```sh
docker compose -f docker-compose.resource-management.yml up -d postgres
cd app/backend
bundle install
export DATABASE_PASSWORD=postgres          # the database password has no default
export CHAT_REGISTRATION_TOKEN=choose-one  # optional: chat sign-up is closed without it
bin/rails db:create db:migrate db:seed
bin/rails server -p 3000
```

`config/database.yml` reads `DATABASE_HOST`, `DATABASE_USER`, and `DATABASE_PASSWORD` (or `DATABASE_URL`). Production also needs `SECRET_KEY_BASE`; development and test use the local secret Rails keeps in `tmp/local_secret.txt`. Set `FRONTEND_URL` for the backend's landing page to link to the designer.

In a second terminal:

```sh
cd app/frontend
npm start
```

Open `http://localhost:4173` for the project designer and `http://localhost:4173/chat` for team chat. The frontend server proxies `/graphql`, `/session`, `/users`, and `/api/*` to `http://127.0.0.1:3000`. To change that target, set `BACKEND_URL`.

New users can create member accounts from the login form. To provision the first administrator, set `ADMIN_EMAIL` and `ADMIN_PASSWORD` while running `bin/rails db:seed`. Standard Quanta rates are intentionally unpriced until an administrator publishes real values.

## API and accounting behavior

GraphQL is available at `/graphql`. Decimal amounts and quantities are serialized as strings. Authenticated users can access only their workflows. Admin-only rate publication creates immutable versions; new nodes pin the current applicable version, while existing nodes change only through explicit refresh. Executor and admin roles can record usage with an idempotency key. Usage costs are computed server-side and retained with the applied rate snapshot.

Supported units are `PER_HOUR` (measured/estimated seconds), `PER_TOKEN` (tokens), `PER_USE` (uses), and, for people only, `PER_PROJECT` (a fixed fee). Estimates are distinct from ledgered actual usage. Mixed currencies are returned in separate totals, and also converted into the project's currency when it has exchange rates (see **Currencies** below).

`GET /session` returns the signed-in user with a fresh CSRF token (or `204` when signed out), so a reloaded page can resume its session.

## Project planning

A `Workflow` is presented as a *project* in the designer. Projects have an optional `description` and planned window (`plannedStartOn`/`plannedEndOn`); each element (workflow node) can have a planned start and end date, which must be set together and in order.

The component catalog lives in `db/catalog.yml` and is upserted by `db:seed`. Each node type has a `resourceKind`: `AGENTIC`, `HUMAN`, or `ANNOTATION`. Quanta types use administrator-published standard rates; other agentic tools and human roles allow an editable per-project rate (`defaultRateUnit` hints the unit, per hour for people). Annotation types (text boxes, logos, decorative visuals) can never carry a rate, are reported with estimate status `NOT_BILLABLE`, and are excluded from priced/unpriced counts.

`Workflow.costSchedule(granularity: MONTH | WEEK)` spreads each priced, scheduled element's estimated cost evenly over the calendar days of its planned window and totals it per period, by currency (`totals`) and by resource kind (`kindTotals`). Weeks start on Monday. Each element's shares sum exactly to its cost; priced elements without dates are reported in `unscheduledTotals`. Schedules longer than 520 periods are rejected.

Human resources are charged **per hour** (`PER_HOUR`) or as a fixed **per-project** fee (`PER_PROJECT`); `NodeType.allowedRateUnits` lists what each component accepts. A per-project fee is the element's estimate whatever its planned effort, and the cost schedule spreads it over the planned days. Agentic tools use the usage units, and standard (Quanta) rates are never per project; the database enforces the same rules.

**Materials.** Any costed element can carry material resources (`workflow_node_materials`): a title, an optional description, a unit cost with currency, and a quantity (default 1), kept in order. A material costs unit cost × quantity. Materials are priced even when the element's own rate is not set, are included in the element's and project's estimate totals (and reported separately as `materialTotals`), and are spread over the element's planned dates in the cost schedule, whose periods split costs into `categoryTotals` for `AGENTIC`, `HUMAN`, and `MATERIAL`. `addWorkflowNodeMaterial`, `updateWorkflowNodeMaterial`, and `removeWorkflowNodeMaterial` edit them; imports and exports carry them. Annotations cannot carry materials (enforced in the database too).

Each connection has a `dependency`: `FINISH_TO_START` (the source must finish before the target starts) or `CONCURRENT` (the default; they run at the same time). `scheduleConflict` explains when the planned dates break it: a successor that starts on or before its predecessor's last day, or concurrent elements whose dates never overlap. Conflicts are reported, not blocked, so dates can be changed one at a time; a circular finish-before chain is rejected outright.

`importWorkflow(workflowId, project, nodes, connections)` imports a project file in one transaction, into a new project or an existing one (existing elements are never overwritten). If any element or connection is invalid, nothing is saved and the error's `extensions.details` lists every problem, such as `Element 3 (typo): planned start “2027-02-30” is not a date`.
- **Limits:** up to 5,000 elements and 20,000 connections (`WorkflowImport::MAX_NODES` and `MAX_CONNECTIONS`).
- **How it's checked:** every record is built and validated in memory, with the finish-before cycle check walking an in-memory graph.
- **How it's written:** with one `INSERT` per table, so a whole file costs about 17 queries.
- **When the database refuses a row:** the import replays the file row by row in savepoints, to report which records were rejected and why.

Connections must use one of the designer's types (`data_flow`, `blue_flow`, `purple_dashed`, `green_flow`, `orange_flow`, `red_flow`, `resource_sharing`, `review`), cannot connect an element to itself, and cannot be duplicated. `updateWorkflowConnection` and `removeWorkflowConnection` edit them. Editing an element (moving it, renaming it, rescheduling it) never re-pins a Quanta element to a newer standard rate; only `refreshStandardRate` does.

### Teams, task details, and tags

- **Teams and roles.** A team (`teams`, `team_memberships`) has members who are owners, editors, or viewers.
  - Owners manage its members and name: `createTeam`, `renameTeam`, `addTeamMember` (by the email of an existing account), `setTeamMemberRole`, `removeTeamMember`. A team always keeps at least one owner, and anyone may leave.
  - A project's creator owns it outright and decides which team it belongs to (`setWorkflowTeam`, or `teamId` on `saveWorkflow` when creating one).
- **Access.**
  - Every member can open the team's projects (`workflows`, `workflow`). Owners and editors can change them; viewers get `FORBIDDEN` from every mutation; anyone else gets `NOT_FOUND`.
  - `Workflow.accessible_to(user)`, `Workflow#role_for`, and `#editable_by?` hold the rules, and `myRole` and `ownedByMe` report them.
  - Removing someone from a team unassigns their tasks in its projects.
- **Task details.** Each element has a `taskStatus` (`NOT_STARTED`, `IN_PROGRESS`, `BLOCKED`, `DONE`), a `taskPriority` (`LOW`, `NORMAL`, `HIGH`, `URGENT`), an `assignee`, and `notes` (up to 10,000 characters), all set with `upsertWorkflowNode`.
  - The assignee must be someone who can open the project; `members` lists them.
  - Text boxes, logos, and visuals are not tasks.
- **Tags.** Tags belong to a workspace: the project's team, or its owner's own projects. So the same tags (matched without regard to case) are shared by all of that workspace's projects.
  - `setElementTags` replaces an element's tags by name, creating any the workspace lacks, at most 20 per element.
  - `updateTag` renames or recolors one for every project at once.
  - `workflow.tags` lists the workspace's tags. A project moved to another workspace takes its tags along by name.
- **Tasks across projects.** `tasks(tagNames, statuses, assignedToMe, workflowId, search, limit, offset)` lists elements from every project the person can open, without text boxes, a page at a time with `totalCount`.
  - The list is ordered blocked first, then in progress, not started, and done; then by priority and planned end.
  - The search covers titles, notes, and component names.
- **The activity log and team editing.**
  - Every change to a project appends a `workflow_activities` row (who, what, which element or connection) and bumps `workflows.revision`. The bump is done in SQL, so it never touches the project form's `lockVersion`.
  - `recentActivities` is the feed.
  - `changesSince(revision:)` returns what changed after a revision: changed elements and connections as they are now, the ids of removed ones, and whether the project's own fields, team, or exchange rates changed. If an import happened or more than 500 changes piled up, it says to reload instead.
  - The designer asks every few seconds; each check is one indexed query when nothing changed.
- **Guarding spec:** `spec/graphql/frontend_queries_spec.rb` validates every query and mutation the designer sends against this schema (it needs Node.js).

### Currencies

- **Accepted codes:** every currency field accepts active ISO 4217 codes only. The 156 codes and their minor units (2 for USD, 0 for JPY, 3 for KWD) live in `config/currencies.yml`, mirrored by `app/frontend/src/models/currencies.js`; the SDD consistency card keeps the two equal.
- **Checks:** `CurrencyValidator` checks the code everywhere one is set, and `Currencies.round` rounds an amount to the currency's smallest unit. The `currencies` query lists the codes.
- **Mixed-currency projects:** elements and materials may be priced in any currency. Totals stay apart by currency; nothing is ever summed across currencies without a rate.
- **Exchange rates:** a project can hold planning exchange rates (`workflow_exchange_rates`), where one unit of `currency` is worth `rate` units of the project's currency. They are set with `setExchangeRate(workflowId, currency, rate)` and cleared with `removeExchangeRate`.
- **Converted totals:** with rates for every currency its costs use, the project reports converted totals:
  - `estimate.convertedTotal` and `convertedMaterialTotal`;
  - each cost-schedule period's `convertedTotal` and `convertedCategoryTotals`;
  - `costSchedule.unscheduledConvertedTotal`.
- **Missing rates:** while any currency lacks a rate, those fields are `null` and `estimate.missingExchangeRates` names the missing currencies, rather than showing a partial sum.
- **Changing the project currency:** this re-expresses the rates. If the new currency had a rate r, every rate is divided by r and the old currency gets 1/r; otherwise there is no way to relate the rates to it, so they are cleared.
- **Imports and exports:** they carry `project.exchangeRates`.

### Stored estimates and conflicts

- **Estimates on each row.** Each element stores its own estimate (`estimate_status`, `estimated_cost`, `estimated_cost_currency`, set in `WorkflowNode#store_estimate` before every save). A project's `estimate` is SQL sums over those rows and its materials, the same few queries at any size.
- **Conflict flags.** Each connection stores `in_conflict`, set before every save and re-checked whenever one of its elements' dates change. `scheduleConflicts` loads only flagged connections, and words their messages in the request's language.
- **The import** inserts without callbacks, so it calls `store_estimate` and `store_conflict` itself.
- **Guarding spec:** `spec/requests/stored_totals_spec.rb` checks that the stored values always equal a from-scratch recalculation.
- **Edit replies:** an element, material, or connection in an edit's reply can select `workflow { estimate … }` for the project's totals as of that save. An element can also select `connectionTimings` for its own connections' conflicts, the only ones an edit to it can change. The designer uses these to make an edit one request.

### Payloads

- **Compression:** responses are gzip-compressed (`Rack::Deflater`); a 1,000-element project is about 120 KB on the wire instead of 940 KB.
- **Component types:** a project lists each component type once in `nodeTypes`, and its elements name theirs by `typeKey`.
- **Conflicts:** `scheduleConflicts` returns only the connections whose dates break their timing, so a refresh after an edit carries a few hundred bytes rather than every connection.

## Team chat API

The team chat (formerly the FastAPI service in `backend/`) is a JSON API under `/api`, implemented by `Chat::*` controllers and models backed by the `chat_users`, `chat_rooms`, and `chat_messages` tables. Chat accounts are separate from workflow-designer accounts.

| Method | Path | Notes |
| --- | --- | --- |
| `POST` | `/api/users` | `{ username, registration_token }` → `{ id, username, user_code, created_at }`. 403 if the token is wrong. |
| `POST` | `/api/login` | `{ user_code }` → `{ user_id, username, token }`. 404 if the code is unknown. |
| `GET` | `/api/rooms` | Lists rooms. |
| `GET` | `/api/messages?room_id=…&search=…` | The 100 most recent messages in the room (oldest first), optionally filtered by a case-insensitive substring. |
| `POST` | `/api/messages` | `{ room_id, message }` |
| `PUT` | `/api/messages/:id` | `{ message }`. Authors only (403 otherwise). |
| `DELETE` | `/api/messages/:id` | Authors only (403 otherwise). |

All endpoints except registration and login need `Authorization: Bearer <token>`. Tokens are signed with `SECRET_KEY_BASE` and do not expire; rotating the secret signs everyone out. Errors are returned as `{ "detail": "…" }`. Registration needs `CHAT_REGISTRATION_TOKEN`; with it unset there is no default token and `POST /api/users` answers 403, so nobody can register. `db:seed` creates the General, Blueprint Projects, and Development rooms and, outside production, the demo user `Tamaro` with login code `TJG-8F42-A91C`.

## Internationalization

The API speaks English (`en`) and Spanish (`es`), with English as the fallback.
- **Negotiation:** each request's `Accept-Language` header picks the locale (`I18nLocale.negotiate`, with q-values respected) for its duration, and the designer sends the one the user chose.
- **What gets translated:** validation messages, GraphQL errors, import problems, schedule conflicts, chat errors, and catalog labels and descriptions.
- **Where strings live:** messages are in `config/locales/en.yml` and `es.yml`. Component translations live in `db/catalog.yml`, under each entry's `translations:`, and `db:seed` loads them into the `label_translations` and `description_translations` columns.
- **Adding a language:**
  1. Add it to `config.i18n.available_locales`.
  2. Copy `en.yml` and translate it.
  3. Add translations to the catalog.
  4. Add the frontend catalog (see the frontend README).
- **Checks:** `spec/requests/i18n_spec.rb` fails if the two locale files ever disagree on keys or parameters, and the SDD `i18n` card checks the same across the whole repository.

## Scaling benchmark

`RAILS_ENV=test bin/rails scale:benchmark` imports synthetic projects (default sizes 50, 250, and 1000 elements; set `SIZES=…`, up to the 5,000-element import limit) inside a rolled-back transaction. People are priced in USD, EUR, and JPY, so conversion is measured too. It runs the designer's own queries, and for each size it measures:
- the import;
- opening the project (time, SQL count, and payload, raw and gzipped);
- refreshing totals after an edit;
- the cost schedule by month and by week;
- adding a connection.

It prints a table and writes `tmp/scale_benchmark.json`. Results and recommendations are in `docs/scaling-assessment.md`.

## Tests

The backend includes RSpec model/service/request specs and Cucumber feature scenarios. Once Ruby dependencies are installed, configure a test database (with `DATABASE_PASSWORD` set) and run `RAILS_ENV=test bin/rails db:create db:migrate`, `bundle exec rspec`, and `bundle exec cucumber` from this directory. The Cucumber features and step definitions live in `tests/bdd/` at the repository root (`config/cucumber.yml` points there), and each scenario runs in a rolled-back transaction. Specs run in random order. Browser end-to-end tests live in `app/frontend/e2e` (see the frontend README); SDD cards in `tests/sdd/` also check the running app.

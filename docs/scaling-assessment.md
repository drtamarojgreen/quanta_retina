# Scaling assessment: large projects

How the designer (`app/frontend`) and its Rails/GraphQL backend (`app/backend`) behave as a
project grows from tens to thousands of elements, and what was changed to keep them usable.
Every number here is measured; both benchmarks are in the repository and can be rerun.

| Benchmark | Command | Output |
| --- | --- | --- |
| Backend: import, the designer's queries, totals, schedule, edits | `cd app/backend && DATABASE_PASSWORD=… RAILS_ENV=test bin/rails scale:benchmark` (`SIZES=50,250,1000`) | `app/backend/tmp/scale_benchmark.json` |
| Designer in a browser (Playwright) | servers running, then `cd app/frontend && node bench/designer.bench.js` (`SIZES=…`) | `app/frontend/bench/designer-results.json` |

**The synthetic projects.** Both benchmarks build the same kind of project, seeded so runs are comparable:
- a mix of people, LLM and vision agents, and Quanta components;
- people priced in USD, EUR, and JPY, with exchange rates, so conversion is measured too;
- a material on one element in three;
- every element scheduled within 2027;
- about 1.5 connections per element, a quarter of them finish-before.

The dates are random, so most connections end up in schedule conflict. That makes the totals and timeline numbers a worst case: a real plan has a handful of conflicts, not thousands.

The backend benchmark runs inside a rolled-back transaction. Measured on one developer machine (PostgreSQL 16, Ruby 3.2, headless Chromium), so read the trends rather than the absolute values.

## Results

### Backend

| Elements | Connections | Import | Import SQL | Open project | Open SQL | Payload (raw / gzip) | Totals refresh | Schedule (month / week) | Add connection |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 50 | 73 | 0.11 s | 17 | 165 ms | 10 | 48 / 7 KB | 13 ms, 8 SQL | 14 / 18 ms | 4.6 ms, 5 SQL |
| 250 | 381 | 0.21 s | 17 | 105 ms | 10 | 241 / 35 KB | 35 ms, 8 SQL | 31 / 73 ms | 5.1 ms, 5 SQL |
| 1,000 | 1,492 | 0.91 s | 17 | 445 ms | 10 | 954 / 145 KB | 102 ms, 8 SQL | 113 / 165 ms | 6.6 ms, 5 SQL |
| 2,000 | 3,029 | 1.9 s | 17 | 875 ms | 10 | 1.9 MB / 300 KB | 209 ms, 8 SQL | 250 / 294 ms | 8.6 ms, 5 SQL |
| 5,000 | 7,533 | 4–6 s | 17 | 2.2 s | 10 | 4.8 MB / 769 KB | 599 ms, 8 SQL | 509 / 653 ms | 11 ms, 5 SQL |

**Reading the totals column.** The totals refresh here is almost all wording and sending the synthetic conflicts (about 4,000 at 5,000 elements, 869 KB). On a 5,000-element project without conflicts, the whole refresh takes **12 ms**. Before this round it took 570 ms there: 498 ms re-pricing every element and 331 ms re-checking every connection.

**Reading the import column.** Imports cost about 0.5 s more at 5,000 elements than before, because each element is priced and each connection checked on the way in. The benchmark now refreshes PostgreSQL's statistics after each size: its single uncommitted transaction is never analyzed automatically, and without fresh statistics a 5,000-element import took 7 s after a 2,000-element one.

At 1,000 elements, before this round:
- the import took **4.8 s and 11,113 queries**;
- opening a project took 13 queries;
- every edit refreshed the estimate *and* the cost schedule: about 270 ms, and at least 68 KB even without conflicts.

The 2,000 and 5,000 rows were measured with the limits that are now in place (see below).

### Designer (browser)

| Elements | Import + first render | Cards in the page | Pan (10 frames) | Select | Rename, totals included | Open the timeline | Timeline page size |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 50 | 0.25 s | 50 of 50 | 198 ms | 18 ms | 48 ms | 147 ms | 1,451 elements |
| 250 | 0.55 s | 159 of 250 | 214 ms | 17 ms | 50 ms | 257 ms | 1,456 |
| 1,000 | 1.8 s | 650 of 1,000 | 411 ms | 26 ms | 86 ms | 362 ms | 1,549 |
| 2,000 | 3.6 s | 936 of 2,000 | 497 ms | 20 ms | 108 ms | 889 ms | 1,546 |
| 5,000 | 9.0 s | 936 of 5,000 | 679 ms | 42 ms | 150 ms | 1.4 s | 1,548 |

Card counts are for the view fitted to the whole project, the most zoomed-out view. Zoomed in, far fewer are drawn.

**The same 1,000-element project, before and after this round:**

| Measurement | Before | After |
| --- | --- | --- |
| Import and first render | 6.7 s | 1.7 s |
| Page size | 24,672 elements | 11,301 |
| Rename | 565 ms, totals 0.27 s later | 86 ms with the totals |

**Where the time goes in a rename.** On a 5,000-element project without conflicts:
- the save's reply, which already carries the project's estimate, returns in 75 ms;
- the card and the totals show at 118 ms, in one render;
- no other request is made.

Before this change the card showed at 98 ms, and a separate totals request took until 740 ms.

**Opening the timeline** includes fetching the cost schedule, which is now only fetched while the timeline is open. Without conflicts, a 1,000-element timeline opens in 250 ms, about 20 ms of it rendering. The slower benchmark figures come from the server computing and sending thousands of synthetic conflicts.

## What changed

### Canvas and timeline: draw only what is in view

- **Cards and connections in view.** Above 150 elements, the canvas puts only the cards and connections in view, plus half a screen around it, into the page. Panning and zooming draw what comes into view, once per frame.
  - The selected card and the focused card are always kept, so neither selection nor keyboard focus is lost by panning away.
  - A card selected from the timeline is drawn on demand.
  - A badge says "Showing *n* of *m* elements: the ones in view".
  - The math lives in pure functions (`visibleWorldRect`, `intersects`, `edgeBounds`, `rowWindow` in `src/models/geometry.js`), with unit tests.
- **Compact cards.** Zoomed out below 55% on a large project, cards show only their title, which is the only part still readable at that size. That cut a fitted 1,000-element view from 16,544 page elements to 11,301.
- **Reused edges.** Edges, like cards, are rebuilt only when what they show changed, so panning reuses every edge already in view.
- **Long Gantts.** Above 150 scheduled elements, the Gantt scrolls in its own box and draws only the rows in view plus a few either side. `aria-rowcount` and `aria-rowindex` keep the table's full size known to assistive technology.
- **The dependency list.**
  - It lists at most 100 conflicts and 50 on-schedule links, then says how many more there are.
  - Every conflict is still outlined on its Gantt bars and marked ⚠ on its canvas connection.
  - It looks elements up in a map instead of searching the element list for every connection, which was O(connections × elements).
- **Fewer re-renders.**
  - The palette is rebuilt only when the catalog or language changes.
  - The properties panel is rebuilt only when what it shows changes; a forced render still follows a change the server refused.

  Both used to be rebuilt after every edit and every totals reply. That reset the palette's scroll position under the pointer mid-drag, and could swallow a choice the user was making in the panel. Both bugs were found by the browser tests and fixed.

### Totals: smaller, rarer, and in order

- **Coalesced refreshes.** While a totals request is in flight, every change made meanwhile shares one follow-up request, so a burst of edits costs two round trips, not one each.
- **The schedule only when needed.** The cost schedule is fetched only while the timeline is open; otherwise it is marked out of date and fetched when the timeline opens.
- **Only conflicting connections.** `scheduleConflicts` returns just the conflicting connections. Previously the reply listed every connection to clear its flag: 68.5 KB at 1,000 elements without conflicts, now 0.4 KB.
- **Edits show at once.** Each edit renders its own result immediately; totals follow.
- **Changes to one element in order.** Every change to one element (fields, cost, standard rate) waits for the one before it. Before, a cost set while a date change was still saving could be overwritten by the date change's older copy of the element. A browser test caught it, and a unit test now pins it.
- **Shared loading on the server.** The cost schedule and the element list share one load of the project's elements per request.

### Edits: one round trip, and totals that cost the same at any size

- **Stored estimates.** Each element keeps its own estimate on its row (`estimate_status`, `estimated_cost`, `estimated_cost_currency`), recalculated whenever it is saved. A project's totals are SQL sums over those rows and its materials: the same 8 queries and about 12 ms at 5,000 elements as at 50.
- **Stored conflict flags.** Each connection keeps whether its dates break its timing (`in_conflict`), recalculated when it is saved and whenever one of its elements' dates change. Only flagged connections are loaded to word their messages, in the reader's language.
- **Totals in the edit's reply.** Edits select the project's estimate in their reply (`workflow { estimate … }`), and an element edit also returns its own connections' timings (`connectionTimings`), the only conflicts it can change. A normal edit is one request.
- **Overlapping edits.** Replies to overlapping edits can come back in any order, so only the last edit to finish applies the totals its reply carried. If edits overlapped, one fresh refresh is fetched instead. If the last of them failed, the refresh is still fetched.
- **The timeline.** While the timeline is showing, an edit still refreshes with the cost schedule.
- **Catalog changes.** When `db:seed` changes a component type's kind in `db/catalog.yml` (a tool made an annotation, say), `CatalogLoader` re-stores the estimates of that type's elements.
- **A guarding spec.** `spec/requests/stored_totals_spec.rb` edits a project in every way that matters (rates, units, types, dates, dependencies, materials, retyping, import). After each step it checks that the stored totals and flags equal pricing every element and checking every connection from scratch.

### Imports: build in memory, write in bulk

- **In memory first.** Records are built and validated in memory, with ids assigned up front so connections can refer to elements.
- **Uniqueness without queries.** Uniqueness is checked within the file instead of with a query per row.
- **Cycles.** The finish-before cycle check walks one shared in-memory graph.
- **One insert per table.** Valid files are written with one `INSERT` per table: 17 queries in all, whatever the size.
- **When the database refuses.** The import replays the file row by row in savepoints, so every rejected record is still reported by name. `spec/requests/review_regressions_spec.rb` covers this path.
- **Results at 1,000 elements:** 4.8 s and 11,113 queries became 0.83 s and 17. A worst-case 1,000-element finish-before chain took 5.0 s at the start of the previous round and takes 0.5 s now.
- **A correction.** The previous version of this document said a database trigger backstops the cycle check. There is no such trigger: the check lives in the model, and in the import's shared graph.

### Payload

- **Compression.** Responses are gzip-compressed (`Rack::Deflater`; the frontend proxy passes the encoding through). On the same 1,000-element project, the open-project response is 943 KB in the old shape and 122 KB compressed in the new one: 7.7 times smaller.
- **Component types once.** A project lists each component type once (`nodeTypes`), and elements name theirs by `typeKey`. That saves 12% of the uncompressed size.

### Limits

`WorkflowImport::MAX_NODES` went from 1,000 to **5,000** and `MAX_CONNECTIONS` from 5,000 to **20,000**, on the strength of the 2,000 and 5,000 rows above:
- the import is linear, at 3.6 s for 5,000 elements;
- editing stays under 200 ms in the browser.

`ProjectCostSchedule::MAX_PERIODS` still caps a schedule at 520 weeks or 1,200 months; beyond that the weekly view is refused with a message to view it by month.

## International currencies and mixed-currency projects

- **Real codes only.** Every currency field accepts active ISO 4217 codes only, 156 of them. The list and each currency's minor units are kept identically in `app/backend/config/currencies.yml` and `app/frontend/src/models/currencies.js`, and the SDD consistency card fails if they drift apart.
- **Each currency's own precision.** Amounts are shown to the currency's smallest unit (`1,235 JPY`, `12.346 KWD`, `99.50 EUR`). They are written with the ISO code rather than a symbol, since `$` alone is ambiguous across currencies.
- **Totals stay apart.** A project may price elements and materials in any currency; totals are kept apart by currency.
- **Exchange rates.** With planning exchange rates for the other currencies, the project also gives one total in its own currency:
  - in the summary bar ("≈ 411,616 USD in all");
  - in the project panel;
  - in every cost-schedule period, so the timeline charts the whole project.
- **No partial sums.** While a currency lacks a rate there is no converted total at all, and the page names the missing rate.
- **Changing the project currency** re-expresses the rates.
- **Project files** carry the rates.
- **Example project.** "Service hubs in three countries and currencies" (`app/frontend/public/examples/international-service-hubs.json`) budgets hubs in Madrid, Tokyo, and Mexico City in USD, with costs in EUR, JPY, and MXN. A BDD scenario pins its totals, its conversion, a currency change, and a missing rate.

Converting costs adds one query per request, which loads the project's rates.

## Recommendations, in order

1. **Make the cost schedule incremental.** It is still computed from every element, about 0.5 s at 5,000 elements, so an edit made while the timeline is showing costs that refresh. Stored per-element, per-period amounts would make it a sum like the estimate.
2. **Draw the canvas without one DOM element per card at very large sizes.** The fitted view of a 5,000-element project still draws 936 compact cards, and panning costs about 70 ms per frame. A `<canvas>` layer for zoomed-out views, with DOM cards only when zoomed in, plus a spatial index instead of testing every element per frame, would keep panning at frame rate.
3. **Open projects progressively.** Opening a 5,000-element project transfers 842 KB compressed and takes 2.2 s on the server. Loading materials on demand, and paging elements by region of the canvas, would cut both.
4. **Watch the cycle check with an index.** Interactive connection edits still load a project's finish-before edges once per check (5 queries, under 10 ms at 5,000 elements). Past about 10,000 elements, check it with `EXPLAIN` and consider a partial index `WHERE dependency = 'finish_to_start'`.
5. **Exchange rates from a source.** Rates are planning assumptions typed by the project owner. A dated rate table, or a feed, would let estimates follow market moves, at the cost of totals that change by themselves.

## The scenario projects

The three example projects are small by these standards (12 or 13 elements each) and open in well under a second. They are realistic in shape rather than size, mixing people, agents, materials, dependencies, and currencies:
- a customer support center where people work with LLM agents;
- a city intersection using cameras and an LLM signal-timing advisor;
- service hubs in three countries, with costs in three currencies and a budget in a fourth.

`tests/bdd/features/designer/scenario_projects.feature` pins their totals and conflicts.

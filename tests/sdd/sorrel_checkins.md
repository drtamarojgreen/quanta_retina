# Sorrel Checkin Ledger

## Verification Sips: Formalizing Diagram Capabilities

### Sip V1: SDD Facts Formalization
- **Intent**: Define verified truths about the viewer's supported features and demo workflow structure.
- **Expected Results**: `facts_defined = 1`, `node_types_recorded = 20`.

### Sip V2: SDD Infrastructure & Execution
- **Intent**: Construct the card-runner system and verify the diagram's visual components via Playwright.
- **Expected Results**: `runner_ready = 1`, `cards_executed > 0`, `numeric_evidence_captured = 1`.

### Sip V3: Traceability Completion
- **Intent**: Update the checkout ledger with runner-produced empirical facts to close the verification loop.
- **Expected Results**: `checkouts_updated = 1`.

### Sip V4: Executable Facts
- **Intent**: Make `facts.json` the contract the cards are checked against, so a run fails when the system and the facts drift. Reconcile the facts with the demo as it actually renders (over HTTP; the demo's ES modules do not load from `file://`).
- **Expected Results**: `nodes_count = 29`, `connections_count = 16`, `purple_dashed_connections = 6`, `palette_types` = the 30 recorded types, `annotation_types_present = 4`, `backend_requests = 0`.
- **Cards**: `cards/demo_cards.py`.

## Restriction Sips: Verifying the Structural Restrictions

### Sip R1: PR-1 Connection Identity
- **Intent**: Connecting the same pair of nodes twice must add one connection whose id is `conn-<from>-<to>`.
- **Expected Results**: `connections_added = 1`, `duplicate_ids = 0`, `created_id = conn-node-reactome-node-sparql`, `seeded_ids_not_derived = 16` (a recorded deviation: the demo's built-in workflow uses short ids such as `conn-glia-tissu`).

### Sip R2: PR-2 Preview Cleanup
- **Intent**: Releasing a connection drag over empty canvas leaves no preview path and creates no connection.
- **Expected Results**: `stray_preview_paths = 0`, `connections_added = 0`.

### Sip R3: AR-1 Release Outside the Canvas
- **Intent**: A connection drag released outside the canvas ends; moving back over the canvas draws nothing.
- **Expected Results**: `stray_preview_paths = 0`, `still_drawing = 0`, `paths_after_moving_back = 0`.

### Sip R4: AR-2 No Writes in High-Frequency Handlers
- **Intent**: Wheel, pan, and drag movement never write to `localStorage`; a node drag persists once when it ends.
- **Expected Results**: `writes_during_wheel = 0`, `writes_during_pan = 0`, `writes_per_node_drag <= 1`.

## Designer Sips: The Project Designer Application

### Sip C1: One Catalog, Consistent Everywhere
- **Intent**: The component catalog (`app/backend/db/catalog.yml`) is the single source of truth. The demo's palette is a subset of it; the demo, backend, and frontend agree on connection types and dependency kinds; people are charged per hour or per project, and standard (Quanta) rates never per project.
- **Expected Results**: `type_count = 36` (25 agentic, 6 human, 5 annotation; 17 Quanta), `demo_types_missing_from_catalog = 0`, connection types and dependencies identical across sources, `human_units = per_hour, per_project`.
- **Cards**: `cards/catalog_cards.py` (no browser or server needed).

### Sip A1: The Running Designer Honours the Plan Rules
- **Intent**: Through the public API: the catalog is served whole; a per-project fee is the estimate whatever the effort; a finish-before link flags a successor that starts too early and clears when replanned; circular finish-before chains are refused; an import with any invalid part saves nothing and reports every problem.
- **Expected Results**: `served_types = 36`, `project_fee_cost = 4500.0`, `per_token_for_person_rejected = 1`, `conflicts_when_overlapping = 1`, `conflicts_after_replanning = 0`, `circular_chain_rejected = 1`, `import_rejected = 1`, `projects_created = 0`, `problems_reported = 3`.
- **Cards**: `cards/app_cards.py` (needs the designer running; skipped otherwise, failed with `--strict`).

## Source-Code Scoring Sips (SDD cards in C++)

The SDD cards now inspect the source code itself. Each requirement is a fact file in `tests/sdd/facts/`; each card in `tests/sdd/cards/` is a C++ object that checks the repository against its fact and scores it from 0 to 100. The repository score is the weighted mean.

### Sip S1: No Duplicated Code
- **Fact**: `facts/duplicated_code.fact` (weight 25, pass at 60).
- **Expected Results**: `duplicate_blocks = 0` blocks of 6+ significant lines repeated across application, demo, and test code.

### Sip S2: No Hardcoded Text
- **Fact**: `facts/hardcoded_text.fact` (weight 20, pass at 60).
- **Expected Results**: no credentials or secret fallbacks, local endpoints, machine paths, or third-party asset URLs in source (test data excepted).

### Sip S3: No Placeholders
- **Fact**: `facts/placeholders.fact` (weight 15, pass at 70).
- **Expected Results**: no unfinished-work markers, stubs, pending or empty steps, filler text, or debugging leftovers.

### Sip S4: Strong Assertions
- **Fact**: `facts/weak_assertions.fact` (weight 25, pass at 75).
- **Expected Results**: at least 75% of assertions (by weight) are strong; truthiness, existence-only, loose counts, tautologies, and C/C++ `assert()` are weak.

### Sip S5: Consistent Lists
- **Fact**: `facts/consistency.fact` (weight 15, pass at 100).
- **Expected Results**: `mismatches = 0` across:
  - the catalog (backend, demo mirror, demo palette);
  - connection types, dependency kinds, and rate units;
  - the ISO 4217 currencies and their minor units (backend `config/currencies.yml`, frontend `src/models/currencies.js`);
  - tag colors and task statuses (backend models, frontend `src/models/tasks.js`).

### Sip S7: Internationalized Interface
- **Fact**: `facts/i18n.fact` (weight 15, pass at 70).
- **Expected Results**:
  - no `missing_translation`, `empty_translation`, `parameter_mismatch`, `extra_translation`, `unknown_key` or `unused_key` findings, across the frontend catalogs (`app/frontend/src/i18n/locales/*.json`) and the backend locales (`app/backend/config/locales/*.yml`);
  - `untranslated_text = 0`: no interface text in the views that bypasses the translator (`untranslated_text` findings), and no literal user-facing messages in backend code (`untranslated_message` findings).

### Sip S6: Repository Score
- **Fact**: `facts/repository.fact`.
- **Expected Results**: `repository_score >= 75` and every card at or above its pass score.

### Where earlier sips are verified now
- **V4** (demo renders the recorded workflow and palette) and the app features shown in the demo: `tests/cypress/e2e/demo_features.cy.js`.
- **R1–R4** (PR-1, PR-2, AR-1, AR-2): `tests/cypress/e2e/restrictions.cy.js`, each with a positive control.
- **C1** (one catalog, consistent everywhere): Sip S5's consistency card.
- **A1** (fees, dependencies, atomic import in the running app): RSpec request specs and `app/frontend/e2e`.

## Structural Restrictions

### Pattern Restrictions
- **PR-1**: Connections must have unique identifiers based on source and target node IDs.
- **PR-2**: The `previewPath` element must be removed from the DOM in all `mouseup` scenarios.

### Architectural Restrictions
- **AR-1**: Event listeners for global mouse actions (`mousemove`, `mouseup`) must be attached to the `window` object when active to prevent state desynchronization during boundary crossing.
- **AR-2**: State persistence operations (`saveToLocalStorage`) are prohibited within high-frequency event handlers (e.g., `mousemove`, `wheel`, `drag`, `input`). Discrete actions must use `change` events or end-of-interaction triggers.

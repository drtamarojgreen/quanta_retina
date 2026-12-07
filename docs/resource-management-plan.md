# Workflow Node Resource Management Implementation Plan

## 1. Goal and scope

Add persistent resource rates and cost estimates to workflow nodes. A rate is expressed per hour, per token, or per use. The `quanta_*` palette components use administrator-managed standard rates; other node types may have a workflow-specific rate when the product permits it. Users can inspect the rate and estimated cost for a node and workflow. Actual consumption is recorded separately from an estimate.

The current designer in `docs/index.html` remains a self-contained static demonstration. Do not point it at a live database or change its behavior as part of this feature. Build the Rails application at the repository root, with its own Rails `app/`, `config/`, `db/`, and `spec/` directories. The Rails app can reuse the designer's concepts and assets selectively, but its entry point and runtime must be independent of the static page.

## 2. Product decisions and invariants

1. **Rate units:** `per_hour`, `per_token`, and `per_use` are explicit enum values. Store the amount as a nonnegative `numeric`, never a floating point value. Store an ISO currency code alongside it.
2. **Standard vs. custom:** administrators publish standard rate versions for catalogued `quanta_*` node types. Workflow owners can set rates for eligible non-Quanta nodes. A client cannot submit a replacement rate for a catalogued Quanta node.
3. **Versioning:** published rates are immutable; a rate change creates a new version with an effective timestamp. This preserves the historical amount used by an existing workflow or execution.
4. **Execution accounting:** estimated workflow cost and actual usage are different concepts. Actual usage records the measured quantity and references the rate version applied at execution time.
5. **Stable identity:** browser IDs such as `node-0` remain presentation identifiers only. Persisted workflow nodes have UUID primary keys; preserve the browser ID in an optional `client_key` to map imports and UI selection.
6. **Missing rate:** show “Rate not configured” and omit that node from numeric totals while reporting the number of unpriced nodes. Do not silently treat it as zero.
7. **Estimation:** per-use uses quantity 1 by default; per-token requires an explicit token estimate; per-hour requires an explicit duration estimate in seconds. Estimates are not billed usage.

## 3. Target architecture

- **Frontend:** a root Rails-served dynamic designer. Use a GraphQL client to query catalog rates, load workflows, and persist node/rate changes. Keep rate display and editing in the selected-node properties panel. Quanta standard rates are read-only to non-admins.
- **API:** Rails GraphQL schema with query, mutation, authorization, and object types. Use GraphQL-Ruby (or the project-approved equivalent) behind `/graphql`.
- **Persistence:** PostgreSQL with Rails migrations, constraints, foreign keys, and indexes. Store money as `numeric(19, 6)` plus currency; quantity as `numeric(20, 6)` to avoid binary rounding.
- **Domain layer:** service objects for publishing standard rates, assigning custom rates, calculating estimates, and recording usage. Keep authorization and price selection out of resolver bodies.
- **Administration:** role-based admin authorization for creating and publishing Quanta catalog rates. Audit who changed a rate and when.

## 4. Structured PostgreSQL schema

All tables include `created_at` and `updated_at` unless identified as append-only. UUID primary keys are recommended for externally addressable records. Use `timestamptz` for instants and `numeric` for amounts and quantities.

### `users`

Rails authentication identity. Include a role/permissions mechanism (prefer existing auth if introduced; otherwise `role` with a database check constraint). Do not trust a submitted `user_id`; derive the actor from the authenticated request.

### `workflows`

| Column | Type | Notes |
|---|---|---|
| `id` | uuid | Primary key |
| `owner_id` | uuid | FK to users, indexed |
| `name` | text | Required |
| `currency` | char(3) | ISO currency used for workflow estimate |
| `lock_version` | integer | Optimistic concurrency |

### `node_types`

Catalog for every supported palette type, including `quanta_porto`, `quanta_synapse`, `quanta_glia`, `quanta_tissu`, `quanta_alarma`, `quanta_cerebra`, `quanta_cogno`, `quanta_dorsa`, `quanta_ethos`, `quanta_lista`, `quanta_memora`, `quanta_occipita`, `quanta_pulsa`, `quanta_quilida`, `quanta_retina`, `quanta_sensa`, and `quanta_serene` from the existing page.

| Column | Type | Notes |
|---|---|---|
| `id` | uuid | Primary key |
| `key` | text | Unique stable palette key |
| `label` | text | Display name |
| `is_quanta` | boolean | True for `quanta_*`; check against key prefix in seed validation |
| `allows_custom_rate` | boolean | False for standard-priced Quanta node types |
| `active` | boolean | Retain old types for historical workflows |

Seed catalog values idempotently from the existing palette. Validate unknown/inactive types when creating nodes.

### `standard_rates`

Immutable, administrator-published versions for Quanta node types.

| Column | Type | Notes |
|---|---|---|
| `id` | uuid | Primary key |
| `node_type_id` | uuid | FK, required, must reference `is_quanta = true` in domain validation |
| `version` | integer | Positive, unique with node type |
| `amount` | numeric(19,6) | `CHECK amount >= 0` |
| `unit` | text | Check in `per_hour`, `per_token`, `per_use` |
| `currency` | char(3) | Required |
| `effective_at` | timestamptz | Required |
| `published_by_id` | uuid | FK to users |
| `change_note` | text | Optional audit explanation |

Unique `(node_type_id, version)` and index `(node_type_id, effective_at DESC)`. Do not update or delete published rows; enforce through service policy and a database trigger if operational controls require hard immutability. A partial unique index may enforce one current row per node type if “current” is represented explicitly; otherwise select the latest effective row transactionally.

### `workflow_nodes`

| Column | Type | Notes |
|---|---|---|
| `id` | uuid | Primary key |
| `workflow_id` | uuid | FK, indexed |
| `node_type_id` | uuid | FK to node_types |
| `client_key` | text | Original browser node ID; unique within workflow |
| `title` | text | Optional user label |
| `position_x`, `position_y` | numeric(12,3) | Canvas position |
| `width`, `height` | numeric(12,3) | Optional canvas dimensions |
| `custom_rate_amount` | numeric(19,6) | Nullable; only for eligible custom-priced nodes |
| `custom_rate_unit` | text | Nullable; same allowed units |
| `custom_rate_currency` | char(3) | Nullable; required with amount |
| `standard_rate_id` | uuid | FK to selected standard rate version; set on create/update and refresh only by explicit action |
| `estimated_quantity` | numeric(20,6) | Nullable; per-use defaults to 1 in estimate service |
| `estimated_quantity_unit` | text | Unit-compatible hint such as `seconds` or `tokens` |
| `metadata` | jsonb | Extensible editor properties, not a place to bypass typed billing fields |

Constraints: unique `(workflow_id, client_key)`; valid rate unit; custom rate fields are either all null or all populated; do not allow a custom rate when its node type disallows one (validate in domain layer and preferably a trigger since this crosses tables). Add checks for positive dimensions and nonnegative estimates. Use a composite lookup index `(workflow_id, node_type_id)`.

### `workflow_connections`

Persist edges independently: UUID `id`, FK `workflow_id`, FK `from_node_id` and `to_node_id`, and `connection_type`. Add indexes on all FKs and a uniqueness rule for the selected duplicate-edge policy. Deleting a workflow node deletes its edges transactionally.

### `resource_usages` (append-only ledger)

| Column | Type | Notes |
|---|---|---|
| `id` | uuid | Primary key |
| `workflow_id` | uuid | FK |
| `workflow_node_id` | uuid | FK |
| `execution_id` | uuid | FK to execution record (add `workflow_executions` in the execution feature or use a required external execution UUID) |
| `rate_source` | text | `standard` or `custom` check |
| `standard_rate_id` | uuid | Nullable FK |
| `rate_amount` | numeric(19,6) | Snapshot at usage time |
| `rate_unit` | text | Allowed units check |
| `currency` | char(3) | Currency snapshot |
| `quantity` | numeric(20,6) | Nonnegative measured quantity |
| `cost_amount` | numeric(19,6) | Computed and stored using decimal arithmetic |
| `occurred_at` | timestamptz | Required |
| `external_event_key` | text | Optional idempotency key, unique when present |

Keep ledger rows append-only (corrections via reversing entries). Index `(workflow_id, occurred_at)` and `(workflow_node_id, occurred_at)`. Ensure currency conversion is not implicit; initial release should require one workflow currency or report totals grouped by currency.

### Migration order

1. Add UUID/auth support and users only if not supplied by chosen Rails auth.
2. Create `node_types` and seed all current palette values.
3. Create `workflows`, `workflow_nodes`, and `workflow_connections`.
4. Create `standard_rates`, constraints, and admin audit fields.
5. Create execution linkage and append-only `resource_usages`.
6. Add database checks, FK delete behavior, and indexes after data backfill where necessary.

## 5. GraphQL contract

Use UUIDs as GraphQL `ID`; expose decimal values as strings or a custom `Decimal` scalar to avoid JSON floating-point loss. GraphQL enums: `RateUnit` (`PER_HOUR`, `PER_TOKEN`, `PER_USE`), `RateSource` (`STANDARD`, `CUSTOM`), and suitable workflow/node types.

### Types

- `Workflow`: `id`, `name`, `currency`, `nodes`, `connections`, `estimate`.
- `WorkflowNode`: `id`, `clientKey`, `type`, `title`, layout fields, `rate`, `estimate`.
- `NodeType`: `key`, `label`, `isQuanta`, `allowsCustomRate`, `currentStandardRate`.
- `Rate`: `amount`, `unit`, `currency`, `source`, `version`, `effectiveAt` (version/effective time only for standard rates).
- `NodeEstimate`: `quantity`, `quantityUnit`, `cost`, `currency`, `status` (`PRICED`, `MISSING_RATE`, `MISSING_QUANTITY`).
- `WorkflowEstimate`: totals by currency, priced node count, unpriced node count, and node estimates.
- `ResourceUsage`: quantity, rate snapshot, cost, currency, occurrence time, execution ID.

### Queries

```graphql
query WorkflowEditor($id: ID!) {
  workflow(id: $id) {
    id name currency lockVersion
    nodes { id clientKey type { key label isQuanta allowsCustomRate }
      title positionX positionY width height
      rate { amount unit currency source version }
      estimate { quantity quantityUnit cost currency status } }
    connections { id fromNodeId toNodeId type }
    estimate { pricedNodeCount unpricedNodeCount totals { currency amount } }
  }
}

query NodeCatalog {
  nodeTypes(active: true) {
    key label isQuanta allowsCustomRate
    currentStandardRate { amount unit currency version effectiveAt }
  }
}
```

### Mutations

- `createWorkflow(input)`, `updateWorkflow(input)` with `lockVersion` to reject stale edits.
- `upsertWorkflowNode(workflowId, input)` for `clientKey`, palette type, layout, title, optional permitted custom rate, and optional estimate quantity. Resolve Quanta rates server-side and ignore/reject client-supplied standard price fields.
- `removeWorkflowNode(workflowId, nodeId)` deletes node and incident connections in one transaction.
- `setWorkflowNodeCustomRate(workflowId, nodeId, amount, unit, currency)` only for authenticated workflow editors and eligible node types.
- `publishStandardRate(nodeTypeKey, amount, unit, currency, effectiveAt, changeNote)` admin-only; creates the next immutable version. Reject overlapping or backdated effective dates according to the adopted policy.
- `refreshStandardRate(workflowId, nodeId)` explicitly moves a node to the latest applicable standard rate; never silently reprice historical data.
- `recordResourceUsage(input, idempotencyKey)` service credential or permitted executor only; validate node/execution ownership and compute cost on the server.

Every resolver must scope workflow access to the authenticated actor, return field-level errors with stable codes (`UNAUTHENTICATED`, `FORBIDDEN`, `NOT_FOUND`, `VALIDATION_FAILED`, `STALE_VERSION`), and avoid disclosing whether another user's workflow exists. Mutations should be transactional, authorize before writes, and return the persisted object including server-resolved rates. Add pagination if usage histories are exposed.

## 6. Cost calculation and rate selection

- `per_use`: `cost = rate_amount * number_of_uses` (default estimate quantity 1 only for a single anticipated invocation).
- `per_token`: `cost = rate_amount * estimated_or_measured_tokens`.
- `per_hour`: `cost = rate_amount * (estimated_or_measured_seconds / 3600)`.
- Use PostgreSQL/Ruby `BigDecimal`, round only at the currency's defined minor-unit boundary for display or settlement; retain calculation precision in the ledger.
- Reject incompatible quantities (e.g., tokens with per-hour). Validate currency consistency before summing; return totals grouped by currency when mixed currencies are allowed.
- Resolve the effective standard rate at node creation. Store its `standard_rate_id`; a later admin update affects new nodes and explicitly refreshed nodes only.
- Recompute estimates on rate, quantity, node set, or workflow currency changes. Do not persist a summary as authoritative unless protected by the same transaction or derived from node estimates.

## 7. Delivery phases

### Phase 0: decisions and app boundary

Confirm authentication provider, supported currencies, whether custom rates apply to all non-Quanta nodes, effective-date policy, and execution event source. Scaffold Rails at repository root without moving or replacing `docs/index.html`. Establish separate dev/test PostgreSQL databases and document startup commands.

### Phase 1: persistence and rate catalog

Add schema/migrations, node type seeds, validations, admin role policy, immutable rate publication service, and initial configured rates (admin-supplied values; do not invent prices). Add audit logging. No node rate values are embedded in frontend code.

### Phase 2: GraphQL and domain behavior

Implement GraphQL types, catalog/workflow queries, workflow and node mutations, standard-rate publication, explicit refresh, authorization, error mapping, and decimal-safe serialization. Add service objects for rate resolution and estimates. Add database transaction boundaries and idempotency for usage ingestion.

### Phase 3: dynamic root application

Build the dynamic root Rails designer with catalog loading, workflow save/load, selected-node rate display, custom rate editor where allowed, estimates and missing-rate states, and admin rate management. Preserve layout/connection interactions. Provide a deliberate import path for the existing JSON export, translating `id` to `clientKey`; retain compatibility with `type`, title, position, size, image source, and connections. Keep the static docs version operational as a demo.

### Phase 4: measured usage and reporting

Connect execution events, record measured quantities with the rate snapshot, enforce idempotency, and display per-node and workflow actuals separately from estimates. Add filters/pagination for history and an admin audit view.

### Phase 5: rollout

Deploy with migrations and an empty/default rate catalog, have administrators enter/publish actual standard prices, verify permissions and audit trail, import representative workflows, and enable dynamic workflow creation. Monitor GraphQL error rates, missing-rate counts, usage duplicates, and estimate/actual variance.

## 8. Unit test plan

Use RSpec and Rails model/service specs; use factories with explicit rates and BigDecimal values. These tests cover domain rules without a browser or external database service beyond the test PostgreSQL database.

- **Models/constraints:** allowed rate units; nonnegative precision; currency format; all-or-none custom-rate fields; Quanta/custom-rate prohibition; valid node type; unique workflow/client key; FK and delete behavior; immutable published rate service contract.
- **Rate resolution:** latest effective standard rate; future rate is not selected early; node retains its pinned version after a new publication; refresh changes only the selected node; missing standard rate yields a missing-rate status.
- **Estimate calculator:** all three units, fractional hour, fractional token quantity, multiple uses, zero amount, decimal precision, invalid/incompatible quantity, missing quantity, mixed currency totals.
- **Usage recording:** exact snapshot and computed cost; append-only correction strategy; duplicate idempotency key is safe; concurrent duplicate events create one row; invalid node/workflow/execution relationship rejected.
- **Authorization policies:** owner/editor access, unrelated user denied, admin-only publication, executor-only usage ingestion, no client override of Quanta standard price.
- **GraphQL resolvers/scalars:** decimal serialization retains exact decimal string; stable error codes; scoped lookup; mutation transaction rollback on invalid connection/node; lock-version conflicts.

## 9. Behavior-driven development scenarios

Use feature files (Cucumber or RSpec feature specs) with human-readable scenarios; browser behavior can use Capybara plus the chosen system driver. Keep scenarios against the Rails dynamic app, and add a small static-demo smoke scenario to ensure the `docs/index.html` workflow remains a demo.

```gherkin
Feature: Standard Quanta node rates
  Scenario: A user adds a Quanta node with an administrator rate
    Given an administrator published quanta_porto at 0.025 USD per token
    And I am an authenticated workflow editor
    When I add a quanta_porto node with an estimate of 800 tokens
    Then the node shows a standard rate of 0.025 USD per token
    And its estimated cost is 20.00 USD
    And I cannot edit the standard rate

  Scenario: A published rate change does not silently reprice an existing node
    Given a workflow node is pinned to standard rate version 1
    When an administrator publishes version 2
    Then the existing node remains on version 1
    When I explicitly refresh the node rate
    Then it uses version 2 and its estimate is recalculated

  Scenario: An unpriced node is visible in totals
    Given a node has no applicable rate
    When I view the workflow estimate
    Then the node says "Rate not configured"
    And the total reports one unpriced node without counting it as zero

  Scenario: A non-Quanta node can use a custom per-hour rate
    Given custom rates are enabled for the reactome_layer node type
    When I set its rate to 12 USD per hour and estimate 30 minutes
    Then its estimated cost is 6 USD

  Scenario: Node changes are persisted by GraphQL
    Given I have a workflow open in the root application
    When I add a node, move it, and set its estimate quantity
    And I reload the workflow
    Then the node identity, position, quantity, rate snapshot, and connections are restored

  Scenario: Users cannot administer standard rates
    Given I am not an administrator
    When I submit publishStandardRate for quanta_porto
    Then the mutation fails with FORBIDDEN
    And no rate version is created

  Scenario: Usage events are recorded once
    Given an execution sends a measured token usage event twice with the same idempotency key
    When both events are processed
    Then one resource usage ledger row exists with the correct rate snapshot and cost

  Scenario: The documentation demo remains static
    When I open docs/index.html without starting Rails
    Then the demonstration designer loads its palette and canvas
    And it makes no GraphQL request
```

Add BDD coverage for currency mismatch, malformed unit/quantity combinations, workflow ownership denial, optimistic-lock conflicts, deletion of incident edges, JSON import compatibility, and empty workflows.

## 10. Acceptance criteria

- Rails serves the dynamic application from the repository root and connects to PostgreSQL.
- `docs/index.html` remains an independently loadable static demonstration.
- All existing palette node types have a catalog entry; every `quanta_*` type is marked standard-priced and cannot receive a client-supplied price.
- Admins can create versioned standard rates; regular users can read applicable rates but cannot publish them.
- GraphQL supports workflow read/write, node read/write, standard rate publication, explicit rate refresh, and usage recording with scoped authorization.
- Estimates correctly compute hour/token/use charges using decimal arithmetic and clearly surface missing rates or quantities.
- Usage rows retain immutable rate snapshots and deduplicate retried events.
- Unit and BDD suites cover the domain, GraphQL contract, authorization, UI flows, and static demo boundary described above.
- No assumed production prices are committed; the initial catalog remains unpriced until an administrator configures it.

## 11. Risks and mitigations

- **Rate changes and historical estimates:** pin rate versions and require explicit refresh; snapshot rates on usage rows.
- **Money precision:** avoid floating-point conversion throughout Rails, GraphQL, JSON, and SQL.
- **Client tampering:** resolve Quanta standard rates on the server and authorize every workflow and admin operation.
- **Duplicate execution events:** require idempotency keys and a unique constraint.
- **Static/dynamic confusion:** keep Rails routes/assets isolated from `docs/index.html`; add a smoke scenario that opens the file without Rails.
- **Unknown billing semantics:** confirm whether per-use means per node invocation and whether time usage rounds continuously or by billing increments before building settlement behavior.

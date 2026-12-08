// GraphQL documents used by the project designer.
export const MATERIAL_FIELDS = 'id title description unitCost currency quantity cost position';

export const TAG_FIELDS = 'id name color';
export const MEMBER_FIELDS = 'user { id email } role';
export const ACTIVITY_FIELDS = 'id revision action subjectType subjectId subjectLabel actor { id email } createdAt';

export const NODE_TYPE_FIELDS = 'key label resourceKind isQuanta allowsCustomRate defaultRateUnit';

export const NODE_FIELDS = `id clientKey title positionX positionY width height estimatedQuantity estimatedQuantityUnit plannedStartOn plannedEndOn
  type { ${NODE_TYPE_FIELDS} }
  rate { amount unit currency source version }
  estimate { quantity quantityUnit cost currency status }
  materials { ${MATERIAL_FIELDS} }
  taskStatus taskPriority notes assignee { id email } tags { ${TAG_FIELDS} }`;

// Derived values only. lockVersion is deliberately absent: it must change only when this
// client saves the project, or optimistic locking would silently accept stale edits.
export const CONNECTION_FIELDS = 'id fromNodeId toNodeId type dependency scheduleConflict';

export const EXCHANGE_RATE_FIELDS = 'currency rate';

export const ESTIMATE_FIELDS = `estimate { currency pricedNodeCount unpricedNodeCount totals { currency amount } materialTotals { currency amount }
    convertedTotal { currency amount } convertedMaterialTotal { currency amount } missingExchangeRates }
  exchangeRates { ${EXCHANGE_RATE_FIELDS} }
  resourceUsageTotals { currency amount }`;

// After an edit only conflicting connections come back, not every connection.
export const TOTALS_FIELDS = `scheduleConflicts { connectionId message } ${ESTIMATE_FIELDS}`;

// Edit replies carry the project's estimate as of that save, so an edit is one round trip.
// Not its conflicts: an element edit can only change its own connections' (connectionTimings),
// and a connection edit only its own.
export const EDIT_TOTALS = `workflow { ${ESTIMATE_FIELDS} }`;

export const SCHEDULE_FIELDS = `costSchedule(granularity: $granularity) {
  granularity unscheduledNodeCount unscheduledTotals { currency amount } unscheduledConvertedTotal { currency amount }
  periods { startsOn endsOn totals { currency amount } categoryTotals { category currency amount } convertedCategoryTotals { category currency amount } }
}`;

// A project ships each component type once (nodeTypes) and its elements refer to them by
// typeKey, instead of repeating the type in every element.
export const PROJECT_NODE_FIELDS = NODE_FIELDS.replace(/type \{[^}]*\}/, 'typeKey');
// Who can open the project and in what role, its workspace's tags, and its recent activity.
export const PROJECT_HEADER_FIELDS = `id name description currency plannedStartOn plannedEndOn lockVersion revision myRole ownedByMe
  team { id name } members { ${MEMBER_FIELDS} } tags { ${TAG_FIELDS} } exchangeRates { ${EXCHANGE_RATE_FIELDS} }
  recentActivities(limit: 8) { ${ACTIVITY_FIELDS} }`;

export const PROJECT_FIELDS = `${PROJECT_HEADER_FIELDS} ${ESTIMATE_FIELDS}
  nodeTypes { ${NODE_TYPE_FIELDS} }
  nodes { ${PROJECT_NODE_FIELDS} }
  connections { ${CONNECTION_FIELDS} }`;

export const TEAM_FIELDS = `id name myRole projectCount members { ${MEMBER_FIELDS} }`;

export const CATALOG = `query {
  nodeTypes { key label description resourceKind paletteGroup isQuanta allowsCustomRate defaultRateUnit allowedRateUnits
    currentStandardRate { amount unit currency version effectiveAt } }
  workflows { id name myRole team { id name } }
  teams { ${TEAM_FIELDS} }
}`;

export const PROJECT = `query($id: ID!, $granularity: ScheduleGranularity!) { workflow(id: $id) { ${PROJECT_FIELDS} ${SCHEDULE_FIELDS} } }`;
export const PROJECT_WITHOUT_SCHEDULE = `query($id: ID!) { workflow(id: $id) { ${PROJECT_FIELDS} } }`;
// The schedule is only fetched while the timeline is showing.
export const PROJECT_TOTALS = `query($id: ID!) { workflow(id: $id) { ${TOTALS_FIELDS} } }`;
export const PROJECT_TOTALS_WITH_SCHEDULE = `query($id: ID!, $granularity: ScheduleGranularity!) { workflow(id: $id) { ${TOTALS_FIELDS} ${SCHEDULE_FIELDS} } }`;

export const SAVE_PROJECT = `mutation($id: ID, $name: String!, $description: String, $currency: String, $plannedStartOn: ISO8601Date, $plannedEndOn: ISO8601Date, $lockVersion: Int, $teamId: ID) {
  saveWorkflow(id: $id, name: $name, description: $description, currency: $currency, plannedStartOn: $plannedStartOn, plannedEndOn: $plannedEndOn, lockVersion: $lockVersion, teamId: $teamId) { id name description currency plannedStartOn plannedEndOn lockVersion }
}`;

// ---- Team editing ----------------------------------------------------------------------------

// What teammates changed after a revision: changed elements and connections as they are now.
export const PROJECT_CHANGES = `query($id: ID!, $revision: Int!) { workflow(id: $id) { changesSince(revision: $revision) {
  revision reload projectChanged removedNodeIds removedConnectionIds
  activities { ${ACTIVITY_FIELDS} } nodes { ${NODE_FIELDS} } connections { ${CONNECTION_FIELDS} } } } }`;
export const PROJECT_HEADER = `query($id: ID!) { workflow(id: $id) { ${PROJECT_HEADER_FIELDS} } }`;

export const SET_WORKFLOW_TEAM = `mutation($workflowId: ID!, $teamId: ID) { setWorkflowTeam(workflowId: $workflowId, teamId: $teamId) { id } }`;
export const CREATE_TEAM = `mutation($name: String!) { createTeam(name: $name) { ${TEAM_FIELDS} } }`;
export const RENAME_TEAM = `mutation($teamId: ID!, $name: String!) { renameTeam(teamId: $teamId, name: $name) { ${TEAM_FIELDS} } }`;
export const ADD_TEAM_MEMBER = `mutation($teamId: ID!, $email: String!, $role: TeamRole!) { addTeamMember(teamId: $teamId, email: $email, role: $role) { ${TEAM_FIELDS} } }`;
export const SET_TEAM_MEMBER_ROLE = `mutation($teamId: ID!, $userId: ID!, $role: TeamRole!) { setTeamMemberRole(teamId: $teamId, userId: $userId, role: $role) { ${TEAM_FIELDS} } }`;
export const REMOVE_TEAM_MEMBER = `mutation($teamId: ID!, $userId: ID!) { removeTeamMember(teamId: $teamId, userId: $userId) { ${TEAM_FIELDS} } }`;

// ---- Tasks and tags ----------------------------------------------------------------------------

export const SET_ELEMENT_TAGS = `mutation($workflowId: ID!, $nodeId: ID!, $names: [String!]!) {
  setElementTags(workflowId: $workflowId, nodeId: $nodeId, names: $names) { ${NODE_FIELDS} }
}`;
export const UPDATE_TAG = `mutation($workflowId: ID!, $tagId: ID!, $name: String, $color: String) {
  updateTag(workflowId: $workflowId, tagId: $tagId, name: $name, color: $color) { ${TAG_FIELDS} }
}`;
export const TASKS = `query($tagNames: [String!], $statuses: [TaskStatus!], $assignedToMe: Boolean, $workflowId: ID, $search: String, $limit: Int, $offset: Int) {
  tasks(tagNames: $tagNames, statuses: $statuses, assignedToMe: $assignedToMe, workflowId: $workflowId, search: $search, limit: $limit, offset: $offset) {
    totalCount tasks { id title plannedStartOn plannedEndOn taskStatus taskPriority type { key label resourceKind } assignee { id email } tags { ${TAG_FIELDS} } workflow { id name } }
  }
}`;

export const SET_EXCHANGE_RATE = `mutation($workflowId: ID!, $currency: String!, $rate: Decimal!) {
  setExchangeRate(workflowId: $workflowId, currency: $currency, rate: $rate) { ${EXCHANGE_RATE_FIELDS} }
}`;
export const REMOVE_EXCHANGE_RATE = `mutation($workflowId: ID!, $currency: String!) {
  removeExchangeRate(workflowId: $workflowId, currency: $currency) { ${EXCHANGE_RATE_FIELDS} }
}`;

export const UPSERT_NODE = `mutation($workflowId: ID!, $nodeId: ID, $clientKey: String!, $typeKey: String!, $title: String, $positionX: Decimal, $positionY: Decimal,
  $width: Decimal, $height: Decimal, $estimatedQuantity: Decimal, $estimatedQuantityUnit: String, $plannedStartOn: ISO8601Date, $plannedEndOn: ISO8601Date,
  $taskStatus: TaskStatus, $taskPriority: TaskPriority, $assigneeId: ID, $notes: String) {
  upsertWorkflowNode(workflowId: $workflowId, nodeId: $nodeId, clientKey: $clientKey, typeKey: $typeKey, title: $title, positionX: $positionX, positionY: $positionY,
    width: $width, height: $height, estimatedQuantity: $estimatedQuantity, estimatedQuantityUnit: $estimatedQuantityUnit,
    plannedStartOn: $plannedStartOn, plannedEndOn: $plannedEndOn, taskStatus: $taskStatus, taskPriority: $taskPriority, assigneeId: $assigneeId, notes: $notes) { ${NODE_FIELDS} ${EDIT_TOTALS} connectionTimings { connectionId scheduleConflict } }
}`;

export const SET_CUSTOM_RATE = `mutation($workflowId: ID!, $nodeId: ID!, $amount: Decimal!, $unit: RateUnit!, $currency: String!) {
  setWorkflowNodeCustomRate(workflowId: $workflowId, nodeId: $nodeId, amount: $amount, unit: $unit, currency: $currency) { ${NODE_FIELDS} ${EDIT_TOTALS} }
}`;

export const REFRESH_STANDARD_RATE = `mutation($workflowId: ID!, $nodeId: ID!) { refreshStandardRate(workflowId: $workflowId, nodeId: $nodeId) { ${NODE_FIELDS} ${EDIT_TOTALS} } }`;
export const REMOVE_NODE = `mutation($workflowId: ID!, $nodeId: ID!) { removeWorkflowNode(workflowId: $workflowId, nodeId: $nodeId) }`;

export const CREATE_CONNECTION = `mutation($workflowId: ID!, $fromNodeId: ID!, $toNodeId: ID!, $type: String!, $dependency: ConnectionDependency) {
  createWorkflowConnection(workflowId: $workflowId, fromNodeId: $fromNodeId, toNodeId: $toNodeId, type: $type, dependency: $dependency) { ${CONNECTION_FIELDS} ${EDIT_TOTALS} }
}`;
export const UPDATE_CONNECTION = `mutation($workflowId: ID!, $connectionId: ID!, $type: String, $dependency: ConnectionDependency) {
  updateWorkflowConnection(workflowId: $workflowId, connectionId: $connectionId, type: $type, dependency: $dependency) { ${CONNECTION_FIELDS} ${EDIT_TOTALS} }
}`;

// All-or-nothing: on any invalid element or connection nothing is saved and
// errors[0].extensions.details lists every problem.
export const IMPORT_WORKFLOW = `mutation($workflowId: ID, $project: ImportProjectInput, $nodes: [ImportNodeInput!]!, $connections: [ImportConnectionInput!]!) {
  importWorkflow(workflowId: $workflowId, project: $project, nodes: $nodes, connections: $connections) { id name nodes { id } connections { id } }
}`;
export const REMOVE_CONNECTION = `mutation($workflowId: ID!, $connectionId: ID!) { removeWorkflowConnection(workflowId: $workflowId, connectionId: $connectionId) }`;

export const ADD_MATERIAL = `mutation($workflowId: ID!, $nodeId: ID!, $title: String!, $description: String, $unitCost: Decimal!, $currency: String, $quantity: Decimal) {
  addWorkflowNodeMaterial(workflowId: $workflowId, nodeId: $nodeId, title: $title, description: $description, unitCost: $unitCost, currency: $currency, quantity: $quantity) { ${MATERIAL_FIELDS} ${EDIT_TOTALS} }
}`;
export const UPDATE_MATERIAL = `mutation($workflowId: ID!, $materialId: ID!, $title: String, $description: String, $unitCost: Decimal, $currency: String, $quantity: Decimal) {
  updateWorkflowNodeMaterial(workflowId: $workflowId, materialId: $materialId, title: $title, description: $description, unitCost: $unitCost, currency: $currency, quantity: $quantity) { ${MATERIAL_FIELDS} ${EDIT_TOTALS} }
}`;
export const REMOVE_MATERIAL = `mutation($workflowId: ID!, $materialId: ID!) { removeWorkflowNodeMaterial(workflowId: $workflowId, materialId: $materialId) }`;

export const PUBLISH_STANDARD_RATE = `mutation($nodeTypeKey: String!, $amount: Decimal!, $unit: RateUnit!, $currency: String!, $effectiveAt: ISO8601DateTime!, $changeNote: String) {
  publishStandardRate(nodeTypeKey: $nodeTypeKey, amount: $amount, unit: $unit, currency: $currency, effectiveAt: $effectiveAt, changeNote: $changeNote) { amount unit currency version }
}`;

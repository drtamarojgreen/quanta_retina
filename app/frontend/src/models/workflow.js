import { WorkflowNode } from './workflow_node.js';

export class Workflow {
  constructor(data) {
    const { nodeTypes, ...fields } = data;
    Object.assign(this, fields);
    // Elements loaded with the project name their type by key; the types come once, alongside.
    const types = new Map((nodeTypes ?? []).map(type => [type.key, type]));
    this.nodes = (data.nodes || []).map(node => {
      if (node instanceof WorkflowNode) return node;
      const { typeKey, ...rest } = node;
      return new WorkflowNode(rest.type ? rest : { ...rest, type: types.get(typeKey) ?? { key: typeKey, label: typeKey, resourceKind: 'AGENTIC' } });
    });
    this.connections = data.connections || [];
    this.exchangeRates ??= []; this.members ??= []; this.tags ??= []; this.recentActivities ??= [];
  }

  get canEdit() { return this.myRole === 'OWNER' || this.myRole === 'EDITOR' || this.myRole === undefined; }

  // Applies what teammates changed (a changesSince reply). Elements with a change of this
  // person's own still saving (`busy`) are left alone: that save's reply is newer. Returns
  // the others' activities, for telling the person what happened.
  applyChanges(changes, { me, busy = () => false } = {}) {
    const others = changes.activities.filter(activity => activity.actor?.id !== me);
    const touchedByOthers = new Set(others.map(activity => activity.subjectId));
    for (const node of changes.nodes) {
      if (!touchedByOthers.has(node.id) || busy(node.id)) continue;
      const { connectionTimings, workflow, ...fields } = node;
      this.upsertNode(new WorkflowNode(fields));
    }
    for (const id of changes.removedNodeIds) if (touchedByOthers.has(id)) this.removeNode(id);
    for (const connection of changes.connections) if (touchedByOthers.has(connection.id)) this.upsertConnection(connection);
    for (const id of changes.removedConnectionIds) if (touchedByOthers.has(id)) this.removeConnection(id);
    this.revision = changes.revision;
    this.recentActivities = [...changes.activities].reverse().concat(this.recentActivities ?? []).slice(0, 8);
    return others;
  }

  // The project's own fields, team, members, tags, and rates, as a teammate left them. An
  // element's tags are matched by id, so a renamed or recolored tag shows everywhere.
  applyHeader(header) {
    Object.assign(this, header);
    const tags = new Map((header.tags ?? []).map(tag => [tag.id, tag]));
    for (const node of this.nodes) node.tags = node.tags.map(tag => tags.get(tag.id) ?? tag);
  }

  // Currencies the project's costs (or its rates) use besides its own, sorted.
  get foreignCurrencies() {
    const used = new Set([...(this.estimate?.totals ?? []).map(total => total.currency), ...this.exchangeRates.map(rate => rate.currency)]);
    used.delete(this.currency);
    return [...used].sort();
  }

  exchangeRate(currency) { return this.exchangeRates.find(rate => rate.currency === currency) ?? null; }

  get missingExchangeRates() { return this.estimate?.missingExchangeRates ?? []; }

  findNode(id) { return this.nodes.find(node => node.id === id) || null; }
  findConnection(id) { return this.connections.find(connection => connection.id === id) || null; }

  upsertNode(node) {
    const i = this.nodes.findIndex(item => item.clientKey === node.clientKey);
    if (i < 0) this.nodes.push(node); else this.nodes[i] = node;
  }

  removeNode(id) {
    this.nodes = this.nodes.filter(node => node.id !== id);
    this.connections = this.connections.filter(c => c.fromNodeId !== id && c.toNodeId !== id);
  }

  upsertConnection(connection) {
    const i = this.connections.findIndex(item => item.id === connection.id);
    if (i < 0) this.connections.push(connection); else this.connections[i] = connection;
  }

  removeConnection(id) { this.connections = this.connections.filter(connection => connection.id !== id); }

  hasConnection(fromNodeId, toNodeId) { return this.connections.some(c => c.fromNodeId === fromNodeId && c.toNodeId === toNodeId); }

  // Only server-derived values; identity and lockVersion change only through saves.
  // Schedule conflicts depend on element dates, so they refresh with the totals.
  // [{ connectionId, scheduleConflict }] for some connections (an edited element's): only those change.
  applyConnectionTimings(timings) {
    const byId = new Map((timings ?? []).map(timing => [timing.connectionId, timing.scheduleConflict ?? null]));
    for (const connection of this.connections) if (byId.has(connection.id)) connection.scheduleConflict = byId.get(connection.id);
  }

  // scheduleConflicts lists only the connections in conflict; every other one is clear.
  applyTotals({ estimate, resourceUsageTotals, exchangeRates, costSchedule, scheduleConflicts }) {
    Object.assign(this, { estimate, resourceUsageTotals, ...(exchangeRates ? { exchangeRates } : {}), ...(costSchedule ? { costSchedule } : {}) });
    if (!scheduleConflicts) return;
    const conflicts = new Map(scheduleConflicts.map(c => [c.connectionId, c.message]));
    for (const connection of this.connections) connection.scheduleConflict = conflicts.get(connection.id) ?? null;
  }
}

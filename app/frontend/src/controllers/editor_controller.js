import { GraphqlError } from '../models/api_client.js';
import { isCurrency } from '../models/currencies.js';
import { setLocale, t, tn, translatePage } from '../i18n/i18n.js';
import { DEFAULT_CONNECTION_TYPE } from '../models/connection_types.js';
import { exportProjectJson, parseProjectJson, ProjectFileError } from '../models/project_io.js';
import * as Q from '../models/queries.js';
import { Workflow } from '../models/workflow.js';
import { WorkflowNode } from '../models/workflow_node.js';

const decimal = value => (value === null || value === undefined || value === '' ? null : String(value));

// Coordinates the project designer: session, catalog, project persistence, and the views.
// `ui` is the page-level view (session bar, project list, messages, tabs); see ../designer.js.
export class ProjectDesigner {
  constructor({ api, ui, palette, canvas, properties, timeline, tasks, teams, dialogs = globalThis, randomId = () => crypto.randomUUID(),
    syncEveryMs = 4000, timers = globalThis, isVisible = () => globalThis.document?.visibilityState !== 'hidden' }) {
    Object.assign(this, { api, ui, palette, canvas, properties, timeline, tasks, teams, dialogs, randomId, syncEveryMs, timers, isVisible });
    this.user = null; this.catalog = []; this.projects = []; this.teamList = []; this.project = null;
    this.taskFilters = { search: '', statuses: [], tagNames: [], assignedToMe: false, thisProject: false }; this.taskPage = null;
    this.selection = null; this.tab = 'graph'; this.granularity = 'MONTH';
    this.totalsSeq = 0; this.nodeQueues = new Map();
  }

  async start() {
    this.ui.bind({
      onSignIn: (email, password) => this.signIn('login', email, password),
      onSignUp: (email, password) => this.signIn('signup', email, password),
      onSignOut: () => this.signOut(),
      onOpenProject: id => this.run(() => this.openProject(id)),
      onCreateProject: name => this.run(() => this.createProject(name)),
      onImport: text => this.run(() => this.importJson(text)),
      onLoadExample: file => this.run(() => this.loadExample(file)),
      onExport: () => this.exportJson(),
      onTab: tab => this.setTab(tab),
      onZoom: factor => this.canvas.zoom(factor),
      onFit: () => this.canvas.fit(),
      onPublishRate: fields => this.run(() => this.publishRate(fields)),
      onDeleteKey: () => this.deleteSelection(),
      onLanguage: locale => this.run(() => this.changeLanguage(locale)),
      onTeams: () => this.showTeams()
    });
    this.tasks?.bind({
      onFilter: filters => this.run(() => this.loadTasks(filters)),
      onMore: () => this.run(() => this.loadTasks(this.taskFilters, { more: true })),
      onOpenTask: task => this.run(() => this.openTask(task))
    });
    this.teams?.bind({
      onCreate: name => this.run(() => this.teamAction(Q.CREATE_TEAM, { name }), t('message.team_created', { name })),
      onRename: (teamId, name) => this.run(() => this.teamAction(Q.RENAME_TEAM, { teamId, name })),
      onAddMember: (teamId, email, role) => this.run(() => this.teamAction(Q.ADD_TEAM_MEMBER, { teamId, email, role }), t('message.member_added', { email })),
      onSetRole: (teamId, userId, role) => this.run(() => this.teamAction(Q.SET_TEAM_MEMBER_ROLE, { teamId, userId, role })),
      onRemoveMember: (teamId, userId, email) => this.run(() => this.removeMember(teamId, userId, email))
    });
    this.palette.bind({ onAdd: typeKey => this.run(() => this.addNode(typeKey, this.canvas.nextSpawnPoint())) });
    this.canvas.bind({
      onAddAt: (typeKey, point) => this.run(() => this.addNode(typeKey, point)),
      onSelect: selection => this.select(selection),
      onMoveNode: (id, x, y) => this.run(() => this.updateNode(id, { positionX: x, positionY: y })),
      onConnect: (fromId, toId) => this.run(() => this.connect(fromId, toId))
    });
    this.properties.bind({
      onSaveProject: fields => this.run(() => this.saveProject(fields), t('message.project_saved')),
      onMoveProject: teamId => this.run(() => this.moveProject(teamId)),
      onSetTags: (id, names) => this.run(() => this.setTags(id, names)),
      onUpdateTag: (tagId, fields) => this.run(() => this.updateTag(tagId, fields)),
      onSetExchangeRate: (currency, rate) => this.run(() => this.setExchangeRate(currency, rate), t('message.exchange_rate_saved', { currency })),
      onRemoveExchangeRate: currency => this.run(() => this.removeExchangeRate(currency)),
      onUpdateNode: (id, patch) => this.run(() => this.updateNode(id, patch)),
      onSetCost: (id, rate) => this.run(() => this.setCost(id, rate), t('message.cost_saved')),
      onRefreshRate: id => this.run(() => this.refreshRate(id)),
      onDeleteNode: id => this.run(() => this.deleteNode(id)),
      onUpdateConnection: (id, patch) => this.run(() => this.updateConnection(id, patch)),
      onDeleteConnection: id => this.run(() => this.deleteConnection(id)),
      onAddMaterial: (nodeId, fields) => this.run(() => this.addMaterial(nodeId, fields), t('message.material_added')),
      onUpdateMaterial: (nodeId, materialId, fields) => this.run(() => this.updateMaterial(nodeId, materialId, fields), t('message.material_updated')),
      onRemoveMaterial: (nodeId, materialId) => this.run(() => this.removeMaterial(nodeId, materialId)),
      onError: text => this.ui.message(text, 'error')
    });
    this.timeline.bind({
      onSelectNode: id => { this.setTab('graph'); this.select({ kind: 'node', id }); },
      onGranularity: granularity => this.run(() => this.setGranularity(granularity))
    });
    this.render();
    const session = await this.api.currentSession().catch(() => null);
    if (session) await this.enter(session);
    else this.ui.renderSession(null);
  }

  // Runs an action, reporting failures; an expired session returns to the sign-in form.
  async run(action, success) {
    try {
      await action();
      if (success) this.ui.message(success, 'info');
    } catch (error) {
      if (error instanceof GraphqlError && error.code === 'UNAUTHENTICATED') return this.signedOut(t('message.session_ended'));
      if (error instanceof GraphqlError && error.code === 'STALE_VERSION' && this.project) {
        await this.openProject(this.project.id).catch(() => {});
        return this.ui.message(t('message.stale_project'), 'error');
      }
      // Re-render from the model, so controls the user changed (a timing radio, a type
      // select) return to what the server actually holds after a refused change.
      this.render({ force: true });
      this.ui.message(error.message, 'error');
    }
  }

  // ---- Session -------------------------------------------------------------------------

  async signIn(mode, email, password) {
    try {
      const user = mode === 'signup' ? await this.api.signup(email, password) : await this.api.login(email, password);
      await this.enter(user);
    } catch (error) { this.ui.message(error.message, 'error'); }
  }

  async enter(user) {
    this.user = user;
    this.ui.renderSession(user);
    await this.run(() => this.loadCatalog());
    this.render();
  }

  async signOut() {
    await this.api.logout().catch(() => {});
    this.signedOut(t('message.signed_out'));
  }

  signedOut(text) {
    this.stopSync();
    Object.assign(this, { user: null, catalog: [], projects: [], teamList: [], project: null, selection: null, taskPage: null });
    this.ui.renderSession(null);
    this.render();
    this.ui.message(text, 'info');
  }

  async loadCatalog() {
    const data = await this.api.graphql(Q.CATALOG);
    this.catalog = data.nodeTypes; this.projects = data.workflows; this.teamList = data.teams ?? [];
  }

  // ---- Projects --------------------------------------------------------------------------

  // The cost schedule comes with the project only when the timeline is showing; otherwise it
  // is fetched the first time the timeline opens.
  async openProject(id) {
    const withSchedule = this.tab === 'timeline';
    const data = await this.api.graphql(withSchedule ? Q.PROJECT : Q.PROJECT_WITHOUT_SCHEDULE, { id, ...(withSchedule ? { granularity: this.granularity } : {}) });
    this.project = new Workflow(data.workflow);
    this.scheduleStale = !withSchedule;
    this.startSync();
    this.selection = null;
    this.render();
    this.canvas.fit();
  }

  async createProject(name) {
    const data = await this.api.graphql(Q.SAVE_PROJECT, { name: name || t('project.untitled') });
    await this.loadCatalog();
    await this.openProject(data.saveWorkflow.id);
    this.ui.message(t('message.project_created', { name: data.saveWorkflow.name }), 'info');
  }

  async saveProject(fields) {
    if (fields.currency !== undefined && !isCurrency(fields.currency)) throw new Error(t('message.unknown_currency', { code: fields.currency }));
    const data = await this.api.graphql(Q.SAVE_PROJECT, { id: this.project.id, lockVersion: this.project.lockVersion, ...fields });
    Object.assign(this.project, data.saveWorkflow);
    this.projects = this.projects.map(item => (item.id === this.project.id ? { id: item.id, name: this.project.name } : item));
    this.render();
    await this.refreshTotals(); // a new currency re-expresses the exchange rates and totals
  }

  // One unit of `currency` is worth `rate` units of the project's currency.
  async setExchangeRate(currency, rate) {
    if (!(Number(rate) > 0)) throw new Error(t('message.exchange_rate_positive'));
    const project = this.project;
    const data = await this.api.graphql(Q.SET_EXCHANGE_RATE, { workflowId: project.id, currency, rate: String(rate) });
    if (this.project !== project) return; // another project was opened meanwhile
    this.project.exchangeRates = data.setExchangeRate;
    this.render(); // the edit itself shows at once; totals follow
    await this.refreshTotals();
  }

  async removeExchangeRate(currency) {
    const project = this.project;
    const data = await this.api.graphql(Q.REMOVE_EXCHANGE_RATE, { workflowId: project.id, currency });
    if (this.project !== project) return; // another project was opened meanwhile
    this.project.exchangeRates = data.removeExchangeRate;
    this.render(); // the edit itself shows at once; totals follow
    await this.refreshTotals();
  }

  async setGranularity(granularity) {
    const previous = this.granularity;
    this.granularity = granularity;
    try {
      if (this.project) await this.refreshTotals();
      else this.render();
    } catch (error) {
      this.granularity = previous; // e.g. a schedule too long to show by week
      this.render();
      throw error;
    }
  }

  // Estimates and the cost schedule are derived server-side; refetch them after every change.
  // While one request is in flight, every change made meanwhile shares a single follow-up
  // request, so a burst of edits costs two round trips, not one each. Only the newest
  // response for the still-open project is applied.
  refreshTotals() {
    if (!this.totalsRun) {
      this.totalsRun = this.fetchTotals().finally(() => { this.totalsRun = null; });
      return this.totalsRun;
    }
    this.totalsNext ??= this.totalsRun.catch(() => {}).then(() => { this.totalsNext = null; return this.refreshTotals(); });
    return this.totalsNext;
  }

  async fetchTotals() {
    if (!this.project) return;
    const seq = ++this.totalsSeq;
    const projectId = this.project.id;
    const withSchedule = this.tab === 'timeline';
    if (!withSchedule) this.scheduleStale = true; // from now on the open schedule may be out of date
    const data = await this.api.graphql(withSchedule ? Q.PROJECT_TOTALS_WITH_SCHEDULE : Q.PROJECT_TOTALS, { id: projectId, ...(withSchedule ? { granularity: this.granularity } : {}) });
    if (seq !== this.totalsSeq || this.project?.id !== projectId) return;
    this.project.applyTotals(data.workflow);
    if (withSchedule) this.scheduleStale = false;
    this.render();
  }

  // ---- Elements ----------------------------------------------------------------------------

  requireProject() {
    if (!this.project) throw new Error(t('message.open_project_first'));
    return this.project;
  }

  async addNode(typeKey, point) {
    const project = this.requireProject();
    const type = this.catalog.find(item => item.key === typeKey);
    if (!type) throw new Error(t('message.unknown_component', { key: typeKey }));
    const { node, totals } = await this.persistNode({ clientKey: `node-${this.randomId()}`, type, title: type.label, positionX: point.x, positionY: point.y });
    if (this.project !== project) return project;
    this.selection = { kind: 'node', id: node.id };
    const refresh = this.settleTotals(project, totals); // applied first, so one render shows both
    this.render();
    await refresh;
    return project;
  }

  // New elements send every field. Edits send only the changed fields (omitted GraphQL
  // variables leave the server's values alone) and are queued per element, so a quick
  // rename followed by a drag can never resend, and revert to, the old title.
  async persistNode(node, patch = {}) {
    const fields = node.id ? patch : { ...node, ...patch };
    const variables = { workflowId: this.project.id, nodeId: node.id ?? null, clientKey: node.clientKey, typeKey: node.type.key };
    for (const key of ['title', 'estimatedQuantityUnit', 'plannedStartOn', 'plannedEndOn', 'taskStatus', 'taskPriority', 'assigneeId', 'notes']) if (key in fields) variables[key] = fields[key] ?? null;
    for (const key of ['positionX', 'positionY', 'width', 'height', 'estimatedQuantity']) if (key in fields) variables[key] = decimal(fields[key]);
    if (!node.id) { variables.positionX ??= '0'; variables.positionY ??= '0'; }
    // Optimistic, so the canvas doesn't snap back meanwhile; undone if the server refuses it.
    const before = Object.fromEntries(Object.keys(patch).map(key => [key, node[key]]));
    if (node.id) Object.assign(node, patch);

    const project = this.project;
    const key = node.id ?? node.clientKey;
    const request = this.enqueueNodeChange(key, () => this.sendEdit(Q.UPSERT_NODE, variables));
    let data;
    try {
      data = await request;
    } catch (error) {
      if (node.id && this.isLatestNodeChange(key, request)) Object.assign(node, before);
      throw error;
    }
    const { workflow: totals, connectionTimings, ...reply } = data.upsertWorkflowNode;
    const saved = new WorkflowNode(reply);
    if (this.project === project && this.isLatestNodeChange(key, request)) {
      this.project.upsertNode(saved);
      this.project.applyConnectionTimings(connectionTimings);
    }
    return { node: saved, totals };
  }

  // An edit's reply carries the project's totals as of that save (the mutation selects
  // workflow { ... }). sendEdit counts the edits in flight so settleTotals knows whether a
  // reply can be trusted to be the newest.
  async sendEdit(query, variables) {
    this.editsInFlight = (this.editsInFlight ?? 0) + 1;
    if (this.editsInFlight > 1) this.editsOverlapped = true;
    let failed = false;
    try {
      return await this.api.graphql(query, variables);
    } catch (error) {
      failed = true;
      throw error;
    } finally {
      this.editsInFlight -= 1;
      // The last of overlapping edits failed, so no reply will settle the totals: fetch them.
      if (failed && this.editsInFlight === 0 && this.editsOverlapped) { this.editsOverlapped = false; this.refreshTotals().catch(() => {}); }
    }
  }

  // Called with an edit's reply, before rendering it. The last edit to finish applies the totals its reply
  // carried, so an edit costs one round trip. If edits overlapped, a reply may predate another
  // edit's save, so one refresh is fetched instead; the timeline also needs the cost schedule.
  settleTotals(project, totals) {
    if (this.project !== project || this.editsInFlight > 0) return undefined;
    const overlapped = this.editsOverlapped; this.editsOverlapped = false;
    if (overlapped || !totals || this.tab === 'timeline') return this.refreshTotals();
    this.totalsSeq += 1; // drops an older refresh still in flight
    this.project.applyTotals(totals);
    this.scheduleStale = true;
    return undefined; // the caller renders the edit and these totals together
  }

  // Every change to one element (fields, cost, standard rate) waits for the one before it, so
  // responses arrive in the order the changes were made and an older copy of the element can
  // never overwrite a newer one.
  enqueueNodeChange(key, send) {
    const previous = this.nodeQueues.get(key) ?? Promise.resolve();
    const request = previous.catch(() => {}).then(send);
    this.nodeQueues.set(key, request);
    request.finally(() => { if (this.nodeQueues.get(key) === request) this.nodeQueues.delete(key); }).catch(() => {});
    return request;
  }

  // Whether nothing was queued for the element after this change (its queue may already be gone).
  isLatestNodeChange(key, request) { return (this.nodeQueues.get(key) ?? request) === request; }

  async updateNode(id, patch) {
    const project = this.project;
    const node = project?.findNode(id);
    if (!node) return;
    const { totals } = await this.persistNode(node, patch);
    if (this.project !== project) return; // another project was opened meanwhile
    const refresh = this.settleTotals(project, totals); // applied first, so one render shows both
    this.render();
    await refresh;
  }

  async setCost(id, { amount, unit, currency }) {
    if (amount === '' || !(Number(amount) >= 0)) throw new Error(t('message.cost_not_negative'));
    const project = this.project;
    const request = this.enqueueNodeChange(id, () => this.sendEdit(Q.SET_CUSTOM_RATE, { workflowId: project.id, nodeId: id, amount: String(amount), unit, currency }));
    const { workflow: totals, ...fields } = (await request).setWorkflowNodeCustomRate;
    if (this.project !== project) return; // another project was opened meanwhile
    if (this.isLatestNodeChange(id, request)) this.project.upsertNode(new WorkflowNode(fields));
    const refresh = this.settleTotals(project, totals); // applied first, so one render shows both
    this.render();
    await refresh;
  }

  async refreshRate(id) {
    const project = this.project;
    const request = this.enqueueNodeChange(id, () => this.sendEdit(Q.REFRESH_STANDARD_RATE, { workflowId: project.id, nodeId: id }));
    const { workflow: totals, ...fields } = (await request).refreshStandardRate;
    const node = new WorkflowNode(fields);
    if (this.project !== project) return; // another project was opened meanwhile
    if (this.isLatestNodeChange(id, request)) this.project.upsertNode(node);
    const refresh = this.settleTotals(project, totals); // applied first, so one render shows both
    this.render();
    await refresh;
    this.ui.message(node.rate ? t('message.rate_refreshed', { version: node.rate.version }) : t('message.no_standard_rate'), 'info');
  }

  async deleteNode(id) {
    const node = this.project?.findNode(id);
    if (!node || !this.dialogs.confirm(t('confirm.delete_element', { name: node.label }))) return;
    const project = this.project;
    await this.api.graphql(Q.REMOVE_NODE, { workflowId: project.id, nodeId: id });
    if (this.project !== project) return; // another project was opened meanwhile
    this.project.removeNode(id);
    this.selection = null;
    this.render(); // the edit itself shows at once; totals follow
    await this.refreshTotals();
  }

  // ---- Materials --------------------------------------------------------------------------

  async addMaterial(nodeId, fields) {
    const node = this.project.findNode(nodeId);
    const project = this.project;
    const { workflow: totals, ...material } = (await this.sendEdit(Q.ADD_MATERIAL, { workflowId: project.id, nodeId, ...fields })).addWorkflowNodeMaterial;
    if (this.project !== project) return; // another project was opened meanwhile
    node.materials = [...node.materials, material];
    const refresh = this.settleTotals(project, totals); // applied first, so one render shows both
    this.render();
    await refresh;
  }

  async updateMaterial(nodeId, materialId, fields) {
    const node = this.project.findNode(nodeId);
    const project = this.project;
    const { workflow: totals, ...material } = (await this.sendEdit(Q.UPDATE_MATERIAL, { workflowId: project.id, materialId, ...fields })).updateWorkflowNodeMaterial;
    if (this.project !== project) return; // another project was opened meanwhile
    node.materials = node.materials.map(m => (m.id === materialId ? material : m));
    const refresh = this.settleTotals(project, totals); // applied first, so one render shows both
    this.render();
    await refresh;
  }

  async removeMaterial(nodeId, materialId) {
    const node = this.project.findNode(nodeId);
    const material = node?.materials.find(m => m.id === materialId);
    if (!material || !this.dialogs.confirm(t('confirm.remove_material', { material: material.title, element: node.label }))) return;
    const project = this.project;
    await this.api.graphql(Q.REMOVE_MATERIAL, { workflowId: project.id, materialId });
    if (this.project !== project) return; // another project was opened meanwhile
    node.materials = node.materials.filter(m => m.id !== materialId);
    this.render(); // the edit itself shows at once; totals follow
    await this.refreshTotals();
  }

  // ---- Connections ----------------------------------------------------------------------------

  async connect(fromId, toId, type = DEFAULT_CONNECTION_TYPE) {
    if (fromId === toId) return;
    if (this.project.hasConnection(fromId, toId)) throw new Error(t('message.already_connected'));
    const project = this.project;
    const { workflow: totals, ...connection } = (await this.sendEdit(Q.CREATE_CONNECTION, { workflowId: project.id, fromNodeId: fromId, toNodeId: toId, type })).createWorkflowConnection;
    if (this.project !== project) return; // another project was opened meanwhile
    this.project.upsertConnection(connection);
    this.selection = { kind: 'edge', id: connection.id };
    const refresh = this.settleTotals(project, totals);
    this.render();
    await refresh;
  }

  async updateConnection(id, { type, dependency } = {}) {
    const project = this.project;
    const { workflow: totals, ...connection } = (await this.sendEdit(Q.UPDATE_CONNECTION, { workflowId: project.id, connectionId: id, ...(type ? { type } : {}), ...(dependency ? { dependency } : {}) })).updateWorkflowConnection;
    if (this.project !== project) return; // another project was opened meanwhile
    this.project.upsertConnection(connection);
    const refresh = this.settleTotals(project, totals);
    this.render();
    await refresh;
  }

  async deleteConnection(id) {
    const project = this.project;
    await this.api.graphql(Q.REMOVE_CONNECTION, { workflowId: project.id, connectionId: id });
    if (this.project !== project) return; // another project was opened meanwhile
    this.project.removeConnection(id);
    this.selection = null;
    this.render();
  }

  deleteSelection() {
    if (!this.selection || !this.project?.canEdit) return;
    if (this.selection.kind === 'node') return this.run(() => this.deleteNode(this.selection.id));
    return this.run(() => this.deleteConnection(this.selection.id));
  }

  // ---- Import / export / admin ------------------------------------------------------------------

  // The server imports the whole file in one transaction. If anything is wrong nothing is
  // saved, and every problem is shown in a dialog so the file can be fixed and retried.
  async importJson(source) {
    let input;
    try { input = parseProjectJson(source, this.catalog); } catch (error) {
      if (error instanceof ProjectFileError) return this.ui.showErrorDialog(t('import.cannot_import'), error.message, []);
      throw error;
    }
    const intoOpenProject = Boolean(this.project);
    let data;
    try {
      data = await this.api.graphql(Q.IMPORT_WORKFLOW, { workflowId: this.project?.id ?? null, ...(intoOpenProject ? {} : { project: input.project }), nodes: input.nodes, connections: input.connections });
    } catch (error) {
      if (error instanceof GraphqlError && error.code === 'VALIDATION_FAILED') return this.ui.showErrorDialog(t('import.cancelled'), error.message, error.details);
      throw error;
    }
    await this.loadCatalog();
    await this.openProject(data.importWorkflow.id);
    const counts = { elements: input.nodes.length, connections: input.connections.length };
    this.ui.message(intoOpenProject ? t('import.done_into_project', counts) : t('import.done', counts), 'info');
  }

  // Example projects are ordinary project files, imported all-or-nothing like any other.
  async loadExample(file) {
    const response = await this.fetchExample(`/examples/${encodeURIComponent(file)}`);
    if (!response.ok) throw new Error(t('message.example_unavailable'));
    this.project = null;
    await this.importJson(await response.text());
  }

  fetchExample(url) { return globalThis.fetch(url); }

  exportJson() {
    if (!this.project) return this.ui.message(t('message.open_project_to_export'), 'error');
    this.ui.download(`${this.project.name.replace(/[^\w-]+/g, '_') || 'project'}.json`, exportProjectJson(this.project));
  }

  async publishRate({ nodeTypeKey, amount, unit, currency, effectiveAt, changeNote }) {
    const data = await this.api.graphql(Q.PUBLISH_STANDARD_RATE, { nodeTypeKey, amount, unit, currency: currency.toUpperCase(), effectiveAt, changeNote: changeNote || null });
    await this.loadCatalog();
    this.render();
    this.ui.message(t('message.rate_published', { version: data.publishStandardRate.version }), 'info');
  }

  // Switching language re-translates the page and refetches what the server localizes
  // (catalog labels, estimates, schedule conflicts).
  async changeLanguage(locale) {
    setLocale(locale);
    translatePage();
    this.ui.renderSession(this.user);
    // Catalog labels and project data come back from the server in the new language; until
    // then the page is marked busy so assistive technology (and tests) know it is settling.
    this.ui.setBusy?.(true);
    try {
      if (this.user) await this.loadCatalog();
      if (this.project) await this.openProject(this.project.id);
      else this.render();
    } finally {
      this.ui.setBusy?.(false);
    }
  }

  // ---- Tags --------------------------------------------------------------------------------------

  // Replaces an element's tags by name; names the workspace lacks become new tags there.
  async setTags(id, names) {
    const project = this.project;
    const request = this.enqueueNodeChange(id, () => this.api.graphql(Q.SET_ELEMENT_TAGS, { workflowId: project.id, nodeId: id, names }));
    const reply = (await request).setElementTags;
    if (this.project !== project) return;
    if (this.isLatestNodeChange(id, request)) this.project.upsertNode(new WorkflowNode(reply));
    const known = new Set(project.tags.map(tag => tag.id));
    project.tags = [...project.tags, ...reply.tags.filter(tag => !known.has(tag.id))].sort((a, b) => a.name.localeCompare(b.name));
    this.render();
  }

  async updateTag(tagId, fields) {
    const project = this.project;
    const tag = (await this.api.graphql(Q.UPDATE_TAG, { workflowId: project.id, tagId, ...fields })).updateTag;
    if (this.project !== project) return;
    project.applyHeader({ tags: project.tags.map(existing => (existing.id === tag.id ? tag : existing)) });
    this.render();
  }

  // ---- Teams -------------------------------------------------------------------------------------

  showTeams() { this.teams?.show(this.teamList, this.user); }

  async teamAction(query, variables) {
    await this.api.graphql(query, variables);
    await this.loadCatalog();
    this.teams?.show(this.teamList, this.user);
    this.render();
  }

  async removeMember(teamId, userId, email) {
    const leaving = userId === this.user?.id;
    if (!this.dialogs.confirm(leaving ? t('confirm.leave_team') : t('confirm.remove_member', { email }))) return;
    await this.teamAction(Q.REMOVE_TEAM_MEMBER, { teamId, userId });
    // Their own projects stay open; a team project they can no longer open closes.
    if (leaving && this.project && !this.projects.some(item => item.id === this.project.id)) {
      this.stopSync(); this.project = null; this.selection = null; this.render();
    }
  }

  // Moves the open project into a team (or back to its owner's own projects, with null).
  async moveProject(teamId) {
    const project = this.project;
    await this.api.graphql(Q.SET_WORKFLOW_TEAM, { workflowId: project.id, teamId: teamId || null });
    await this.loadCatalog();
    if (this.project === project) await this.reopenProject();
    this.ui.message(teamId ? t('message.moved_to_team', { team: this.teamList.find(team => team.id === teamId)?.name ?? '' }) : t('message.moved_to_own'), 'info');
  }

  // Reloads the open project in place, keeping the selection and the view.
  async reopenProject() {
    const { id } = this.project; const selection = this.selection;
    const withSchedule = this.tab === 'timeline';
    const data = await this.api.graphql(withSchedule ? Q.PROJECT : Q.PROJECT_WITHOUT_SCHEDULE, { id, ...(withSchedule ? { granularity: this.granularity } : {}) });
    if (this.project?.id !== id) return;
    this.project = new Workflow(data.workflow);
    this.scheduleStale = !withSchedule;
    const stillThere = selection && (selection.kind === 'node' ? this.project.findNode(selection.id) : this.project.findConnection(selection.id));
    this.selection = stillThere ? selection : null;
    this.render();
  }

  // ---- Team editing: picking up teammates' changes ---------------------------------------------

  startSync() {
    this.stopSync();
    if (!this.syncEveryMs) return;
    this.syncTimer = this.timers.setInterval(() => { if (this.isVisible()) this.run(() => this.syncNow()); }, this.syncEveryMs);
  }

  stopSync() { if (this.syncTimer) this.timers.clearInterval(this.syncTimer); this.syncTimer = null; }

  // Asks what changed since the last revision seen, and applies teammates' changes. One check
  // at a time; while one of this person's own edits is saving, its element is left alone.
  async syncNow() {
    const project = this.project;
    if (!project || this.syncing) return;
    this.syncing = true;
    try {
      const changes = (await this.api.graphql(Q.PROJECT_CHANGES, { id: project.id, revision: project.revision ?? 0 })).workflow.changesSince;
      if (this.project !== project || changes.revision === project.revision) return;
      if (changes.reload) {
        await this.reopenProject();
        return this.reportChanges(changes.activities);
      }
      const others = project.applyChanges(changes, { me: this.user?.id, busy: id => this.nodeQueues.has(id) });
      if (changes.projectChanged && others.some(activity => ['project', 'exchange_rate', 'team'].includes(activity.subjectType))) {
        const header = (await this.api.graphql(Q.PROJECT_HEADER, { id: project.id })).workflow;
        if (this.project !== project) return;
        project.applyHeader(header);
      }
      if (this.selection && !(this.selection.kind === 'node' ? project.findNode(this.selection.id) : project.findConnection(this.selection.id))) this.selection = null;
      if (others.length) {
        this.render();
        this.reportChanges(others);
        await this.refreshTotals();
      } else this.render();
    } finally {
      this.syncing = false;
    }
  }

  reportChanges(activities) {
    const others = activities.filter(activity => activity.actor?.id !== this.user?.id);
    if (!others.length) return;
    const who = [...new Set(others.map(activity => activity.actor?.email ?? t('activity.someone')))].join(', ');
    this.ui.message(tn('message.teammate_changes', others.length, { who }), 'info');
  }

  // ---- The task list across projects ---------------------------------------------------------

  async loadTasks(filters = this.taskFilters, { more = false } = {}) {
    this.taskFilters = filters;
    const offset = more ? (this.taskPage?.tasks.length ?? 0) : 0;
    const variables = {
      search: filters.search || null, statuses: filters.statuses.length ? filters.statuses : null, tagNames: filters.tagNames.length ? filters.tagNames : null,
      assignedToMe: filters.assignedToMe, workflowId: filters.thisProject && this.project ? this.project.id : null, limit: 50, offset
    };
    const page = (await this.api.graphql(Q.TASKS, variables)).tasks;
    this.taskPage = more ? { totalCount: page.totalCount, tasks: [...this.taskPage.tasks, ...page.tasks] } : page;
    this.render();
  }

  // Opens a task's project (if it is not open) and selects the task on the graph.
  async openTask(task) {
    if (this.project?.id !== task.workflow.id) await this.openProject(task.workflow.id);
    this.setTab('graph');
    this.select({ kind: 'node', id: task.id });
  }

  // ---- Rendering ----------------------------------------------------------------------------------

  // Selecting changes nothing but the highlight and the properties panel, so only those
  // update: rebuilding the whole canvas made a click cost O(elements + connections).
  select(selection) {
    this.selection = selection;
    this.canvas.showSelection(selection);
    this.properties.render({ project: this.project, selection: this.selection, catalog: this.catalog, teams: this.teamList });
  }

  setTab(tab) {
    this.tab = tab;
    this.render();
    if (tab === 'timeline' && this.project && this.scheduleStale) this.run(() => this.refreshTotals());
    if (tab === 'tasks' && this.user && !this.taskPage) this.run(() => this.loadTasks());
  }

  render({ force = false } = {}) {
    const signedIn = Boolean(this.user);
    this.ui.renderLanguage?.();
    this.ui.renderProjects(this.projects, this.project?.id ?? null, { signedIn, isAdmin: this.user?.role === 'admin', catalog: this.catalog });
    this.ui.renderTabs(this.tab, this.project);
    const canEdit = Boolean(this.project?.canEdit);
    this.palette.render(this.catalog, { enabled: canEdit });
    this.canvas.setReadOnly(Boolean(this.project) && !canEdit);
    this.canvas.render(this.project, this.selection, { emptyMessage: signedIn ? t('canvas.empty_signed_in') : t('canvas.empty_signed_out') });
    this.properties.render({ project: this.project, selection: this.selection, catalog: this.catalog, teams: this.teamList }, { force });
    if (this.tab === 'timeline') this.timeline.render(this.project, { granularity: this.granularity });
    if (this.tab === 'tasks') this.tasks?.render({ page: this.taskPage, filters: this.taskFilters, project: this.project, signedIn });
    this.ui.renderSummary(this.project);
  }
}

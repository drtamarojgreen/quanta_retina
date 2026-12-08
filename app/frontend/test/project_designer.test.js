import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ProjectDesigner } from '../src/controllers/editor_controller.js';
import { GraphqlError } from '../src/models/api_client.js';

const HUMAN = { key: 'researcher', label: 'Researcher', resourceKind: 'HUMAN', paletteGroup: 'Human resources', isQuanta: false, allowsCustomRate: true, defaultRateUnit: 'PER_HOUR' };
const QUANTA = { key: 'quanta_porto', label: 'Quanta Porto', resourceKind: 'AGENTIC', paletteGroup: 'Quanta', isQuanta: true, allowsCustomRate: false };
const TOTALS = { lockVersion: 0, estimate: { pricedNodeCount: 0, unpricedNodeCount: 0, totals: [] }, resourceUsageTotals: [], costSchedule: { periods: [] } };
const nodeFrom = v => ({ id: v.nodeId ?? `id-${v.clientKey}`, clientKey: v.clientKey, title: v.title, positionX: v.positionX, positionY: v.positionY,
  plannedStartOn: v.plannedStartOn, plannedEndOn: v.plannedEndOn, estimatedQuantity: v.estimatedQuantity, estimatedQuantityUnit: v.estimatedQuantityUnit,
  type: [HUMAN, QUANTA].find(t => t.key === v.typeKey), rate: null, estimate: { status: 'MISSING_RATE' } });

function setup({ session = { email: 'a@example.test', role: 'member' }, project = null, overrides = {}, confirm = true } = {}) {
  const calls = [];
  const store = new Map((project?.nodes ?? []).map(node => [node.id, { ...node }]));
  const op = query => query.match(/\{\s*(\w+)/)[1];
  const responders = {
    nodeTypes: () => ({ nodeTypes: [HUMAN, QUANTA], workflows: [{ id: 'p1', name: 'Plan' }] }),
    workflow: (v, q) => (q.includes('nodes {') ? { workflow: { id: v.id, name: 'Plan', currency: 'USD', ...TOTALS, nodes: project?.nodes ?? [], connections: project?.connections ?? [] } } : { workflow: TOTALS }),
    saveWorkflow: v => ({ saveWorkflow: { id: v.id ?? 'p-new', name: v.name, lockVersion: (v.lockVersion ?? -1) + 1 } }),
    // Like the server: omitted fields keep their stored values.
    upsertWorkflowNode: v => {
      const id = v.nodeId ?? `id-${v.clientKey}`;
      const merged = { ...store.get(id), ...Object.fromEntries(Object.entries(nodeFrom(v)).filter(([key]) => key in v || ['id', 'type', 'rate', 'estimate'].includes(key))) };
      store.set(id, merged);
      return { upsertWorkflowNode: merged };
    },
    createWorkflowConnection: v => ({ createWorkflowConnection: { id: `c-${v.fromNodeId}-${v.toNodeId}`, fromNodeId: v.fromNodeId, toNodeId: v.toNodeId, type: v.type } }),
    removeWorkflowNode: () => ({ removeWorkflowNode: true }),
    setWorkflowNodeCustomRate: v => ({ setWorkflowNodeCustomRate: { ...nodeFrom({ clientKey: v.nodeId.replace(/^id-/, ''), typeKey: 'researcher' }), id: v.nodeId, rate: { amount: v.amount, unit: v.unit, currency: v.currency, source: 'custom' } } }),
    ...overrides
  };
  const api = {
    currentSession: async () => session, logout: async () => {}, login: async () => session, signup: async () => session,
    graphql: async (query, variables) => {
      const name = query.trim().startsWith('mutation') ? query.match(/\)\s*\{\s*(\w+)/)[1] : op(query.replace(/^query[^{]*/, ''));
      calls.push({ name, variables });
      const responder = responders[name];
      if (!responder) throw new Error(`unexpected ${name}`);
      return responder(variables, query);
    }
  };
  const record = [];
  const fake = name => new Proxy({}, { get: (_, prop) => (prop === 'bind' ? h => { fakes[name].handlers = h; } : prop === 'nextSpawnPoint' ? () => ({ x: 20, y: 40 }) : (...args) => record.push([name, prop, ...args])) });
  const fakes = {};
  for (const name of ['ui', 'palette', 'canvas', 'properties', 'timeline', 'tasks', 'teams']) fakes[name] = { handlers: null };
  const views = Object.fromEntries(Object.keys(fakes).map(name => [name, fake(name)]));
  const designer = new ProjectDesigner({ api, ...views, dialogs: { confirm: () => confirm }, randomId: () => 'r1', syncEveryMs: 0 });
  const of = (view, method) => record.filter(([v, m]) => v === view && m === method).map(r => r.slice(2));
  return { designer, calls, of, handlers: name => fakes[name].handlers };
}

test('a reloaded page with a session goes straight to the catalog; without one it shows sign-in', async () => {
  const signedIn = setup();
  await signedIn.designer.start();
  assert.equal(signedIn.designer.catalog.length, 2);
  assert.deepEqual(signedIn.of('ui', 'renderSession').at(-1), [{ email: 'a@example.test', role: 'member' }]);

  const anonymous = setup({ session: null });
  await anonymous.designer.start();
  assert.deepEqual(anonymous.of('ui', 'renderSession'), [[null]]);
  assert.equal(anonymous.calls.length, 0);
});

test('adding a component persists it, selects it, and refreshes the derived totals', async () => {
  const { designer, calls, handlers } = setup();
  await designer.start();
  await designer.openProject('p1');
  await handlers('palette').onAdd('researcher');
  const upsert = calls.find(c => c.name === 'upsertWorkflowNode');
  assert.deepEqual(upsert.variables, { workflowId: 'p1', nodeId: null, clientKey: 'node-r1', typeKey: 'researcher', title: 'Researcher', positionX: '20', positionY: '40' });
  assert.deepEqual(designer.selection, { kind: 'node', id: 'id-node-r1' });
  assert.equal(calls.at(-1).name, 'workflow', 'totals refetched after the change');
});

test('editing an element sends only the changed fields, and nulls clear them', async () => {
  const project = { nodes: [{ id: 'n1', clientKey: 'k1', type: HUMAN, title: 'Lead', positionX: '0', positionY: '0', plannedStartOn: '2027-01-01', plannedEndOn: '2027-01-02', estimatedQuantity: '3600', estimatedQuantityUnit: 'seconds' }] };
  const { designer, calls, handlers } = setup({ project });
  await designer.start(); await designer.openProject('p1');
  await handlers('properties').onUpdateNode('n1', { plannedStartOn: null, plannedEndOn: null });
  const upsert = calls.find(c => c.name === 'upsertWorkflowNode').variables;
  assert.deepEqual(upsert, { workflowId: 'p1', nodeId: 'n1', clientKey: 'k1', typeKey: 'researcher', plannedStartOn: null, plannedEndOn: null });
  assert.equal(designer.project.findNode('n1').title, 'Lead');
});

test('a rename followed quickly by a move are sent in order and never revert each other', async () => {
  const project = { nodes: [{ id: 'n1', clientKey: 'k1', type: HUMAN, title: 'Old', positionX: '0', positionY: '0' }] };
  const server = { title: 'Old', positionX: '0', positionY: '0' };
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const order = [];
  const { designer, handlers } = setup({ project, overrides: { upsertWorkflowNode: async v => {
    order.push(Object.keys(v).filter(k => ['title', 'positionX'].includes(k)).join(','));
    if (v.title) await gate; // the rename is slow to arrive
    for (const key of ['title', 'positionX', 'positionY']) if (key in v) server[key] = v[key];
    return { upsertWorkflowNode: { ...nodeFrom({ ...v, ...server }), id: 'n1' } };
  } } });
  await designer.start(); await designer.openProject('p1');
  const rename = handlers('properties').onUpdateNode('n1', { title: 'New' });
  const move = handlers('canvas').onMoveNode('n1', 200, 40);
  release(); await rename; await move;
  assert.deepEqual(order, ['title', 'positionX']);
  assert.deepEqual(server, { title: 'New', positionX: '200', positionY: '40' });
  assert.equal(designer.project.findNode('n1').title, 'New');
});

test('derived totals never change lockVersion, and edits made during a refresh share one follow-up request', async () => {
  let resolveSlow; let calls = 0;
  const { designer } = setup({ overrides: { workflow: (v, q) => {
    if (q.includes('nodes {')) return { workflow: { id: v.id, name: 'Plan', currency: 'USD', ...TOTALS, lockVersion: 3, nodes: [], connections: [] } };
    calls += 1;
    if (calls === 1) return new Promise(resolve => { resolveSlow = () => resolve({ workflow: { ...TOTALS, estimate: { ...TOTALS.estimate, pricedNodeCount: 99 } } }); });
    return { workflow: { ...TOTALS, lockVersion: 42, estimate: { ...TOTALS.estimate, pricedNodeCount: 1 } } };
  } } });
  await designer.start(); await designer.openProject('p1');
  const first = designer.refreshTotals();
  const second = designer.refreshTotals(); const third = designer.refreshTotals();
  assert.equal(second, third, 'changes made while a refresh is in flight wait for the same follow-up');
  resolveSlow(); await Promise.all([first, second, third]);
  assert.equal(calls, 2, 'three refreshes, two requests');
  assert.equal(designer.project.estimate.pricedNodeCount, 1, 'the follow-up, made after the edits, wins');
  assert.equal(designer.project.lockVersion, 3);
});

test('a refresh for a project that was closed meanwhile is dropped', async () => {
  let resolveSlow;
  const { designer } = setup({ overrides: { workflow: (v, q) => {
    if (q.includes('nodes {')) return { workflow: { id: v.id, name: `Plan ${v.id}`, currency: 'USD', ...TOTALS, nodes: [], connections: [] } };
    return new Promise(resolve => { resolveSlow = () => resolve({ workflow: { ...TOTALS, estimate: { ...TOTALS.estimate, pricedNodeCount: 99 } } }); });
  } } });
  await designer.start(); await designer.openProject('p1');
  const refresh = designer.refreshTotals();
  await designer.openProject('p2');
  resolveSlow(); await refresh;
  assert.equal(designer.project.name, 'Plan p2');
  assert.equal(designer.project.estimate.pricedNodeCount, 0);
});

test('the cost schedule is fetched only while the timeline is showing', async () => {
  const { designer, calls } = setup();
  await designer.start(); await designer.openProject('p1');
  await designer.refreshTotals();
  assert.deepEqual(calls.filter(c => c.name === 'workflow').map(c => 'granularity' in c.variables), [false, false]);
  assert.equal(designer.scheduleStale, true);
  designer.setTab('timeline');
  await designer.totalsRun;
  assert.deepEqual(calls.filter(c => c.name === 'workflow').map(c => c.variables.granularity ?? null), [null, null, 'MONTH']);
  assert.equal(designer.scheduleStale, false);
});

test('exchange rates are saved, validated locally, and refresh the converted totals', async () => {
  const { designer, calls, of } = setup({ overrides: {
    setExchangeRate: v => ({ setExchangeRate: [{ currency: v.currency, rate: v.rate }] }),
    removeExchangeRate: () => ({ removeExchangeRate: [] })
  } });
  await designer.start(); await designer.openProject('p1');
  await designer.setExchangeRate('EUR', '1.08');
  assert.deepEqual(designer.project.exchangeRates, [{ currency: 'EUR', rate: '1.08' }]);
  await designer.run(() => designer.setExchangeRate('JPY', '0'));
  assert.deepEqual(of('ui', 'message').at(-1), ['An exchange rate must be greater than zero.', 'error']);
  await designer.run(() => designer.saveProject({ name: 'Plan', currency: 'EUROS' }));
  assert.deepEqual(of('ui', 'message').at(-1), ['“EUROS” is not an ISO 4217 currency code.', 'error']);
  await designer.removeExchangeRate('EUR');
  assert.deepEqual(designer.project.exchangeRates, []);
  assert.deepEqual(calls.filter(c => /ExchangeRate|saveWorkflow/.test(c.name)).map(c => c.name), ['setExchangeRate', 'removeExchangeRate']);
});

test('connecting refuses duplicates locally and selects the new connection', async () => {
  const project = { nodes: [{ id: 'a', clientKey: 'a', type: HUMAN }, { id: 'b', clientKey: 'b', type: QUANTA }], connections: [] };
  const { designer, calls, handlers, of } = setup({ project });
  await designer.start(); await designer.openProject('p1');
  await handlers('canvas').onConnect('a', 'b');
  assert.deepEqual(designer.selection, { kind: 'edge', id: 'c-a-b' });
  await handlers('canvas').onConnect('a', 'b');
  assert.equal(calls.filter(c => c.name === 'createWorkflowConnection').length, 1);
  assert.deepEqual(of('ui', 'message').at(-1), ['These elements are already connected.', 'error']);
});

test('deleting an element asks first and drops its connections', async () => {
  const project = { nodes: [{ id: 'a', clientKey: 'a', type: HUMAN }, { id: 'b', clientKey: 'b', type: QUANTA }], connections: [{ id: 'c', fromNodeId: 'a', toNodeId: 'b', type: 'data_flow' }] };
  const declined = setup({ project, confirm: false });
  await declined.designer.start(); await declined.designer.openProject('p1');
  await declined.handlers('properties').onDeleteNode('a');
  assert.equal(declined.calls.some(c => c.name === 'removeWorkflowNode'), false);

  const accepted = setup({ project });
  await accepted.designer.start(); await accepted.designer.openProject('p1');
  await accepted.handlers('properties').onDeleteNode('a');
  assert.deepEqual(accepted.designer.project.connections, []);
  assert.deepEqual(accepted.designer.project.nodes.map(n => n.id), ['b']);
});

test('an expired session returns to sign-in; a stale project is reloaded with an explanation', async () => {
  const expired = setup({ overrides: { saveWorkflow: () => { throw new GraphqlError([{ message: 'Sign in required', extensions: { code: 'UNAUTHENTICATED' } }]); } } });
  await expired.designer.start(); await expired.designer.openProject('p1');
  await expired.handlers('properties').onSaveProject({ name: 'x' });
  assert.equal(expired.designer.user, null);
  assert.deepEqual(expired.of('ui', 'renderSession').at(-1), [null]);

  const stale = setup({ overrides: { saveWorkflow: () => { throw new GraphqlError([{ message: 'changed', extensions: { code: 'STALE_VERSION' } }]); } } });
  await stale.designer.start(); await stale.designer.openProject('p1');
  const loads = stale.calls.filter(c => c.name === 'workflow').length;
  await stale.handlers('properties').onSaveProject({ name: 'x' });
  assert.equal(stale.calls.filter(c => c.name === 'workflow').length, loads + 1);
  assert.match(stale.of('ui', 'message').at(-1)[0], /changed elsewhere/);
});

test('importing with no project open sends the whole file in one atomic request and opens the result', async () => {
  const { designer, calls, handlers, of } = setup({ overrides: { importWorkflow: v => ({ importWorkflow: { id: 'p-imported', name: v.project.name, nodes: [], connections: [] } }) } });
  await designer.start();
  const file = JSON.stringify({ project: { name: 'From file', plannedStartOn: '2027-01-01' },
    nodes: [{ id: 'x', type: 'researcher', left: '0px', top: '0px' }, { id: 'y', type: 'quanta_porto', left: '200px', top: '0px' }],
    connections: [{ from: 'x', to: 'y', type: 'orange_flow', dependency: 'FINISH_TO_START' }] });
  await handlers('ui').onImport(file);
  const imports = calls.filter(c => c.name === 'importWorkflow');
  assert.equal(imports.length, 1);
  assert.deepEqual(imports[0].variables.project, { name: 'From file', plannedStartOn: '2027-01-01' });
  assert.equal(imports[0].variables.workflowId, null);
  assert.equal(calls.some(c => ['upsertWorkflowNode', 'createWorkflowConnection', 'saveWorkflow'].includes(c.name)), false, 'no piecemeal writes');
  assert.equal(designer.project.id, 'p-imported');
  assert.match(of('ui', 'message').at(-1)[0], /Imported 2 element\(s\) and 1 connection\(s\)/);
});

test('a rejected import shows every problem in a dialog and leaves the open project as it was', async () => {
  const project = { nodes: [{ id: 'keep', clientKey: 'keep', type: HUMAN }], connections: [] };
  const details = ['Element 2 (ghost): unknown component type “time_machine”', 'Connection 1 (a → nobody): no element with id “nobody”'];
  const { designer, calls, handlers, of } = setup({ project, overrides: { importWorkflow: () => {
    throw new GraphqlError([{ message: 'The import was cancelled and nothing was saved. Fix these problems and try again.', extensions: { code: 'VALIDATION_FAILED', details } }]);
  } } });
  await designer.start(); await designer.openProject('p1');
  await handlers('ui').onImport(JSON.stringify({ nodes: [{ id: 'a', type: 'researcher' }, { id: 'ghost', type: 'time_machine' }], connections: [] }));
  assert.equal(calls.find(c => c.name === 'importWorkflow').variables.workflowId, 'p1');
  assert.deepEqual(of('ui', 'showErrorDialog'), [['Import cancelled', 'The import was cancelled and nothing was saved. Fix these problems and try again.', details]]);
  assert.deepEqual(designer.project.nodes.map(n => n.id), ['keep']);
  assert.deepEqual(of('ui', 'message'), []);
});

test('a file that is not JSON opens the dialog without contacting the server', async () => {
  const { designer, calls, handlers, of } = setup();
  await designer.start();
  const before = calls.length;
  await handlers('ui').onImport('not json');
  assert.equal(calls.length, before);
  assert.equal(of('ui', 'showErrorDialog')[0][0], 'This file cannot be imported');
});

test('a connection timing change is sent on its own, leaving its type alone', async () => {
  const project = { nodes: [{ id: 'a', clientKey: 'a', type: HUMAN }, { id: 'b', clientKey: 'b', type: QUANTA }], connections: [{ id: 'c', fromNodeId: 'a', toNodeId: 'b', type: 'data_flow', dependency: 'CONCURRENT' }] };
  const { designer, calls, handlers } = setup({ project, overrides: { updateWorkflowConnection: v => ({ updateWorkflowConnection: { id: v.connectionId, fromNodeId: 'a', toNodeId: 'b', type: 'data_flow', dependency: v.dependency, scheduleConflict: 'b starts too early' } }) } });
  await designer.start(); await designer.openProject('p1');
  await handlers('properties').onUpdateConnection('c', { dependency: 'FINISH_TO_START' });
  assert.deepEqual(calls.find(c => c.name === 'updateWorkflowConnection').variables, { workflowId: 'p1', connectionId: 'c', dependency: 'FINISH_TO_START' });
  assert.equal(designer.project.findConnection('c').scheduleConflict, 'b starts too early');
});

test('a refused connection change re-renders, so the panel shows what the server holds', async () => {
  const project = { nodes: [{ id: 'a', clientKey: 'a', type: HUMAN }, { id: 'b', clientKey: 'b', type: QUANTA }], connections: [{ id: 'c', fromNodeId: 'a', toNodeId: 'b', type: 'data_flow', dependency: 'CONCURRENT' }] };
  const { designer, handlers, of } = setup({ project, overrides: { updateWorkflowConnection: () => {
    throw new GraphqlError([{ message: 'Dependency would create a circular finish-before chain', extensions: { code: 'VALIDATION_FAILED' } }]);
  } } });
  await designer.start(); await designer.openProject('p1');
  const renders = of('properties', 'render').length;
  await handlers('properties').onUpdateConnection('c', { dependency: 'FINISH_TO_START' });
  assert.ok(of('properties', 'render').length > renders, 're-rendered after the error');
  assert.equal(of('properties', 'render').at(-1)[0].project.findConnection('c').dependency, 'CONCURRENT');
  assert.match(of('ui', 'message').at(-1)[0], /circular/);
});

test('an example project is fetched and imported as a new project', async () => {
  const { designer, calls, handlers } = setup({ project: { nodes: [], connections: [] }, overrides: { importWorkflow: v => ({ importWorkflow: { id: 'p-example', name: v.project.name, nodes: [], connections: [] } }) } });
  await designer.start(); await designer.openProject('p1');
  designer.fetchExample = async url => ({ ok: url === '/examples/smart-intersection.json', text: async () => JSON.stringify({ project: { name: 'Smart intersection' }, nodes: [{ id: 'a', type: 'researcher' }], connections: [] }) });
  await handlers('ui').onLoadExample('smart-intersection.json');
  const imported = calls.find(c => c.name === 'importWorkflow').variables;
  assert.equal(imported.workflowId, null, 'examples become new projects, never merge into the open one');
  assert.equal(imported.project.name, 'Smart intersection');
  assert.equal(designer.project.id, 'p-example');
});

test('a cost set while a date change is still saving is never overwritten by the older reply', async () => {
  const project = { nodes: [{ id: 'a', clientKey: 'a', type: HUMAN, positionX: '0', positionY: '0' }], connections: [] };
  let releaseDate;
  const { designer, calls } = setup({ project, overrides: {
    upsertWorkflowNode: v => new Promise(resolve => { releaseDate = () => resolve({ upsertWorkflowNode: { id: 'a', clientKey: 'a', type: HUMAN, plannedEndOn: v.plannedEndOn, rate: null, estimate: { status: 'MISSING_RATE' } } }); }),
    setWorkflowNodeCustomRate: v => ({ setWorkflowNodeCustomRate: { id: 'a', clientKey: 'a', type: HUMAN, plannedEndOn: '2027-01-15', rate: { amount: v.amount, unit: v.unit, currency: v.currency, source: 'custom' }, estimate: { status: 'PRICED', cost: '4500', currency: 'USD' } } })
  } });
  await designer.start(); await designer.openProject('p1');
  const dates = designer.updateNode('a', { plannedEndOn: '2027-01-15' });
  const cost = designer.setCost('a', { amount: '4500', unit: 'PER_PROJECT', currency: 'USD' });
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.deepEqual(calls.filter(c => /Node|Rate/.test(c.name)).map(c => c.name), ['upsertWorkflowNode'], 'the cost waits for the date change');
  releaseDate(); await Promise.all([dates, cost]);
  assert.equal(designer.project.findNode('a').rate.amount, '4500');
  assert.equal(designer.project.findNode('a').estimate.status, 'PRICED');
});

test('an edit the server refuses is undone in the model, so the page shows what the server holds', async () => {
  const project = { nodes: [{ id: 'a', clientKey: 'a', type: HUMAN, positionX: '0', positionY: '0', plannedStartOn: '2027-01-04', plannedEndOn: '2027-01-15' }], connections: [] };
  const { designer, of } = setup({ project, overrides: {
    upsertWorkflowNode: () => { throw new GraphqlError([{ message: 'Planned end must be between 2000 and 2099', extensions: { code: 'VALIDATION_FAILED' } }]); }
  } });
  await designer.start(); await designer.openProject('p1');
  await designer.run(() => designer.updateNode('a', { plannedEndOn: '2206-01-01' }));
  assert.equal(designer.project.findNode('a').plannedEndOn, '2027-01-15');
  assert.deepEqual(of('ui', 'message').at(-1), ['Planned end must be between 2000 and 2099', 'error']);
});

test('a reply that arrives after another project was opened is not written into it', async () => {
  let release;
  const { designer } = setup({ project: { nodes: [{ id: 'a', clientKey: 'a', type: HUMAN }, { id: 'b', clientKey: 'b', type: HUMAN }], connections: [] }, overrides: {
    workflow: (v, q) => (q.includes('nodes {') ? { workflow: { id: v.id, name: `Plan ${v.id}`, currency: 'USD', ...TOTALS, nodes: v.id === 'p1' ? [{ id: 'a', clientKey: 'a', type: HUMAN }, { id: 'b', clientKey: 'b', type: HUMAN }] : [], connections: [] } } : { workflow: TOTALS }),
    createWorkflowConnection: v => new Promise(resolve => { release = () => resolve({ createWorkflowConnection: { id: 'c1', fromNodeId: v.fromNodeId, toNodeId: v.toNodeId, type: v.type } }); }),
    setExchangeRate: () => ({ setExchangeRate: [{ currency: 'EUR', rate: '1.1' }] })
  } });
  await designer.start(); await designer.openProject('p1');
  const connecting = designer.connect('a', 'b');
  await designer.openProject('p2');
  release(); await connecting;
  assert.deepEqual([designer.project.name, designer.project.connections, designer.selection], ['Plan p2', [], null]);
});

test('switching to the timeline while a refresh without the schedule is in flight still fetches the schedule', async () => {
  let release; let calls = 0;
  const { designer } = setup({ overrides: { workflow: (v, q) => {
    if (q.includes('nodes {')) return { workflow: { id: v.id, name: 'Plan', currency: 'USD', ...TOTALS, nodes: [], connections: [] } };
    calls += 1;
    if (!q.includes('costSchedule')) return new Promise(resolve => { release = () => resolve({ workflow: TOTALS }); });
    return { workflow: { ...TOTALS, costSchedule: { periods: [{ startsOn: '2027-01-01' }] } } };
  } } });
  designer.tab = 'timeline';
  await designer.start(); await designer.openProject('p1');
  assert.equal(designer.scheduleStale, false);
  designer.setTab('graph');
  const refresh = designer.refreshTotals(); // e.g. after an edit on the graph
  designer.setTab('timeline');
  release(); await refresh; await designer.totalsNext; await designer.totalsRun;
  assert.equal(calls, 2, 'a follow-up with the schedule was made');
  assert.equal(designer.scheduleStale, false);
  assert.deepEqual(designer.project.costSchedule.periods, [{ startsOn: '2027-01-01' }]);
});

// Replies that carry the project's totals, as the real mutations do (workflow { ... }).
const withTotals = (node, priced) => ({ ...node, workflow: { ...TOTALS, scheduleConflicts: [], estimate: { ...TOTALS.estimate, pricedNodeCount: priced } } });

test('an edit whose reply carries the totals costs one round trip', async () => {
  const project = { nodes: [{ id: 'a', clientKey: 'a', type: HUMAN, positionX: '0', positionY: '0' }], connections: [] };
  const { designer, calls } = setup({ project, overrides: {
    upsertWorkflowNode: v => ({ upsertWorkflowNode: withTotals({ id: 'a', clientKey: 'a', type: HUMAN, title: v.title, rate: null, estimate: { status: 'MISSING_RATE' } }, 7) })
  } });
  await designer.start(); await designer.openProject('p1');
  const before = calls.length;
  await designer.updateNode('a', { title: 'Renamed' });
  assert.deepEqual(calls.slice(before).map(c => c.name), ['upsertWorkflowNode'], 'no separate totals request');
  assert.equal(designer.project.estimate.pricedNodeCount, 7);
  assert.equal(designer.project.findNode('a').title, 'Renamed');
  assert.equal('workflow' in designer.project.findNode('a'), false, 'the totals are not kept on the element');
  assert.equal(designer.scheduleStale, true);
});

test('overlapping edits fetch the totals once, after the last one, instead of trusting an older reply', async () => {
  const project = { nodes: [{ id: 'a', clientKey: 'a', type: HUMAN }, { id: 'b', clientKey: 'b', type: HUMAN }], connections: [] };
  const releases = [];
  const { designer, calls } = setup({ project, overrides: {
    upsertWorkflowNode: v => new Promise(resolve => releases.push(() => resolve({ upsertWorkflowNode: withTotals({ id: v.nodeId, clientKey: v.clientKey, type: HUMAN, title: v.title, rate: null, estimate: { status: 'MISSING_RATE' } }, 99) }))),
    workflow: (v, q) => (q.includes('nodes {') ? { workflow: { id: v.id, name: 'Plan', currency: 'USD', ...TOTALS, nodes: project.nodes, connections: [] } } : { workflow: { ...TOTALS, scheduleConflicts: [], estimate: { ...TOTALS.estimate, pricedNodeCount: 2 } } })
  } });
  await designer.start(); await designer.openProject('p1');
  const before = calls.length;
  const first = designer.updateNode('a', { title: 'A' }); const second = designer.updateNode('b', { title: 'B' });
  await new Promise(resolve => setTimeout(resolve, 0));
  releases[1](); await second; // the later edit finishes first...
  releases[0](); await first;  // ...and the earlier one last
  await designer.totalsRun;
  assert.deepEqual(calls.slice(before).map(c => c.name), ['upsertWorkflowNode', 'upsertWorkflowNode', 'workflow'], 'one refresh for the burst');
  assert.equal(designer.project.estimate.pricedNodeCount, 2, 'the refreshed totals, not a reply that may predate the other save');
});

test('with the timeline showing, an edit refreshes the totals with the schedule', async () => {
  const project = { nodes: [{ id: 'a', clientKey: 'a', type: HUMAN }], connections: [] };
  const { designer, calls } = setup({ project, overrides: {
    upsertWorkflowNode: v => ({ upsertWorkflowNode: withTotals({ id: 'a', clientKey: 'a', type: HUMAN, title: v.title, rate: null, estimate: { status: 'MISSING_RATE' } }, 1) })
  } });
  designer.tab = 'timeline';
  await designer.start(); await designer.openProject('p1');
  await designer.updateNode('a', { title: 'Renamed' });
  assert.equal(calls.at(-1).name, 'workflow');
  assert.equal(calls.at(-1).variables.granularity, 'MONTH');
});

test('when the last of overlapping edits fails, the totals are still refreshed', async () => {
  const project = { nodes: [{ id: 'a', clientKey: 'a', type: HUMAN }, { id: 'b', clientKey: 'b', type: HUMAN }], connections: [] };
  const releases = [];
  const { designer, calls } = setup({ project, overrides: {
    upsertWorkflowNode: v => new Promise((resolve, reject) => releases.push(v.nodeId === 'b'
      ? () => reject(new GraphqlError([{ message: 'refused', extensions: { code: 'VALIDATION_FAILED' } }]))
      : () => resolve({ upsertWorkflowNode: withTotals({ id: 'a', clientKey: 'a', type: HUMAN, title: v.title, rate: null, estimate: { status: 'MISSING_RATE' } }, 5) })))
  } });
  await designer.start(); await designer.openProject('p1');
  const before = calls.length;
  const first = designer.run(() => designer.updateNode('a', { title: 'A' })); const second = designer.run(() => designer.updateNode('b', { title: 'B' }));
  await new Promise(resolve => setTimeout(resolve, 0));
  releases[0](); await first;
  releases[1](); await second;
  await designer.totalsRun;
  assert.deepEqual(calls.slice(before).map(c => c.name), ['upsertWorkflowNode', 'upsertWorkflowNode', 'workflow']);
});

test('sync applies a teammate\'s change, tells the person who made it, and refreshes the totals', async () => {
  const project = { nodes: [{ id: 'a', clientKey: 'a', type: HUMAN, title: 'Intake' }], connections: [] };
  const intervals = [];
  const { designer, calls, of } = setup({ project, overrides: {
    workflow: (v, q) => {
      if (q.includes('changesSince')) return { workflow: { changesSince: { revision: 5, reload: false, projectChanged: false, removedNodeIds: [], removedConnectionIds: [], connections: [],
        activities: [{ id: 'x', revision: 5, action: 'updated', subjectType: 'element', subjectId: 'a', subjectLabel: 'Intake', actor: { id: 'ben', email: 'ben@example.test' }, createdAt: '2027-01-01T00:00:00Z' }],
        nodes: [{ id: 'a', clientKey: 'a', type: HUMAN, title: 'Intake (Ben)', taskStatus: 'DONE' }] } } };
      if (q.includes('nodes {')) return { workflow: { id: v.id, name: 'Plan', currency: 'USD', revision: 4, ...TOTALS, nodes: project.nodes, connections: [] } };
      return { workflow: TOTALS };
    }
  } });
  designer.syncEveryMs = 4000;
  designer.timers = { setInterval: (fn, ms) => { intervals.push([fn, ms]); return intervals.length; }, clearInterval: () => {} };
  await designer.start(); await designer.openProject('p1');
  assert.equal(intervals.at(-1)[1], 4000, 'checks every few seconds while a project is open');
  await designer.syncNow();
  assert.equal(designer.project.findNode('a').title, 'Intake (Ben)');
  assert.equal(designer.project.findNode('a').taskStatus, 'DONE');
  assert.equal(designer.project.revision, 5);
  assert.deepEqual(of('ui', 'message').at(-1), ['ben@example.test made 1 change.', 'info']);
  assert.deepEqual(calls.slice(-2).map(c => c.name), ['workflow', 'workflow'], 'the changes, then the totals');
  assert.equal(calls.at(-2).variables.revision, 4);
});

test('a teammate\'s import makes the open project reload in place, keeping the selection', async () => {
  const project = { nodes: [{ id: 'a', clientKey: 'a', type: HUMAN }], connections: [] };
  let opened = 0;
  const { designer, of } = setup({ project, overrides: {
    workflow: (v, q) => {
      if (q.includes('changesSince')) return { workflow: { changesSince: { revision: 9, reload: true, projectChanged: false, removedNodeIds: [], removedConnectionIds: [], connections: [], nodes: [],
        activities: [{ id: 'i', revision: 9, action: 'created', subjectType: 'import', subjectLabel: '40 elements', actor: { id: 'ben', email: 'ben@example.test' }, createdAt: '2027-01-01T00:00:00Z' }] } } };
      if (q.includes('nodes {')) { opened += 1; return { workflow: { id: v.id, name: 'Plan', currency: 'USD', revision: opened === 1 ? 2 : 9, ...TOTALS, nodes: project.nodes, connections: [] } }; }
      return { workflow: TOTALS };
    }
  } });
  await designer.start(); await designer.openProject('p1');
  designer.select({ kind: 'node', id: 'a' });
  await designer.syncNow();
  assert.equal(opened, 2);
  assert.deepEqual(designer.selection, { kind: 'node', id: 'a' });
  assert.deepEqual(of('ui', 'message').at(-1), ['ben@example.test made 1 change.', 'info']);
});

test('tags are set by name, and new ones join the workspace\'s list', async () => {
  const project = { nodes: [{ id: 'a', clientKey: 'a', type: HUMAN }], connections: [] };
  const { designer, calls } = setup({ project, overrides: {
    setElementTags: v => ({ setElementTags: { id: 'a', clientKey: 'a', type: HUMAN, tags: v.names.map((name, i) => ({ id: `t${i}`, name, color: 'slate' })) } })
  } });
  await designer.start(); await designer.openProject('p1');
  await designer.setTags('a', ['Phase 1', 'Facilities']);
  assert.deepEqual(calls.at(-1).variables, { workflowId: 'p1', nodeId: 'a', names: ['Phase 1', 'Facilities'] });
  assert.deepEqual(designer.project.findNode('a').tagNames, ['Phase 1', 'Facilities']);
  assert.deepEqual(designer.project.tags.map(tag => tag.name), ['Facilities', 'Phase 1']);
});

test('the task list filters on the server and pages with "show more"', async () => {
  const pages = [];
  const { designer, calls } = setup({ overrides: {
    tasks: v => { pages.push(v); return { tasks: { totalCount: 3, tasks: v.offset === 0 ? [{ id: '1' }, { id: '2' }] : [{ id: '3' }] } }; }
  } });
  await designer.start(); await designer.openProject('p1');
  await designer.loadTasks({ search: 'tri', statuses: ['BLOCKED'], tagNames: ['urgent'], assignedToMe: true, thisProject: true });
  await designer.loadTasks(designer.taskFilters, { more: true });
  assert.deepEqual(pages[0], { search: 'tri', statuses: ['BLOCKED'], tagNames: ['urgent'], assignedToMe: true, workflowId: 'p1', limit: 50, offset: 0 });
  assert.equal(pages[1].offset, 2);
  assert.deepEqual(designer.taskPage.tasks.map(task => task.id), ['1', '2', '3']);
  assert.equal(calls.filter(c => c.name === 'tasks').length, 2);
});

test('a viewer cannot delete with the keyboard, and the palette and canvas are locked', async () => {
  const project = { nodes: [{ id: 'a', clientKey: 'a', type: HUMAN }], connections: [] };
  const { designer, calls, of } = setup({ project, overrides: {
    workflow: (v, q) => (q.includes('nodes {') ? { workflow: { id: v.id, name: 'Plan', currency: 'USD', myRole: 'VIEWER', ...TOTALS, nodes: project.nodes, connections: [] } } : { workflow: TOTALS })
  } });
  await designer.start(); await designer.openProject('p1');
  designer.selection = { kind: 'node', id: 'a' };
  designer.deleteSelection();
  assert.equal(calls.some(c => c.name === 'removeWorkflowNode'), false);
  assert.deepEqual(of('palette', 'render').at(-1)[1], { enabled: false });
  assert.deepEqual(of('canvas', 'setReadOnly').at(-1), [true]);
});

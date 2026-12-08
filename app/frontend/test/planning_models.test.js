import { test } from 'node:test';
import assert from 'node:assert/strict';
import { allowedRateUnits, costPolicy, groupCatalog, formatRate, rateUnit, STANDARD_RATE_UNITS, unitLabel } from '../src/models/catalog.js';
import { t } from '../src/i18n/i18n.js';
import { edgeMidpoint, edgePath, fitView, screenToWorld, snap, zoomAt, MAX_SCALE } from '../src/models/geometry.js';
import { costSeries, daysBetween, monthTicks, niceTicks, outsideProjectWindow, spanGeometry, timelineRange, timelineRows, formatAxis } from '../src/models/timeline.js';
import { exportProjectJson, parseProjectJson, LEGACY_LAYOUT_SCALE, ProjectFileError } from '../src/models/project_io.js';
import { Workflow } from '../src/models/workflow.js';
import { WorkflowNode } from '../src/models/workflow_node.js';

const type = (key, attrs = {}) => ({ key, label: key, resourceKind: 'AGENTIC', paletteGroup: 'Greenhouse', isQuanta: false, allowsCustomRate: true, defaultRateUnit: null, ...attrs });
const QUANTA = type('quanta_porto', { label: 'Quanta Porto', paletteGroup: 'Quanta', isQuanta: true, allowsCustomRate: false });
const HUMAN = type('researcher', { label: 'Researcher', paletteGroup: 'Human resources', resourceKind: 'HUMAN', defaultRateUnit: 'PER_HOUR' });
const TEXT = type('text_box', { label: 'Text Box', paletteGroup: 'Generic', resourceKind: 'ANNOTATION', allowsCustomRate: false });
const REACTOME = type('reactome_layer', { label: 'Reactome Layer' });

test('cost policy separates standard, editable, and uncosted components', () => {
  assert.equal(costPolicy(QUANTA), 'standard');
  assert.equal(costPolicy(HUMAN), 'editable');
  assert.equal(costPolicy(REACTOME), 'editable');
  assert.equal(costPolicy(TEXT), 'none');
});

test('palette groups follow the designer order, then alphabetical', () => {
  const groups = groupCatalog([TEXT, HUMAN, REACTOME, QUANTA, type('zeta', { paletteGroup: 'Zeta' }), type('alpha', { label: 'Alpha', paletteGroup: 'Greenhouse' })]);
  assert.deepEqual(groups.map(g => g.name), ['Quanta', 'Greenhouse', 'Human resources', 'Generic', 'Zeta']);
  assert.deepEqual(groups[1].items.map(t => t.label), ['Alpha', 'Reactome Layer']);
});

test('rates and effort units convert hours to seconds', () => {
  assert.equal(formatRate({ amount: '95.5', currency: 'USD', unit: 'PER_HOUR' }), '95.5 USD per hour');
  assert.equal(rateUnit('PER_HOUR').fromInput(1.5), 5400);
  const node = new WorkflowNode({ type: HUMAN, rate: null, estimatedQuantity: '144000.0', estimatedQuantityUnit: 'seconds' });
  assert.equal(t(node.effortUnit.effortKey), 'Planned hours');
  assert.equal(node.effortInput, '40');
  assert.equal(new WorkflowNode({ type: HUMAN, rate: { unit: 'PER_TOKEN' }, estimatedQuantity: '10', estimatedQuantityUnit: 'seconds' }).effortInput, '', 'a mismatched unit is not shown as effort');
  assert.equal(new WorkflowNode({ type: TEXT }).effortUnit, null);
});

test('node cost text distinguishes unpublished standard costs from unset editable ones', () => {
  assert.equal(new WorkflowNode({ type: QUANTA, rate: null }).rateText, 'Standard cost not yet published');
  assert.equal(new WorkflowNode({ type: HUMAN, rate: null }).rateText, 'Cost not set');
  assert.equal(new WorkflowNode({ type: HUMAN, estimate: { status: 'PRICED', cost: '3820.0', currency: 'USD' } }).estimatedCost, '3,820 USD');
  assert.equal(new WorkflowNode({ type: TEXT, estimate: { status: 'NOT_BILLABLE' } }).estimatedCost, null);
});

test('timeline range covers the project window and every scheduled element, in whole months', () => {
  const project = { plannedStartOn: '2027-01-04', plannedEndOn: '2027-03-26' };
  const nodes = [{ type: HUMAN, plannedStartOn: '2027-03-20', plannedEndOn: '2027-04-02' }];
  const range = timelineRange(project, nodes);
  assert.deepEqual(range, { start: '2027-01-01', end: '2027-04-30' });
  assert.deepEqual(monthTicks(range).map(t => t.iso), ['2027-01-01', '2027-02-01', '2027-03-01', '2027-04-01']);
  assert.equal(timelineRange({}, []), null);
});

test('span geometry is inclusive of the end day', () => {
  const range = { start: '2027-01-01', end: '2027-01-10' };
  assert.deepEqual(spanGeometry(range, '2027-01-01', '2027-01-10'), { left: 0, width: 1 });
  const one = spanGeometry(range, '2027-01-03', '2027-01-03');
  assert.equal(one.left, 0.2); assert.ok(Math.abs(one.width - 0.1) < 1e-9);
  assert.equal(daysBetween('2027-02-27', '2027-03-01'), 2);
});

test('timeline rows exclude annotations and flag plans outside the project window', () => {
  const project = { plannedStartOn: '2027-01-01', plannedEndOn: '2027-01-31' };
  const inside = { title: 'b', type: HUMAN, plannedStartOn: '2027-01-10', plannedEndOn: '2027-01-12' };
  const late = { title: 'a', type: REACTOME, plannedStartOn: '2027-01-30', plannedEndOn: '2027-02-02' };
  const undated = { title: 'c', type: QUANTA };
  const rows = timelineRows(project, [late, undated, inside, { type: TEXT, plannedStartOn: '2027-01-01', plannedEndOn: '2027-01-01' }]);
  assert.deepEqual(rows.scheduled, [inside, late]);
  assert.deepEqual(rows.unscheduled, [undated]);
  assert.deepEqual(rows.outside, [late]);
  assert.equal(outsideProjectWindow({}, late), false);
});

test('cost series splits each period into agentic, human, and material costs for one currency', () => {
  const schedule = { periods: [
    { startsOn: '2027-01-01', endsOn: '2027-01-31', totals: [{ currency: 'USD', amount: '19' }, { currency: 'EUR', amount: '5' }],
      categoryTotals: [{ category: 'AGENTIC', currency: 'USD', amount: '3' }, { category: 'HUMAN', currency: 'USD', amount: '10' },
                       { category: 'MATERIAL', currency: 'USD', amount: '6' }, { category: 'HUMAN', currency: 'EUR', amount: '5' }] },
    { startsOn: '2027-02-01', endsOn: '2027-02-28', totals: [], categoryTotals: [] }
  ] };
  const series = costSeries(schedule, 'USD');
  assert.deepEqual(series.columns.map(c => [c.agentic, c.human, c.material, c.total]), [[3, 10, 6, 19], [0, 0, 0, 0]]);
  assert.equal(series.max, 19);
  assert.deepEqual(series.otherCurrencies, ['EUR']);
});

test('an element costs its own estimate plus its materials, by currency', () => {
  const node = new WorkflowNode({ type: REACTOME, estimate: { status: 'PRICED', cost: '10.0', currency: 'USD' },
    materials: [{ title: 'Headset', cost: '1400.0', currency: 'USD' }, { title: 'Licence', cost: '99.5', currency: 'EUR' }] });
  assert.deepEqual(node.costTotals, [{ currency: 'EUR', amount: 99.5 }, { currency: 'USD', amount: 1410 }]);
  assert.equal(node.materialsText, '2 materials · 99.50 EUR + 1,400 USD');
  assert.equal(new WorkflowNode({ type: REACTOME }).materialsText, null);
});

test('axis ticks are clean round numbers', () => {
  assert.deepEqual(niceTicks(1910), [0, 500, 1000, 1500, 2000]);
  assert.deepEqual(niceTicks(13), [0, 5, 10, 15]);
  assert.deepEqual(niceTicks(0), [0]);
  assert.equal(formatAxis(25_000), '25K');
});

test('canvas geometry: zoom keeps the anchor fixed and is clamped; fit centres content', () => {
  const view = { x: 0, y: 0, scale: 1 };
  const zoomed = zoomAt(view, { x: 100, y: 50 }, 2);
  assert.deepEqual(screenToWorld({ x: 100, y: 50 }, zoomed), { x: 100, y: 50 });
  assert.equal(zoomAt({ ...view, scale: 2.4 }, { x: 0, y: 0 }, 2).scale, MAX_SCALE);
  const fitted = fitView([{ x: 0, y: 0, width: 100, height: 100 }], { width: 300, height: 300 }, 0);
  assert.equal(fitted.scale, 1.25);
  assert.equal(snap(29), 20); assert.equal(snap(31), 40);
  assert.match(edgePath({ x: 0, y: 0 }, { x: 200, y: 100 }), /^M0,0 C100,0 100,100 200,100$/);
  assert.deepEqual(edgeMidpoint({ x: 0, y: 0 }, { x: 200, y: 100 }), { x: 100, y: 50 });
});

test('workflow model keeps connections consistent when an element is removed', () => {
  const project = new Workflow({ nodes: [{ id: 'a', clientKey: 'a', type: HUMAN }, { id: 'b', clientKey: 'b', type: QUANTA }], connections: [{ id: 'c1', fromNodeId: 'a', toNodeId: 'b', type: 'data_flow' }] });
  assert.equal(project.hasConnection('a', 'b'), true);
  project.removeNode('a');
  assert.deepEqual(project.connections, []);
  assert.deepEqual(project.nodes.map(n => n.id), ['b']);
});

test('importing a static demo file spreads its layout and drops box sizes for costed elements', () => {
  const demo = JSON.stringify({ nodes: [
    { id: 'n1', type: 'researcher', left: '100px', top: '50px', width: '80px', height: '50px', title: 'Review' },
    { id: 't1', type: 'text_box', left: '10px', top: '10px', width: '900px', title: 'Heading' }
  ], connections: [{ id: 'c', from: 'n1', to: 't1', type: 'orange_flow' }] });
  const input = parseProjectJson(demo, [HUMAN, TEXT]);
  assert.deepEqual(input.project, { name: 'Imported project' });
  assert.deepEqual(input.nodes[0], { clientKey: 'n1', typeKey: 'researcher', title: 'Review', positionX: '190', positionY: '95' });
  assert.equal(input.nodes[1].width, String(900 * LEGACY_LAYOUT_SCALE));
  assert.deepEqual(input.connections, [{ from: 'n1', to: 't1', type: 'orange_flow' }]);
});

test('import passes every value through as text for the server to validate, rather than silently fixing it', () => {
  const file = JSON.stringify({ project: { name: 'x' }, nodes: [
    { id: 'a', type: 'time_machine', plannedStartOn: '2027-02-30' },
    { id: 'b', type: 'researcher', estimatedQuantity: 40, customRate: { amount: 95.5, unit: 'PER_HOUR', currency: 'usd' } }
  ], connections: [{ from: 'a', to: 'b', type: 'teleport', dependency: 'FINISH_TO_START' }] });
  const input = parseProjectJson(file, [HUMAN]);
  assert.deepEqual(input.nodes[0], { clientKey: 'a', typeKey: 'time_machine', positionX: '0', positionY: '0', plannedStartOn: '2027-02-30' });
  assert.deepEqual(input.nodes[1].customRate, { amount: '95.5', unit: 'PER_HOUR', currency: 'usd' });
  assert.equal(input.nodes[1].estimatedQuantity, '40');
  assert.deepEqual(input.connections, [{ from: 'a', to: 'b', type: 'teleport', dependency: 'FINISH_TO_START' }]);
});

test('files that are not project files are rejected before anything is sent', () => {
  assert.throws(() => parseProjectJson('{ nope', []), ProjectFileError);
  assert.throws(() => parseProjectJson('{"connections": []}', []), /no "nodes" list/);
});

test('export then import round-trips a project, including its plan, costs, and dependencies', () => {
  const project = new Workflow({ name: 'Plan', description: 'd', currency: 'USD', plannedStartOn: '2027-01-01', plannedEndOn: '2027-02-01',
    nodes: [{ id: 'a', clientKey: 'node-a', type: HUMAN, title: 'Lead', positionX: '40.0', positionY: '60.0', plannedStartOn: '2027-01-05', plannedEndOn: '2027-01-09',
              estimatedQuantity: '3600.0', estimatedQuantityUnit: 'seconds', rate: { amount: '4500', unit: 'PER_PROJECT', currency: 'USD', source: 'custom' },
              materials: [{ id: 'm1', title: 'EEG headset', description: '32 channels', unitCost: '350.0', currency: 'USD', quantity: '4.0', cost: '1400.0' }] },
            { id: 'b', clientKey: 'node-b', type: QUANTA, title: null, positionX: '300', positionY: '60', rate: { amount: '0.01', unit: 'PER_TOKEN', currency: 'USD', source: 'standard' } }],
    connections: [{ id: 'c', fromNodeId: 'a', toNodeId: 'b', type: 'orange_flow', dependency: 'FINISH_TO_START' }] });
  const input = parseProjectJson(exportProjectJson(project), [HUMAN, QUANTA]);
  assert.deepEqual(input.project, { name: 'Plan', description: 'd', currency: 'USD', plannedStartOn: '2027-01-01', plannedEndOn: '2027-02-01' });
  assert.deepEqual(input.nodes[0], { clientKey: 'node-a', typeKey: 'researcher', title: 'Lead', positionX: '40', positionY: '60', plannedStartOn: '2027-01-05', plannedEndOn: '2027-01-09',
    estimatedQuantity: '3600.0', estimatedQuantityUnit: 'seconds', customRate: { amount: '4500', unit: 'PER_PROJECT', currency: 'USD' },
    materials: [{ title: 'EEG headset', description: '32 channels', unitCost: '350.0', currency: 'USD', quantity: '4.0' }] });
  assert.equal(input.nodes[1].customRate, undefined, 'standard costs are not exported as editable ones');
  assert.deepEqual(input.nodes[1].materials, [], 'an element without materials exports an empty list');
  assert.deepEqual(input.connections, [{ from: 'node-a', to: 'node-b', type: 'orange_flow', dependency: 'FINISH_TO_START' }]);
});

test('people are offered hourly or per-project costs; agentic tools the usage units', () => {
  assert.deepEqual(allowedRateUnits({ ...HUMAN, allowedRateUnits: ['PER_HOUR', 'PER_PROJECT'] }).map(unitLabel), ['per hour', 'per project']);
  assert.deepEqual(allowedRateUnits(REACTOME).map(u => u.value), ['PER_HOUR', 'PER_TOKEN', 'PER_USE']);
  assert.ok(STANDARD_RATE_UNITS.every(unit => unit.value !== 'PER_PROJECT'));
  assert.equal(new WorkflowNode({ type: HUMAN, rate: { unit: 'PER_PROJECT' } }).isFixedFee, true);
});

test('totals refresh updates schedule conflicts on connections', () => {
  const project = new Workflow({ nodes: [], connections: [{ id: 'c1', scheduleConflict: null }, { id: 'c2', scheduleConflict: 'late' }] });
  project.applyTotals({ estimate: {}, resourceUsageTotals: [], scheduleConflicts: [{ connectionId: 'c1', message: 'B starts too early' }] });
  assert.deepEqual(project.connections.map(c => c.scheduleConflict), ['B starts too early', null], 'a connection not listed is clear');
});

test('a project lists each component type once and its elements refer to it by key', () => {
  const project = new Workflow({ currency: 'USD', nodeTypes: [HUMAN], nodes: [{ id: 'a', clientKey: 'a', typeKey: 'researcher' }, { id: 'b', clientKey: 'b', typeKey: 'researcher' }], connections: [] });
  assert.equal(project.nodes[0].type, HUMAN);
  assert.equal(project.nodes[1].type, HUMAN);
  assert.equal(project.nodes[0].kind, 'HUMAN');
  assert.equal('nodeTypes' in project, false);
});

test("foreign currencies are the ones the costs or rates use besides the project's own", () => {
  const project = new Workflow({ currency: 'USD', nodes: [], connections: [], exchangeRates: [{ currency: 'GBP', rate: '1.27' }],
    estimate: { totals: [{ currency: 'EUR', amount: '1' }, { currency: 'USD', amount: '2' }, { currency: 'JPY', amount: '3' }], missingExchangeRates: ['EUR', 'JPY'] } });
  assert.deepEqual(project.foreignCurrencies, ['EUR', 'GBP', 'JPY']);
  assert.deepEqual(project.exchangeRate('GBP'), { currency: 'GBP', rate: '1.27' });
  assert.equal(project.exchangeRate('EUR'), null);
  assert.deepEqual(project.missingExchangeRates, ['EUR', 'JPY']);
});

test('unreadable layout values reach the server to be reported, instead of becoming zero', () => {
  const input = parseProjectJson(JSON.stringify({ project: { name: 'x' }, nodes: [{ id: 'a', type: 'researcher', left: 'abc', top: '12px', width: 'wide' }] }), [HUMAN]);
  assert.deepEqual([input.nodes[0].positionX, input.nodes[0].positionY, input.nodes[0].width], ['abc', '12', 'wide']);
});

test('annotations never export materials, so the file re-imports cleanly', () => {
  const project = new Workflow({ name: 'p', nodes: [{ id: 'a', clientKey: 'a', type: TEXT, positionX: '0', positionY: '0', materials: [{ title: 'stale', unitCost: '1', currency: 'USD', quantity: '1' }] }], connections: [] });
  assert.deepEqual(JSON.parse(exportProjectJson(project)).nodes[0].materials, []);
});

test('a project file carries its currency and exchange rates both ways', () => {
  const project = new Workflow({ name: 'Hubs', currency: 'EUR', nodes: [], connections: [], exchangeRates: [{ currency: 'JPY', rate: '0.0062' }, { currency: 'USD', rate: '0.92' }] });
  const file = exportProjectJson(project);
  assert.deepEqual(JSON.parse(file).project.exchangeRates, [{ currency: 'JPY', rate: '0.0062' }, { currency: 'USD', rate: '0.92' }]);
  const input = parseProjectJson(file.replace('"nodes": []', '"nodes": [{ "id": "a", "type": "researcher" }]'), [HUMAN]);
  assert.deepEqual(input.project.exchangeRates, [{ currency: 'JPY', rate: '0.0062' }, { currency: 'USD', rate: '0.92' }]);
  assert.equal(input.project.currency, 'EUR');
  assert.equal('exchangeRates' in parseProjectJson('{"project":{"name":"x"},"nodes":[]}', []).project, false);
});

test('an edited element\'s connection timings update only those connections', () => {
  const project = new Workflow({ nodes: [], connections: [{ id: 'c1', scheduleConflict: 'late' }, { id: 'c2', scheduleConflict: null }, { id: 'c3', scheduleConflict: 'apart' }] });
  project.applyConnectionTimings([{ connectionId: 'c1', scheduleConflict: null }, { connectionId: 'c2', scheduleConflict: 'B starts too early' }]);
  assert.deepEqual(project.connections.map(c => c.scheduleConflict), [null, 'B starts too early', 'apart'], 'c3 is not one of them and keeps its state');
});

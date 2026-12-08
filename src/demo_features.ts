// Shows, with illustrative sample data, what the project designer in app/ does: resource kinds,
// standard and editable costs, people charged by the hour or per project, material
// resources, planned schedules, finish-first / concurrent dependencies, and the plan timeline.
// The demo stays static: nothing here talks to a server.
import { CATALOG, CatalogEntry } from './demo_catalog.js';
import { Connection } from './types';

type RateUnit = 'per_hour' | 'per_token' | 'per_use' | 'per_project';

export interface DemoMaterial { title: string; description?: string; unitCost: number; quantity: number; }

export interface PlanEntry {
    start: string;      // ISO dates, inclusive
    end: string;
    rate: { amount: number; unit: RateUnit };
    effort?: number;    // hours, tokens, or uses, by rate unit; unused for per_project fees
    materials?: DemoMaterial[];
}

export const CURRENCY = 'USD';
export const PROJECT_WINDOW = { start: '2027-01-04', end: '2027-04-30' };

// Illustrative sample values only. Real standard costs are published by an administrator
// in the app; real editable costs are set per project.
export const DEMO_PLAN: { [nodeId: string]: PlanEntry } = {
    'node-porto': { start: '2027-01-04', end: '2027-02-26', rate: { amount: 0.00002, unit: 'per_token' }, effort: 50_000_000 },
    'node-allm': { start: '2027-02-01', end: '2027-03-26', rate: { amount: 0.00002, unit: 'per_token' }, effort: 25_000_000 },
    'node-lllm': { start: '2027-01-04', end: '2027-04-30', rate: { amount: 1.2, unit: 'per_hour' }, effort: 400,
        materials: [{ title: 'GPU workstation', description: 'Local inference host', unitCost: 2400, quantity: 1 },
                    { title: 'Model storage', description: 'Terabyte-months of storage', unitCost: 25, quantity: 4 }] },
    'node-verification': { start: '2027-03-01', end: '2027-03-26', rate: { amount: 0.05, unit: 'per_use' }, effort: 4000 },
    'node-contentgen': { start: '2027-02-15', end: '2027-02-26', rate: { amount: 0.00002, unit: 'per_token' }, effort: 10_000_000 },
    'node-humanreview': { start: '2027-03-01', end: '2027-03-12', rate: { amount: 65, unit: 'per_hour' }, effort: 60 },
    'node-clinical': { start: '2027-01-11', end: '2027-04-23', rate: { amount: 4500, unit: 'per_project' } },
    'node-reactome': { start: '2027-01-04', end: '2027-01-29', rate: { amount: 12, unit: 'per_hour' }, effort: 120,
        materials: [{ title: 'Pathway data licence', description: 'Annual research licence', unitCost: 300, quantity: 1 }] },
    'node-rdf': { start: '2027-01-18', end: '2027-02-12', rate: { amount: 0.1, unit: 'per_use' }, effort: 2000 },
    'node-sparql': { start: '2027-02-01', end: '2027-02-26', rate: { amount: 2, unit: 'per_hour' }, effort: 150 },
    'node-memora': { start: '2027-01-04', end: '2027-01-22', rate: { amount: 0.5, unit: 'per_use' }, effort: 400 },
    'node-ethos': { start: '2027-01-04', end: '2027-04-30', rate: { amount: 0.25, unit: 'per_use' }, effort: 800 },
    'node-glia': { start: '2027-01-11', end: '2027-02-05', rate: { amount: 0.2, unit: 'per_use' }, effort: 1000 },
    'node-tissu': { start: '2027-02-08', end: '2027-03-05', rate: { amount: 0.00001, unit: 'per_token' }, effort: 20_000_000 },
    'node-mlpipeline': { start: '2027-02-01', end: '2027-03-26', rate: { amount: 3.5, unit: 'per_hour' }, effort: 200,
        materials: [{ title: 'EEG headset', description: 'Research-grade, 32 channels', unitCost: 350, quantity: 4 },
                    { title: 'Participant stipends', unitCost: 50, quantity: 20 }] },
    'node-tfanalytics': { start: '2027-03-29', end: '2027-04-23', rate: { amount: 2, unit: 'per_hour' }, effort: 120 },
    'node-pathwayviewer': { start: '', end: '', rate: { amount: 0.1, unit: 'per_use' }, effort: 500 },
    'node-custom3d': { start: '2027-03-15', end: '2027-04-23', rate: { amount: 4, unit: 'per_hour' }, effort: 80 },
    'node-blender': { start: '2027-03-01', end: '2027-03-31', rate: { amount: 4, unit: 'per_hour' }, effort: 60 }
};

const UNIT_LABELS: { [unit in RateUnit]: { rate: string; effort: string } } = {
    per_hour: { rate: 'per hour', effort: 'hours' },
    per_token: { rate: 'per token', effort: 'tokens' },
    per_use: { rate: 'per use', effort: 'uses' },
    per_project: { rate: 'per project', effort: '' }
};

const KIND_LABELS = { agentic: 'Agentic', human: 'Human', annotation: 'Annotation' };
const COST_LABELS = { standard: 'Standard cost', editable: 'Editable cost', none: 'Not costed' };

// ---- Small helpers --------------------------------------------------------------------------

function h<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', ...children: (Node | string | null)[]): HTMLElementTagNameMap[K] {
    const el = document.createElement(tag);
    if (className) el.className = className;
    for (const child of children) if (child !== null) el.append(child);
    return el;
}

function svgEl(tag: string, attrs: { [name: string]: string | number }, ...children: (Node | string)[]): SVGElement {
    const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, String(value));
    el.append(...children);
    return el;
}

export function money(value: number): string {
    const cents = Math.round(value * 100) / 100;
    const digits = Number.isInteger(cents) && Math.abs(cents) >= 100 ? 0 : 2;
    return `${cents.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })} ${CURRENCY}`;
}

const DAY = 86_400_000;
const parse = (iso: string): number => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10));
const days = (start: string, end: string): number => Math.round((parse(end) - parse(start)) / DAY) + 1;
const shortDate = (iso: string): string => new Date(parse(iso)).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' });

export const catalogEntry = (type: string): CatalogEntry | undefined => CATALOG[type];
export const isScheduled = (plan?: PlanEntry): boolean => Boolean(plan && plan.start && plan.end);

// ---- Costs ----------------------------------------------------------------------------------

export const rateCost = (plan: PlanEntry): number => (plan.rate.unit === 'per_project' ? plan.rate.amount : plan.rate.amount * (plan.effort ?? 0));
export const materialsCost = (plan: PlanEntry): number => (plan.materials ?? []).reduce((sum, m) => sum + m.unitCost * m.quantity, 0);

// The same rules as the app: inclusive days, so a successor may start the day after its predecessor ends.
export function scheduleConflict(conn: Connection, titleOf: (id: string) => string): string | null {
    const from = DEMO_PLAN[conn.from]; const to = DEMO_PLAN[conn.to];
    if (!isScheduled(from) || !isScheduled(to)) return null;
    if (conn.dependency === 'finish_to_start') {
        return to.start > from.end ? null : `${titleOf(conn.to)} starts ${shortDate(to.start)} but must wait for ${titleOf(conn.from)} to finish on ${shortDate(from.end)}`;
    }
    return from.start <= to.end && to.start <= from.end ? null : `${titleOf(conn.from)} and ${titleOf(conn.to)} are concurrent but their dates do not overlap`;
}

export function connectionLabel(type: string, conn: Connection | undefined, titleOf: (id: string) => string): string {
    const base = type.replace('_', ' ');
    if (!conn) return base;
    const conflict = scheduleConflict(conn, titleOf) ? '⚠ ' : '';
    return `${conflict}${base}${conn.dependency === 'finish_to_start' ? ' · finish → start' : ''}`;
}

// ---- Canvas and palette decoration ------------------------------------------------------------

export function decorateNode(node: HTMLElement): void {
    const entry = catalogEntry(node.dataset.nodeType || '');
    if (!entry) return;
    node.classList.add(`kind-${entry.kind}`);
    if (entry.kind === 'annotation') return;
    node.querySelector('.demo-badges')?.remove();
    const badges = h('span', 'demo-badges');
    badges.append(h('span', `demo-badge cost-${entry.cost}`, entry.cost === 'standard' ? 'Std' : 'Edit'));
    const count = DEMO_PLAN[node.id]?.materials?.length ?? 0;
    if (count) badges.append(h('span', 'demo-badge materials', `📦 ${count}`));
    node.append(badges);
}

export function decoratePalette(): void {
    document.querySelectorAll<HTMLElement>('.palette-node').forEach(item => {
        const entry = catalogEntry(item.dataset.nodeType || '');
        if (!entry || entry.kind === 'annotation' || item.querySelector('.demo-badge')) return;
        item.append(h('span', `demo-badge cost-${entry.cost}`, entry.cost === 'standard' ? 'Standard' : 'Editable'));
    });
}

// ---- Properties panel ---------------------------------------------------------------------------

function property(label: string, ...content: (Node | string | null)[]): HTMLDivElement {
    return h('div', 'property', h('label', '', label), ...content);
}

export function planSections(nodeId: string, type: string): DocumentFragment {
    const fragment = document.createDocumentFragment();
    const entry = catalogEntry(type);
    if (!entry || entry.kind === 'annotation') return fragment;
    fragment.append(property('Resource', h('p', 'property-description', `${KIND_LABELS[entry.kind]} · ${COST_LABELS[entry.cost]}`,
        entry.cost === 'standard' ? ' (published by an administrator; read-only in projects)' : ' (set per project)')));
    const plan = DEMO_PLAN[nodeId];
    if (!plan) {
        fragment.append(h('p', 'demo-note', 'Not planned in this demo. In the designer you set its dates, effort, cost, and materials.'));
        return fragment;
    }
    const units = UNIT_LABELS[plan.rate.unit];
    const rate = `${plan.rate.amount.toLocaleString('en-US', { maximumFractionDigits: 6 })} ${CURRENCY} ${units.rate}`;
    const effort = plan.rate.unit === 'per_project' ? 'Fixed fee for the project' : `${(plan.effort ?? 0).toLocaleString('en-US')} ${units.effort}`;
    fragment.append(
        property('Cost (sample)', h('p', 'property-description', `${rate} · ${effort} → `, h('strong', '', money(rateCost(plan))))),
        property('Schedule', h('p', 'property-description', isScheduled(plan) ? `${shortDate(plan.start)} – ${shortDate(plan.end)}, 2027` : 'Not yet scheduled')));
    const materials = plan.materials ?? [];
    if (materials.length) {
        const list = h('ul', 'demo-materials');
        for (const m of materials) {
            list.append(h('li', '', h('strong', '', m.title), ` ${m.quantity} × ${money(m.unitCost)} = ${money(m.unitCost * m.quantity)}`,
                m.description ? h('small', '', m.description) : null));
        }
        fragment.append(property(`Materials (${materials.length})`, list, h('p', 'property-description', 'Total ', h('strong', '', money(materialsCost(plan))))));
    }
    return fragment;
}

export function timingSection(conn: Connection, titleOf: (id: string) => string, onChange: () => void): HTMLDivElement {
    const select = h('select', 'property-input');
    select.id = 'prop-edge-timing';
    for (const [value, label] of [['concurrent', 'Runs concurrently'], ['finish_to_start', 'Must finish first']]) {
        const option = h('option', '', label);
        option.value = value;
        select.append(option);
    }
    select.value = conn.dependency ?? 'concurrent';
    const warning = h('p', 'demo-warning');
    const refresh = () => {
        const conflict = scheduleConflict(conn, titleOf);
        warning.textContent = conflict ? `⚠ ${conflict}.` : '';
        warning.hidden = !conflict;
    };
    select.addEventListener('change', () => { conn.dependency = select.value as Connection['dependency']; refresh(); onChange(); });
    refresh();
    const label = h('label', '', 'Timing');
    label.htmlFor = select.id;
    return h('div', 'property', label, select, warning);
}

// ---- Timeline view --------------------------------------------------------------------------------

interface DemoElement { id: string; type: string; title: string; }

const CATEGORIES = [
    { key: 'agentic', label: 'Agentic' },
    { key: 'human', label: 'Human' },
    { key: 'material', label: 'Materials' }
] as const;

const MONTHS = ['2027-01', '2027-02', '2027-03', '2027-04'];

// Spreads each element's costs evenly over its planned days and totals them by month and category.
export function monthlyCosts(elements: DemoElement[]): { month: string; agentic: number; human: number; material: number }[] {
    const rows = MONTHS.map(month => ({ month, agentic: 0, human: 0, material: 0 }));
    for (const element of elements) {
        const plan = DEMO_PLAN[element.id]; const entry = catalogEntry(element.type);
        if (!plan || !entry || !isScheduled(plan) || entry.kind === 'annotation') continue;
        const total = days(plan.start, plan.end);
        for (const row of rows) {
            const monthStart = `${row.month}-01`;
            const next = new Date(parse(monthStart)); next.setUTCMonth(next.getUTCMonth() + 1);
            const monthEnd = new Date(next.getTime() - DAY).toISOString().slice(0, 10);
            const from = plan.start > monthStart ? plan.start : monthStart; const to = plan.end < monthEnd ? plan.end : monthEnd;
            if (from > to) continue;
            const share = days(from, to) / total;
            row[entry.kind === 'human' ? 'human' : 'agentic'] += rateCost(plan) * share;
            row.material += materialsCost(plan) * share;
        }
    }
    return rows;
}

export function renderTimeline(container: HTMLElement, elements: DemoElement[], connections: Connection[]): void {
    const titleOf = (id: string) => elements.find(e => e.id === id)?.title || id;
    const billable = elements.filter(e => catalogEntry(e.type) && catalogEntry(e.type)!.kind !== 'annotation');
    const scheduled = billable.filter(e => isScheduled(DEMO_PLAN[e.id])).sort((a, b) => DEMO_PLAN[a.id].start.localeCompare(DEMO_PLAN[b.id].start));
    const range = { start: '2027-01-01', end: '2027-04-30' };
    const span = days(range.start, range.end);
    const pct = (iso: string, endOfDay = false) => `${((days(range.start, iso) - (endOfDay ? 0 : 1)) / span) * 100}%`;
    const conflicted = new Set(connections.filter(c => scheduleConflict(c, titleOf)).flatMap(c => [c.from, c.to]));

    const legend = h('ul', 'demo-legend');
    for (const category of CATEGORIES) legend.append(h('li', '', h('span', `demo-swatch ${category.key}`), category.label));

    const gantt = h('div', 'demo-gantt');
    const axis = h('div', 'demo-gantt-row axis', h('span', 'demo-gantt-label', 'Element'));
    const axisTrack = h('div', 'demo-gantt-track');
    MONTHS.forEach(month => {
        const tick = h('span', 'demo-tick', new Date(parse(`${month}-01`)).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short' }));
        tick.style.left = pct(`${month}-01`);
        axisTrack.append(tick);
    });
    axis.append(axisTrack);
    gantt.append(axis);
    for (const element of scheduled) {
        const plan = DEMO_PLAN[element.id]; const kind = catalogEntry(element.type)!.kind;
        const track = h('div', 'demo-gantt-track');
        const windowBand = h('div', 'demo-window');
        windowBand.style.left = pct(PROJECT_WINDOW.start); windowBand.style.width = `calc(${pct(PROJECT_WINDOW.end, true)} - ${pct(PROJECT_WINDOW.start)})`;
        const bar = h('div', `demo-bar ${kind}${conflicted.has(element.id) ? ' conflict' : ''}`);
        bar.style.left = pct(plan.start); bar.style.width = `calc(${pct(plan.end, true)} - ${pct(plan.start)})`;
        bar.title = `${element.title}: ${shortDate(plan.start)} – ${shortDate(plan.end)}, ${money(rateCost(plan) + materialsCost(plan))}`;
        track.append(windowBand, bar);
        gantt.append(h('div', 'demo-gantt-row', h('span', 'demo-gantt-label', h('strong', '', element.title), h('small', '', `${shortDate(plan.start)} – ${shortDate(plan.end)}`)), track));
    }

    const dependencies = h('ul', 'demo-dependencies');
    const relevant = connections.filter(c => c.dependency === 'finish_to_start' || scheduleConflict(c, titleOf));
    for (const conn of relevant) {
        const conflict = scheduleConflict(conn, titleOf);
        dependencies.append(h('li', conflict ? 'conflict' : 'ok', `${conflict ? '⚠' : '✓'} ${titleOf(conn.from)} → ${titleOf(conn.to)}`,
            h('small', '', conflict ? `${conflict}.` : conn.dependency === 'finish_to_start' ? 'Must finish first: on schedule.' : 'Concurrent: overlapping.')));
    }

    const unscheduled = billable.filter(e => !isScheduled(DEMO_PLAN[e.id]));
    const costs = monthlyCosts(elements);
    const sections: (Node | null)[] = [
        h('div', 'demo-timeline-head', h('div', '', h('h2', '', 'Plan (sample data)'),
            h('p', '', `Project window ${shortDate(PROJECT_WINDOW.start)} – ${shortDate(PROJECT_WINDOW.end)}, 2027. In the designer these dates, costs, and materials are saved per project.`)), legend),
        gantt,
        unscheduled.length ? h('p', 'demo-note', `Not yet scheduled: ${unscheduled.map(e => e.title).join(', ')}.`) : null,
        h('h3', '', `Dependencies (${relevant.length})`), dependencies,
        h('h3', '', `Estimated cost by month (${CURRENCY})`), costChart(costs), costTable(costs)];
    container.replaceChildren(...sections.filter((section): section is Node => section !== null));
}

function costChart(rows: ReturnType<typeof monthlyCosts>): SVGElement {
    const width = 640, height = 200, left = 64, bottom = 24, top = 10;
    const max = Math.max(1, ...rows.map(r => r.agentic + r.human + r.material));
    const step = [100, 200, 500, 1000, 2000, 5000, 10000].find(s => s * 4 >= max) ?? 20000;
    const ceiling = Math.ceil(max / step) * step;
    const y = (v: number) => top + (height - top - bottom) * (1 - v / ceiling);
    const slot = (width - left) / rows.length; const barW = Math.min(56, slot * 0.5);
    const chart = svgEl('svg', { class: 'demo-chart', viewBox: `0 0 ${width} ${height}`, role: 'img', 'aria-label': 'Estimated cost by month, split into agentic, human, and material costs' });
    for (let v = 0; v <= ceiling; v += step) {
        chart.append(svgEl('line', { class: v === 0 ? 'baseline' : 'grid', x1: left, x2: width, y1: y(v), y2: y(v) }),
            svgEl('text', { class: 'axis', x: left - 8, y: y(v) + 4, 'text-anchor': 'end' }, v.toLocaleString('en-US')));
    }
    rows.forEach((row, i) => {
        const x = left + slot * i + (slot - barW) / 2;
        const column = svgEl('g', { class: 'column' }, svgEl('title', {}, `${row.month}: agentic ${money(row.agentic)}, human ${money(row.human)}, materials ${money(row.material)}`));
        let base = 0;
        CATEGORIES.forEach((category, index) => {
            const value = row[category.key];
            if (value <= 0) return;
            const gap = base > 0 ? 2 : 0;
            column.append(svgEl('rect', { class: `seg ${category.key}`, x, y: y(base + value), width: barW, height: Math.max(1, y(base) - y(base + value) - gap), rx: index === CATEGORIES.length - 1 ? 3 : 0 }));
            base += value;
        });
        column.append(svgEl('text', { class: 'axis', x: x + barW / 2, y: height - 6, 'text-anchor': 'middle' },
            new Date(parse(`${row.month}-01`)).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short' })));
        chart.append(column);
    });
    return chart;
}

function costTable(rows: ReturnType<typeof monthlyCosts>): HTMLTableElement {
    const table = h('table', 'demo-cost-table');
    const head = h('tr', '', h('th', '', 'Month'), ...CATEGORIES.map(c => h('th', '', c.label)), h('th', '', 'Total'));
    table.append(h('thead', '', head));
    const body = h('tbody');
    for (const row of rows) {
        body.append(h('tr', '', h('th', '', row.month), ...CATEGORIES.map(c => h('td', '', money(row[c.key]))), h('td', '', money(row.agentic + row.human + row.material))));
    }
    table.append(body);
    return table;
}

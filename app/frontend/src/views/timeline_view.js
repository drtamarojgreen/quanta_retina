import { kindLabel } from '../models/catalog.js';
import { formatMonth, t, tn } from '../i18n/i18n.js';
import { dependency } from '../models/connection_types.js';
import { rowWindow } from '../models/geometry.js';
import { COST_CATEGORIES, categoryAmount, costSeries, formatAmount, formatAxis, formatDate, formatIso, formatRange, monthTicks, niceTicks, spanGeometry, timelineRange, timelineRows } from '../models/timeline.js';
import { el, replaceChildren, svg } from './dom.js';

// Above this many scheduled elements the Gantt draws only the rows scrolled into view.
export const DRAW_ALL_ROWS_UP_TO = 150;
const ROW_PITCH = 36; // .gantt-row min-height 34px + the 2px gap
const SCROLL_FALLBACK_HEIGHT = 640; // .gantt-scroll max-height, before the box is laid out
// How many dependencies are listed before "and N more": conflicts first, then on-schedule links.
// Every conflict is also outlined on its Gantt bars and marked ⚠ on its canvas connection.
const CONFLICTS_LISTED = 100;
const ON_SCHEDULE_LISTED = 50;

const pct = fraction => `${(fraction * 100).toFixed(4)}%`;

// Rounded-top column segment anchored to the baseline (4px data-end radius).
function columnPath(x, y, width, height, rounded) {
  const r = rounded ? Math.min(4, width / 2, height) : 0;
  return `M${x},${y + height} V${y + r} Q${x},${y} ${x + r},${y} H${x + width - r} Q${x + width},${y} ${x + width},${y + r} V${y + height} Z`;
}

// The plan: a Gantt of scheduled elements and a cost projection over the project period.
export class TimelineView {
  constructor(root, tooltip) {
    this.root = root; this.tooltip = tooltip; this.handlers = {}; this.showTable = false;
    this.root.addEventListener('click', event => {
      const target = event.target.closest('[data-node-id]');
      if (target) this.handlers.onSelectNode?.(target.dataset.nodeId);
    });
  }

  bind(handlers) { this.handlers = handlers; }

  render(project, { granularity = 'MONTH' } = {}) {
    // A long Gantt keeps its scroll position across re-renders of the same project.
    if (project?.id !== this.project?.id) this.ganttScrollTop = 0;
    this.project = project; this.granularity = granularity;
    if (!project) { replaceChildren(this.root, el('p', { class: 'muted pad' }, t('timeline.no_project'))); return; }
    const rows = timelineRows(project, project.nodes);
    const range = timelineRange(project, rows.scheduled);
    replaceChildren(this.root,
      el('header', { class: 'timeline-head' },
        el('div', {}, el('h2', {}, t('timeline.heading')),
          el('p', { class: 'muted' }, project.plannedStartOn && project.plannedEndOn ? t('timeline.window', { window: formatRange(project.plannedStartOn, project.plannedEndOn) }) : t('timeline.no_window'))),
        this.legend()),
      range && rows.scheduled.length ? this.gantt(project, rows, range) : el('p', { class: 'empty-plan' }, t('timeline.nothing_scheduled')),
      rows.outside.length ? el('p', { class: 'warning', role: 'status' }, tn('timeline.outside_window', rows.outside.length)) : null,
      rows.unscheduled.length ? this.unscheduledList(rows.unscheduled) : null,
      this.dependencyList(project),
      this.costProjection(project));
  }

  legend() {
    return el('ul', { class: 'legend', 'aria-label': t('timeline.legend') },
      COST_CATEGORIES.map(category => el('li', {}, el('span', { class: `swatch kind-${category.key}`, 'aria-hidden': 'true' }), t(category.i18nKey))));
  }

  gantt(project, rows, range) {
    const ticks = monthTicks(range);
    const today = formatIso(Date.now() - new Date().getTimezoneOffset() * 60_000);
    const conflicted = new Set(project.connections.filter(c => c.scheduleConflict).flatMap(c => [c.fromNodeId, c.toNodeId]));
    const projectWindow = project.plannedStartOn && project.plannedEndOn ? spanGeometry(range, project.plannedStartOn, project.plannedEndOn) : null;
    const decorations = () => [
      projectWindow ? el('div', { class: 'window-band', style: { left: pct(projectWindow.left), width: pct(projectWindow.width) } }) : null,
      ...ticks.map(tick => el('div', { class: 'gridline', style: { left: pct(tick.left) } })),
      today >= range.start && today <= range.end ? el('div', { class: 'today-line', style: { left: pct(spanGeometry(range, today, today).left) }, title: t('timeline.today') }) : null
    ];
    const row = (node, attrs = {}) => {
      const span = spanGeometry(range, node.plannedStartOn, node.plannedEndOn);
      const kind = node.kind.toLowerCase();
      const cost = node.costTotals.length ? node.costTotals.map(t => formatAmount(t.amount, t.currency)).join(' + ') : null;
      const labelOnLeft = span.left + span.width > 0.78;
      return el('div', { class: 'gantt-row', role: 'row', ...attrs },
        el('button', { type: 'button', class: 'gantt-label', role: 'rowheader', dataset: { nodeId: node.id } },
          el('span', { class: `swatch kind-${kind}`, 'aria-hidden': 'true' }),
          el('span', { class: 'gantt-title', 'data-content': '' }, node.label),
          el('small', {}, formatRange(node.plannedStartOn, node.plannedEndOn))),
        el('div', { class: 'gantt-track', role: 'cell' }, decorations(),
          el('button', {
            type: 'button', class: `gantt-bar kind-${kind}${conflicted.has(node.id) ? ' conflict' : ''}`, dataset: { nodeId: node.id }, style: { left: pct(span.left), width: pct(span.width) },
            'aria-label': t('timeline.bar_label', { title: node.label, dates: formatRange(node.plannedStartOn, node.plannedEndOn), cost: cost ?? '—' }), 'data-content': '',
            onpointerenter: event => this.tooltip.show(event, node.label, `${kindLabel(node.kind)} · ${node.type.label}`, formatRange(node.plannedStartOn, node.plannedEndOn),
              node.estimatedCost, node.materialsText ? t('timeline.materials_line', { materials: node.materialsText }) : null),
            onpointermove: event => this.tooltip.move(event), onpointerleave: () => this.tooltip.hide()
          }),
          cost ? el('span', { class: 'bar-label', style: labelOnLeft ? { right: pct(1 - span.left) } : { left: pct(span.left + span.width) } }, cost) : null));
    };
    const axis = el('div', { class: 'gantt-row gantt-axis', role: 'row', 'aria-rowindex': '1' },
      el('div', { class: 'gantt-label', role: 'columnheader' }, t('timeline.element')),
      el('div', { class: 'gantt-track', role: 'columnheader' }, ticks.map(tick => el('span', { class: 'tick-label', style: { left: pct(tick.left) } }, tick.label, tick.year ? el('small', {}, ` ${tick.year}`) : null))));
    const scheduled = rows.scheduled;
    const table = { class: 'gantt', role: 'table', 'aria-label': t('timeline.schedule'), 'aria-rowcount': String(scheduled.length + 1) };
    if (scheduled.length <= DRAW_ALL_ROWS_UP_TO) return el('div', table, axis, scheduled.map(node => row(node)));

    // A long schedule scrolls inside its own box and only the rows in view (plus a few either
    // side) are in the page; aria-rowcount and aria-rowindex keep the table's size known.
    const body = el('div', { class: 'gantt-body', role: 'rowgroup', style: { height: `${scheduled.length * ROW_PITCH}px` } });
    const scroller = el('div', { class: 'gantt-scroll', tabindex: '0', 'aria-label': t('timeline.schedule_scroll', { count: scheduled.length }) }, body);
    let frame = null; let shown = null;
    const draw = () => {
      frame = null;
      const { first, last } = rowWindow(scroller.scrollTop, scroller.clientHeight || SCROLL_FALLBACK_HEIGHT, ROW_PITCH, scheduled.length);
      if (shown && shown.first === first && shown.last === last) return;
      shown = { first, last };
      replaceChildren(body, scheduled.slice(first, last).map((node, i) => row(node, {
        class: 'gantt-row virtual', 'aria-rowindex': String(first + i + 2), style: { top: `${(first + i) * ROW_PITCH}px` }
      })));
    };
    scroller.addEventListener('scroll', () => { this.ganttScrollTop = scroller.scrollTop; frame ??= requestAnimationFrame(draw); });
    // Restored once the box is in the page, which fires a scroll and draws those rows.
    queueMicrotask(() => { if (this.ganttScrollTop) scroller.scrollTop = this.ganttScrollTop; });
    draw();
    return el('div', table, axis, scroller);
  }

  // Finish-before links and any link whose dates break its timing, conflicts first.
  dependencyList(project) {
    const byId = new Map(project.nodes.map(node => [node.id, node]));
    const items = project.connections
      .filter(c => c.dependency === 'FINISH_TO_START' || c.scheduleConflict)
      .map(c => ({ connection: c, from: byId.get(c.fromNodeId), to: byId.get(c.toNodeId) }))
      .filter(item => item.from && item.to)
      .sort((a, b) => Number(Boolean(b.connection.scheduleConflict)) - Number(Boolean(a.connection.scheduleConflict)));
    if (!items.length) return null;
    const conflicts = items.filter(item => item.connection.scheduleConflict).length;
    const listed = [...items.slice(0, Math.min(conflicts, CONFLICTS_LISTED)), ...items.slice(conflicts, conflicts + ON_SCHEDULE_LISTED)];
    const unlistedConflicts = Math.max(0, conflicts - CONFLICTS_LISTED);
    return el('section', { class: 'dependencies' },
      el('h3', {}, conflicts ? tn('timeline.dependencies_with_conflicts', conflicts, { total: items.length }) : t('timeline.dependencies', { total: items.length })),
      unlistedConflicts ? el('p', { class: 'warning' }, tn('timeline.more_conflicts', unlistedConflicts)) : null,
      items.length - listed.length - unlistedConflicts > 0 ? el('p', { class: 'hint' }, tn('timeline.more_on_schedule', items.length - listed.length - unlistedConflicts)) : null,
      el('ul', { role: 'list' }, listed.map(({ connection, from, to }) => el('li', { class: connection.scheduleConflict ? 'conflict' : 'ok' },
        el('span', { class: 'status', 'aria-hidden': 'true' }, connection.scheduleConflict ? '⚠' : '✓'),
        el('button', { type: 'button', class: 'btn link', dataset: { nodeId: from.id }, 'data-content': '' }, from.label), ' → ',
        el('button', { type: 'button', class: 'btn link', dataset: { nodeId: to.id }, 'data-content': '' }, to.label),
        el('span', { class: 'muted' }, ` · ${t(dependency(connection.dependency).i18nKey)}`),
        el('div', { class: 'detail', 'data-content': '' }, connection.scheduleConflict ? `${connection.scheduleConflict}.` : t('timeline.on_schedule'))))));
  }

  unscheduledList(nodes) {
    return el('section', { class: 'unscheduled' },
      el('h3', {}, t('timeline.unscheduled', { count: nodes.length })),
      el('ul', { role: 'list' }, nodes.map(node => el('li', {},
        el('button', { type: 'button', class: 'chip-button', dataset: { nodeId: node.id } },
          el('span', { class: `swatch kind-${node.kind.toLowerCase()}`, 'aria-hidden': 'true' }), el('span', { 'data-content': '' }, node.label))))));
  }

  costProjection(project) {
    const schedule = project.costSchedule;
    const currency = project.currency;
    const series = costSeries(schedule, currency);
    const toggle = el('div', { class: 'segmented', role: 'group', 'aria-label': t('timeline.group_by') },
      ['MONTH', 'WEEK'].map(value => el('button', { type: 'button', 'aria-pressed': String(this.granularity === value), onclick: () => this.handlers.onGranularity?.(value) }, value === 'MONTH' ? t('timeline.month') : t('timeline.week'))));
    const tableToggle = el('button', { type: 'button', class: 'btn link', 'aria-pressed': String(this.showTable), onclick: () => { this.showTable = !this.showTable; this.render(this.project, { granularity: this.granularity }); } }, this.showTable ? t('timeline.hide_table') : t('timeline.show_table'));
    const notes = [];
    if (schedule?.unscheduledNodeCount) {
      notes.push(tn('timeline.unscheduled_costs', schedule.unscheduledNodeCount, { totals: schedule.unscheduledTotals.map(total => formatAmount(Number(total.amount), total.currency)).join(' · ') }));
    }
    if (series.otherCurrencies.length) notes.push(t('timeline.other_currencies', { currencies: series.otherCurrencies.join(', '), currency }));
    if (series.convertedCurrencies.length) notes.push(t('timeline.converted_currencies', { currencies: series.convertedCurrencies.join(', '), currency }));
    return el('section', { class: 'cost-projection' },
      el('header', {}, el('h3', {}, this.granularity === 'WEEK' ? t('timeline.cost_by_week', { currency }) : t('timeline.cost_by_month', { currency })), el('div', { class: 'cost-controls' }, toggle, tableToggle)),
      series.max > 0 ? this.costChart(series, currency) : el('p', { class: 'empty-plan' }, t('timeline.no_costs')),
      this.showTable ? this.costTable(schedule, currency) : null,
      notes.map(note => el('p', { class: 'hint' }, note)));
  }

  costChart(series, currency) {
    const width = Math.max(320, this.root.clientWidth - 48 || 720); const height = 220;
    const margin = { top: 12, right: 8, bottom: 28, left: 56 };
    const plotW = width - margin.left - margin.right; const plotH = height - margin.top - margin.bottom;
    const ticks = niceTicks(series.max); const top = ticks.at(-1);
    const y = value => margin.top + plotH - (value / top) * plotH;
    const slot = plotW / series.columns.length; const barW = Math.max(4, Math.min(48, slot * 0.6));
    const labelEvery = Math.ceil(series.columns.length / Math.max(1, Math.floor(plotW / 56)));
    const label = column => (this.granularity === 'WEEK' ? formatDate(column.startsOn, { year: false }) : formatMonth(column.startsOn, { year: true }));
    // Stacked bottom to top in COST_CATEGORIES order, 2px surface gap between segments,
    // rounded data-end on the topmost non-empty segment only.
    const segments = (column, x) => {
      const present = COST_CATEGORIES.filter(category => column[category.key] > 0);
      let base = 0;
      return present.map((category, index) => {
        const bottom = y(base); base += column[category.key];
        const gap = index > 0 ? 2 : 0;
        return svg('path', { class: `seg kind-${category.key}`, d: columnPath(x, y(base), barW, Math.max(1, bottom - y(base) - gap), index === present.length - 1) });
      });
    };
    const chart = svg('svg', { class: 'cost-chart', viewBox: `0 0 ${width} ${height}`, width: String(width), height: String(height), role: 'img', 'aria-label': t('timeline.chart_label', { currency }) },
      ticks.map(value => svg('g', {},
        svg('line', { class: value === 0 ? 'baseline' : 'grid', x1: String(margin.left), x2: String(width - margin.right), y1: String(y(value)), y2: String(y(value)) }),
        svg('text', { class: 'axis-label', x: String(margin.left - 8), y: String(y(value) + 4), 'text-anchor': 'end' }, formatAxis(value)))),
      series.columns.map((column, i) => {
        const x = margin.left + slot * i + (slot - barW) / 2;
        return svg('g', { class: 'column' },
          segments(column, x),
          i % labelEvery === 0 ? svg('text', { class: 'axis-label', x: String(x + barW / 2), y: String(height - 8), 'text-anchor': 'middle' }, label(column)) : null,
          svg('rect', {
            class: 'hit', x: String(margin.left + slot * i), y: String(margin.top), width: String(slot), height: String(plotH),
            onpointerenter: event => this.tooltip.show(event, `${formatDate(column.startsOn)} – ${formatDate(column.endsOn)}`,
              ...COST_CATEGORIES.map(category => t('timeline.tooltip_amount', { label: t(category.i18nKey), amount: formatAmount(column[category.key], currency) })), t('timeline.tooltip_total', { amount: formatAmount(column.total, currency) })),
            onpointermove: event => this.tooltip.move(event), onpointerleave: () => this.tooltip.hide()
          }));
      }));
    return el('div', { class: 'chart-wrap' }, chart);
  }

  costTable(schedule, currency) {
    const currencies = [...new Set([currency, ...(schedule?.periods ?? []).flatMap(p => p.totals.map(t => t.currency))])];
    return el('div', { class: 'table-wrap' }, el('table', { class: 'cost-table' },
      el('thead', {}, el('tr', {}, el('th', { scope: 'col' }, t('timeline.period')),
        currencies.flatMap(cur => [...COST_CATEGORIES.map(category => el('th', { scope: 'col' }, t('timeline.column', { label: t(category.i18nKey), currency: cur }))), el('th', { scope: 'col' }, t('timeline.total_column', { currency: cur }))]))),
      el('tbody', {}, (schedule?.periods ?? []).map(period => el('tr', {},
        el('th', { scope: 'row' }, formatRange(period.startsOn, period.endsOn)),
        currencies.flatMap(cur => {
          const values = COST_CATEGORIES.map(category => categoryAmount(period, category.value, cur));
          return [...values.map(v => el('td', {}, formatAmount(v))), el('td', {}, formatAmount(values.reduce((a, b) => a + b, 0)))];
        }))))));
  }
}

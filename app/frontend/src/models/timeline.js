import { formatDate as i18nFormatDate, formatMoney, formatMonth, formatNumber, t } from '../i18n/i18n.js';

// Pure planning math for the timeline view. Dates are ISO 'YYYY-MM-DD' strings handled in UTC.
const DAY = 86_400_000;

export const parseDate = iso => (iso ? Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) : null);
export const formatIso = ms => new Date(ms).toISOString().slice(0, 10);
export const daysBetween = (a, b) => Math.round((parseDate(b) - parseDate(a)) / DAY);

export const formatDate = (iso, options) => i18nFormatDate(iso, options);

export function formatRange(start, end) {
  if (!start || !end) return '';
  const sameYear = start.slice(0, 4) === end.slice(0, 4);
  return `${formatDate(start, { year: !sameYear })} – ${formatDate(end)}`;
}

// The visible range: the project window widened to include every scheduled element,
// snapped out to whole months so month gridlines line up.
export function timelineRange(project, nodes) {
  const dates = nodes.filter(n => n.plannedStartOn && n.plannedEndOn).flatMap(n => [n.plannedStartOn, n.plannedEndOn]);
  if (project.plannedStartOn) dates.push(project.plannedStartOn);
  if (project.plannedEndOn) dates.push(project.plannedEndOn);
  if (dates.length === 0) return null;
  const min = dates.reduce((a, b) => (a < b ? a : b));
  const max = dates.reduce((a, b) => (a > b ? a : b));
  const start = `${min.slice(0, 7)}-01`;
  const last = new Date(parseDate(`${max.slice(0, 7)}-01`));
  last.setUTCMonth(last.getUTCMonth() + 1);
  return { start, end: formatIso(last.getTime() - DAY) };
}

// Fractional [0, 1] position of a day boundary within the range (end is inclusive).
function fraction(range, iso, { endOfDay = false } = {}) {
  const total = daysBetween(range.start, range.end) + 1;
  return (daysBetween(range.start, iso) + (endOfDay ? 1 : 0)) / total;
}

export function monthTicks(range) {
  const ticks = [];
  const cursor = new Date(parseDate(range.start));
  while (formatIso(cursor.getTime()) <= range.end) {
    const iso = formatIso(cursor.getTime());
    ticks.push({ iso, left: fraction(range, iso), label: formatMonth(iso), year: cursor.getUTCMonth() === 0 || ticks.length === 0 ? String(cursor.getUTCFullYear()) : null });
    cursor.setUTCMonth(cursor.getUTCMonth() + 1);
  }
  return ticks;
}

export function spanGeometry(range, start, end) {
  const left = fraction(range, start);
  return { left, width: fraction(range, end, { endOfDay: true }) - left };
}

// Whether an element's plan falls outside the project's planned window.
export function outsideProjectWindow(project, node) {
  if (!node.plannedStartOn || !node.plannedEndOn) return false;
  if (project.plannedStartOn && node.plannedStartOn < project.plannedStartOn) return true;
  if (project.plannedEndOn && node.plannedEndOn > project.plannedEndOn) return true;
  return false;
}

export function timelineRows(project, nodes) {
  const billable = nodes.filter(node => node.type.resourceKind !== 'ANNOTATION');
  const scheduled = billable.filter(n => n.plannedStartOn && n.plannedEndOn)
    .sort((a, b) => a.plannedStartOn.localeCompare(b.plannedStartOn) || a.plannedEndOn.localeCompare(b.plannedEndOn) || (a.title || '').localeCompare(b.title || ''));
  const unscheduled = billable.filter(n => !(n.plannedStartOn && n.plannedEndOn));
  return { scheduled, unscheduled, outside: scheduled.filter(node => outsideProjectWindow(project, node)) };
}

// Cost categories in stacking order (bottom to top), with their chart series slot.
export const COST_CATEGORIES = [
  { value: 'AGENTIC', i18nKey: 'category.agentic', key: 'agentic' },
  { value: 'HUMAN', i18nKey: 'category.human', key: 'human' },
  { value: 'MATERIAL', i18nKey: 'category.material', key: 'material' }
];

const amountIn = (rows, category, currency) =>
  rows.filter(t => t.category === category && t.currency === currency).reduce((sum, t) => sum + Number(t.amount), 0);

export const categoryAmount = (period, category, currency) => amountIn(period.categoryTotals, category, currency);

// Columns for the cost projection in the project's currency, split agentic / human / materials.
// When the project has a rate for every currency its costs use, each period is the converted
// whole; otherwise only the project currency is charted and the others are listed apart.
export function costSeries(schedule, currency) {
  const periods = schedule?.periods || [];
  const converted = periods.length > 0 && periods.every(period => Array.isArray(period.convertedCategoryTotals));
  const columns = periods.map(period => {
    const rows = converted ? period.convertedCategoryTotals : period.categoryTotals;
    const column = { startsOn: period.startsOn, endsOn: period.endsOn, total: 0 };
    for (const category of COST_CATEGORIES) {
      column[category.key] = amountIn(rows, category.value, currency);
      column.total += column[category.key];
    }
    return column;
  });
  const foreign = [...new Set(periods.flatMap(p => p.totals.map(t => t.currency)).filter(c => c !== currency))].sort();
  return { columns, max: Math.max(0, ...columns.map(c => c.total)), converted, otherCurrencies: converted ? [] : foreign, convertedCurrencies: converted ? foreign : [] };
}

// Clean, round axis ticks (1, 2, or 5 times a power of ten) covering 0..max.
export function niceTicks(max, count = 4) {
  if (!(max > 0)) return [0];
  const raw = max / count;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map(m => m * magnitude).find(s => s >= raw);
  const ticks = [];
  for (let value = 0; value < max + step * 0.999; value += step) ticks.push(Number(value.toPrecision(12)));
  return ticks;
}

// Money in the current locale: whole amounts of 100 or more drop the decimals; cents always show.
export const formatAmount = (value, currency) => formatMoney(value, currency);

export function formatAxis(value) {
  if (value >= 1_000_000) return t('axis.millions', { value: formatNumber(Number((value / 1_000_000).toPrecision(3))) });
  if (value >= 10_000) return t('axis.thousands', { value: formatNumber(Number((value / 1000).toPrecision(3))) });
  return formatNumber(value);
}

// Component catalog helpers: palette grouping and each component's cost policy.
// Group names and kinds are identifiers from the server; their display text is translated.
import { formatNumber, t } from '../i18n/i18n.js';

export const PALETTE_GROUPS = [
  { name: 'Quanta', i18nKey: 'palette.group.quanta' },
  { name: 'Greenhouse', i18nKey: 'palette.group.greenhouse' },
  { name: 'AI services', i18nKey: 'palette.group.ai_services' },
  { name: 'Human resources', i18nKey: 'palette.group.human_resources' },
  { name: 'Generic', i18nKey: 'palette.group.generic' }
];
export const GROUP_ORDER = PALETTE_GROUPS.map(group => group.name);
export const groupLabel = name => { const group = PALETTE_GROUPS.find(g => g.name === name); return group ? t(group.i18nKey) : name; };

const KINDS = { AGENTIC: { i18nKey: 'kind.agentic' }, HUMAN: { i18nKey: 'kind.human' }, ANNOTATION: { i18nKey: 'kind.annotation' } };
export const kindLabel = kind => (KINDS[kind] ? t(KINDS[kind].i18nKey) : kind);

export const RATE_UNITS = [
  { value: 'PER_HOUR', i18nKey: 'unit.per_hour', quantityUnit: 'seconds', effortKey: 'effort.hours', toInput: q => q / 3600, fromInput: v => v * 3600 },
  { value: 'PER_TOKEN', i18nKey: 'unit.per_token', quantityUnit: 'tokens', effortKey: 'effort.tokens', toInput: q => q, fromInput: v => v },
  { value: 'PER_USE', i18nKey: 'unit.per_use', quantityUnit: 'uses', effortKey: 'effort.uses', toInput: q => q, fromInput: v => v },
  // A fixed fee for the whole project (people only): effort is not billed.
  { value: 'PER_PROJECT', i18nKey: 'unit.per_project', quantityUnit: null, effortKey: null, fixedFee: true, toInput: q => q, fromInput: v => v }
];
export const unitLabel = unit => t(unit.i18nKey);

export const STANDARD_RATE_UNITS = RATE_UNITS.filter(unit => !unit.fixedFee);

// Units a component's cost may use: the server says so; older payloads fall back by kind.
export function allowedRateUnits(type) {
  const values = type?.allowedRateUnits ?? (type?.resourceKind === 'HUMAN' ? ['PER_HOUR', 'PER_PROJECT'] : ['PER_HOUR', 'PER_TOKEN', 'PER_USE']);
  return RATE_UNITS.filter(unit => values.includes(unit.value));
}

export const rateUnit = value => RATE_UNITS.find(unit => unit.value === value) || null;

// 'standard' (administrator-published, read-only), 'editable' (set per project), or 'none' (annotations).
export function costPolicy(type) {
  if (!type || type.resourceKind === 'ANNOTATION') return 'none';
  if (type.isQuanta) return 'standard';
  return type.allowsCustomRate ? 'editable' : 'none';
}

export function groupCatalog(types) {
  const groups = new Map();
  for (const type of types) {
    if (!groups.has(type.paletteGroup)) groups.set(type.paletteGroup, []);
    groups.get(type.paletteGroup).push(type);
  }
  const rank = name => { const i = GROUP_ORDER.indexOf(name); return i < 0 ? GROUP_ORDER.length : i; };
  return [...groups.entries()]
    .sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b))
    .map(([name, items]) => ({ name, items: [...items].sort((a, b) => a.label.localeCompare(b.label)) }));
}

export function formatRate(rate) {
  if (!rate) return null;
  const unit = rateUnit(rate.unit);
  return t('cost.rate', { amount: formatNumber(Number(rate.amount), { maximumFractionDigits: 6 }), currency: rate.currency, unit: unit ? unitLabel(unit) : rate.unit.toLowerCase() });
}

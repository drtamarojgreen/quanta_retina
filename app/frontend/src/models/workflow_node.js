import { costPolicy, formatRate, rateUnit } from './catalog.js';
import { formatAmount } from './timeline.js';
import { t, tn } from '../i18n/i18n.js';

// Sums [{ currency, amount }] rows by currency; amounts are decimal strings or numbers.
export function sumByCurrency(rows) {
  const totals = new Map();
  for (const { currency, amount } of rows) totals.set(currency, (totals.get(currency) ?? 0) + Number(amount));
  return [...totals.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([currency, amount]) => ({ currency, amount }));
}

export class WorkflowNode {
  constructor(data) {
    Object.assign(this, data);
    this.materials ??= []; this.tags ??= [];
    this.taskStatus ??= 'NOT_STARTED'; this.taskPriority ??= 'NORMAL';
  }

  get label() { return this.title || this.type.label || this.type.key; }
  get kind() { return this.type.resourceKind; }
  get isAnnotation() { return this.kind === 'ANNOTATION'; }
  get costPolicy() { return costPolicy(this.type); }
  get isScheduled() { return Boolean(this.plannedStartOn && this.plannedEndOn); }

  // The element's materials by currency (derived from the same records the server prices).
  get materialTotals() { return sumByCurrency(this.materials.map(m => ({ currency: m.currency, amount: m.cost }))); }

  // Everything this element is estimated to cost: its own rate-based estimate plus materials.
  get costTotals() {
    const own = this.estimate?.status === 'PRICED' ? [{ currency: this.estimate.currency, amount: this.estimate.cost }] : [];
    return sumByCurrency([...own, ...this.materialTotals]);
  }

  get isDone() { return this.taskStatus === 'DONE'; }
  get tagNames() { return this.tags.map(tag => tag.name); }

  get isFixedFee() { return this.rate?.unit === 'PER_PROJECT'; }

  // The unit the element's effort is measured in: its rate's unit, else the type's default.
  get effortUnit() {
    return rateUnit(this.rate?.unit) || rateUnit(this.type.defaultRateUnit) || (this.costPolicy === 'none' ? null : rateUnit('PER_USE'));
  }

  // Effort expressed in the input's unit (hours for hourly rates), or '' when not estimated.
  get effortInput() {
    const unit = this.effortUnit;
    if (!unit || this.estimatedQuantity === null || this.estimatedQuantity === undefined) return '';
    if (this.estimatedQuantityUnit && this.estimatedQuantityUnit !== unit.quantityUnit) return '';
    return String(Number(unit.toInput(Number(this.estimatedQuantity))));
  }

  get rateText() {
    if (this.rate) return formatRate(this.rate);
    if (this.costPolicy === 'standard') return t('cost.standard_unpublished');
    if (this.costPolicy === 'editable') return t('cost.not_set');
    return null;
  }

  get materialsText() {
    if (!this.materials.length) return null;
    const totals = this.materialTotals.map(t => formatAmount(t.amount, t.currency)).join(' + ');
    return tn('materials.count_with_total', this.materials.length, { total: totals });
  }

  get estimatedCost() {
    switch (this.estimate?.status) {
      case 'PRICED': return formatAmount(Number(this.estimate.cost), this.estimate.currency);
      case 'MISSING_RATE': return t('estimate.missing_rate');
      case 'MISSING_QUANTITY': return t('estimate.missing_quantity');
      default: return null;
    }
  }
}

import { allowedRateUnits, formatRate, kindLabel, rateUnit, unitLabel } from '../models/catalog.js';
import { CONNECTION_TYPES, DEPENDENCIES, connectionLabel } from '../models/connection_types.js';
import { formatAmount, outsideProjectWindow, formatRange } from '../models/timeline.js';
import { currentLocale, formatNumber, formatRelativeTime, t, tn } from '../i18n/i18n.js';
import { TAG_COLORS, TASK_PRIORITIES, TASK_STATUSES, initials, parseTagNames, teamRoleLabel } from '../models/tasks.js';
import { activityText } from '../models/activity.js';
import { isCurrency } from '../models/currencies.js';
import { el, replaceChildren } from './dom.js';
import { policyBadge } from './palette_view.js';

let fieldIds = 0;
function field(label, control, hint) {
  control.id ||= `prop-${++fieldIds}`;
  return el('div', { class: 'field' }, el('label', { for: control.id }, label), control, hint ? el('p', { class: 'hint' }, hint) : null);
}

// ISO 4217 codes, suggested from the page's #currency-codes list and checked before sending.
function currencyInput(name, value) {
  const input = el('input', { name, list: 'currency-codes', maxlength: '3', pattern: '[A-Za-z]{3}', required: true, autocomplete: 'off', spellcheck: 'false', class: 'currency-input' });
  input.value = value;
  return input;
}

const totalsText = totals => (totals?.length ? totals.map(total => formatAmount(Number(total.amount), total.currency)).join(' · ') : null);

// The right-hand panel: project details, the selected element, or the selected connection.
export class PropertiesView {
  constructor(root) { this.root = root; this.handlers = {}; this.key = null; }

  bind(handlers) { this.handlers = handlers; }

  render({ project, selection, catalog, teams = [] }, { force = false } = {}) {
    this.lastArgs = { project, selection, catalog, teams }; this.teams = teams;
    const key = selection ? `${selection.kind}:${selection.id}` : project ? `project:${project.id}` : 'none';
    // The page re-renders after every edit and every totals refresh. Rebuilding a panel that
    // would look the same could swallow a choice the user is making in it, so it is skipped.
    const signature = this.signatureFor(key, project, selection, catalog);
    if (!force && key === this.key && signature === this.signature) return;
    this.signature = signature;
    const focused = this.root.contains(document.activeElement) ? document.activeElement.name : null;
    // Unsaved typing in the project and cost forms survives re-renders caused by other edits.
    const drafts = key === this.key ? [...this.root.querySelectorAll('form [data-dirty]')].map(input => [input.name, input.value]) : [];
    let body;
    if (!project) body = [el('h2', {}, t('properties.heading')), el('p', { class: 'muted' }, t('properties.no_project'))];
    else if (selection?.kind === 'node' && project.findNode(selection.id)) body = this.nodePanel(project, project.findNode(selection.id), catalog);
    else if (selection?.kind === 'edge' && project.findConnection(selection.id)) body = this.edgePanel(project, project.findConnection(selection.id));
    else body = this.projectPanel(project);
    // A viewer sees everything but can change nothing: every control is inside a disabled fieldset.
    if (project && !project.canEdit) body = [el('p', { class: 'read-only-note', role: 'note' }, t('properties.read_only')), el('fieldset', { class: 'read-only', disabled: true }, body)];
    replaceChildren(this.root, body);
    for (const [name, value] of drafts) {
      const input = this.root.querySelector(`form [name="${name}"]`);
      if (input) { input.value = value; input.dataset.dirty = 'true'; }
    }
    for (const form of this.root.querySelectorAll('form')) {
      form.addEventListener('input', event => { if (event.target.name) event.target.dataset.dirty = 'true'; });
      form.addEventListener('submit', () => { for (const input of form.querySelectorAll('[data-dirty]')) delete input.dataset.dirty; });
    }
    // Keep the caret where it was when the same panel re-renders after a save.
    if (key === this.key && focused) this.root.querySelector(`[name="${focused}"]`)?.focus();
    this.key = key;
  }

  projectPanel(project) {
    const name = el('input', { name: 'name', required: true, maxlength: '200' }); name.value = project.name;
    const description = el('textarea', { name: 'description', rows: '3' }); description.value = project.description ?? '';
    const start = el('input', { name: 'plannedStartOn', type: 'date' }); start.value = project.plannedStartOn ?? '';
    const end = el('input', { name: 'plannedEndOn', type: 'date' }); end.value = project.plannedEndOn ?? '';
    const currency = currencyInput('projectCurrency', project.currency ?? 'USD');
    const form = el('form', { class: 'panel-form', onsubmit: event => {
      event.preventDefault();
      if (start.value && end.value && end.value < start.value) return this.handlers.onError?.(t('project.end_before_start'));
      const code = currency.value.trim().toUpperCase();
      if (!isCurrency(code)) return this.handlers.onError?.(t('message.unknown_currency', { code: currency.value }));
      this.handlers.onSaveProject?.({ name: name.value.trim(), description: description.value.trim() || null, plannedStartOn: start.value || null, plannedEndOn: end.value || null,
        ...(code !== project.currency ? { currency: code } : {}) });
    } },
      field(t('project.name'), name), field(t('project.description'), description),
      field(t('project.currency'), currency, t('project.currency_hint')),
      el('fieldset', { class: 'date-pair' }, el('legend', {}, t('project.planned_window')), field(t('schedule.start'), start), field(t('schedule.end'), end)),
      el('button', { type: 'submit', class: 'btn primary' }, t('project.save')));

    const counts = { AGENTIC: 0, HUMAN: 0 };
    for (const node of project.nodes) if (node.kind in counts) counts[node.kind] += 1;
    const estimate = project.estimate ?? {};
    return [
      el('h2', {}, t('project.heading')), form,
      el('section', { class: 'panel-section' }, el('h3', {}, t('project.plan_summary')),
        el('dl', { class: 'facts' },
          el('dt', {}, t('project.agentic_elements')), el('dd', {}, formatNumber(counts.AGENTIC)),
          el('dt', {}, t('project.human_resources')), el('dd', {}, formatNumber(counts.HUMAN)),
          el('dt', {}, t('estimate.label')), el('dd', {}, totalsText(estimate.totals) ?? t('summary.no_priced')),
          project.foreignCurrencies.length ? el('dt', {}, t('currency.total_in', { currency: project.currency })) : null,
          project.foreignCurrencies.length ? el('dd', { class: estimate.convertedTotal ? '' : 'missing' }, estimate.convertedTotal
            ? formatAmount(Number(estimate.convertedTotal.amount), estimate.convertedTotal.currency)
            : t('currency.needs_rates', { currencies: project.missingExchangeRates.join(', ') })) : null,
          el('dt', {}, t('project.unpriced_elements')), el('dd', {}, formatNumber(estimate.unpricedNodeCount ?? 0)))),
      this.exchangeRatesSection(project),
      this.teamSection(project),
      this.tagsSection(project),
      this.activitySection(project),
      el('p', { class: 'hint' }, t('project.select_hint'))
    ];
  }

  // Planning rates for every other currency the project's costs use: one unit of it is worth
  // this much of the project's currency. A currency without one keeps the totals apart.
  exchangeRatesSection(project) {
    const foreign = project.foreignCurrencies;
    if (!foreign.length) return null;
    const missing = new Set(project.missingExchangeRates);
    return el('section', { class: 'panel-section exchange-rates' },
      el('h3', {}, t('currency.exchange_rates')),
      el('p', { class: 'hint' }, t('currency.rates_hint', { currency: project.currency })),
      el('ul', { class: 'rate-list', role: 'list' }, foreign.map(code => {
        const rate = project.exchangeRate(code);
        const input = el('input', { name: `exchangeRate-${code}`, type: 'number', min: '0', step: 'any', inputmode: 'decimal', class: 'rate-input',
          'aria-label': t('currency.rate_label', { currency: code, project: project.currency }) });
        input.value = rate ? String(Number(rate.rate)) : '';
        input.addEventListener('change', () => {
          if (input.value === '') { if (rate) this.handlers.onRemoveExchangeRate?.(code); return; }
          this.handlers.onSetExchangeRate?.(code, input.value);
        });
        return el('li', { class: `rate-row${missing.has(code) ? ' missing' : ''}` },
          el('span', {}, t('currency.one_unit', { currency: code })), input, el('span', {}, project.currency),
          missing.has(code) ? el('span', { class: 'warning' }, t('currency.rate_needed')) : null,
          rate && !missing.has(code) && !(project.estimate?.totals ?? []).some(total => total.currency === code)
            ? el('button', { type: 'button', class: 'btn link danger-link', onclick: () => this.handlers.onRemoveExchangeRate?.(code) }, t('common.remove')) : null);
      })));
  }

  nodePanel(project, node, catalog) {
    const type = catalog.find(item => item.key === node.type.key) ?? node.type;
    const header = [
      el('h2', { 'data-content': '' }, node.label),
      el('div', { class: 'panel-meta' }, el('span', { class: `kind-chip kind-${node.kind.toLowerCase()}` }, kindLabel(node.kind)), el('span', { 'data-content': '' }, node.type.label), policyBadge(node.costPolicy)),
      type.description ? el('p', { class: 'description', 'data-content': '' }, type.description) : null
    ];
    const title = el('input', { name: 'title', maxlength: '200' }); title.value = node.title ?? '';
    title.addEventListener('change', () => this.handlers.onUpdateNode?.(node.id, { title: title.value.trim() || null }));
    const sections = [...header, field(t('element.title'), title)];
    if (!node.isAnnotation) sections.push(this.taskSection(project, node), this.scheduleSection(project, node), this.effortSection(node), this.costSection(project, node, type), this.materialsSection(project, node));
    sections.push(el('div', { class: 'panel-actions' }, el('button', { type: 'button', class: 'btn danger', onclick: () => this.handlers.onDeleteNode?.(node.id) }, t('element.delete'))));
    return sections;
  }

  // Status, priority, who is on it, notes, and tags.
  taskSection(project, node) {
    const select = (name, options, value, patch) => {
      const control = el('select', { name }, options.map(option => el('option', { value: option.value }, t(option.i18nKey))));
      control.value = value;
      control.addEventListener('change', () => this.handlers.onUpdateNode?.(node.id, patch(control.value)));
      return control;
    };
    const status = select('taskStatus', TASK_STATUSES, node.taskStatus, value => ({ taskStatus: value }));
    const priority = select('taskPriority', TASK_PRIORITIES, node.taskPriority, value => ({ taskPriority: value }));
    const assignee = el('select', { name: 'assigneeId' }, el('option', { value: '' }, t('task.unassigned')),
      project.members.map(member => el('option', { value: member.user.id, 'data-content': '' }, member.user.email)));
    assignee.value = node.assignee?.id ?? '';
    assignee.addEventListener('change', () => this.handlers.onUpdateNode?.(node.id, { assigneeId: assignee.value || null }));
    const notes = el('textarea', { name: 'taskNotes', rows: '4', maxlength: '10000', placeholder: t('task.notes_placeholder') }); notes.value = node.notes ?? '';
    notes.addEventListener('change', () => this.handlers.onUpdateNode?.(node.id, { notes: notes.value.trim() || null }));
    const tags = el('input', { name: 'tags', list: 'workspace-tags', autocomplete: 'off', placeholder: t('task.tags_placeholder') });
    tags.value = node.tagNames.join(', ');
    tags.addEventListener('change', () => this.handlers.onSetTags?.(node.id, parseTagNames(tags.value)));
    return el('fieldset', { class: 'panel-section task-section' }, el('legend', {}, t('task.heading')),
      el('div', { class: 'cost-row' }, field(t('task.status_label'), status), field(t('task.priority_label'), priority)),
      field(t('task.assignee'), assignee),
      field(t('task.tags'), tags, t('task.tags_hint')),
      el('datalist', { id: 'workspace-tags' }, project.tags.map(tag => el('option', { value: [...node.tagNames.filter(name => name !== tag.name), tag.name].join(', ') }))),
      node.tags.length ? el('div', { class: 'tag-list' }, node.tags.map(tag => el('span', { class: `tag-chip tag-${tag.color}`, 'data-content': '' }, tag.name))) : null,
      field(t('task.notes'), notes));
  }

  // The project's team (its owner decides), who can open it, its workspace's tags, and what changed lately.
  teamSection(project) {
    const editable = (this.teams ?? []).filter(team => team.myRole === 'OWNER' || team.myRole === 'EDITOR');
    let place;
    if (project.ownedByMe) {
      place = el('select', { name: 'projectTeam' }, el('option', { value: '' }, t('project.team_none')),
        editable.map(team => el('option', { value: team.id, 'data-content': '' }, team.name)));
      place.value = project.team?.id ?? '';
      place.addEventListener('change', () => this.handlers.onMoveProject?.(place.value || null));
    }
    return el('section', { class: 'panel-section team-section' }, el('h3', {}, t('project.sharing')),
      place ? field(t('project.team'), place, t('project.team_hint')) : el('p', {}, project.team ? t('project.in_team', { team: project.team.name }) : t('project.team_none')),
      el('p', { class: 'muted' }, t('project.your_role', { role: teamRoleLabel(project.myRole) })),
      el('ul', { class: 'member-list', role: 'list', 'aria-label': t('project.members') }, project.members.map(member => el('li', {},
        el('span', { class: 'assignee-chip', 'aria-hidden': 'true' }, initials(member.user.email)),
        el('span', { 'data-content': '' }, member.user.email), el('span', { class: 'muted' }, ` · ${teamRoleLabel(member.role)}`)))));
  }

  tagsSection(project) {
    if (!project.tags.length) return null;
    return el('section', { class: 'panel-section tags-section' }, el('h3', {}, t('project.tags')),
      el('p', { class: 'hint' }, project.team ? t('project.tags_hint_team', { team: project.team.name }) : t('project.tags_hint_own')),
      el('ul', { class: 'tag-admin', role: 'list' }, project.tags.map(tag => {
        const color = el('select', { name: `tagColor-${tag.id}`, 'aria-label': t('project.tag_color', { tag: tag.name }) },
          TAG_COLORS.map(color => el('option', { value: color.value }, t(color.i18nKey))));
        color.value = tag.color;
        color.addEventListener('change', () => this.handlers.onUpdateTag?.(tag.id, { color: color.value }));
        return el('li', {}, el('span', { class: `tag-chip tag-${tag.color}`, 'data-content': '' }, tag.name), color);
      })));
  }

  activitySection(project) {
    if (!project.recentActivities.length) return null;
    return el('section', { class: 'panel-section activity-section' }, el('h3', {}, t('project.activity')),
      el('ol', { class: 'activity-list', role: 'list' }, project.recentActivities.map(activity => el('li', {},
        el('span', { class: 'activity-who', 'data-content': '' }, activity.actor?.email ?? t('activity.someone')), ' ',
        el('span', {}, activityText(activity)), ' ',
        el('time', { class: 'muted', datetime: activity.createdAt }, formatRelativeTime(activity.createdAt))))));
  }

  scheduleSection(project, node) {
    const start = el('input', { name: 'plannedStartOn', type: 'date' }); start.value = node.plannedStartOn ?? '';
    const end = el('input', { name: 'plannedEndOn', type: 'date' }); end.value = node.plannedEndOn ?? '';
    if (project.plannedStartOn) { start.min = project.plannedStartOn; end.min = project.plannedStartOn; }
    if (project.plannedEndOn) { start.max = project.plannedEndOn; end.max = project.plannedEndOn; }
    // Dates are saved as a pair; filling one side defaults the other to the same day.
    const commit = () => {
      let from = start.value; let to = end.value;
      if (from && !to) to = from;
      if (to && !from) from = to;
      if (from && to && to < from) to = from;
      this.handlers.onUpdateNode?.(node.id, { plannedStartOn: from || null, plannedEndOn: to || null });
    };
    start.addEventListener('change', commit); end.addEventListener('change', commit);
    const window = formatRange(project.plannedStartOn, project.plannedEndOn) || t('schedule.unset');
    const warning = outsideProjectWindow(project, node) ? el('p', { class: 'warning', role: 'status' }, t('schedule.outside_window', { window })) : null;
    return el('fieldset', { class: 'panel-section date-pair' }, el('legend', {}, t('schedule.heading')), field(t('schedule.start'), start), field(t('schedule.end'), end), warning,
      node.isScheduled ? el('button', { type: 'button', class: 'btn link', onclick: () => this.handlers.onUpdateNode?.(node.id, { plannedStartOn: null, plannedEndOn: null }) }, t('schedule.clear')) : null);
  }

  effortSection(node) {
    if (node.isFixedFee) {
      return el('section', { class: 'panel-section' }, el('h3', {}, t('effort.heading')), el('p', { class: 'hint' }, t('effort.fixed_fee')));
    }
    const unit = node.effortUnit;
    const input = el('input', { name: 'effort', type: 'number', min: '0', step: unit.value === 'PER_HOUR' ? '0.25' : '1', inputmode: 'decimal' });
    input.value = node.effortInput || (unit.value === 'PER_USE' ? '1' : '');
    input.addEventListener('change', () => {
      if (input.value === '') return this.handlers.onUpdateNode?.(node.id, { estimatedQuantity: null, estimatedQuantityUnit: null });
      const value = Number(input.value);
      if (!(value >= 0)) return this.handlers.onError?.(t('effort.not_negative'));
      this.handlers.onUpdateNode?.(node.id, { estimatedQuantity: String(unit.fromInput(value)), estimatedQuantityUnit: unit.quantityUnit });
    });
    return el('section', { class: 'panel-section' }, el('h3', {}, t('effort.heading')),
      field(t(unit.effortKey), input, unit.value === 'PER_USE' && !node.effortInput ? t('effort.single_use') : null));
  }

  costSection(project, node, type) {
    const estimate = el('p', { class: `estimate${node.estimate?.status === 'PRICED' ? '' : ' missing'}` }, el('span', {}, t('estimate.label')), ' ', el('strong', {}, node.estimatedCost ?? '—'));
    if (node.costPolicy === 'standard') {
      return el('section', { class: 'panel-section' }, el('h3', {}, t('cost.standard_heading')),
        el('div', { class: 'readonly-rate' }, node.rate ? formatRate(node.rate) : t('cost.standard_none')),
        el('p', { class: 'hint' }, node.rate?.version ? t('cost.pinned_version', { version: node.rate.version }) : t('cost.standard_read_only')),
        el('button', { type: 'button', class: 'btn', onclick: () => this.handlers.onRefreshRate?.(node.id) }, t('cost.use_latest')),
        estimate);
    }
    const amount = el('input', { name: 'rateAmount', type: 'number', min: '0', step: 'any', required: true, inputmode: 'decimal' });
    amount.value = node.rate?.source === 'custom' ? node.rate.amount : '';
    // Only the units this component accepts: people are charged per hour or per project.
    const options = allowedRateUnits(type);
    const unit = el('select', { name: 'rateUnit' }, options.map(option => el('option', { value: option.value }, unitLabel(option))));
    const preferred = [node.rate?.unit, node.type.defaultRateUnit].find(value => options.some(option => option.value === value));
    unit.value = preferred ?? options[0]?.value ?? '';
    const hint = el('p', { class: 'hint', hidden: !rateUnit(unit.value)?.fixedFee }, t('cost.fixed_fee_hint'));
    unit.addEventListener('change', () => { hint.hidden = !rateUnit(unit.value)?.fixedFee; });
    const currency = currencyInput('rateCurrency', node.rate?.currency ?? project.currency ?? 'USD');
    const form = el('form', { class: 'cost-form', onsubmit: event => {
      event.preventDefault();
      if (!isCurrency(currency.value.toUpperCase())) return this.handlers.onError?.(t('message.unknown_currency', { code: currency.value }));
      this.handlers.onSetCost?.(node.id, { amount: amount.value, unit: unit.value, currency: currency.value.toUpperCase() });
    } },
      el('div', { class: 'cost-row' }, field(t('cost.amount'), amount), field(t('cost.unit'), unit), field(t('cost.currency'), currency)), hint,
      el('button', { type: 'submit', class: 'btn primary' }, node.rate ? t('cost.update') : t('cost.set')));
    return el('section', { class: 'panel-section' }, el('h3', {}, t('cost.editable_heading')), form, estimate);
  }

  // Material resources: items with a unit cost and quantity, added to the element's cost.
  materialsSection(project, node) {
    const editing = this.editingMaterial?.nodeId === node.id ? node.materials.find(m => m.id === this.editingMaterial.materialId) : null;
    const rows = node.materials.map(material => material === editing ? this.materialForm(project, node, material) : el('li', { class: 'material' },
      el('div', { class: 'material-main' }, el('strong', { 'data-content': '' }, material.title),
        el('span', { class: 'material-cost' }, t('materials.line', {
          quantity: formatNumber(Number(material.quantity), { maximumFractionDigits: 6 }),
          unitCost: formatAmount(Number(material.unitCost), material.currency) }), ' ', el('strong', {}, formatAmount(Number(material.cost), material.currency)))),
      material.description ? el('p', { class: 'hint', 'data-content': '' }, material.description) : null,
      el('div', { class: 'material-actions' },
        el('button', { type: 'button', class: 'btn link', onclick: () => { this.editingMaterial = { nodeId: node.id, materialId: material.id }; this.rerender(); } }, t('common.edit')),
        el('button', { type: 'button', class: 'btn link danger-link', onclick: () => this.handlers.onRemoveMaterial?.(node.id, material.id) }, t('common.remove')))));
    const total = node.materialTotals.map(item => formatAmount(item.amount, item.currency)).join(' + ');
    return el('section', { class: 'panel-section materials' },
      el('h3', {}, node.materials.length ? tn('materials.heading_count', node.materials.length) : t('materials.heading')),
      node.materials.length ? el('ul', { class: 'material-list', role: 'list' }, rows) : el('p', { class: 'hint' }, t('materials.empty')),
      node.materials.length ? el('p', { class: 'estimate' }, el('span', {}, t('materials.total')), ' ', el('strong', {}, total)) : null,
      editing ? null : this.materialForm(project, node, null));
  }

  materialForm(project, node, material) {
    const title = el('input', { name: material ? 'materialTitleEdit' : 'materialTitle', required: true, maxlength: '200', placeholder: t('materials.title_example') });
    const description = el('textarea', { name: material ? 'materialDescriptionEdit' : 'materialDescription', rows: '2', maxlength: '2000' });
    const quantity = el('input', { name: material ? 'materialQuantityEdit' : 'materialQuantity', type: 'number', min: '0', step: 'any', required: true, inputmode: 'decimal' });
    // Any precision: the server keeps six decimals (e.g. 0.0035 per item).
    const unitCost = el('input', { name: material ? 'materialUnitCostEdit' : 'materialUnitCost', type: 'number', min: '0', step: 'any', required: true, inputmode: 'decimal' });
    const currency = currencyInput(material ? 'materialCurrencyEdit' : 'materialCurrency', '');
    title.value = material?.title ?? ''; description.value = material?.description ?? '';
    quantity.value = material ? String(Number(material.quantity)) : '1';
    unitCost.value = material ? String(Number(material.unitCost)) : '';
    currency.value = material?.currency ?? project.currency ?? 'USD';
    const values = () => ({ title: title.value.trim(), description: description.value.trim() || null, quantity: quantity.value, unitCost: unitCost.value, currency: currency.value.toUpperCase() });
    const form = el('form', { class: 'material-form', onsubmit: event => {
      event.preventDefault();
      if (!isCurrency(currency.value.toUpperCase())) return this.handlers.onError?.(t('message.unknown_currency', { code: currency.value }));
      if (material) { this.editingMaterial = null; this.handlers.onUpdateMaterial?.(node.id, material.id, values()); }
      else this.handlers.onAddMaterial?.(node.id, values());
    } },
      field(material ? t('materials.title') : t('materials.add_heading'), title), field(t('materials.description'), description),
      el('div', { class: 'cost-row' }, field(t('materials.quantity'), quantity), field(t('materials.unit_cost'), unitCost), field(t('cost.currency'), currency)),
      el('div', { class: 'button-row' },
        el('button', { type: 'submit', class: 'btn primary' }, material ? t('materials.save') : t('materials.add')),
        material ? el('button', { type: 'button', class: 'btn', onclick: () => { this.editingMaterial = null; this.rerender(); } }, t('common.cancel')) : null));
    return material ? el('li', { class: 'material editing' }, form) : form;
  }

  rerender() { if (this.lastArgs) this.render(this.lastArgs, { force: true }); }

  // Everything a panel shows, as text: it is rebuilt only when this changes.
  signatureFor(key, project, selection, catalog) {
    if (!project) return `${key}|${currentLocale()}`;
    const shared = [key, currentLocale(), project.currency, project.plannedStartOn, project.plannedEndOn, project.myRole, project.members, project.tags,
      catalog === this.signedCatalog ? 'same-catalog' : Math.random()];
    this.signedCatalog = catalog;
    let subject;
    const node = selection?.kind === 'node' ? project.findNode(selection.id) : null;
    const connection = selection?.kind === 'edge' ? project.findConnection(selection.id) : null;
    // Signed like the panel render() will actually show (a vanished selection shows the project).
    if (node) subject = [node, this.editingMaterial];
    else if (connection) {
      subject = [connection, connection && project.findNode(connection.fromNodeId)?.label, connection && project.findNode(connection.toNodeId)?.label];
    } else subject = [project.name, project.description, project.estimate, project.exchangeRates, project.team, project.ownedByMe, project.recentActivities, this.teams, project.nodes.length, project.nodes.filter(node => node.kind === 'HUMAN').length, project.nodes.filter(node => node.kind === 'AGENTIC').length];
    return JSON.stringify([...shared, ...subject]);
  }

  edgePanel(project, connection) {
    const from = project.findNode(connection.fromNodeId); const to = project.findNode(connection.toNodeId);
    const type = el('select', { name: 'connectionType' }, CONNECTION_TYPES.map(option => el('option', { value: option.value }, connectionLabel(option))));
    type.value = connection.type;
    type.addEventListener('change', () => this.handlers.onUpdateConnection?.(connection.id, { type: type.value }));
    const fromName = from?.label ?? t('connection.the_source'); const toName = to?.label ?? t('connection.the_target');
    const dependency = el('fieldset', { class: 'panel-section dependency' }, el('legend', {}, t('connection.timing')),
      DEPENDENCIES.map(option => el('label', { class: 'radio' },
        el('input', { type: 'radio', name: 'dependency', value: option.value, checked: (connection.dependency ?? 'CONCURRENT') === option.value,
          onchange: () => this.handlers.onUpdateConnection?.(connection.id, { dependency: option.value }) }),
        el('span', {}, el('strong', {}, t(option.i18nKey)), el('small', { 'data-content': '' }, t(option.describeKey, { from: fromName, to: toName }))))));
    return [
      el('h2', {}, t('connection.heading')),
      el('p', { class: 'connection-ends', 'data-content': '' }, el('strong', {}, from?.label ?? '?'), ' → ', el('strong', {}, to?.label ?? '?')),
      field(t('connection.type'), type),
      dependency,
      // Server messages (like schedule conflicts) arrive already in the user's language.
      connection.scheduleConflict ? el('p', { class: 'warning', role: 'status', 'data-content': '' }, `⚠ ${connection.scheduleConflict}.`) : null,
      el('div', { class: 'panel-actions' }, el('button', { type: 'button', class: 'btn danger', onclick: () => this.handlers.onDeleteConnection?.(connection.id) }, t('connection.delete')))
    ];
  }
}

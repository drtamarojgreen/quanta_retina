import { costPolicy, formatRate, groupCatalog, groupLabel, kindLabel } from '../models/catalog.js';
import { currentLocale, t } from '../i18n/i18n.js';
import { el, replaceChildren } from './dom.js';

const POLICY_BADGES = {
  standard: { i18nKey: 'badge.standard', titleKey: 'badge.standard_title' },
  editable: { i18nKey: 'badge.editable', titleKey: 'badge.editable_title' },
  none: null
};

export function policyBadge(policy) {
  const badge = POLICY_BADGES[policy];
  return badge ? el('span', { class: `cost-badge ${policy}`, title: t(badge.titleKey) }, t(badge.i18nKey)) : null;
}

// Grouped component palette. Click (or Enter) adds a component; drag drops it onto the canvas.
export class PaletteView {
  constructor(root, tooltip) {
    this.root = root; this.tooltip = tooltip; this.handlers = {}; this.types = [];
    this.search = el('input', { type: 'search', class: 'palette-search', oninput: () => this.renderGroups() });
    this.groups = el('div', { class: 'palette-groups' });
    replaceChildren(this.root, this.search, this.groups);
    this.groups.addEventListener('click', event => {
      const item = event.target.closest('[data-type-key]');
      if (!item) return;
      this.tooltip.hide();
      this.handlers.onAdd?.(item.dataset.typeKey);
    });
    this.groups.addEventListener('dragstart', event => {
      const item = event.target.closest('[data-type-key]');
      if (!item) return;
      event.dataTransfer.setData('application/x-quanta-type', item.dataset.typeKey);
      event.dataTransfer.effectAllowed = 'copy';
      this.tooltip.hide();
    });
    this.groups.addEventListener('pointerover', event => {
      const item = event.target.closest('[data-type-key]');
      const type = item && this.types.find(t => t.key === item.dataset.typeKey);
      if (!type) return;
      const policy = costPolicy(type);
      const cost = policy === 'standard' ? t('palette.tooltip_standard', { rate: formatRate(type.currentStandardRate) ?? t('palette.not_published') })
        : policy === 'editable' ? t('palette.tooltip_editable') : t('palette.tooltip_annotation');
      this.tooltip.show(event, type.label, `${kindLabel(type.resourceKind)} · ${cost}`, type.description);
    });
    this.groups.addEventListener('pointermove', event => this.tooltip.move(event));
    this.groups.addEventListener('pointerout', event => { if (!event.relatedTarget?.closest?.('[data-type-key]')) this.tooltip.hide(); });
  }

  bind(handlers) { this.handlers = handlers; }

  // Rebuilt only when the catalog, its language, or whether it is enabled changes: the page
  // re-renders after every edit, and rebuilding would reset the list's scroll under the pointer.
  render(types, { enabled }) {
    const key = `${currentLocale()}|${enabled}`;
    if (types === this.types && key === this.renderedKey) return;
    this.types = types; this.enabled = enabled; this.renderedKey = key;
    this.renderGroups();
  }

  renderGroups() {
    this.search.placeholder = t('palette.filter'); this.search.setAttribute('aria-label', t('palette.filter'));
    const term = this.search.value.trim().toLowerCase();
    const visible = this.types.filter(type => !term || type.label.toLowerCase().includes(term) || type.key.includes(term));
    const groups = groupCatalog(visible);
    replaceChildren(this.groups,
      ...groups.map(group => el('section', { class: 'palette-group' },
        el('h3', {}, groupLabel(group.name), el('span', { class: 'group-count' }, String(group.items.length))),
        el('ul', { role: 'list' }, group.items.map(type => el('li', {},
          el('button', {
            type: 'button', class: `palette-item kind-${type.resourceKind.toLowerCase()}`, draggable: this.enabled ? 'true' : 'false',
            disabled: !this.enabled, dataset: { typeKey: type.key }, 'aria-label': t('palette.add', { name: type.label })
          }, el('span', { class: 'kind-dot', 'aria-hidden': 'true' }), el('span', { class: 'palette-label', 'data-content': '' }, type.label), policyBadge(costPolicy(type)))))))),
      groups.length === 0 ? el('p', { class: 'muted' }, this.types.length ? t('palette.no_match') : t('palette.sign_in')) : null
    );
  }
}

import { STANDARD_RATE_UNITS } from '../models/catalog.js';
import { CURRENCY_CODES } from '../models/currencies.js';
import { LANGUAGE_NAMES, SUPPORTED_LOCALES, currentLocale, formatMoney, t } from '../i18n/i18n.js';
import { el, replaceChildren } from './dom.js';

// Example projects mixing agentic, human, and logistical work (public/examples).
export const EXAMPLES = [
  { file: 'customer-support-center.json', i18nKey: 'project.example.customer_support' },
  { file: 'smart-intersection.json', i18nKey: 'project.example.smart_intersection' },
  { file: 'international-service-hubs.json', i18nKey: 'project.example.international_hubs' }
];

const ROLES = { member: { i18nKey: 'roles.member' }, admin: { i18nKey: 'roles.admin' }, executor: { i18nKey: 'roles.executor' } };
const roleLabel = role => (ROLES[role] ? t(ROLES[role].i18nKey) : role);

const totalsText = totals => totals.map(total => formatMoney(Number(total.amount), total.currency)).join(' · ');

// Page chrome around the designer: session, project list, tabs, messages, and summary.
export class PageView {
  constructor(doc = document) {
    this.doc = doc; this.handlers = {};
    this.session = doc.querySelector('#session'); this.projectPanel = doc.querySelector('#project-panel');
    this.status = doc.querySelector('#message'); this.summary = doc.querySelector('#summary');
    this.tabs = [...doc.querySelectorAll('[data-tab]')]; this.panes = { graph: doc.querySelector('#graph-pane'), timeline: doc.querySelector('#timeline-pane'), tasks: doc.querySelector('#tasks-pane') };
    this.projectLabel = doc.querySelector('#project-label');
    this.language = doc.querySelector('#language-select');
    for (const tab of this.tabs) tab.addEventListener('click', () => this.handlers.onTab?.(tab.dataset.tab));
    doc.querySelector('#zoom-in').addEventListener('click', () => this.handlers.onZoom?.(1.2));
    doc.querySelector('#zoom-out').addEventListener('click', () => this.handlers.onZoom?.(1 / 1.2));
    doc.querySelector('#zoom-fit').addEventListener('click', () => this.handlers.onFit?.());
    // Suggestions for every currency field (<input list="currency-codes">).
    doc.body.append(el('datalist', { id: 'currency-codes' }, CURRENCY_CODES.map(code => el('option', { value: code }))));
    replaceChildren(this.language, SUPPORTED_LOCALES.map(code => el('option', { value: code, lang: code, 'data-content': '' }, LANGUAGE_NAMES[code])));
    this.language.addEventListener('change', () => this.handlers.onLanguage?.(this.language.value));
    doc.addEventListener('keydown', event => {
      if (event.key !== 'Delete' && event.key !== 'Backspace') return;
      if (event.target.closest?.('input, textarea, select, [contenteditable="true"]')) return;
      event.preventDefault();
      this.handlers.onDeleteKey?.();
    });
  }

  bind(handlers) { this.handlers = handlers; }

  // Each language is named in itself (an endonym), so the names are content, not chrome.
  setBusy(busy) { this.doc.body.toggleAttribute('aria-busy', busy); }

  renderLanguage() { if (SUPPORTED_LOCALES.includes(currentLocale())) this.language.value = currentLocale(); }

  message(text, kind = 'info') {
    clearTimeout(this.messageTimer);
    this.status.textContent = text; this.status.dataset.kind = kind; this.status.hidden = !text;
    if (kind === 'info' && text) this.messageTimer = setTimeout(() => { this.status.hidden = true; }, 5000);
  }

  renderSession(user) {
    if (user) {
      replaceChildren(this.session,
        el('span', { class: 'session-user', 'data-content': '' }, user.email), el('span', { class: 'session-role' }, roleLabel(user.role)),
        el('button', { type: 'button', class: 'btn ghost', id: 'teams-button', onclick: () => this.handlers.onTeams?.() }, t('teams.button')),
        el('button', { type: 'button', class: 'btn ghost', onclick: () => this.handlers.onSignOut?.() }, t('session.sign_out')));
      return;
    }
    const email = el('input', { name: 'email', type: 'email', placeholder: t('session.email'), autocomplete: 'username', required: true, 'aria-label': t('session.email') });
    const password = el('input', { name: 'password', type: 'password', placeholder: t('session.password'), autocomplete: 'current-password', required: true, minlength: '8', 'aria-label': t('session.password') });
    // The clicked button decides the action: FormData would not include the submitter.
    const form = el('form', { id: 'login-form', onsubmit: event => {
      event.preventDefault();
      const action = event.submitter?.value === 'signup' ? 'onSignUp' : 'onSignIn';
      this.handlers[action]?.(email.value.trim(), password.value);
    } }, email, password,
      el('button', { type: 'submit', class: 'btn primary', value: 'login' }, t('session.sign_in')),
      el('button', { type: 'submit', class: 'btn ghost', value: 'signup' }, t('session.create_account')));
    replaceChildren(this.session, form);
  }

  renderProjects(projects, currentId, { signedIn, isAdmin, catalog }) {
    if (!signedIn) { replaceChildren(this.projectPanel, el('h2', {}, t('project.heading')), el('p', { class: 'muted' }, t('project.sign_in_first'))); return; }
    const select = el('select', { id: 'project-list', 'aria-label': t('project.open'), onchange: () => { if (select.value) this.handlers.onOpenProject?.(select.value); } },
      el('option', { value: '' }, projects.length ? t('project.choose') : t('project.none_saved')),
      projects.map(project => el('option', { value: project.id, 'data-content': '' }, project.team ? `${project.name} · ${project.team.name}` : project.name)));
    select.value = currentId ?? '';
    const name = el('input', { name: 'name', placeholder: t('project.new_name'), 'aria-label': t('project.new_name'), maxlength: '200' });
    const file = el('input', { type: 'file', accept: 'application/json,.json', hidden: true, onchange: async () => {
      const chosen = file.files[0]; file.value = '';
      if (chosen) this.handlers.onImport?.(await chosen.text());
    } });
    replaceChildren(this.projectPanel, [
      el('h2', {}, t('project.heading')),
      select,
      el('form', { class: 'inline-form', onsubmit: event => { event.preventDefault(); this.handlers.onCreateProject?.(name.value.trim()); name.value = ''; } },
        name, el('button', { type: 'submit', class: 'btn primary' }, t('project.new'))),
      this.examplePicker(),
      el('div', { class: 'button-row' },
        el('button', { type: 'button', class: 'btn', onclick: () => file.click(), title: t('project.import_hint') }, t('project.import')),
        el('button', { type: 'button', class: 'btn', disabled: !currentId, onclick: () => this.handlers.onExport?.() }, t('project.export')), file),
      isAdmin ? this.adminRateForm(catalog) : null]);
  }

  examplePicker() {
    const picker = el('select', { id: 'example-list', 'aria-label': t('project.examples'), onchange: () => {
      if (picker.value) this.handlers.onLoadExample?.(picker.value);
      picker.value = '';
    } }, el('option', { value: '' }, t('project.examples')), EXAMPLES.map(example => el('option', { value: example.file }, t(example.i18nKey))));
    return picker;
  }

  adminRateForm(catalog) {
    const type = el('select', { name: 'type', required: true, 'aria-label': t('admin.component') },
      catalog.filter(item => item.isQuanta).map(item => el('option', { value: item.key, 'data-content': '' }, item.label)));
    const amount = el('input', { name: 'amount', type: 'number', min: '0', step: '0.000001', placeholder: t('cost.amount'), required: true, 'aria-label': t('cost.amount') });
    const unit = el('select', { name: 'unit', 'aria-label': t('cost.unit') }, STANDARD_RATE_UNITS.map(option => el('option', { value: option.value }, t(option.i18nKey))));
    const currency = el('input', { name: 'currency', value: 'USD', maxlength: '3', required: true, 'aria-label': t('cost.currency') });
    const effective = el('input', { name: 'effectiveAt', type: 'datetime-local', step: '1', required: true, 'aria-label': t('admin.effective_from') });
    const soon = new Date(Date.now() + 60_000); soon.setMinutes(soon.getMinutes() - soon.getTimezoneOffset());
    effective.value = soon.toISOString().slice(0, 19);
    const note = el('input', { name: 'changeNote', placeholder: t('admin.change_note'), 'aria-label': t('admin.change_note') });
    return el('details', { class: 'admin-panel' }, el('summary', {}, t('admin.publish_heading')),
      el('form', { class: 'stack-form', onsubmit: event => {
        event.preventDefault();
        this.handlers.onPublishRate?.({ nodeTypeKey: type.value, amount: amount.value, unit: unit.value, currency: currency.value, effectiveAt: new Date(effective.value).toISOString(), changeNote: note.value.trim() });
      } }, type, el('div', { class: 'cost-row' }, amount, unit, currency), effective, note, el('button', { type: 'submit', class: 'btn primary' }, t('admin.publish'))));
  }

  renderTabs(active, project) {
    for (const tab of this.tabs) tab.setAttribute('aria-selected', String(tab.dataset.tab === active));
    for (const [name, pane] of Object.entries(this.panes)) pane.hidden = name !== active;
    this.projectLabel.textContent = project ? project.name : t('project.none_open');
    if (project) this.projectLabel.setAttribute('data-content', ''); else this.projectLabel.removeAttribute('data-content');
  }

  renderSummary(project) {
    if (!project) { replaceChildren(this.summary); return; }
    const estimate = project.estimate ?? { totals: [], unpricedNodeCount: 0, pricedNodeCount: 0 };
    const actuals = project.resourceUsageTotals ?? [];
    replaceChildren(this.summary,
      el('span', {}, el('strong', {}, t('summary.estimate')), ' ', estimate.totals.length ? totalsText(estimate.totals) : t('summary.no_priced')),
      // Several currencies: their sum in the project's currency, or which rates it still needs.
      project.foreignCurrencies?.length && estimate.convertedTotal
        ? el('span', { class: 'converted' }, t('summary.converted', { amount: formatMoney(Number(estimate.convertedTotal.amount), estimate.convertedTotal.currency) })) : null,
      estimate.missingExchangeRates?.length
        ? el('span', { class: 'warning' }, t('summary.missing_rates', { currencies: estimate.missingExchangeRates.join(', '), currency: project.currency })) : null,
      estimate.materialTotals?.length ? el('span', {}, el('strong', {}, t('summary.materials')), ' ', totalsText(estimate.materialTotals)) : null,
      el('span', {}, t('summary.counts', { priced: estimate.pricedNodeCount, unpriced: estimate.unpricedNodeCount })),
      el('span', {}, el('strong', {}, t('summary.actual_usage')), ' ', actuals.length ? totalsText(actuals) : t('summary.none_recorded')));
  }

  // A modal listing every problem, e.g. why an import was cancelled. Returns once closed.
  showErrorDialog(title, message, details = []) {
    const dialog = this.doc.querySelector('#error-dialog');
    dialog.querySelector('h2').textContent = title;
    dialog.querySelector('.dialog-message').textContent = message;
    replaceChildren(dialog.querySelector('.dialog-details'), details.map(detail => el('li', {}, detail)));
    dialog.querySelector('.dialog-details').hidden = details.length === 0;
    dialog.showModal();
    dialog.querySelector('button').focus();
    return new Promise(resolve => dialog.addEventListener('close', resolve, { once: true }));
  }

  download(filename, text) {
    const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    const link = el('a', { href: url, download: filename });
    this.doc.body.append(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

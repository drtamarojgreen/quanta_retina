import { currentLocale, formatNumber, t, tn } from '../i18n/i18n.js';
import { formatRange } from '../models/timeline.js';
import { TASK_STATUSES, initials, parseTagNames, taskPriorityLabel, taskStatusLabel } from '../models/tasks.js';
import { el, replaceChildren } from './dom.js';

const COLUMNS = [{ i18nKey: 'tasks.col_task' }, { i18nKey: 'tasks.col_project' }, { i18nKey: 'tasks.col_status' }, { i18nKey: 'tasks.col_priority' },
  { i18nKey: 'tasks.col_assignee' }, { i18nKey: 'tasks.col_dates' }, { i18nKey: 'tasks.col_tags' }];

// Every task (element) across the projects the person can open, filtered by text, status,
// tag, assignee, or the open project, most pressing first. Choosing one opens its project.
export class TasksView {
  constructor(root) { this.root = root; this.handlers = {}; this.form = null; }

  bind(handlers) { this.handlers = handlers; }

  render({ page, filters, project, signedIn }) {
    if (!signedIn) { this.form = null; replaceChildren(this.root, el('p', { class: 'muted pad' }, t('tasks.sign_in'))); return; }
    // The filter form is built once and kept, so typing in it is never interrupted by results.
    if (!this.form || this.formLocale !== currentLocale()) {
      this.form = this.filterForm(filters); this.formLocale = currentLocale();
      this.results = el('div', { class: 'task-results', 'aria-live': 'polite' });
      replaceChildren(this.root, el('header', { class: 'tasks-head' }, el('h2', {}, t('tasks.heading')), el('p', { class: 'muted' }, t('tasks.intro'))), this.form, this.results);
    }
    this.form.elements.thisProject.disabled = !project;
    replaceChildren(this.results, page ? this.table(page) : el('p', { class: 'muted' }, t('tasks.loading')));
  }

  filterForm(filters) {
    const search = el('input', { name: 'search', type: 'search', placeholder: t('tasks.search_placeholder'), 'aria-label': t('tasks.search') }); search.value = filters.search;
    const tags = el('input', { name: 'tagNames', placeholder: t('tasks.tags_placeholder'), 'aria-label': t('tasks.tags') }); tags.value = filters.tagNames.join(', ');
    const statuses = TASK_STATUSES.map(status => {
      const box = el('input', { type: 'checkbox', name: 'status', value: status.value }); box.checked = filters.statuses.includes(status.value);
      return el('label', { class: 'check' }, box, ` ${t(status.i18nKey)}`);
    });
    const mine = el('input', { type: 'checkbox', name: 'assignedToMe' }); mine.checked = filters.assignedToMe;
    const here = el('input', { type: 'checkbox', name: 'thisProject' }); here.checked = filters.thisProject;
    const form = el('form', { class: 'task-filters', onsubmit: event => { event.preventDefault(); this.apply(); } },
      search, tags,
      el('fieldset', { class: 'status-filter' }, el('legend', {}, t('tasks.status')), statuses),
      el('label', { class: 'check' }, mine, ` ${t('tasks.assigned_to_me')}`),
      el('label', { class: 'check' }, here, ` ${t('tasks.this_project')}`),
      el('button', { type: 'submit', class: 'btn primary' }, t('tasks.apply')));
    form.addEventListener('change', event => { if (event.target.type === 'checkbox') this.apply(); });
    return form;
  }

  apply() {
    const form = this.form.elements;
    this.handlers.onFilter?.({
      search: form.search.value.trim(), tagNames: parseTagNames(form.tagNames.value),
      statuses: [...this.form.querySelectorAll('input[name=status]:checked')].map(box => box.value),
      assignedToMe: form.assignedToMe.checked, thisProject: form.thisProject.checked && !form.thisProject.disabled
    });
  }

  table(page) {
    if (!page.tasks.length) return el('p', { class: 'empty-plan' }, t('tasks.none'));
    return el('div', {},
      el('p', { class: 'task-count' }, tn('tasks.count', page.totalCount)),
      el('div', { class: 'table-wrap' }, el('table', { class: 'task-table' },
        el('thead', {}, el('tr', {}, COLUMNS.map(column => el('th', { scope: 'col' }, t(column.i18nKey))))),
        el('tbody', {}, page.tasks.map(task => el('tr', { class: task.taskStatus === 'DONE' ? 'done' : '' },
          el('th', { scope: 'row' }, el('button', { type: 'button', class: 'btn link task-open', 'data-content': '', onclick: () => this.handlers.onOpenTask?.(task) }, task.title || task.type.label)),
          el('td', { 'data-content': '' }, task.workflow.name),
          el('td', {}, el('span', { class: `status-chip status-${task.taskStatus.toLowerCase()}` }, taskStatusLabel(task.taskStatus))),
          el('td', {}, taskPriorityLabel(task.taskPriority)),
          el('td', {}, task.assignee ? el('span', { title: task.assignee.email, 'data-content': '' }, el('span', { class: 'assignee-chip', 'aria-hidden': 'true' }, initials(task.assignee.email)), ` ${task.assignee.email}`) : el('span', { class: 'muted' }, t('task.unassigned'))),
          el('td', {}, task.plannedStartOn ? formatRange(task.plannedStartOn, task.plannedEndOn) : el('span', { class: 'muted' }, t('schedule.not_scheduled'))),
          el('td', {}, task.tags.map(tag => el('span', { class: `tag-chip tag-${tag.color}`, 'data-content': '' }, tag.name)))))))),
      page.tasks.length < page.totalCount
        ? el('button', { type: 'button', class: 'btn', onclick: () => this.handlers.onMore?.() }, t('tasks.more', { shown: formatNumber(page.tasks.length), total: formatNumber(page.totalCount) }))
        : null);
  }
}

import { t } from '../i18n/i18n.js';

// Task details shared by the canvas, the properties panel, and the task list.
export const TASK_STATUSES = [
  { value: 'NOT_STARTED', i18nKey: 'task.status.not_started' },
  { value: 'IN_PROGRESS', i18nKey: 'task.status.in_progress' },
  { value: 'BLOCKED', i18nKey: 'task.status.blocked' },
  { value: 'DONE', i18nKey: 'task.status.done' }
];

export const TASK_PRIORITIES = [
  { value: 'LOW', i18nKey: 'task.priority.low' },
  { value: 'NORMAL', i18nKey: 'task.priority.normal' },
  { value: 'HIGH', i18nKey: 'task.priority.high' },
  { value: 'URGENT', i18nKey: 'task.priority.urgent' }
];

export const TEAM_ROLES = [
  { value: 'OWNER', i18nKey: 'teams.role.owner' },
  { value: 'EDITOR', i18nKey: 'teams.role.editor' },
  { value: 'VIEWER', i18nKey: 'teams.role.viewer' }
];

// Must match Tag::COLORS on the server.
export const TAG_COLORS = [
  { value: 'slate', i18nKey: 'tag_color.slate' }, { value: 'blue', i18nKey: 'tag_color.blue' },
  { value: 'green', i18nKey: 'tag_color.green' }, { value: 'amber', i18nKey: 'tag_color.amber' },
  { value: 'red', i18nKey: 'tag_color.red' }, { value: 'purple', i18nKey: 'tag_color.purple' },
  { value: 'teal', i18nKey: 'tag_color.teal' }, { value: 'pink', i18nKey: 'tag_color.pink' }
];

const labelFrom = list => value => { const item = list.find(entry => entry.value === value); return item ? t(item.i18nKey) : value; };
export const taskStatusLabel = labelFrom(TASK_STATUSES);
export const taskPriorityLabel = labelFrom(TASK_PRIORITIES);
export const teamRoleLabel = labelFrom(TEAM_ROLES);

// Two letters for an avatar chip, from the part of an email before the @.
export function initials(email) {
  const parts = String(email ?? '').split('@')[0].split(/[._-]+/).filter(Boolean);
  return ((parts[0]?.[0] ?? '') + (parts[1]?.[0] ?? parts[0]?.[1] ?? '')).toUpperCase() || '?';
}

// Parses a comma-separated tag field into clean, distinct names (first spelling wins).
export function parseTagNames(text) {
  const seen = new Set();
  return String(text ?? '').split(',').map(name => name.replace(/\s+/g, ' ').trim()).filter(name => {
    const key = name.toLowerCase();
    if (!name || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

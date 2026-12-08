import { t } from '../i18n/i18n.js';

// What an activity says happened, e.g. "renamed or edited element “Survey”". One key per
// subject and action the server records (see WorkflowActivity::SUBJECTS).
const KEYS = {
  'element:created': { i18nKey: 'activity.element_created' }, 'element:updated': { i18nKey: 'activity.element_updated' }, 'element:removed': { i18nKey: 'activity.element_removed' },
  'connection:created': { i18nKey: 'activity.connection_created' }, 'connection:updated': { i18nKey: 'activity.connection_updated' }, 'connection:removed': { i18nKey: 'activity.connection_removed' },
  'project:created': { i18nKey: 'activity.project_created' }, 'project:updated': { i18nKey: 'activity.project_updated' },
  'exchange_rate:updated': { i18nKey: 'activity.exchange_rate_updated' }, 'exchange_rate:removed': { i18nKey: 'activity.exchange_rate_removed' },
  'import:created': { i18nKey: 'activity.import_created' }, 'team:updated': { i18nKey: 'activity.team_updated' }
};

export function activityText(activity) {
  const entry = KEYS[`${activity.subjectType}:${activity.action}`];
  if (activity.subjectType === 'team' && !activity.subjectLabel) return t('activity.team_cleared');
  return entry ? t(entry.i18nKey, { label: activity.subjectLabel ?? '' }) : t('activity.other');
}

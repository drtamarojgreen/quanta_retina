// Connection types from the static demo designer. Dash patterns give each type a
// second, non-color cue; every edge is also labelled.
import { t } from '../i18n/i18n.js';

export const CONNECTION_TYPES = [
  { value: 'data_flow', i18nKey: 'connection.type.data_flow', color: '#1f9d55', dash: '' },
  { value: 'blue_flow', i18nKey: 'connection.type.blue_flow', color: '#0052cc', dash: '' },
  { value: 'purple_dashed', i18nKey: 'connection.type.purple_dashed', color: '#7c3aed', dash: '6 4' },
  { value: 'green_flow', i18nKey: 'connection.type.green_flow', color: '#15803d', dash: '4 4' },
  { value: 'orange_flow', i18nKey: 'connection.type.orange_flow', color: '#e8602c', dash: '' },
  { value: 'red_flow', i18nKey: 'connection.type.red_flow', color: '#c62828', dash: '2 3' },
  { value: 'resource_sharing', i18nKey: 'connection.type.resource_sharing', color: '#b7791f', dash: '8 4' },
  { value: 'review', i18nKey: 'connection.type.review', color: '#c62828', dash: '1 3' }
];

export const DEFAULT_CONNECTION_TYPE = 'data_flow';

export const connectionType = value => CONNECTION_TYPES.find(type => type.value === value) || CONNECTION_TYPES[0];
export const connectionLabel = type => t(type.i18nKey);

// Whether the source must finish before the target starts, or the two run at the same time.
export const DEPENDENCIES = [
  { value: 'FINISH_TO_START', i18nKey: 'dependency.finish_to_start', shortKey: 'dependency.finish_to_start_short', describeKey: 'dependency.finish_to_start_describe' },
  { value: 'CONCURRENT', i18nKey: 'dependency.concurrent', shortKey: 'dependency.concurrent_short', describeKey: 'dependency.concurrent_describe' }
];

export const dependency = value => DEPENDENCIES.find(item => item.value === value) || DEPENDENCIES[1];

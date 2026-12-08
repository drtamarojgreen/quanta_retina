import { test } from 'node:test';
import assert from 'node:assert/strict';
import { initials, parseTagNames, taskStatusLabel } from '../src/models/tasks.js';
import { activityText } from '../src/models/activity.js';
import { Workflow } from '../src/models/workflow.js';

const HUMAN = { key: 'researcher', label: 'Researcher', resourceKind: 'HUMAN' };
const node = (id, extra = {}) => ({ id, clientKey: id, type: HUMAN, title: id.toUpperCase(), ...extra });
const activity = (subjectId, actor, subjectType = 'element', action = 'updated') => ({ id: `${subjectId}-${actor}`, subjectId, subjectType, action, actor: { id: actor, email: `${actor}@example.test` }, createdAt: '2027-03-10T12:00:00Z' });

test('tag fields become clean, distinct names, first spelling winning', () => {
  assert.deepEqual(parseTagNames(' Phase  1, facilities,,PHASE 1 , Urgent '), ['Phase 1', 'facilities', 'Urgent']);
  assert.deepEqual(parseTagNames(''), []);
});

test('initials come from the name part of an email', () => {
  assert.deepEqual(['ana.lopez@example.test', 'ben@example.test', 'c_y-z@x.io', ''].map(initials), ['AL', 'BE', 'CY', '?']);
});

test('statuses and activities read in words', () => {
  assert.equal(taskStatusLabel('IN_PROGRESS'), 'In progress');
  assert.equal(activityText({ subjectType: 'element', action: 'removed', subjectLabel: 'Survey' }), 'deleted element “Survey”');
  assert.equal(activityText({ subjectType: 'team', action: 'updated', subjectLabel: null }), 'took the project out of its team');
  assert.equal(activityText({ subjectType: 'mystery', action: 'updated' }), 'changed the project');
});

test('teammates\' changes apply, but not echoes of one\'s own edits or elements still saving', () => {
  const project = new Workflow({ revision: 3, nodes: [node('a'), node('b'), node('c'), node('d')], connections: [{ id: 'c1', fromNodeId: 'a', toNodeId: 'b', type: 'data_flow' }] });
  const others = project.applyChanges({
    revision: 9,
    activities: [activity('a', 'ben'), activity('b', 'me'), activity('c', 'ben'), activity('d', 'ben', 'element', 'removed'), activity('c2', 'ben', 'connection', 'created')],
    nodes: [node('a', { title: 'Renamed by Ben' }), node('b', { title: 'My own echo' }), node('c', { title: 'Still saving here' })],
    removedNodeIds: ['d'], connections: [{ id: 'c2', fromNodeId: 'a', toNodeId: 'c', type: 'review' }], removedConnectionIds: []
  }, { me: 'me', busy: id => id === 'c' });
  assert.deepEqual(project.nodes.map(n => n.title), ['Renamed by Ben', 'B', 'C']);
  assert.deepEqual(project.connections.map(c => c.id), ['c1', 'c2']);
  assert.equal(project.revision, 9);
  assert.equal(others.length, 4);
  assert.deepEqual(project.recentActivities.map(a => a.subjectId), ['c2', 'd', 'c', 'b', 'a'], 'newest first');
});

test('a teammate\'s tag rename or recolor shows on every element carrying it', () => {
  const project = new Workflow({ nodes: [node('a', { tags: [{ id: 't1', name: 'urgent', color: 'slate' }] })], connections: [] });
  project.applyHeader({ name: 'Renamed project', tags: [{ id: 't1', name: 'Critical', color: 'red' }] });
  assert.equal(project.name, 'Renamed project');
  assert.deepEqual(project.nodes[0].tags, [{ id: 't1', name: 'Critical', color: 'red' }]);
});

test('only owners and editors can change a project', () => {
  assert.deepEqual(['OWNER', 'EDITOR', 'VIEWER'].map(myRole => new Workflow({ myRole, nodes: [], connections: [] }).canEdit), [true, true, false]);
});

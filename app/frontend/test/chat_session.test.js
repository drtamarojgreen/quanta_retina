import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ChatSession } from '../src/models/chat_session.js';

const memoryStorage = (initial = {}) => {
  const data = { ...initial };
  return { data, getItem: key => data[key] ?? null, setItem: (key, value) => { data[key] = value; }, removeItem: key => { delete data[key]; } };
};

test('restores, saves, and clears the signed-in user', () => {
  const storage = memoryStorage({ pq_user: JSON.stringify({ user_id: 'u1', token: 't1' }) });
  const session = new ChatSession(storage);
  assert.equal(session.token, 't1');
  session.save({ user_id: 'u2', token: 't2' });
  assert.equal(JSON.parse(storage.data.pq_user).token, 't2');
  session.clear();
  assert.equal(session.token, null);
  assert.equal(storage.data.pq_user, undefined);
});

test('survives corrupt or unavailable storage', () => {
  assert.equal(new ChatSession(memoryStorage({ pq_user: '{not json' })).user, null);
  const throwing = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); }, removeItem() { throw new Error('blocked'); } };
  const session = new ChatSession(throwing);
  session.save({ token: 'mem' });
  assert.equal(session.token, 'mem');
  session.clear();
  assert.equal(session.token, null);
});

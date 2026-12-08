import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ChatApiClient, ChatApiError } from '../src/models/chat_api_client.js';

function fakeFetch(responses) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    const { status = 200, body = null, contentType = 'application/json' } = responses.shift() ?? {};
    return { ok: status >= 200 && status < 300, status, statusText: 'Status', headers: { get: () => contentType }, json: async () => body };
  };
  return { calls, fetchImpl };
}

test('login posts the user code to /api/login', async () => {
  const { calls, fetchImpl } = fakeFetch([{ body: { user_id: 'u1', username: 'test', token: 'tok' } }]);
  const result = await new ChatApiClient({ fetchImpl }).login('TJG-1234-5678');
  assert.equal(calls[0].url, '/api/login');
  assert.equal(calls[0].init.method, 'POST');
  assert.deepEqual(JSON.parse(calls[0].init.body), { user_code: 'TJG-1234-5678' });
  assert.equal(calls[0].init.headers.Authorization, undefined);
  assert.deepEqual(result, { user_id: 'u1', username: 'test', token: 'tok' });
});

test('registerUser posts username and registration token to /api/users', async () => {
  const { calls, fetchImpl } = fakeFetch([{ body: { id: 'u1', username: 'test', user_code: 'TJG-1234-5678' } }]);
  await new ChatApiClient({ fetchImpl }).registerUser('test', 'test-registration-token');
  assert.equal(calls[0].url, '/api/users');
  assert.deepEqual(JSON.parse(calls[0].init.body), { username: 'test', registration_token: 'test-registration-token' });
});

test('authenticated requests send the bearer token', async () => {
  const { calls, fetchImpl } = fakeFetch([{ body: [] }]);
  await new ChatApiClient({ fetchImpl, getToken: () => 'signed-token' }).getRooms();
  assert.equal(calls[0].url, '/api/rooms');
  assert.equal(calls[0].init.headers.Authorization, 'Bearer signed-token');
});

test('getMessages encodes the room and omits an empty search', async () => {
  const { calls, fetchImpl } = fakeFetch([{ body: [] }, { body: [] }]);
  const api = new ChatApiClient({ fetchImpl });
  await api.getMessages('room-1');
  await api.getMessages('room-1', 'a&b c');
  assert.equal(calls[0].url, '/api/messages?room_id=room-1');
  assert.equal(calls[1].url, '/api/messages?room_id=room-1&search=a%26b+c');
});

test('update and delete target the message id', async () => {
  const { calls, fetchImpl } = fakeFetch([{ body: {} }, { body: { detail: 'Message deleted' } }]);
  const api = new ChatApiClient({ fetchImpl });
  await api.updateMessage('m/1', 'edited');
  await api.deleteMessage('m1');
  assert.equal(calls[0].url, '/api/messages/m%2F1');
  assert.equal(calls[0].init.method, 'PUT');
  assert.deepEqual(JSON.parse(calls[0].init.body), { message: 'edited' });
  assert.equal(calls[1].url, '/api/messages/m1');
  assert.equal(calls[1].init.method, 'DELETE');
  assert.equal(calls[1].init.body, undefined);
});

test('errors carry the HTTP status and server detail', async () => {
  const { fetchImpl } = fakeFetch([{ status: 403, body: { detail: 'Invalid registration token' } }, { status: 502, body: null, contentType: 'text/plain' }]);
  const api = new ChatApiClient({ fetchImpl });
  await assert.rejects(api.registerUser('x', 'bad'), error => error instanceof ChatApiError && error.status === 403 && error.detail === 'Invalid registration token');
  await assert.rejects(api.getRooms(), error => error.status === 502 && error.detail === 'Status');
});

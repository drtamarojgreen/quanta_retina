import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ChatController } from '../src/controllers/chat_controller.js';
import { ChatApiError } from '../src/models/chat_api_client.js';

const ROOMS = [{ id: 'r1', name: 'General' }, { id: 'r2', name: 'Development' }];
const USER = { user_id: 'u1', username: 'Tamaro', token: 'tok' };

function setup({ api: apiOverrides = {}, savedUser = null, confirm = true } = {}) {
  const events = [];
  const record = name => (...args) => { events.push([name, ...args]); };
  const view = new Proxy({ bind: handlers => { view.handlers = handlers; } }, {
    get: (target, prop) => (prop in target ? target[prop] : record(prop))
  });
  const api = {
    login: async () => USER, registerUser: async () => ({ user_code: 'TJG-AAAA-BBBB' }), getRooms: async () => ROOMS,
    getMessages: async () => [], sendMessage: async () => ({}), updateMessage: async () => ({}), deleteMessage: async () => ({}),
    ...apiOverrides
  };
  const session = { user: savedUser, saved: null, cleared: false, save(user) { this.user = user; this.saved = user; }, clear() { this.user = null; this.cleared = true; } };
  const timers = { intervals: [], setInterval(fn, ms) { this.intervals.push({ fn, ms }); return this.intervals.length; }, clearInterval(id) { this.intervals[id - 1].cleared = true; } };
  const dialogs = { alerts: [], alert(message) { this.alerts.push(message); }, confirm: () => confirm };
  const controller = new ChatController({ api, session, view, timers, dialogs, logger: { error() {} } });
  const of = name => events.filter(event => event[0] === name).map(event => event.slice(1));
  return { controller, view, api, session, timers, dialogs, events, of };
}

test('shows the login screen when nobody is signed in', async () => {
  const { controller, of } = setup();
  await controller.start();
  assert.equal(of('showLogin').length, 1);
});

test('a saved session goes straight to the first room and starts polling every 3s', async () => {
  const { controller, of, timers } = setup({ savedUser: USER });
  await controller.start();
  assert.deepEqual(of('showChat'), [[USER]]);
  assert.deepEqual(of('renderRoomTitle'), [['General']]);
  assert.equal(controller.selectedRoom.id, 'r1');
  assert.equal(timers.intervals[0].ms, 3000);
});

test('successful login saves the session and enters the chat', async () => {
  const { controller, view, session, of } = setup();
  await controller.start();
  await view.handlers.onLogin('TJG-8F42-A91C');
  assert.equal(session.saved, USER);
  assert.equal(of('showChat').length, 1);
});

test('failed login shows the invalid-code message', async () => {
  const { controller, view, of } = setup({ api: { login: async () => { throw new ChatApiError(404, 'User code not found'); } } });
  await controller.start();
  await view.handlers.onLogin('nope');
  assert.deepEqual(of('showLoginError'), [['Invalid user code. Please try again.']]);
});

test('registration shows the new code, or the server error', async () => {
  const ok = setup();
  await ok.controller.register('Ada', 'test-registration-token');
  assert.deepEqual(ok.of('showRegistered'), [['TJG-AAAA-BBBB']]);

  const bad = setup({ api: { registerUser: async () => { throw new ChatApiError(403, 'Invalid registration token'); } } });
  await bad.controller.register('Ada', 'wrong');
  assert.deepEqual(bad.of('showRegisterError'), [['Invalid registration token']]);

  const offline = setup({ api: { registerUser: async () => { throw new TypeError('fetch failed'); } } });
  await offline.controller.register('Ada', 'x');
  assert.deepEqual(offline.of('showRegisterError'), [['Registration failed.']]);
});

test('a 401 while loading rooms logs the user out', async () => {
  const { controller, session, timers, of } = setup({ savedUser: USER, api: { getRooms: async () => { throw new ChatApiError(401, 'Invalid token'); } } });
  await controller.start();
  assert.equal(session.cleared, true);
  assert.equal(of('showLogin').length, 1);
  assert.equal(timers.intervals.length, 0);
});

test('submitting sends a new message, or updates the one being edited', async () => {
  const sent = []; const updated = [];
  const messages = [{ id: 'm1', user_id: 'u1', message: 'old' }];
  const { controller, of } = setup({ savedUser: USER, api: {
    getMessages: async () => messages, sendMessage: async (...args) => sent.push(args), updateMessage: async (...args) => updated.push(args)
  } });
  await controller.start();

  await controller.submitMessage('hello');
  assert.deepEqual(sent, [['r1', 'hello']]);
  assert.equal(of('clearMessageInput').length, 1);

  controller.startEdit('m1');
  assert.deepEqual(of('setEditing').at(-1), [messages[0]]);
  await controller.submitMessage('new');
  assert.deepEqual(updated, [['m1', 'new']]);
  assert.deepEqual(of('setEditing').at(-1), [null]);
  assert.equal(controller.editingMessage, null);

  await controller.submitMessage('   ');
  assert.equal(sent.length, 1);
});

test('send failures surface the server detail', async () => {
  const { controller, dialogs } = setup({ savedUser: USER, api: { sendMessage: async () => { throw new ChatApiError(422, 'Message can\'t be blank'); } } });
  await controller.start();
  await controller.submitMessage('x');
  assert.deepEqual(dialogs.alerts, ["Failed to send message: Message can't be blank"]);
});

test('delete asks for confirmation first', async () => {
  const deleted = [];
  const declined = setup({ savedUser: USER, confirm: false, api: { deleteMessage: async id => deleted.push(id) } });
  await declined.controller.start();
  await declined.controller.deleteMessage('m1');
  assert.deepEqual(deleted, []);

  const accepted = setup({ savedUser: USER, api: { deleteMessage: async id => deleted.push(id) } });
  await accepted.controller.start();
  await accepted.controller.deleteMessage('m1');
  assert.deepEqual(deleted, ['m1']);
});

test('a slow earlier search response does not overwrite a newer one', async () => {
  const pending = {};
  const { controller, of } = setup({ savedUser: USER, api: {
    getMessages: (roomId, search) => search ? new Promise(done => { pending[search] = done; }) : Promise.resolve([])
  } });
  await controller.start();
  const first = controller.setSearch('d');
  const second = controller.setSearch('de');
  pending.de([{ id: 'new' }]); await second;
  pending.d([{ id: 'stale' }]); await first;
  assert.deepEqual(of('renderMessages').at(-1), [[{ id: 'new' }], 'u1']);
});

test('logout stops polling and clears the session', async () => {
  const { controller, session, timers } = setup({ savedUser: USER });
  await controller.start();
  controller.logout();
  assert.equal(timers.intervals[0].cleared, true);
  assert.equal(session.cleared, true);
  assert.equal(controller.user, null);
});

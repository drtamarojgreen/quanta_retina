import { acceptLanguage, t } from '../i18n/i18n.js';

export class ChatApiError extends Error {
  constructor(status, detail) {
    super(detail);
    this.name = 'ChatApiError';
    this.status = status;
    this.detail = detail;
  }
}

// REST client for the Rails team chat API (/api/*). Authenticates with a bearer token.
export class ChatApiClient {
  constructor({ baseUrl = '/api', fetchImpl = (...args) => globalThis.fetch(...args), getToken = () => null } = {}) {
    this.baseUrl = baseUrl;
    this.fetch = fetchImpl;
    this.getToken = getToken;
  }

  async request(method, path, { body, query } = {}) {
    const params = new URLSearchParams(Object.entries(query || {}).filter(([, value]) => value !== undefined && value !== null && value !== ''));
    const queryString = params.toString();
    const url = `${this.baseUrl}${path}${queryString ? `?${queryString}` : ''}`;
    const token = this.getToken();
    const headers = { Accept: 'application/json', 'Accept-Language': acceptLanguage() };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (token) headers.Authorization = `Bearer ${token}`;

    const response = await this.fetch(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const isJson = (response.headers.get('content-type') || '').includes('application/json');
    const data = isJson ? await response.json() : null;
    if (!response.ok) {
      const detail = typeof data?.detail === 'string' ? data.detail : response.statusText || t('chat.request_failed');
      throw new ChatApiError(response.status, detail);
    }
    return data;
  }

  login(userCode) { return this.request('POST', '/login', { body: { user_code: userCode } }); }
  registerUser(username, registrationToken) { return this.request('POST', '/users', { body: { username, registration_token: registrationToken } }); }
  getRooms() { return this.request('GET', '/rooms'); }
  getMessages(roomId, search = '') { return this.request('GET', '/messages', { query: { room_id: roomId, search } }); }
  sendMessage(roomId, message) { return this.request('POST', '/messages', { body: { room_id: roomId, message } }); }
  updateMessage(messageId, message) { return this.request('PUT', `/messages/${encodeURIComponent(messageId)}`, { body: { message } }); }
  deleteMessage(messageId) { return this.request('DELETE', `/messages/${encodeURIComponent(messageId)}`); }
}

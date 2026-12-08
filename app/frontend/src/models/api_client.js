import { acceptLanguage, t } from '../i18n/i18n.js';

export class GraphqlError extends Error {
  constructor(errors) {
    super(errors.map(error => error.message).join('; '));
    this.name = 'GraphqlError';
    this.code = errors[0]?.extensions?.code ?? null;
    this.details = errors.flatMap(error => error.extensions?.details ?? []);
  }
}

// Talks to the Rails backend: cookie session plus CSRF token for GraphQL.
export class ApiClient {
  constructor({ endpoint = '/graphql', fetchImpl = (...args) => globalThis.fetch(...args) } = {}) {
    this.endpoint = endpoint; this.fetch = fetchImpl; this.csrfToken = null;
  }

  async graphql(query, variables = {}) {
    const response = await this.fetch(this.endpoint, {
      method: 'POST', credentials: 'include',
      headers: { 'Content-Type': 'application/json', 'Accept-Language': acceptLanguage(), ...(this.csrfToken ? { 'X-CSRF-Token': this.csrfToken } : {}) },
      body: JSON.stringify({ query, variables })
    });
    const payload = await response.json().catch(() => null);
    if (!payload) throw new Error(t('message.request_failed', { status: response.status }));
    if (payload.errors?.length) throw new GraphqlError(payload.errors);
    return payload.data;
  }

  // Returns the signed-in user for an existing session cookie, or null.
  async currentSession() {
    const response = await this.fetch('/session', { credentials: 'include', headers: { Accept: 'application/json', 'Accept-Language': acceptLanguage() } });
    if (response.status !== 200) return null; // 204: no signed-in session
    const result = await response.json();
    this.csrfToken = result.csrfToken;
    return result;
  }

  login(email, password) { return this.sessionRequest('/session', { email, password }, t('session.sign_in_failed')); }
  signup(email, password) { return this.sessionRequest('/users', { email, password }, t('session.sign_up_failed')); }

  async sessionRequest(path, body, fallback) {
    const response = await this.fetch(path, { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json', 'Accept-Language': acceptLanguage() }, body: JSON.stringify(body) });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || fallback);
    this.csrfToken = result.csrfToken;
    return result;
  }

  async logout() {
    await this.fetch('/session', { method: 'DELETE', credentials: 'include', headers: this.csrfToken ? { 'X-CSRF-Token': this.csrfToken } : {} });
    this.csrfToken = null;
  }
}

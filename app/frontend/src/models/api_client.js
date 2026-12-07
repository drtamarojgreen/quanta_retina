export class ApiClient {
  constructor(endpoint = '/graphql') { this.endpoint = endpoint; this.csrfToken = null; }
  async graphql(query, variables = {}) {
    const response = await fetch(this.endpoint, { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json', ...(this.csrfToken ? { 'X-CSRF-Token': this.csrfToken } : {}) }, body: JSON.stringify({ query, variables }) });
    const payload = await response.json();
    if (payload.errors?.length) throw new Error(payload.errors.map(error => error.message).join('; '));
    return payload.data;
  }
  async login(email, password) {
    const response = await fetch('/session', { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Sign in failed');
    this.csrfToken = result.csrfToken;
    return result;
  }
  async signup(email, password) {
    const response = await fetch('/users', { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Account creation failed');
    this.csrfToken = result.csrfToken;
    return result;
  }
  async logout() { await fetch('/session', { method: 'DELETE', credentials: 'include', headers: this.csrfToken ? { 'X-CSRF-Token': this.csrfToken } : {} }); this.csrfToken = null; }
}

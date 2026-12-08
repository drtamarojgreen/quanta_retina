const STORAGE_KEY = 'pq_user';

function defaultStorage() {
  try { return globalThis.localStorage ?? null; } catch { return null; }
}

// Persists the signed-in chat user ({ user_id, username, token }) for this browser.
export class ChatSession {
  constructor(storage = defaultStorage()) { this.storage = storage; this.user = this.load(); }

  load() {
    try {
      const raw = this.storage?.getItem(STORAGE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch { return null; }
  }

  save(user) {
    this.user = user;
    try { this.storage?.setItem(STORAGE_KEY, JSON.stringify(user)); } catch { /* storage unavailable: session lasts for this page only */ }
  }

  clear() {
    this.user = null;
    try { this.storage?.removeItem(STORAGE_KEY); } catch { /* ignore */ }
  }

  get token() { return this.user?.token ?? null; }
}

// AuthorSend — account + cross-device sync (Netlify Functions + Netlify Blobs)
// Changes are cached on this device right away and pushed to the server in batches
// (every 20 seconds while there are changes, and when the tab is hidden or closed),
// so a long sending session costs a handful of function calls, not one per click.
import { DEFAULT_SERVICES } from './messages.js';

const API = '/api';
const SYNC_DELAY = 20000;
const ls = {
  get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch {} },
  del: (k) => { try { localStorage.removeItem(k); } catch {} },
};

export function defaultData() {
  return {
    settings: {
      senderName: '',
      brand: '',
      signature: '',
      intro: '',
      services: [...DEFAULT_SERVICES],
      length: 'short',
      season: 'auto',
      senders: [],
      rotateEvery: 50,
      sendVia: 'gmail',
    },
    lists: [],
    activeListId: null,
    totalSent: 0,
    sentByDay: {},
  };
}

function normalize(d) {
  const base = defaultData();
  const out = { ...base, ...(d || {}) };
  out.settings = { ...base.settings, ...((d && d.settings) || {}) };
  out.lists = Array.isArray(out.lists) ? out.lists : [];
  out.sentByDay = out.sentByDay || {};
  return out;
}

// which copy of a lead wins when two devices disagree
const RANK = { sent: 4, skipped: 3, pending: 2, no_email: 1, needs_email: 0 };

// Combine two copies of the data after two devices saved at the same time.
// Nothing sent is ever lost: a lead counts as sent if either copy sent it.
export function mergeData(mine, theirs) {
  const a = normalize(mine), b = normalize(theirs);
  const lists = new Map();
  for (const l of [...b.lists, ...a.lists]) {
    const prev = lists.get(l.id);
    if (!prev) { lists.set(l.id, { ...l, leads: [...(l.leads || [])] }); continue; }
    const leads = new Map(prev.leads.map((x) => [x.id, x]));
    for (const x of l.leads || []) {
      const p = leads.get(x.id);
      if (!p) leads.set(x.id, x);
      else {
        const xWins = (RANK[x.status] || 0) >= (RANK[p.status] || 0);
        const win = xWins ? x : p, lose = xWins ? p : x;
        leads.set(x.id, { ...lose, ...win, email: win.email || lose.email, sentAt: win.sentAt || lose.sentAt, sentFrom: win.sentFrom || lose.sentFrom });
      }
    }
    lists.set(l.id, { ...prev, ...l, leads: [...leads.values()] });
  }
  const sentByDay = { ...b.sentByDay };
  for (const [day, per] of Object.entries(a.sentByDay)) {
    sentByDay[day] = { ...(sentByDay[day] || {}) };
    for (const [k, v] of Object.entries(per)) sentByDay[day][k] = Math.max(v, sentByDay[day][k] || 0);
  }
  const merged = { ...a, lists: [...lists.values()], sentByDay };
  merged.totalSent = merged.lists.reduce((n, l) => n + l.leads.filter((x) => x.status === 'sent').length, 0);
  if (!merged.lists.some((l) => l.id === merged.activeListId)) merged.activeListId = merged.lists[0]?.id || null;
  return merged;
}

export class Store {
  constructor() {
    this.token = ls.get('as_token');
    this.email = ls.get('as_email');
    this.local = ls.get('as_local') === '1';
    this.isAdmin = ls.get('as_admin') === '1';
    this.data = null;
    this.rev = 0;
    this.dirty = false;
    this.timer = null;
    this.saving = false;
    this.onStatus = () => {};
    this.onSessionEnd = () => {};
    const flush = () => { if (document.visibilityState === 'hidden') this.flushOnExit(); };
    document.addEventListener('visibilitychange', flush);
    window.addEventListener('pagehide', () => this.flushOnExit());
  }

  get signedIn() { return this.local || !!this.token; }
  cacheKey() { return `as_cache_${this.local ? 'local' : this.email}`; }

  async auth(action, email, password) {
    let res;
    try {
      res = await fetch(`${API}/auth`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action, email, password }),
      });
    } catch {
      throw new Error("Can't reach the server. Check your connection and try again.");
    }
    const out = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(out.error || `Something went wrong (${res.status}).`);
    if (out.pending) return { pending: true, message: out.message };
    this.token = out.token;
    this.isAdmin = !!out.isAdmin;
    ls.set('as_admin', this.isAdmin ? '1' : '');
    this.email = out.email;
    this.local = false;
    ls.set('as_token', this.token);
    ls.set('as_email', this.email);
    ls.del('as_local');
    return { pending: false };
  }

  // GET/POST helper for the admin and leaderboard endpoints
  async api(path, opts = {}) {
    const res = await fetch(`${API}/${path}`, {
      ...opts,
      headers: { 'content-type': 'application/json', authorization: `Bearer ${this.token}`, ...(opts.headers || {}) },
    });
    const out = await res.json().catch(() => ({}));
    if (res.status === 401 || (res.status === 403 && path !== 'admin')) { this.logout(); this.onSessionEnd(out.error); throw new Error(out.error || 'Please log in again.'); }
    if (!res.ok) {
      const err = new Error(out.error || `Something went wrong (${res.status}).`);
      err.status = res.status;
      err.data = out;
      throw err;
    }
    return out;
  }

  useLocal() {
    this.local = true;
    this.token = null;
    this.email = 'This device';
    ls.set('as_local', '1');
  }

  logout() {
    ls.del('as_token');
    ls.del('as_email');
    ls.del('as_local');
    ls.del('as_admin');
    this.isAdmin = false;
    this.token = null;
    this.email = null;
    this.local = false;
    this.data = null;
  }

  async load() {
    const cached = ls.get(this.cacheKey());
    if (this.local) {
      this.data = normalize(cached ? JSON.parse(cached) : null);
      this.onStatus('local');
      return this.data;
    }
    this.onStatus('loading');
    try {
      const res = await fetch(`${API}/data`, { headers: { authorization: `Bearer ${this.token}` } });
      if (res.status === 401 || res.status === 403) {
        const o = await res.json().catch(() => ({}));
        this.logout();
        throw new Error(o.error || 'Your session expired. Please log in again.');
      }
      const out = await res.json();
      this.isAdmin = !!out.isAdmin;
      ls.set('as_admin', this.isAdmin ? '1' : '');
      if (!res.ok) throw new Error(out.error || 'Could not load your data.');
      this.rev = out.rev || 0;
      const server = normalize(out.data);
      // If this device has unsynced changes from last time, keep them.
      const pending = ls.get(`${this.cacheKey()}_dirty`) === '1' && cached;
      this.data = pending ? mergeData(JSON.parse(cached), server) : server;
      if (pending) { this.dirty = true; this.schedule(1000); }
      ls.set(this.cacheKey(), JSON.stringify(this.data));
      this.onStatus(this.dirty ? 'pending' : 'synced');
    } catch (e) {
      if (!this.token) throw e;
      // offline: work from this device's copy and sync later
      this.data = normalize(cached ? JSON.parse(cached) : null);
      this.dirty = !!cached;
      this.onStatus('offline');
    }
    return this.data;
  }

  change() {
    ls.set(this.cacheKey(), JSON.stringify(this.data));
    if (this.local) return;
    this.dirty = true;
    ls.set(`${this.cacheKey()}_dirty`, '1');
    this.onStatus('pending');
    this.schedule(SYNC_DELAY);
  }

  schedule(ms) {
    if (this.timer) return;
    this.timer = setTimeout(() => { this.timer = null; this.save(); }, ms);
  }

  async save(retry = true) {
    if (this.local || !this.token || !this.dirty || this.saving) return;
    this.saving = true;
    this.onStatus('saving');
    const dataJSON = JSON.stringify(this.data);
    const snapshot = `{"data":${dataJSON},"baseRev":${this.rev}}`;
    try {
      const res = await fetch(`${API}/data`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${this.token}` },
        body: snapshot,
      });
      const out = await res.json().catch(() => ({}));
      if (res.status === 409 && retry) {
        this.data = mergeData(this.data, out.data);
        this.rev = out.rev;
        this.saving = false;
        ls.set(this.cacheKey(), JSON.stringify(this.data));
        this.onStatus('merged');
        return this.save(false);
      }
      if (res.status === 401 || res.status === 403) { this.logout(); this.onSessionEnd(out.error); return; }
      if (!res.ok) throw new Error(out.error || 'Save failed');
      this.rev = out.rev;
      // only clear "dirty" if nothing changed while we were saving
      if (JSON.stringify(this.data) === dataJSON) {
        this.dirty = false;
        ls.del(`${this.cacheKey()}_dirty`);
        this.onStatus('synced');
      } else {
        this.onStatus('pending');
        this.schedule(SYNC_DELAY);
      }
    } catch (e) {
      this.onStatus('offline', e.message);
      this.schedule(SYNC_DELAY * 3);
    } finally {
      this.saving = false;
    }
  }

  async syncNow() {
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    this.dirty = true;
    await this.save();
  }

  // Best-effort save when the tab is hidden or closed
  flushOnExit() {
    if (this.local || !this.token || !this.dirty || this.saving) return;
    try {
      fetch(`${API}/data`, {
        method: 'PUT',
        keepalive: true,
        headers: { 'content-type': 'application/json', authorization: `Bearer ${this.token}` },
        body: JSON.stringify({ data: this.data, baseRev: this.rev }),
      }).then(async (res) => {
        if (res.ok) {
          const out = await res.json();
          this.rev = out.rev;
          this.dirty = false;
          ls.del(`${this.cacheKey()}_dirty`);
          this.onStatus('synced');
        }
      }).catch(() => {});
    } catch {}
  }
}

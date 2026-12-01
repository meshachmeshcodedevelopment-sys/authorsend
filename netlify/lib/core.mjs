// AuthorSend — shared server logic for the Netlify Functions (accounts + synced data)
// Storage: one Netlify Blobs store named "authorsend" with keys:
//   secret            token-signing secret (created on first use if AUTH_SECRET env var is not set)
//   user:<email>      { id, email, salt, hash, createdAt }
//   data:<userId>     { data, rev, updatedAt }
import crypto from 'node:crypto';

const TOKEN_DAYS = 60;
const MAX_BYTES = 5 * 1024 * 1024; // keep under Netlify's 6 MB request limit
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
// The admin approves sign-ups and sees every user. Override with the ADMIN_EMAIL env var.
const adminEmail = () => String(process.env.ADMIN_EMAIL || 'abahmeshach7@gmail.com').trim().toLowerCase();
const isAdmin = (email) => String(email || '').toLowerCase() === adminEmail();

export const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  });

async function getSecret(store) {
  if (process.env.AUTH_SECRET) return process.env.AUTH_SECRET;
  let s = await store.get('secret');
  if (!s) {
    s = crypto.randomBytes(32).toString('hex');
    await store.set('secret', s);
  }
  return s;
}

const hashPw = (pw, salt) => crypto.scryptSync(String(pw), salt, 64).toString('hex');

function sign(payload, secret) {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(body).digest('base64url');
  return `${body}.${sig}`;
}

function verify(token, secret) {
  const [body, sig] = String(token || '').split('.');
  if (!body || !sig) return null;
  const expect = crypto.createHmac('sha256', secret).update(body).digest('base64url');
  const a = Buffer.from(sig), b = Buffer.from(expect);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const p = JSON.parse(Buffer.from(body, 'base64url').toString());
    return p.exp > Date.now() ? p : null;
  } catch {
    return null;
  }
}

const userKey = (email) => `user:${String(email).trim().toLowerCase()}`;

function statusError(user) {
  if (isAdmin(user.email)) return null;
  const status = user.status || 'approved'; // accounts made before approval existed stay active
  if (status === 'pending') return json({ error: 'Your account is waiting for admin approval.', pending: true }, 403);
  if (status === 'suspended') return json({ error: 'Your account has been suspended. Contact the admin.' }, 403);
  return null;
}

// Checks the login token AND that the account is still approved.
async function session(req, store) {
  const secret = await getSecret(store);
  const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  const s = verify(token, secret);
  if (!s) return { error: json({ error: 'Please log in again.' }, 401) };
  const user = await store.get(userKey(s.email), { type: 'json' });
  if (!user || user.id !== s.uid) return { error: json({ error: 'This account no longer exists.' }, 401) };
  const blocked = statusError(user);
  if (blocked) return { error: blocked };
  return { user, admin: isAdmin(user.email) };
}

function maskEmail(e) {
  const [local, domain] = String(e).split('@');
  return `${local.slice(0, 2)}${'•'.repeat(Math.max(2, Math.min(6, local.length - 2)))}@${domain}`;
}

// POST /api/auth  { action: 'signup' | 'login', email, password }
export async function handleAuth(req, store) {
  if (req.method !== 'POST') return json({ error: 'Use POST.' }, 405);
  let body;
  try { body = await req.json(); } catch { return json({ error: 'Invalid request.' }, 400); }
  const email = String(body.email || '').trim().toLowerCase();
  const password = String(body.password || '');
  if (!EMAIL_RE.test(email)) return json({ error: 'Enter a valid email address.' }, 400);
  if (password.length < 6) return json({ error: 'Password must be at least 6 characters.' }, 400);

  const secret = await getSecret(store);
  const existing = await store.get(userKey(email), { type: 'json' });

  if (body.action === 'signup') {
    if (existing) return json({ error: 'An account with this email already exists. Log in instead.' }, 409);
    const salt = crypto.randomBytes(16).toString('hex');
    const admin = isAdmin(email);
    const user = {
      id: crypto.randomUUID(), email, salt, hash: hashPw(password, salt), createdAt: Date.now(),
      status: admin ? 'approved' : 'pending', lastActive: Date.now(), leads: 0, sent: 0, displayName: '',
    };
    await store.setJSON(userKey(email), user);
    if (!admin) {
      return json({ pending: true, message: 'Account created. The admin will approve it soon, then you can log in.' });
    }
    const token = sign({ uid: user.id, email, exp: Date.now() + TOKEN_DAYS * 864e5 }, secret);
    return json({ token, email, isAdmin: true });
  }

  if (body.action === 'login') {
    if (!existing) return json({ error: 'No account found with this email. Sign up first.' }, 404);
    const a = Buffer.from(hashPw(password, existing.salt), 'hex');
    const b = Buffer.from(existing.hash, 'hex');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return json({ error: 'Wrong password.' }, 401);
    const blocked = statusError(existing);
    if (blocked) return blocked;
    existing.lastActive = Date.now();
    await store.setJSON(userKey(email), existing);
    const token = sign({ uid: existing.id, email, exp: Date.now() + TOKEN_DAYS * 864e5 }, secret);
    return json({ token, email, isAdmin: isAdmin(email) });
  }

  return json({ error: 'Unknown action.' }, 400);
}

// GET /api/data            -> { data, rev, updatedAt }
// PUT /api/data { data, baseRev } -> { rev, updatedAt }  or 409 { data, rev } when another device saved first
export async function handleData(req, store) {
  const ses = await session(req, store);
  if (ses.error) return ses.error;
  const { user } = ses;
  const key = `data:${user.id}`;
  const current = (await store.get(key, { type: 'json' })) || { data: null, rev: 0, updatedAt: 0 };

  if (req.method === 'GET') {
    user.lastActive = Date.now();
    await store.setJSON(userKey(user.email), user);
    return json({ ...current, isAdmin: ses.admin });
  }

  if (req.method === 'PUT') {
    const raw = await req.text();
    if (raw.length > MAX_BYTES) return json({ error: 'Your saved data is too large. Delete or export old lists.' }, 413);
    let body;
    try { body = JSON.parse(raw); } catch { return json({ error: 'Invalid data.' }, 400); }
    if (!body || typeof body.data !== 'object') return json({ error: 'Invalid data.' }, 400);
    if (Number(body.baseRev || 0) !== Number(current.rev || 0)) {
      return json({ conflict: true, data: current.data, rev: current.rev }, 409);
    }
    const next = { data: body.data, rev: (current.rev || 0) + 1, updatedAt: Date.now() };
    await store.setJSON(key, next);
    // keep a small summary on the user for the admin panel and leaderboard
    const lists = Array.isArray(body.data.lists) ? body.data.lists : [];
    user.leads = lists.reduce((n, l) => n + ((l && l.leads) || []).length, 0);
    user.sent = lists.reduce((n, l) => n + ((l && l.leads) || []).filter((x) => x.status === 'sent').length, 0);
    user.displayName = String((body.data.settings && body.data.settings.senderName) || '').slice(0, 40);
    user.lastActive = Date.now();
    await store.setJSON(userKey(user.email), user);
    return json({ rev: next.rev, updatedAt: next.updatedAt });
  }

  return json({ error: 'Method not allowed.' }, 405);
}

async function allUsers(store) {
  const { blobs } = await store.list({ prefix: 'user:' });
  const users = await Promise.all(blobs.map((b) => store.get(b.key, { type: 'json' })));
  return users.filter(Boolean);
}

// GET /api/leaderboard -> top senders (approved users only)
export async function handleLeaderboard(req, store) {
  const ses = await session(req, store);
  if (ses.error) return ses.error;
  const users = (await allUsers(store)).filter((u) => (u.status || 'approved') === 'approved' || isAdmin(u.email));
  users.sort((a, b) => (b.sent || 0) - (a.sent || 0));
  const rows = users.map((u, i) => ({
    rank: i + 1,
    name: u.displayName || maskEmail(u.email),
    sent: u.sent || 0,
    me: u.id === ses.user.id,
  }));
  const top = rows.slice(0, 50);
  const mine = rows.find((r) => r.me);
  if (mine && !top.includes(mine)) top.push(mine);
  return json({ rows: top, totalUsers: rows.length });
}

// GET  /api/admin                     -> all users + totals (admin only)
// POST /api/admin { action, email }   -> approve | reject | suspend | unsuspend | delete
export async function handleAdmin(req, store) {
  const ses = await session(req, store);
  if (ses.error) return ses.error;
  if (!ses.admin) return json({ error: 'Admins only.' }, 403);

  if (req.method === 'GET') {
    const users = (await allUsers(store)).map((u) => ({
      email: u.email,
      status: isAdmin(u.email) ? 'admin' : u.status || 'approved',
      createdAt: u.createdAt,
      lastActive: u.lastActive || null,
      leads: u.leads || 0,
      sent: u.sent || 0,
      displayName: u.displayName || '',
    }));
    users.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    const totals = {
      users: users.length,
      pending: users.filter((u) => u.status === 'pending').length,
      leads: users.reduce((n, u) => n + u.leads, 0),
      sent: users.reduce((n, u) => n + u.sent, 0),
    };
    return json({ users, totals });
  }

  if (req.method === 'POST') {
    let body;
    try { body = await req.json(); } catch { return json({ error: 'Invalid request.' }, 400); }
    const email = String(body.email || '').trim().toLowerCase();
    if (isAdmin(email)) return json({ error: "You can't change the admin account." }, 400);
    const user = await store.get(userKey(email), { type: 'json' });
    if (!user) return json({ error: 'User not found.' }, 404);
    const action = body.action;
    if (action === 'approve' || action === 'unsuspend') user.status = 'approved';
    else if (action === 'suspend') user.status = 'suspended';
    else if (action === 'reject' || action === 'delete') {
      await store.delete(userKey(email));
      await store.delete(`data:${user.id}`);
      return json({ ok: true, deleted: true });
    } else return json({ error: 'Unknown action.' }, 400);
    await store.setJSON(userKey(email), user);
    return json({ ok: true, status: user.status });
  }

  return json({ error: 'Method not allowed.' }, 405);
}

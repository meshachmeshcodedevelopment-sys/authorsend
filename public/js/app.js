// AuthorSend — app UI
import { Store } from './store.js';
import { buildMessage, SEASONS, SERVICES, resolveSeason, autoSeason } from './messages.js';
import { leadsFromCSV, leadsFromPaste, toCSV } from './csv.js';

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const enc = encodeURIComponent;
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const today = () => new Date().toISOString().slice(0, 10);
const PAGE = 60;

const store = new Store();
let D = null; // store.data
let filter = 'pending';
let query = '';
let shown = PAGE;
let expanded = new Set();
let editingId = null;
let authMode = 'login';

// ---------- boot ----------
store.onStatus = setSync;
store.onSessionEnd = (msg) => { D = null; showAuth(msg || 'Your session ended. Please log in again.'); };
bindAuth();
bindApp();
if (store.signedIn) enterApp(); else showAuth();

// ---------- auth ----------
function showAuth(msg = '', ok = false) {
  $('#authView').hidden = false;
  $('#appView').hidden = true;
  $('#authMsg').textContent = msg;
  $('#authMsg').className = msg ? `msg ${ok ? 'ok' : 'err'}` : 'msg';
}

function setAuthMode(m) {
  authMode = m;
  $$('[data-auth]').forEach((b) => b.classList.toggle('on', b.dataset.auth === m));
  $('#authBtn').textContent = m === 'signup' ? 'Create account' : 'Log in';
  $('#authPw').autocomplete = m === 'signup' ? 'new-password' : 'current-password';
}

function bindAuth() {
  $$('[data-auth]').forEach((b) => (b.onclick = () => setAuthMode(b.dataset.auth)));
  $('#authForm').onsubmit = async (e) => {
    e.preventDefault();
    const btn = $('#authBtn');
    btn.disabled = true;
    $('#authMsg').textContent = authMode === 'signup' ? 'Creating your account…' : 'Logging in…';
    $('#authMsg').className = 'msg';
    try {
      const r = await store.auth(authMode, $('#authEmail').value, $('#authPw').value);
      $('#authPw').value = '';
      if (r.pending) {
        setAuthMode('login');
        $('#authMsg').textContent = r.message;
        $('#authMsg').className = 'msg ok';
        return;
      }
      await enterApp();
    } catch (err) {
      $('#authMsg').textContent = err.message;
      $('#authMsg').className = 'msg err';
    } finally {
      btn.disabled = false;
    }
  };
  $('#localBtn').onclick = async (e) => {
    e.preventDefault();
    store.useLocal();
    await enterApp();
  };
}

async function enterApp() {
  $('#authView').hidden = true;
  $('#appView').hidden = false;
  $('#who').textContent = store.email || '';
  $('#queue').innerHTML = '<p class="empty">Loading your lists…</p>';
  try {
    D = await store.load();
  } catch (err) {
    showAuth(err.message);
    return;
  }
  $('#adminTab').hidden = !store.isAdmin;
  $('[data-tab=board]').hidden = store.local;
  fillSettings();
  renderAll();
  showTab(D.lists.length ? 'send' : 'leads');
}

// ---------- sync pill ----------
function setSync(state, detail) {
  const pill = $('#syncPill');
  if (!pill) return;
  const map = {
    loading: ['Loading…', ''],
    synced: ['✓ Synced', 'ok'],
    pending: ['Changes waiting to sync', 'wait'],
    saving: ['Syncing…', 'wait'],
    merged: ['Merged with your other device', 'wait'],
    offline: ['Offline: saved on this device', 'bad'],
    local: ['This device only', ''],
  };
  const [text, cls] = map[state] || ['', ''];
  pill.textContent = text;
  pill.className = `pill ${cls}`;
  pill.title = detail || '';
}

// ---------- app chrome ----------
function bindApp() {
  $$('.tabs [data-tab]').forEach((b) => (b.onclick = () => showTab(b.dataset.tab)));
  $('#logoutBtn').onclick = async () => {
    if (store.dirty) await store.syncNow();
    store.logout();
    D = null;
    showAuth();
  };
  $('#syncPill').onclick = () => store.syncNow();

  // send view
  $('#listSel').onchange = (e) => { D.activeListId = e.target.value; shown = PAGE; store.change(); renderSend(); };
  $$('[data-len]').forEach((b) => (b.onclick = () => { D.settings.length = b.dataset.len; store.change(); renderSend(); }));
  $('#seasonSel').onchange = (e) => { D.settings.season = e.target.value; store.change(); renderSend(); };
  $$('[data-f]').forEach((b) => (b.onclick = () => { filter = b.dataset.f; shown = PAGE; renderSend(); }));
  $('#q').oninput = (e) => { query = e.target.value.toLowerCase().trim(); shown = PAGE; renderQueue(); };
  $('#sendNext').onclick = sendNext;
  $('#queue').addEventListener('click', onQueueClick);

  // leads view
  $$('[data-imp]').forEach((b) => (b.onclick = () => {
    $$('[data-imp]').forEach((x) => x.classList.toggle('on', x === b));
    $('#impFile').hidden = b.dataset.imp !== 'file';
    $('#impPaste').hidden = b.dataset.imp !== 'paste';
  }));
  const drop = $('#drop');
  drop.ondragover = (e) => { e.preventDefault(); drop.classList.add('over'); };
  drop.ondragleave = () => drop.classList.remove('over');
  drop.ondrop = (e) => { e.preventDefault(); drop.classList.remove('over'); if (e.dataTransfer.files[0]) pickFile(e.dataTransfer.files[0]); };
  $('#fileIn').onchange = (e) => e.target.files[0] && pickFile(e.target.files[0]);
  $('#importBtn').onclick = doImport;
  $('#lists').addEventListener('click', onListsClick);

  // settings
  $('#saveSettings').onclick = saveSettings;

  // leaderboard + admin
  $('#boardRefresh').onclick = renderBoard;
  $('#adminRefresh').onclick = renderAdmin;
  $('#userSearch').oninput = () => renderUsers();
  $('#pendingList').addEventListener('click', onAdminClick);
  $('#userList').addEventListener('click', onAdminClick);

  // editor
  $('#edCancel').onclick = closeEditor;
  $('#edSave').onclick = saveEditor;
  $('#edReset').onclick = () => {
    const l = leadById(editingId);
    if (l) { delete l.override; store.change(); }
    closeEditor();
    renderQueue();
  };
  $('#editor').addEventListener('click', (e) => { if (e.target.id === 'editor') closeEditor(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('#editor').hidden) closeEditor(); });
}

function showTab(t) {
  $$('.tabs [data-tab]').forEach((b) => b.classList.toggle('on', b.dataset.tab === t));
  $$('.view').forEach((v) => (v.hidden = v.id !== `view-${t}`));
  if (t === 'send') renderSend();
  if (t === 'leads') renderLists();
  if (t === 'board') renderBoard();
  if (t === 'admin') renderAdmin();
}

function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toast.t);
  toast.t = setTimeout(() => (t.hidden = true), 2200);
}

function renderAll() {
  renderSend();
  renderLists();
}

// ---------- data helpers ----------
const activeList = () => D.lists.find((l) => l.id === D.activeListId) || D.lists[0] || null;
function leadById(id) {
  for (const l of D.lists) { const x = l.leads.find((y) => y.id === id); if (x) return x; }
  return null;
}
function currentSender() {
  const senders = (D.settings.senders || []).filter(Boolean);
  if (!senders.length) return { email: '', left: 0, idx: -1 };
  const every = Math.max(1, Number(D.settings.rotateEvery) || 50);
  const idx = Math.floor((D.totalSent || 0) / every) % senders.length;
  return { email: senders[idx], left: every - ((D.totalSent || 0) % every), idx };
}

// ---------- SEND view ----------
function renderSend() {
  if (!D) return;
  const list = activeList();
  $('#listSel').innerHTML = D.lists.length
    ? D.lists.map((l) => `<option value="${l.id}">${esc(l.name)} (${l.leads.length})</option>`).join('')
    : '<option>No lists yet</option>';
  if (list) $('#listSel').value = list.id;

  $$('[data-len]').forEach((b) => b.classList.toggle('on', b.dataset.len === D.settings.length));
  const auto = SEASONS[autoSeason()].label;
  $('#seasonSel').innerHTML =
    `<option value="auto">Auto by date (now: ${esc(auto)})</option>` +
    Object.entries(SEASONS).map(([k, s]) => `<option value="${k}">${esc(s.label)}</option>`).join('');
  $('#seasonSel').value = D.settings.season || 'auto';

  // progress
  const leads = list ? list.leads : [];
  const sent = leads.filter((l) => l.status === 'sent').length;
  const skipped = leads.filter((l) => l.status === 'skipped').length;
  const total = leads.length;
  const done = sent + skipped;
  const pct = total ? Math.round((done / total) * 100) : 0;
  $('#progFill').style.width = `${pct}%`;
  $('#progText').innerHTML = total
    ? `<b>${sent.toLocaleString()}</b> of ${total.toLocaleString()} sent <span>${pct}%</span>`
    : 'Import a list to start';
  $('#progSub').textContent = total ? `${(total - done).toLocaleString()} left · ${skipped} skipped · ${(D.sentByDay[today()]?._all || 0)} sent today` : '';

  const s = currentSender();
  $('#senderInfo').innerHTML = s.email
    ? `Sending from <b>${esc(s.email)}</b> · switches account in ${s.left}`
    : `Sending from your default Gmail account · <a href="#" data-goto="settings">add sender accounts</a>`;
  const g = $('#senderInfo [data-goto]');
  if (g) g.onclick = (e) => { e.preventDefault(); showTab('settings'); };

  const next = leads.find((l) => l.status === 'pending');
  $('#sendNext').disabled = !next;
  $('#sendNext').textContent = next ? `Send next: ${next.name || next.email}` : total ? 'All done 🎉' : 'Send next';

  $$('[data-f]').forEach((b) => b.classList.toggle('on', b.dataset.f === filter));
  renderQueue();
}

function filteredLeads() {
  const list = activeList();
  if (!list) return [];
  return list.leads.filter((l) =>
    (filter === 'all' || l.status === filter) &&
    (!query || `${l.name} ${l.book} ${l.email} ${l.genre}`.toLowerCase().includes(query)));
}

function leadCard(l) {
  const msg = buildMessage(l, D.settings);
  const open = expanded.has(l.id);
  const meta = [l.book && `"${esc(l.book)}"`, l.genre && esc(l.genre), l.platform && esc(l.platform),
    l.reviews && `${esc(l.reviews)} GR reviews`, l.ratings && `${esc(l.ratings)} Amazon ratings`].filter(Boolean).join(' · ');
  const status = l.status === 'sent'
    ? `<span class="st sent">Sent${l.sentAt ? ' ' + new Date(l.sentAt).toLocaleDateString() : ''}</span>`
    : l.status === 'skipped' ? '<span class="st skip">Skipped</span>' : '<span class="st pend">Pending</span>';
  return `
  <article class="lead ${l.status}" data-id="${l.id}">
    <div class="lhead">
      <div><b>${esc(l.name || l.email)}</b><div class="meta">${meta}</div></div>
      ${status}
    </div>
    <div class="to">${esc(l.email)}${msg.edited ? ' <span class="chip">Edited</span>' : ''}<span class="chip ghost">${esc(msg.angle)}</span></div>
    <div class="subj">${esc(msg.subject)}</div>
    <div class="body ${open ? '' : 'clamp'}">${esc(msg.body)}</div>
    <div class="acts">
      <button class="btn sm primary" data-a="send">${l.status === 'sent' ? 'Send again' : 'Send'}</button>
      <button class="btn sm" data-a="toggle">${open ? 'Collapse' : 'Read full'}</button>
      <button class="btn sm" data-a="regen" title="Write a different version">New version</button>
      <button class="btn sm" data-a="edit">Edit</button>
      <button class="btn sm" data-a="copy">Copy</button>
      ${l.status === 'pending' ? '<button class="btn sm" data-a="skip">Skip</button>' : '<button class="btn sm" data-a="reset">Mark pending</button>'}
    </div>
  </article>`;
}

function renderQueue() {
  if (!D) return;
  const list = activeList();
  if (!list) {
    $('#queue').innerHTML = '<p class="empty">No leads yet. Go to <b>Leads</b> and upload the CSV from AuthorHunter.</p>';
    return;
  }
  const rows = filteredLeads();
  if (!rows.length) {
    $('#queue').innerHTML = `<p class="empty">${filter === 'pending' ? 'Nothing left to send in this list.' : 'No leads match.'}</p>`;
    return;
  }
  $('#queue').innerHTML = rows.slice(0, shown).map(leadCard).join('') +
    (rows.length > shown ? `<button class="btn more" data-a="more">Show more (${rows.length - shown} left)</button>` : '');
}

function openCompose(lead, msg) {
  const s = currentSender();
  const url = D.settings.sendVia === 'mailto'
    ? `mailto:${lead.email}?subject=${enc(msg.subject)}&body=${enc(msg.body)}`
    : `https://mail.google.com/mail/?${s.email ? `authuser=${enc(s.email)}&` : ''}view=cm&fs=1&to=${enc(lead.email)}&su=${enc(msg.subject)}&body=${enc(msg.body)}`;
  window.open(url, '_blank', 'noopener');
  return s.email;
}

function markSent(lead, from) {
  const wasSent = lead.status === 'sent';
  lead.status = 'sent';
  lead.sentAt = Date.now();
  lead.sentFrom = from || '';
  if (!wasSent) {
    D.totalSent = (D.totalSent || 0) + 1;
    const day = (D.sentByDay[today()] = D.sentByDay[today()] || {});
    day._all = (day._all || 0) + 1;
    if (from) day[from] = (day[from] || 0) + 1;
    // keep 14 days of daily counts
    const keys = Object.keys(D.sentByDay).sort();
    while (keys.length > 14) delete D.sentByDay[keys.shift()];
  }
  store.change();
}

function sendLead(lead) {
  const msg = buildMessage(lead, D.settings);
  const from = openCompose(lead, msg);
  markSent(lead, from);
  renderSend();
}

function sendNext() {
  const list = activeList();
  const next = list && list.leads.find((l) => l.status === 'pending');
  if (next) sendLead(next);
}

async function onQueueClick(e) {
  const btn = e.target.closest('[data-a]');
  if (!btn) return;
  if (btn.dataset.a === 'more') { shown += PAGE; renderQueue(); return; }
  const id = btn.closest('.lead')?.dataset.id;
  const lead = leadById(id);
  if (!lead) return;
  const a = btn.dataset.a;
  if (a === 'send') sendLead(lead);
  else if (a === 'toggle') { expanded.has(id) ? expanded.delete(id) : expanded.add(id); renderQueue(); }
  else if (a === 'regen') { delete lead.override; lead.seed = (lead.seed || 0) + 1; store.change(); renderQueue(); }
  else if (a === 'edit') openEditor(lead);
  else if (a === 'copy') {
    const m = buildMessage(lead, D.settings);
    try { await navigator.clipboard.writeText(`To: ${lead.email}\nSubject: ${m.subject}\n\n${m.body}`); toast('Copied'); }
    catch { toast('Copy failed. Select the text and copy it instead.'); }
  } else if (a === 'skip') { lead.status = 'skipped'; store.change(); renderSend(); }
  else if (a === 'reset') {
    if (lead.status === 'sent') D.totalSent = Math.max(0, (D.totalSent || 0) - 1);
    lead.status = 'pending'; delete lead.sentAt; delete lead.sentFrom;
    store.change(); renderSend();
  }
}

// ---------- editor ----------
function openEditor(lead) {
  editingId = lead.id;
  const m = buildMessage(lead, D.settings);
  $('#edTitle').textContent = `Edit message to ${lead.name || lead.email}`;
  $('#edSubject').value = m.subject;
  $('#edBody').value = m.body;
  $('#editor').hidden = false;
  $('#edBody').focus();
}
function closeEditor() { $('#editor').hidden = true; editingId = null; }
function saveEditor() {
  const l = leadById(editingId);
  if (l) { l.override = { subject: $('#edSubject').value, body: $('#edBody').value }; store.change(); }
  closeEditor();
  renderQueue();
  toast('Saved. This author will get your edited message.');
}

// ---------- LEADS view ----------
let pendingFile = null;
function pickFile(f) {
  pendingFile = f;
  $('#dropText').textContent = `Selected: ${f.name}`;
  if (!$('#listName').value) $('#listName').value = f.name.replace(/\.(csv|txt)$/i, '');
}

async function doImport() {
  const msgEl = $('#impMsg');
  const usingFile = !$('#impFile').hidden;
  let result;
  if (usingFile) {
    if (!pendingFile) { msgEl.textContent = 'Choose a CSV file first.'; msgEl.className = 'msg err'; return; }
    result = leadsFromCSV(await pendingFile.text());
  } else {
    result = leadsFromPaste($('#pasteIn').value);
  }
  if (!result.leads.length) { msgEl.textContent = result.error; msgEl.className = 'msg err'; return; }

  const dedupe = $('#dedupe').checked;
  const known = new Set();
  if (dedupe) for (const l of D.lists) for (const x of l.leads) known.add(x.email);
  const seen = new Set();
  const fresh = [];
  let dupes = 0;
  for (const x of result.leads) {
    if (seen.has(x.email) || known.has(x.email)) { dupes++; continue; }
    seen.add(x.email);
    fresh.push({ id: uid(), ...x, status: 'pending', seed: 0 });
  }
  if (!fresh.length) { msgEl.textContent = `All ${dupes} emails are already in your lists.`; msgEl.className = 'msg err'; return; }

  const name = $('#listName').value.trim() || `List ${new Date().toLocaleDateString()}`;
  const list = { id: uid(), name, createdAt: Date.now(), leads: fresh };
  D.lists.unshift(list);
  D.activeListId = list.id;
  store.change();
  msgEl.textContent = `Imported ${fresh.length} leads into "${name}"${dupes ? ` (${dupes} duplicates skipped)` : ''}.`;
  msgEl.className = 'msg ok';
  pendingFile = null;
  $('#fileIn').value = '';
  $('#pasteIn').value = '';
  $('#listName').value = '';
  $('#dropText').textContent = 'Drop your AuthorHunter CSV here, or click to choose';
  renderLists();
  filter = 'pending';
  shown = PAGE;
  setTimeout(() => showTab('send'), 700);
}

function renderLists() {
  if (!D) return;
  if (!D.lists.length) { $('#lists').innerHTML = '<p class="empty">No lists yet.</p>'; return; }
  $('#lists').innerHTML = D.lists.map((l) => {
    const sent = l.leads.filter((x) => x.status === 'sent').length;
    const pct = l.leads.length ? Math.round((sent / l.leads.length) * 100) : 0;
    return `
    <div class="lrow" data-id="${l.id}">
      <div class="lname"><b>${esc(l.name)}</b><span>${l.leads.length} leads · added ${new Date(l.createdAt).toLocaleDateString()}</span></div>
      <div class="mini"><div class="bar"><i style="width:${pct}%"></i></div><span>${sent} sent · ${pct}%</span></div>
      <div class="lacts">
        <button class="btn sm primary" data-l="open">Open</button>
        <button class="btn sm" data-l="export">Export CSV</button>
        <button class="btn sm" data-l="rename">Rename</button>
        <button class="btn sm danger" data-l="delete">Delete</button>
      </div>
    </div>`;
  }).join('');
}

function onListsClick(e) {
  const btn = e.target.closest('[data-l]');
  if (!btn) return;
  const id = btn.closest('.lrow').dataset.id;
  const list = D.lists.find((l) => l.id === id);
  if (!list) return;
  const a = btn.dataset.l;
  if (a === 'open') { D.activeListId = id; store.change(); filter = 'pending'; showTab('send'); }
  else if (a === 'export') {
    const blob = new Blob(['﻿' + toCSV(list.leads)], { type: 'text/csv' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `${list.name.replace(/[^\w-]+/g, '_')}.csv`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 2000);
  } else if (a === 'rename') {
    const row = btn.closest('.lrow');
    const nameEl = row.querySelector('.lname b');
    const input = document.createElement('input');
    input.value = list.name;
    input.className = 'inline';
    nameEl.replaceWith(input);
    input.focus();
    input.select();
    const done = () => { list.name = input.value.trim() || list.name; store.change(); renderAll(); };
    input.onblur = done;
    input.onkeydown = (ev) => { if (ev.key === 'Enter') input.blur(); if (ev.key === 'Escape') renderLists(); };
  } else if (a === 'delete') {
    if (btn.dataset.confirm !== '1') {
      btn.dataset.confirm = '1';
      btn.textContent = 'Click again to delete';
      setTimeout(() => { if (btn.isConnected) { btn.dataset.confirm = ''; btn.textContent = 'Delete'; } }, 3000);
      return;
    }
    D.lists = D.lists.filter((l) => l.id !== id);
    if (D.activeListId === id) D.activeListId = D.lists[0]?.id || null;
    store.change();
    renderAll();
  }
}

// ---------- SETTINGS ----------
function fillSettings() {
  const s = D.settings;
  $('#setName').value = s.senderName || '';
  $('#setBrand').value = s.brand || '';
  $('#setSig').value = s.signature || '';
  $('#setIntro').value = s.intro || '';
  $('#setSenders').value = (s.senders || []).join('\n');
  $('#setRotate').value = s.rotateEvery || 50;
  $('#setVia').value = s.sendVia || 'gmail';
  $('#svcList').innerHTML = Object.entries(SERVICES).map(([k, v]) => `
    <label class="check"><input type="checkbox" value="${k}" ${s.services.includes(k) ? 'checked' : ''} /> ${esc(v.label)}</label>`).join('');
  $('#acctEmail').textContent = store.local ? 'Not signed in. Data is saved on this device only.' : store.email;
}

function saveSettings() {
  const s = D.settings;
  s.senderName = $('#setName').value.trim();
  s.brand = $('#setBrand').value.trim();
  s.signature = $('#setSig').value.trim();
  s.intro = $('#setIntro').value.trim();
  s.senders = $('#setSenders').value.split(/[\s,;]+/).map((x) => x.trim().toLowerCase()).filter((x) => /@/.test(x));
  s.rotateEvery = Math.max(1, parseInt($('#setRotate').value, 10) || 50);
  s.sendVia = $('#setVia').value;
  const svc = $$('#svcList input:checked').map((i) => i.value);
  s.services = svc.length ? svc : s.services;
  store.change();
  fillSettings();
  renderSend();
  toast('Settings saved');
}

// ---------- LEADERBOARD ----------
async function renderBoard() {
  const box = $('#board');
  box.innerHTML = '<p class="empty">Loading…</p>';
  try {
    if (store.dirty) await store.syncNow(); // so your own latest count is included
    const { rows } = await store.api('leaderboard');
    if (!rows.length) { box.innerHTML = '<p class="empty">No one has sent anything yet.</p>'; return; }
    const medal = (r) => (r === 1 ? '🥇' : r === 2 ? '🥈' : r === 3 ? '🥉' : `#${r}`);
    box.innerHTML = rows.map((r) => `
      <div class="rank ${r.me ? 'me' : ''}">
        <span class="n ${r.rank <= 3 ? 'top' : ''}">${medal(r.rank)}</span>
        <span>${esc(r.name)}${r.me ? ' <span class="chip">You</span>' : ''}</span>
        <span class="s">${Number(r.sent).toLocaleString()} sent</span>
      </div>`).join('');
  } catch (e) {
    box.innerHTML = `<p class="empty">${esc(e.message)}</p>`;
  }
}

// ---------- ADMIN ----------
let adminUsers = [];
const ago = (t) => {
  if (!t) return 'never';
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 2) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h} h ago`;
  return `${Math.round(h / 24)} days ago`;
};

async function renderAdmin() {
  $('#pendingList').innerHTML = '<p class="empty">Loading…</p>';
  $('#userList').innerHTML = '';
  try {
    const { users, totals } = await store.api('admin');
    adminUsers = users;
    $('#adminTiles').innerHTML = `
      <div class="tile"><b>${totals.users}</b><span>users</span></div>
      <div class="tile ${totals.pending ? 'hot' : ''}"><b>${totals.pending}</b><span>waiting for approval</span></div>
      <div class="tile"><b>${totals.leads.toLocaleString()}</b><span>leads uploaded</span></div>
      <div class="tile"><b>${totals.sent.toLocaleString()}</b><span>emails sent</span></div>`;
    const pending = users.filter((u) => u.status === 'pending');
    $('#pendingList').innerHTML = pending.length
      ? pending.map((u) => `
        <div class="urow" data-email="${esc(u.email)}">
          <span class="em">${esc(u.email)}<small>signed up ${ago(u.createdAt)}</small></span>
          <span class="ust pending">Pending</span><span></span>
          <span class="uacts">
            <button class="btn sm primary" data-act="approve">Approve</button>
            <button class="btn sm danger" data-act="reject">Reject</button>
          </span>
        </div>`).join('')
      : '<p class="empty">No one is waiting.</p>';
    renderUsers();
  } catch (e) {
    $('#pendingList').innerHTML = `<p class="empty">${esc(e.message)}</p>`;
  }
}

function renderUsers() {
  const q = $('#userSearch').value.toLowerCase().trim();
  const rows = adminUsers.filter((u) => u.status !== 'pending' && (!q || u.email.includes(q) || u.displayName.toLowerCase().includes(q)));
  $('#userList').innerHTML = rows.length ? rows.map((u) => `
    <div class="urow" data-email="${esc(u.email)}">
      <span class="em">${esc(u.email)}<small>${u.displayName ? esc(u.displayName) + ' · ' : ''}joined ${new Date(u.createdAt).toLocaleDateString()} · active ${ago(u.lastActive)}</small></span>
      <span class="ust ${u.status}">${u.status === 'admin' ? 'Admin' : u.status[0].toUpperCase() + u.status.slice(1)}</span>
      <span class="nums">${u.leads.toLocaleString()} leads · ${u.sent.toLocaleString()} sent</span>
      <span class="uacts">${u.status === 'admin' ? '' : `
        ${u.status === 'suspended'
          ? '<button class="btn sm" data-act="unsuspend">Unsuspend</button>'
          : '<button class="btn sm" data-act="suspend">Suspend</button>'}
        <button class="btn sm danger" data-act="delete">Delete</button>`}
      </span>
    </div>`).join('') : '<p class="empty">No users match.</p>';
}

async function onAdminClick(e) {
  const btn = e.target.closest('[data-act]');
  if (!btn) return;
  const email = btn.closest('.urow').dataset.email;
  const action = btn.dataset.act;
  if ((action === 'delete' || action === 'reject') && btn.dataset.confirm !== '1') {
    btn.dataset.confirm = '1';
    btn.textContent = action === 'delete' ? 'Click again: deletes their lists too' : 'Click again to reject';
    setTimeout(() => { if (btn.isConnected) { btn.dataset.confirm = ''; btn.textContent = action === 'delete' ? 'Delete' : 'Reject'; } }, 3500);
    return;
  }
  btn.disabled = true;
  try {
    await store.api('admin', { method: 'POST', body: JSON.stringify({ action, email }) });
    toast({ approve: 'Approved', reject: 'Rejected', suspend: 'Suspended', unsuspend: 'Active again', delete: 'Deleted' }[action]);
    renderAdmin();
  } catch (err) {
    toast(err.message);
    btn.disabled = false;
  }
}

// expose for quick debugging in the console
window.__authorsend = { store, resolveSeason };

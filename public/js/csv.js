// AuthorSend — CSV + pasted-list import

export function parseCSV(text) {
  const rows = [];
  let row = [], field = '', inQ = false;
  const s = String(text || '').replace(/^﻿/, '');
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (inQ) {
      if (ch === '"') {
        if (s[i + 1] === '"') { field += '"'; i++; } else inQ = false;
      } else field += ch;
    } else if (ch === '"') inQ = true;
    else if (ch === ',') { row.push(field); field = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && s[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.some((c) => c.trim() !== '')) rows.push(row);
      row = [];
    } else field += ch;
  }
  row.push(field);
  if (row.some((c) => c.trim() !== '')) rows.push(row);
  return rows;
}

function detectSep(text) {
  const first = String(text || '').split(/\r?\n/)[0] || '';
  const counts = { ',': (first.match(/,/g) || []).length, ';': (first.match(/;/g) || []).length, '\t': (first.match(/\t/g) || []).length };
  return Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0];
}

function parseWithSep(text) {
  const sep = detectSep(text);
  if (sep === ',') return parseCSV(text);
  // swap separator to comma-safe parsing
  const rows = [];
  for (const line of String(text).replace(/^﻿/, '').split(/\r?\n/)) {
    if (line.trim()) rows.push(line.split(sep).map((c) => c.replace(/^"|"$/g, '').replace(/""/g, '"')));
  }
  return rows;
}

// Column names AuthorHunter exports, plus common alternatives
const COLS = {
  name: ['author', 'author name', 'name', 'full name', 'author_name'],
  firstName: ['first name', 'firstname', 'first_name', 'first'],
  book: ['book', 'book title', 'title', 'book name', 'book_title'],
  email: ['email', 'email address', 'e-mail', 'mail', 'contact email'],
  genre: ['genre', 'category'],
  platform: ['platform', 'source'],
  reviews: ['goodreads reviews', 'reviews', 'gr reviews', 'review count'],
  ratings: ['amazon ratings', 'ratings', 'rating count'],
  website: ['website', 'site', 'url', 'author website'],
  type: ['type', 'publisher type'],
};

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,24}/i;

export function leadsFromCSV(text) {
  const rows = parseWithSep(text);
  if (!rows.length) return { leads: [], error: 'The file is empty.' };
  const header = rows[0].map((h) => h.trim().toLowerCase());
  const idx = {};
  for (const [key, names] of Object.entries(COLS)) {
    idx[key] = header.findIndex((h) => names.includes(h));
  }
  if (idx.email < 0 && idx.website < 0) {
    return { leads: [], error: `No "Email" or "Website" column found. Columns in your file: ${rows[0].join(', ')}` };
  }
  const get = (r, k) => (idx[k] >= 0 ? String(r[idx[k]] ?? '').trim() : '');
  const leads = [];
  let noContact = 0;
  for (const r of rows.slice(1)) {
    const m = get(r, 'email').match(EMAIL_RE);
    const website = cleanUrl(get(r, 'website'));
    // keep rows with an email, or a website we can check for one
    if (!m && !website) { noContact++; continue; }
    leads.push({
      name: get(r, 'name'),
      firstName: get(r, 'firstName'),
      book: get(r, 'book'),
      email: m ? m[0].toLowerCase() : '',
      genre: get(r, 'genre'),
      platform: get(r, 'platform'),
      reviews: get(r, 'reviews'),
      ratings: get(r, 'ratings'),
      website,
      type: get(r, 'type'),
    });
  }
  return { leads, noContact, error: leads.length ? '' : 'No rows with an email or a website were found.' };
}

const URL_RE = /^(https?:\/\/)?(localhost|([a-z0-9-]+\.)+[a-z]{2,})(:\d+)?(\/\S*)?$/i;
function cleanUrl(u) {
  const s = String(u || '').trim();
  return URL_RE.test(s) && !s.includes('@') ? s : '';
}

// Pasted lines: "Name, Book, Email" or "Name, Book, Email, Genre" (any order: the email is detected)
export function leadsFromPaste(text) {
  const leads = [];
  for (const line of String(text || '').split(/\r?\n/)) {
    if (!line.trim()) continue;
    const parts = line.split(/\t|,|;|\|/).map((p) => p.trim()).filter(Boolean);
    const ei = parts.findIndex((p) => EMAIL_RE.test(p));
    const wi = parts.findIndex((p, i) => i !== ei && cleanUrl(p));
    if (ei < 0 && wi < 0) continue;
    const email = ei >= 0 ? parts[ei].match(EMAIL_RE)[0].toLowerCase() : '';
    const website = wi >= 0 ? cleanUrl(parts[wi]) : '';
    const rest = parts.filter((_, i) => i !== ei && i !== wi);
    leads.push({ name: rest[0] || '', book: rest[1] || '', email, website, genre: rest[2] || '', firstName: '', platform: '', reviews: '', ratings: '', type: '' });
  }
  return { leads, noContact: 0, error: leads.length ? '' : 'No lines with an email or website were found. Use: Name, Book, Email or Name, Book, Website' };
}

export function toCSV(leads) {
  const cols = [
    ['Author', 'name'], ['First name', 'firstName'], ['Book', 'book'], ['Email', 'email'], ['Genre', 'genre'],
    ['Platform', 'platform'], ['Goodreads reviews', 'reviews'], ['Amazon ratings', 'ratings'], ['Website', 'website'],
    ['Type', 'type'], ['Status', 'status'], ['Sent at', 'sentAt'], ['Sent from', 'sentFrom'],
  ];
  const cell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  return [cols.map((c) => cell(c[0])).join(','), ...leads.map((l) => cols.map(([, k]) => cell(k === 'sentAt' && l.sentAt ? new Date(l.sentAt).toLocaleString() : l[k])).join(','))].join('\n');
}

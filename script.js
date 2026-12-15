/* =========================================================
   TempMail Pro 2027 (v3.1) – multi-service, multi-inbox disposable email
   10 services · up to 5 inboxes at once · QR codes · OTP + verify-link detection
   ========================================================= */
'use strict';

/* ---------- helpers ---------- */
const $ = (id) => document.getElementById(id);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const store = {
  get(key, fallback) { try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : fallback; } catch { return fallback; } },
  set(key, val) { try { localStorage.setItem(key, JSON.stringify(val)); } catch {} },
  del(key) { try { localStorage.removeItem(key); } catch {} },
};
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const icon = (name) => `<svg class="i"><use href="#i-${name}"/></svg>`;
const pick = (arr) => arr[crypto.getRandomValues(new Uint32Array(1))[0] % arr.length];
const shuffle = (arr) => arr.map((v) => [Math.random(), v]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

function randomString(len, alphabet = 'abcdefghijklmnopqrstuvwxyz0123456789') {
  const buf = new Uint32Array(len);
  crypto.getRandomValues(buf);
  return Array.from(buf, (n) => alphabet[n % alphabet.length]).join('');
}
function friendlyUsername() {
  const a = ['swift', 'quiet', 'lucky', 'brave', 'sunny', 'cosmic', 'pixel', 'misty', 'neon', 'amber', 'nova', 'echo'];
  const b = ['fox', 'otter', 'panda', 'falcon', 'tiger', 'koala', 'raven', 'lynx', 'whale', 'gecko', 'heron', 'orca'];
  return `${pick(a)}${pick(b)}${randomString(4, '0123456789')}`;
}
function toIso(v) {
  if (v == null || v === '') return new Date().toISOString();
  if (typeof v === 'number') return new Date(v < 1e12 ? v * 1000 : v).toISOString();
  let d = new Date(v);
  if (isNaN(d) && typeof v === 'string') d = new Date(v.replace(' ', 'T') + 'Z');
  return isNaN(d) ? new Date().toISOString() : d.toISOString();
}
function timeAgo(iso) {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 45) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  return new Date(iso).toLocaleDateString();
}
function colorFor(str) {
  let h = 0;
  for (const c of String(str)) h = (h * 31 + c.charCodeAt(0)) % 360;
  return `linear-gradient(135deg, hsl(${h} 70% 58%), hsl(${(h + 40) % 360} 70% 48%))`;
}
const parser = new DOMParser();
function htmlToText(html) {
  if (!html) return '';
  const doc = parser.parseFromString(html, 'text/html');
  doc.querySelectorAll('style,script,head,title').forEach((n) => n.remove());
  doc.querySelectorAll('br,p,div,tr,li,h1,h2,h3,td').forEach((n) => n.append(' '));
  return (doc.body?.textContent || '').replace(/\s+/g, ' ').trim();
}
const decodeEntities = (s) => parser.parseFromString(String(s ?? ''), 'text/html').documentElement.textContent;
function parseFrom(raw) {
  if (Array.isArray(raw)) raw = raw[0];
  if (raw && typeof raw === 'object') return { name: raw.name || '', address: raw.address || raw.email || '' };
  const s = String(raw || '').trim();
  const m = s.match(/^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/);
  return m ? { name: m[1].trim(), address: m[2].trim() } : { name: '', address: s };
}
function hashId(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return 'h' + (h >>> 0).toString(36);
}
/** Run async fn over items with at most `n` in flight. */
async function pool(items, n, fn) {
  const queue = [...items];
  await Promise.all(Array.from({ length: Math.min(n, queue.length) }, async () => { while (queue.length) await fn(queue.shift()); }));
}

/** fetch wrapper: timeout, JSON, 429 back-off; errors carry .status */
async function http(url, { method = 'GET', headers = {}, body, raw = false, retries = 2, timeout = 15000 } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  let res;
  try { res = await fetch(url, { method, headers, body, signal: ctrl.signal }); }
  finally { clearTimeout(timer); }
  if (res.status === 429 && retries > 0) {
    await sleep(1200 * (3 - retries));
    return http(url, { method, headers, body, raw, retries: retries - 1, timeout });
  }
  if (!res.ok) { const e = new Error(`${method} ${url.split('?')[0]} → ${res.status}`); e.status = res.status; throw e; }
  if (raw) return res;
  const txt = await res.text();
  return txt ? JSON.parse(txt) : null;
}
const jsonBody = (obj) => ({ headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(obj) });
const expiredError = () => Object.assign(new Error('Inbox expired'), { status: 410 });

/* ---------- OTP + verify-link detection ---------- */
const OTP = {
  KEYWORDS: /(code|otp|one[-\s]?time|verification|verify|pin|passcode|password|token|confirm|security|log ?in|sign[-\s]?in|2fa|two[-\s]?factor|auth)/i,
  extract(subject, text) {
    const raw = `${subject || ''} . ${text || ''}`
      .replace(/https?:\/\/\S+/g, ' ')
      .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, ' ')
      .replace(/\s+/g, ' ');
    const subjEnd = (subject || '').length + 3;
    const re = /(?<![\w#@.\/+$£€-])(\d{3}[- ]\d{3}|\d{4,8}|[A-Z0-9]{5,8})(?![\w@\/%-]|\.\d)/g;
    let best = null;
    for (const m of raw.matchAll(re)) {
      const token = m[1];
      const code = token.replace(/[- ]/g, '');
      const isDigits = /^\d+$/.test(code);
      if (!isDigits && !(/\d/.test(code) && /[A-Z]/.test(code))) continue;
      const before = raw.slice(Math.max(0, m.index - 60), m.index);
      const after = raw.slice(m.index + token.length, m.index + token.length + 30);
      let score = 0;
      if (this.KEYWORDS.test(before)) score += 5;
      else if (this.KEYWORDS.test(after)) score += 3;
      if (m.index < subjEnd) score += 2;
      if (isDigits) score += code.length === 6 ? 3 : code.length === 4 ? 1 : 0.5;
      else score += 1;
      if (/^(19|20)\d\d$/.test(code)) score -= 5;
      if (/^(\d)\1+$/.test(code)) score -= 3;
      if (/(street|st\.|road|ave|suite|floor|ltd|inc|copyright|©)/i.test(before.slice(-25) + after)) score -= 4;
      if (!isDigits && !this.KEYWORDS.test(before + after)) score -= 10;
      if (score >= 3 && (!best || score > best.score)) best = { code, score };
    }
    return best ? best.code : null;
  },
  verifyLink(html, text) {
    const re = /(verif|confirm|activat|validat|magic|sign[-_ ]?in|log[-_ ]?in|reset)/i;
    if (html) {
      for (const a of parser.parseFromString(html, 'text/html').querySelectorAll('a[href^="http"]')) {
        if (re.test(a.textContent) || re.test(a.getAttribute('href'))) return a.getAttribute('href');
      }
    }
    return ((text || '').match(/https?:\/\/[^\s<>"')]+/g) || []).find((u) => re.test(u)) || null;
  },
};

/* =========================================================
   SERVICE ADAPTERS – all return the same normalised shapes:
     list item: { id, from:{name,address}, subject, intro, createdAt, seen?, hasAttachments }
     full:      { id, from, subject, html, text, attachments:[{filename,size,ref}] }
   Session data lives in `this.s` (JSON-safe, saved to localStorage).
   ========================================================= */
class Provider {
  constructor(meta) { this.meta = meta; this.s = null; }
  get canDelete() { return true; }
  get key() { return (App.settings.keys[this.meta.id] || '').trim(); }
  async probe() { return this.domains(); }
  async resume(s) { this.s = { ...s }; await this.messages(); }
  async markSeen() {}
  async deleteMessage() { throw new Error('Not supported by this service'); }
  async deleteAccount() {}
  async attachment() { throw new Error('Not supported by this service'); }
  /** For services that return full bodies in the list call */
  cacheFull(items) { this.cache = new Map(items.map((f) => [f.id, f])); }
  async message(id) { if (!this.cache?.has(id)) await this.messages(); return this.cache?.get(id); }
}

/* --- mail.tm / mail.gw: private inbox (password + JWT) --- */
class HydraProvider extends Provider {
  async req(path, { method = 'GET', body, auth = true, raw = false } = {}, retried = false) {
    const headers = { Accept: 'application/json' };
    if (body) headers['Content-Type'] = method === 'PATCH' ? 'application/merge-patch+json' : 'application/json';
    if (auth && this.s?.token) headers.Authorization = `Bearer ${this.s.token}`;
    try {
      return await http(this.meta.base + path, { method, headers, body: body ? JSON.stringify(body) : undefined, raw });
    } catch (e) {
      if (e.status === 401 && auth && this.s?.password && !retried) { await this.login(); return this.req(path, { method, body, auth, raw }, true); }
      if (e.status === 401 && auth) throw expiredError();
      throw e;
    }
  }
  static list(d) { return d?.['hydra:member'] ?? d?.member ?? (Array.isArray(d) ? d : []); }
  async login() { this.s.token = (await this.req('/token', { method: 'POST', body: { address: this.s.address, password: this.s.password }, auth: false })).token; }
  async domains() { return HydraProvider.list(await this.req('/domains', { auth: false })).filter((d) => d.isActive !== false).map((d) => d.domain); }
  async create(user, domain) {
    const doms = domain ? [domain] : (App.domainCache[this.meta.id]?.length ? App.domainCache[this.meta.id] : await this.domains());
    if (!doms.length) throw new Error('no domains');
    const address = `${(user || friendlyUsername()).toLowerCase()}@${pick(doms)}`;
    const password = randomString(20, 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789');
    const acc = await this.req('/accounts', { method: 'POST', body: { address, password }, auth: false });
    this.s = { address, password, accountId: acc.id };
    await this.login();
    return this.s;
  }
  async messages() {
    return HydraProvider.list(await this.req('/messages?page=1')).map((m) => ({
      id: m.id, from: parseFrom(m.from), subject: m.subject, intro: m.intro, createdAt: m.createdAt, seen: m.seen, hasAttachments: m.hasAttachments,
    }));
  }
  async message(id) {
    const f = await this.req(`/messages/${id}`);
    return {
      id, from: parseFrom(f.from), subject: f.subject, html: Array.isArray(f.html) ? f.html.join('') : f.html || '', text: f.text || '',
      attachments: (f.attachments || []).map((a) => ({ filename: a.filename, size: a.size, ref: a.downloadUrl })),
    };
  }
  markSeen(id) { return this.req(`/messages/${id}`, { method: 'PATCH', body: { seen: true } }); }
  deleteMessage(id) { return this.req(`/messages/${id}`, { method: 'DELETE' }); }
  deleteAccount() { return this.req(`/accounts/${this.s.accountId}`, { method: 'DELETE' }); }
  async attachment(a) { return (await this.req(a.ref, { raw: true })).blob(); }
}

/* --- Guerrilla Mail: session token, one inbox on 11 domains --- */
const GUERRILLA_DOMAINS = ['sharklasers.com', 'grr.la', 'guerrillamail.com', 'guerrillamail.net', 'guerrillamail.org', 'guerrillamail.biz',
  'guerrillamail.de', 'guerrillamail.info', 'guerrillamailblock.com', 'pokemail.net', 'spam4.me'];
class GuerrillaProvider extends Provider {
  async call(f, params = {}) {
    const q = new URLSearchParams({ f, ip: '127.0.0.1', agent: 'TempMailPro', ...params });
    if (this.s?.sid) q.set('sid_token', this.s.sid);
    const r = await http(`${this.meta.base}?${q}`);
    if (r?.sid_token && this.s) this.s.sid = r.sid_token;
    return r;
  }
  async probe() { await new GuerrillaProvider(this.meta).call('get_email_address', { lang: 'en' }); return GUERRILLA_DOMAINS; }
  async domains() { return GUERRILLA_DOMAINS; }
  async create(user, domain) {
    this.s = {};
    const r = await this.call('get_email_address', { lang: 'en' });
    if (!r?.email_addr) throw new Error('no address');
    this.s.sid = r.sid_token;
    let local = r.email_addr.split('@')[0];
    if (user) local = (await this.call('set_email_user', { email_user: user, lang: 'en' })).email_addr.split('@')[0];
    Object.assign(this.s, { local, address: `${local}@${GUERRILLA_DOMAINS.includes(domain) ? domain : pick(GUERRILLA_DOMAINS)}` });
    return this.s;
  }
  async messages() {
    const r = await this.call('get_email_list', { offset: 0, seq: 0 });
    if (r?.email && r.email.split('@')[0] !== this.s.local) throw expiredError();
    return (r?.list || []).map((m) => ({
      id: String(m.mail_id), from: parseFrom(decodeEntities(m.mail_from)), subject: decodeEntities(m.mail_subject),
      intro: decodeEntities(m.mail_excerpt), createdAt: toIso(+m.mail_timestamp), seen: String(m.mail_read) === '1' ? true : undefined, hasAttachments: +m.att > 0,
    }));
  }
  async message(id) {
    const f = await this.call('fetch_email', { email_id: id });
    return { id, from: parseFrom(decodeEntities(f.mail_from)), subject: decodeEntities(f.mail_subject), html: f.mail_body || '', text: htmlToText(f.mail_body), attachments: [] };
  }
  deleteMessage(id) { return this.call('del_email', { 'email_ids[]': id }); }
  deleteAccount() { return this.call('forget_me', { email_addr: this.s.address }); }
}

/* --- TempMail Plus: 9 domains, public inbox by name --- */
const TMPLUS_DOMAINS = ['mailto.plus', 'fexpost.com', 'fexbox.org', 'mailbox.in.ua', 'rover.info', 'chitthi.in', 'fextemp.com', 'any.pink', 'merepost.com'];
class TempMailPlusProvider extends Provider {
  list(email) { return http(`${this.meta.base}/mails?email=${encodeURIComponent(email)}&limit=20&epin=`); }
  async probe() { await this.list(`probe${randomString(8)}@mailto.plus`); return TMPLUS_DOMAINS; }
  async domains() { return TMPLUS_DOMAINS; }
  async create(user, domain) {
    const address = `${(user || friendlyUsername() + randomString(3)).toLowerCase()}@${TMPLUS_DOMAINS.includes(domain) ? domain : pick(TMPLUS_DOMAINS)}`;
    const r = await this.list(address);
    if (r && r.result === false) throw new Error('rejected');
    this.s = { address };
    return this.s;
  }
  async messages() {
    const r = await this.list(this.s.address);
    return (r?.mail_list || []).map((m) => ({
      id: String(m.mail_id), from: { name: m.from_name || '', address: m.from_mail || '' }, subject: m.subject, intro: '',
      createdAt: toIso(m.time), seen: m.is_new === false ? true : undefined, hasAttachments: m.attachment_count > 0,
    }));
  }
  async message(id) {
    const f = await http(`${this.meta.base}/mails/${id}?email=${encodeURIComponent(this.s.address)}&epin=`);
    return { id, from: { name: f.from_name || '', address: f.from_mail || '' }, subject: f.subject, html: f.html || '', text: f.text || htmlToText(f.html), attachments: [] };
  }
  deleteMessage(id) {
    return http(`${this.meta.base}/mails/${id}`, {
      method: 'DELETE', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ email: this.s.address, epin: '' }).toString(),
    });
  }
}

/* --- tempmail.lol: private (token), random domain, 1 hour --- */
class TempMailLolProvider extends Provider {
  get canDelete() { return false; }
  async probe() { return []; }
  async domains() { return []; }
  async create(user) {
    const r = await http(`${this.meta.base}/inbox/create`, { method: 'POST', ...jsonBody(user ? { prefix: user } : {}) });
    if (!r?.address || !r?.token) throw new Error('no address');
    this.s = { address: r.address, token: r.token };
    return this.s;
  }
  async messages() {
    const r = await http(`${this.meta.base}/inbox?token=${encodeURIComponent(this.s.token)}`);
    if (r?.expired) throw expiredError();
    const full = (r?.emails || []).map((m) => {
      const text = m.body || htmlToText(m.html);
      return { id: m._id || m.id || hashId(`${m.date}|${m.from}|${m.subject}`), from: parseFrom(m.from), subject: m.subject, html: m.html || '', text, attachments: [], createdAt: toIso(m.date) };
    });
    this.cacheFull(full);
    return full.map((f) => ({ id: f.id, from: f.from, subject: f.subject, intro: f.text.slice(0, 160), createdAt: f.createdAt, hasAttachments: false }));
  }
}

/* --- temp-mail.io (public web API, experimental): private (token) --- */
class TempMailIoProvider extends Provider {
  async domains() { return ((await http(`${this.meta.base}/domains`))?.domains || []).map((d) => d.name).filter(Boolean); }
  async create(user, domain) {
    const body = user && domain ? { name: user, domain } : { min_name_length: 10, max_name_length: 10 };
    const r = await http(`${this.meta.base}/email/new`, { method: 'POST', ...jsonBody(body) });
    if (!r?.email) throw new Error('no address');
    this.s = { address: r.email, token: r.token };
    return this.s;
  }
  async messages() {
    const list = await http(`${this.meta.base}/email/${encodeURIComponent(this.s.address)}/messages`);
    const full = (Array.isArray(list) ? list : []).map((m) => ({
      id: String(m.id), from: parseFrom(m.from), subject: m.subject, html: m.body_html || '', text: m.body_text || htmlToText(m.body_html),
      attachments: [], createdAt: toIso(m.created_at), hasAtt: (m.attachments || []).length > 0,
    }));
    this.cacheFull(full);
    return full.map((f) => ({ id: f.id, from: f.from, subject: f.subject, intro: f.text.slice(0, 160), createdAt: f.createdAt, hasAttachments: f.hasAtt }));
  }
  get canDelete() { return false; }
  deleteAccount() { return http(`${this.meta.base}/email/${encodeURIComponent(this.s.address)}`, { method: 'DELETE', ...jsonBody({ token: this.s.token }) }); }
}

/* --- NenzMail (experimental, schema read defensively) --- */
class NenzMailProvider extends Provider {
  get canDelete() { return false; }
  async probe() { return []; }
  async domains() { return []; }
  async create() {
    const r = await http(`${this.meta.base}/inbox/create`, { method: 'POST', ...jsonBody({}) });
    const d = r?.data || r?.inbox || r || {};
    const address = d.email || d.address;
    if (!address || !address.includes('@')) throw new Error('no address');
    this.s = { address, token: d.token || d.key || null };
    return this.s;
  }
  async messages() {
    const q = this.s.token ? `?token=${encodeURIComponent(this.s.token)}` : '';
    const r = await http(`${this.meta.base}/inbox/${encodeURIComponent(this.s.address)}/emails${q}`);
    const arr = Array.isArray(r) ? r : r?.emails || r?.data || r?.messages || [];
    const full = arr.map((m) => {
      const html = m.html || m.body_html || '';
      const text = m.text || m.body || m.body_text || htmlToText(html);
      const createdAt = toIso(m.date || m.received_at || m.receivedAt || m.created_at || m.timestamp);
      return { id: String(m.id || m._id || hashId(`${createdAt}|${m.from}|${m.subject}`)), from: parseFrom(m.from), subject: m.subject || '', html, text, attachments: [], createdAt };
    });
    this.cacheFull(full);
    return full.map((f) => ({ id: f.id, from: f.from, subject: f.subject, intro: f.text.slice(0, 160), createdAt: f.createdAt, hasAttachments: false }));
  }
}

/* --- Maildrop: public @maildrop.cc (GraphQL) --- */
class MaildropProvider extends Provider {
  async gql(query, variables) {
    const r = await http(this.meta.base, { method: 'POST', ...jsonBody({ query, variables }) });
    if (r?.errors?.length) throw new Error(r.errors[0].message);
    return r.data;
  }
  async probe() { await this.gql('query { ping(message: "hi") }'); return ['maildrop.cc']; }
  async domains() { return ['maildrop.cc']; }
  async create(user) {
    const box = (user || `${friendlyUsername()}${randomString(5)}`).toLowerCase();
    await this.gql('query ($m: String!) { inbox(mailbox: $m) { id } }', { m: box });
    this.s = { address: `${box}@maildrop.cc`, mailbox: box };
    return this.s;
  }
  async messages() {
    const d = await this.gql('query ($m: String!) { inbox(mailbox: $m) { id headerfrom subject date } }', { m: this.s.mailbox });
    return (d.inbox || []).map((m) => ({ id: m.id, from: parseFrom(m.headerfrom), subject: m.subject, intro: '', createdAt: toIso(m.date), hasAttachments: false }));
  }
  async message(id) {
    const f = (await this.gql('query ($m: String!, $id: String!) { message(mailbox: $m, id: $id) { id headerfrom subject date html data } }', { m: this.s.mailbox, id })).message || {};
    return { id, from: parseFrom(f.headerfrom), subject: f.subject, html: f.html || '', text: f.html ? htmlToText(f.html) : f.data || '', attachments: [] };
  }
  deleteMessage(id) { return this.gql('mutation ($m: String!, $id: String!) { delete(mailbox: $m, id: $id) }', { m: this.s.mailbox, id }); }
}

/* --- Mailsac: public @mailsac.com, free API key --- */
class MailsacProvider extends Provider {
  req(path, opts = {}) {
    if (!this.key) throw Object.assign(new Error('Mailsac needs a free API key'), { status: 401 });
    return http(this.meta.base + path, { ...opts, headers: { 'Mailsac-Key': this.key, ...(opts.headers || {}) } });
  }
  async probe() { await this.req('/me'); return ['mailsac.com']; }
  async domains() { return ['mailsac.com']; }
  async create(user) {
    const address = `${(user || friendlyUsername() + randomString(4)).toLowerCase()}@mailsac.com`;
    await this.req(`/addresses/${encodeURIComponent(address)}/message-count`);
    this.s = { address };
    return this.s;
  }
  async messages() {
    const list = await this.req(`/addresses/${encodeURIComponent(this.s.address)}/messages`);
    return (list || []).map((m) => ({
      id: m._id, from: parseFrom(m.from), subject: m.subject, intro: '', createdAt: toIso(m.received), hasAttachments: (m.attachments || []).length > 0,
    }));
  }
  async message(id) {
    const addr = encodeURIComponent(this.s.address);
    const [html, text] = await Promise.all([
      this.req(`/body/${addr}/${id}`, { raw: true }).then((r) => r.text()).catch(() => ''),
      this.req(`/text/${addr}/${id}`, { raw: true }).then((r) => r.text()).catch(() => ''),
    ]);
    const m = this.lastList?.find((x) => x.id === id);
    return { id, from: m?.from || { name: '', address: '' }, subject: m?.subject || '', html, text: text || htmlToText(html), attachments: [] };
  }
  deleteMessage(id) { return this.req(`/addresses/${encodeURIComponent(this.s.address)}/messages/${id}`, { method: 'DELETE' }); }
}
// keep subject/from for the viewer without an extra request
const _mailsacMessages = MailsacProvider.prototype.messages;
MailsacProvider.prototype.messages = async function () { return (this.lastList = await _mailsacMessages.call(this)); };

/* --- DropMail: free token, many domains (GraphQL) --- */
class DropMailProvider extends Provider {
  get canDelete() { return false; }
  async gql(query, variables) {
    if (!this.key) throw Object.assign(new Error('DropMail needs a free token'), { status: 401 });
    const r = await http(this.meta.base + encodeURIComponent(this.key), { method: 'POST', ...jsonBody({ query, variables }) });
    if (r?.errors?.length) throw new Error(r.errors[0].message);
    return r.data;
  }
  async domainList() { return (this._d ||= (await this.gql('query { domains { id name } }')).domains || []); }
  async domains() { return (await this.domainList()).map((d) => d.name); }
  async create(user, domain) {
    const list = await this.domainList();
    const d = list.find((x) => x.name === domain) || pick(list);
    const r = (await this.gql('mutation ($d: ID!) { introduceSession(input: {withAddress: true, domainId: $d}) { id addresses { address } } }', { d: d.id })).introduceSession;
    this.s = { address: r.addresses[0].address, sessionId: r.id };
    return this.s;
  }
  async messages() {
    const d = await this.gql('query ($id: ID!) { session(id: $id) { mails { id fromAddr headerSubject text html receivedAt } } }', { id: this.s.sessionId });
    if (!d.session) throw expiredError();
    const full = d.session.mails.map((m) => ({ id: m.id, from: parseFrom(m.fromAddr), subject: m.headerSubject, html: m.html || '', text: m.text || '', attachments: [], createdAt: toIso(m.receivedAt) }));
    this.cacheFull(full);
    return full.map((f) => ({ id: f.id, from: f.from, subject: f.subject, intro: f.text.slice(0, 160), createdAt: f.createdAt, hasAttachments: false }));
  }
}

/* ---------- service registry (add new services here) ----------
   priv: only someone with the secret token/password can read the inbox
   key:  service needs a free key → { label, url }
   beta: unofficial/undocumented API, may stop working                */
const PROVIDERS = [
  { id: 'mailtm', name: 'mail.tm', Cls: HydraProvider, base: 'https://api.mail.tm', note: 'Lasts until deleted · attachments', priv: true, custom: true, on: true },
  { id: 'mailgw', name: 'mail.gw', Cls: HydraProvider, base: 'https://api.mail.gw', note: 'Lasts until deleted · attachments', priv: true, custom: true, on: true },
  { id: 'tmlol', name: 'tempmail.lol', Cls: TempMailLolProvider, base: 'https://api.tempmail.lol/v2', note: 'Random domain · 1 hour', priv: true, custom: true, on: true },
  { id: 'tmio', name: 'temp-mail.io', Cls: TempMailIoProvider, base: 'https://api.internal.temp-mail.io/api/v3', note: 'Several domains · unofficial API', priv: true, custom: true, on: true, beta: true },
  { id: 'guerrilla', name: 'Guerrilla Mail', Cls: GuerrillaProvider, base: 'https://api.guerrillamail.com/ajax.php', note: '11 domains · ~1 hour after last check', priv: false, custom: true, on: true },
  { id: 'tmplus', name: 'TempMail Plus', Cls: TempMailPlusProvider, base: 'https://tempmail.plus/api', note: '9 domains · unofficial API', priv: false, custom: true, on: true, beta: true },
  { id: 'maildrop', name: 'Maildrop', Cls: MaildropProvider, base: 'https://api.maildrop.cc/graphql', note: 'maildrop.cc', priv: false, custom: true, on: true },
  { id: 'nenz', name: 'NenzMail', Cls: NenzMailProvider, base: 'https://api.nenzmail.com/api', note: 'Random domain · 1 hour · new API', priv: false, custom: false, on: true, beta: true },
  { id: 'mailsac', name: 'Mailsac', Cls: MailsacProvider, base: 'https://mailsac.com/api', note: 'mailsac.com · needs a free key', priv: false, custom: true, on: false, key: { label: 'Free API key', url: 'https://mailsac.com/api-keys' } },
  { id: 'dropmail', name: 'DropMail', Cls: DropMailProvider, base: 'https://dropmail.me/api/graphql/', note: 'Many domains · needs a free token', priv: true, custom: false, on: false, key: { label: 'Free token (af_…)', url: 'https://dropmail.me/api/' } },
];
const metaById = (id) => PROVIDERS.find((p) => p.id === id);
const makeProvider = (meta) => new meta.Cls(meta);

const KEYS = { session: 'tmp:v2:session', history: 'tmp:v2:history', settings: 'tmp:v2:settings', theme: 'tmp:v2:theme', probe: 'tmp:v3:probe' };
const PROBE_TTL = 6 * 3600e3;
const FAST_WINDOW = 3 * 60e3;   // poll faster right after a new address (that's when codes arrive)
const DEFAULT_SETTINGS = {
  auto: true, interval: 8, autoCopy: true, sound: true, notify: false, images: false, preferPrivate: true,
  services: Object.fromEntries(PROVIDERS.map((p) => [p.id, p.on])), keys: {},
};
function loadSettings() {
  const s = store.get(KEYS.settings, {});
  const keys = { ...(s.keys || {}) };
  if (s.dropmailToken && !keys.dropmail) keys.dropmail = s.dropmailToken;    // migrate v2.1
  return { ...DEFAULT_SETTINGS, ...s, keys, services: { ...DEFAULT_SETTINGS.services, ...(s.services || {}) } };
}

/* =========================================================
   QR CODE GENERATOR (byte mode, ECC level L, versions 1–20)
   Self-contained so the app keeps working offline.
   ========================================================= */
const QR = (() => {
  // [blocks, totalCodewords, dataCodewords] (repeated for 2nd block group)
  const BLOCKS = [null, [1, 26, 19], [1, 44, 34], [1, 70, 55], [1, 100, 80], [1, 134, 108], [2, 86, 68], [2, 98, 78], [2, 121, 97], [2, 146, 116],
    [2, 86, 68, 2, 87, 69], [4, 101, 81], [2, 116, 92, 2, 117, 93], [4, 133, 107], [3, 145, 115, 1, 146, 116], [5, 109, 87, 1, 110, 88],
    [5, 122, 98, 1, 123, 99], [1, 135, 107, 5, 136, 108], [5, 150, 120, 1, 151, 121], [3, 141, 113, 4, 142, 114], [3, 135, 107, 5, 136, 108]];
  const ALIGN = [null, [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50], [6, 30, 54], [6, 32, 58],
    [6, 34, 62], [6, 26, 46, 66], [6, 26, 48, 70], [6, 26, 50, 74], [6, 30, 54, 78], [6, 30, 56, 82], [6, 30, 58, 86], [6, 34, 62, 90]];
  const EXP = new Array(512), LOG = new Array(256);
  for (let i = 0, x = 1; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 256) x ^= 0x11d; }
  for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
  const mul = (a, b) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);
  const bitLen = (x) => 32 - Math.clz32(x);
  const bch = (data, gen, deg) => { let r = data << deg; const gl = bitLen(gen); while (bitLen(r) >= gl) r ^= gen << (bitLen(r) - gl); return (data << deg) | r; };
  const MASKS = [
    (i, j) => (i + j) % 2 === 0, (i) => i % 2 === 0, (i, j) => j % 3 === 0, (i, j) => (i + j) % 3 === 0,
    (i, j) => (Math.floor(i / 2) + Math.floor(j / 3)) % 2 === 0, (i, j) => ((i * j) % 2) + ((i * j) % 3) === 0,
    (i, j) => (((i * j) % 2) + ((i * j) % 3)) % 2 === 0, (i, j) => (((i * j) % 3) + ((i + j) % 2)) % 2 === 0,
  ];

  function rsRemainder(data, n) {
    let gen = [1];
    for (let i = 0; i < n; i++) {
      const next = new Array(gen.length + 1).fill(0);
      gen.forEach((g, j) => { next[j] ^= g; next[j + 1] ^= mul(g, EXP[i]); });
      gen = next;
    }
    const res = new Array(n).fill(0);
    for (const b of data) {
      const f = b ^ res.shift();
      res.push(0);
      if (f) for (let i = 0; i < n; i++) res[i] ^= mul(gen[i + 1], f);
    }
    return res;
  }

  function codewords(text) {
    const bytes = [...new TextEncoder().encode(text)];
    let ver = 1, dataCw = 0;
    for (; ver <= 20; ver++) {
      const b = BLOCKS[ver];
      dataCw = 0;
      for (let i = 0; i < b.length; i += 3) dataCw += b[i] * b[i + 2];
      if (4 + (ver < 10 ? 8 : 16) + bytes.length * 8 <= dataCw * 8) break;
    }
    if (ver > 20) throw new Error('Too long for a QR code');
    const bits = [];
    const put = (v, n) => { for (let i = n - 1; i >= 0; i--) bits.push((v >>> i) & 1); };
    put(4, 4); put(bytes.length, ver < 10 ? 8 : 16); bytes.forEach((b) => put(b, 8));
    put(0, Math.min(4, dataCw * 8 - bits.length));
    while (bits.length % 8) bits.push(0);
    const data = [];
    for (let i = 0; i < bits.length; i += 8) data.push(bits.slice(i, i + 8).reduce((a, b) => (a << 1) | b, 0));
    for (let p = 0; data.length < dataCw; p ^= 1) data.push(p ? 0x11 : 0xec);

    const dcs = [], ecs = [];
    const b = BLOCKS[ver];
    let off = 0;
    for (let i = 0; i < b.length; i += 3) {
      for (let k = 0; k < b[i]; k++) {
        const dc = data.slice(off, off + b[i + 2]);
        off += b[i + 2];
        dcs.push(dc);
        ecs.push(rsRemainder(dc, b[i + 1] - b[i + 2]));
      }
    }
    const out = [];
    const maxDc = Math.max(...dcs.map((d) => d.length));
    for (let i = 0; i < maxDc; i++) dcs.forEach((d) => { if (i < d.length) out.push(d[i]); });
    for (let i = 0; i < ecs[0].length; i++) ecs.forEach((e) => out.push(e[i]));
    return { ver, cw: out };
  }

  function build(ver, cw, mask) {
    const n = ver * 4 + 17;
    const M = Array.from({ length: n }, () => new Array(n).fill(null));
    const probe = (r0, c0) => {
      for (let r = -1; r <= 7; r++) for (let c = -1; c <= 7; c++) {
        const R = r0 + r, C = c0 + c;
        if (R < 0 || R >= n || C < 0 || C >= n) continue;
        M[R][C] = (r >= 0 && r <= 6 && (c === 0 || c === 6)) || (c >= 0 && c <= 6 && (r === 0 || r === 6)) || (r >= 2 && r <= 4 && c >= 2 && c <= 4);
      }
    };
    probe(0, 0); probe(n - 7, 0); probe(0, n - 7);
    for (const r of ALIGN[ver]) for (const c of ALIGN[ver]) {
      if (M[r][c] !== null) continue;
      for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) M[r + y][c + x] = Math.max(Math.abs(x), Math.abs(y)) !== 1;
    }
    for (let i = 8; i < n - 8; i++) {
      if (M[i][6] === null) M[i][6] = i % 2 === 0;
      if (M[6][i] === null) M[6][i] = i % 2 === 0;
    }
    const fmt = bch((1 << 3) | mask, 0x537, 10) ^ 0x5412;           // ECC level L
    for (let i = 0; i < 15; i++) {
      const bit = ((fmt >> i) & 1) === 1;
      if (i < 6) M[i][8] = bit; else if (i < 8) M[i + 1][8] = bit; else M[n - 15 + i][8] = bit;
      if (i < 8) M[8][n - i - 1] = bit; else if (i < 9) M[8][15 - i] = bit; else M[8][14 - i] = bit;
    }
    M[n - 8][8] = true;
    if (ver >= 7) {
      const v = bch(ver, 0x1f25, 12);
      for (let i = 0; i < 18; i++) {
        const bit = ((v >> i) & 1) === 1;
        M[Math.floor(i / 3)][(i % 3) + n - 11] = bit;
        M[(i % 3) + n - 11][Math.floor(i / 3)] = bit;
      }
    }
    const fn = MASKS[mask];
    let inc = -1, row = n - 1, bitIdx = 7, byteIdx = 0;
    for (let col = n - 1; col > 0; col -= 2) {
      if (col === 6) col--;
      for (;;) {
        for (let c = 0; c < 2; c++) {
          if (M[row][col - c] !== null) continue;
          let dark = byteIdx < cw.length && ((cw[byteIdx] >>> bitIdx) & 1) === 1;
          if (fn(row, col - c)) dark = !dark;
          M[row][col - c] = dark;
          if (--bitIdx === -1) { byteIdx++; bitIdx = 7; }
        }
        row += inc;
        if (row < 0 || row >= n) { row -= inc; inc = -inc; break; }
      }
    }
    return M;
  }

  function penalty(M) {
    const n = M.length;
    let p = 0, dark = 0;
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
      if (M[r][c]) dark++;
      if (r < n - 1 && c < n - 1 && M[r][c] === M[r + 1][c] && M[r][c] === M[r][c + 1] && M[r][c] === M[r + 1][c + 1]) p += 3;
    }
    const scan = (get) => {
      for (let a = 0; a < n; a++) {
        let run = 1, s = get(a, 0) ? '1' : '0';
        for (let b = 1; b < n; b++) {
          const v = get(a, b);
          s += v ? '1' : '0';
          if (v === get(a, b - 1)) run++; else { if (run >= 5) p += run - 2; run = 1; }
        }
        if (run >= 5) p += run - 2;
        for (const pat of ['10111010000', '00001011101']) for (let i = s.indexOf(pat); i !== -1; i = s.indexOf(pat, i + 1)) p += 40;
      }
    };
    scan((a, b) => M[a][b]);
    scan((a, b) => M[b][a]);
    return p + Math.floor(Math.abs((dark * 100) / (n * n) - 50) / 5) * 10;
  }

  function matrix(text) {
    const { ver, cw } = codewords(text);
    let best = null;
    for (let mask = 0; mask < 8; mask++) {
      const M = build(ver, cw, mask);
      const p = penalty(M);
      if (!best || p < best.p) best = { M, p };
    }
    return best.M;
  }

  function svg(text, quiet = 4) {
    const M = matrix(text);
    const size = M.length + quiet * 2;
    let d = '';
    M.forEach((row, r) => row.forEach((dark, c) => { if (dark) d += `M${c + quiet} ${r + quiet}h1v1h-1z`; }));
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges" role="img" aria-label="QR code"><rect width="${size}" height="${size}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
  }
  return { svg, matrix };
})();

/* =========================================================
   INBOX: one watched address (several can be open as tabs)
   ========================================================= */
const MAX_INBOXES = 5;
KEYS.inboxes = 'tmp:v3:inboxes';

class Inbox {
  constructor(prov, session) {
    this.prov = prov;
    this.session = session;
    this.messages = [];
    this.known = new Set();
    this.details = new Map();
    this.otpById = new Map();
    this.localSeen = new Set(session.localSeen || []);
    this.firstLoad = true;
    this.failures = 0;
    this.polling = false;
    this.timer = null;
    this.nextPollAt = 0;
    this.lastOtp = null;       // { code, link, m }
    this.newCode = false;      // a code arrived while this tab was in the background
    this.status = { text: `Listening for new mail · ${prov.meta.name}`, kind: 'ok' };
    this.closed = false;
  }
  get address() { return this.session.address; }
  get meta() { return this.prov.meta; }
  get unread() { return this.messages.reduce((n, m) => n + (m.seen ? 0 : 1), 0); }
  snapshot() {
    this.session.data = this.prov.s;
    this.session.localSeen = [...this.localSeen].slice(-200);
    return this.session;
  }
}

/* ---------- App ---------- */
const App = {
  inboxes: [],
  active: null,
  settings: loadSettings(),
  health: {},
  domainCache: {},
  busy: false,
  current: null,             // { inbox, m } open in the viewer
  lastSig: '',
  qrMode: 'address',

  enabledProviders() {
    return PROVIDERS.filter((p) => this.settings.services[p.id] && (!p.key || (this.settings.keys[p.id] || '').trim()));
  },

  /* ----- lifecycle ----- */
  async init() {
    $('year').textContent = Math.max(new Date().getFullYear(), 2027);   // 2027 edition, keeps counting up after
    $('footerServices').textContent = `${PROVIDERS.length} free email services`;
    this.bindUI();
    this.applySettingsToUI();
    this.loadProbeCache();
    this.renderServices();
    this.renderDomainSelect();
    this.renderHistory();
    this.renderTabs();
    this.updateOnline();

    const cacheFresh = Date.now() - (store.get(KEYS.probe, {}).ts || 0) < PROBE_TTL;
    const probing = cacheFresh ? Promise.resolve() : this.probeAll();
    const imported = this.readImportHash();

    // restore every open tab (migrates the single v2/v3 session too)
    let saved = store.get(KEYS.inboxes, null);
    if (!saved) { const old = store.get(KEYS.session, null); saved = old?.data ? { active: old.address, list: [old] } : null; }
    if (saved?.list?.length) {
      this.setBusy(true, saved.list.length > 1 ? `Restoring ${saved.list.length} inboxes…` : 'Restoring your inbox…');
      const restored = await Promise.all(saved.list.slice(0, MAX_INBOXES).map((s) => this.resumeSession(s)));
      this.setBusy(false);
      restored.filter(Boolean).forEach((ib) => this.inboxes.push(ib));
    }
    if (imported) await this.openSession(imported, 'Opened from QR code');
    if (!this.inboxes.length) {
      if (!cacheFresh) await probing.catch(() => {});
      await this.create();
    } else {
      if (!this.active) this.setActive(this.inboxes.find((i) => i.address === saved?.active) || this.inboxes[0], false);
      this.inboxes.forEach((ib) => this.poll(ib));
      this.saveInboxes();
    }
    if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});
  },

  loadProbeCache() {
    const c = store.get(KEYS.probe, null);
    if (!c || Date.now() - c.ts > PROBE_TTL) return;
    this.domainCache = c.domains || {};
    this.health = c.health || {};
  },
  saveProbeCache() { store.set(KEYS.probe, { ts: Date.now(), domains: this.domainCache, health: this.health }); },

  async probeAll() {
    await Promise.all(this.enabledProviders().map((meta) => this.probe(meta, false)));
    this.saveProbeCache();
    this.renderDomainSelect();
  },
  async probe(meta, save = true) {
    this.health[meta.id] = 'checking';
    this.renderServices();
    try {
      const doms = await makeProvider(meta).probe();
      this.domainCache[meta.id] = doms;
      this.health[meta.id] = doms.length ? 'ok' : 'untested';
    } catch (e) {
      console.warn(meta.name, 'unavailable:', e.message);
      this.health[meta.id] = 'fail';
    }
    this.renderServices();
    if (save) { this.saveProbeCache(); this.renderDomainSelect(); }
  },

  /** Rebuild an Inbox from a saved session, or null if it has expired. */
  async resumeSession(s) {
    const meta = metaById(s?.providerId);
    if (!meta || !s.data) return null;
    const prov = makeProvider(meta);
    try { await prov.resume(s.data); } catch (e) { console.warn('restore failed', s.address, e.message); return null; }
    s.data = prov.s;
    return new Inbox(prov, s);
  },

  /** Open a saved session as a tab (or focus it if already open). */
  async openSession(s, okMsg) {
    const open = this.inboxes.find((i) => i.address === s.address);
    if (open) { this.setActive(open); return true; }
    if (this.busy) return false;
    this.setBusy(true, 'Opening inbox…');
    const ib = await this.resumeSession(s);
    this.setBusy(false);
    if (!ib) {
      const meta = metaById(s.providerId);
      this.toast(meta?.key && !(this.settings.keys[meta.id] || '').trim() ? `${meta.name} needs your key on this device too` : 'That inbox has expired on the service', 'error');
      if (this.active) this.renderActive();
      return false;
    }
    if (this.inboxes.length < MAX_INBOXES) this.addInbox(ib); else this.replaceInbox(this.active, ib);
    this.addHistory(ib.session);
    if (okMsg) this.toast(okMsg, 'success');
    return true;
  },

  /** New address from a random healthy service (private first if preferred), with failover.
      addTab: open as an extra tab instead of replacing the current one. */
  async create({ username, domain, providerId, addTab = false } = {}) {
    if (this.busy) return;
    if (addTab && this.inboxes.length >= MAX_INBOXES) { this.toast(`You can watch up to ${MAX_INBOXES} inboxes at once`, 'warning'); return; }
    const enabled = this.enabledProviders();
    if (!enabled.length) { this.toast('Turn on at least one service', 'warning'); $('servicesPanel').open = true; return; }
    this.setBusy(true, 'Creating a fresh address…');

    const rank = (p) => (this.health[p.id] === 'fail' ? 10 : 0) + (this.settings.preferPrivate && !p.priv ? 1 : 0) + (p.beta ? 0.5 : 0);
    let order = shuffle(enabled).sort((a, b) => rank(a) - rank(b));
    if (providerId) order = [metaById(providerId), ...order.filter((p) => p.id !== providerId)];

    for (const meta of order) {
      if (username && !meta.custom && meta.id === providerId) this.toast(`${meta.name} can't use custom usernames – random one used`, 'info');
      const prov = makeProvider(meta);
      try {
        this.setStatus(`Trying ${meta.name}…`, 'busy', null);
        await prov.create(meta.custom ? username : undefined, meta.id === providerId ? domain : undefined);
        this.health[meta.id] = 'ok';
        this.saveProbeCache();
        const ib = new Inbox(prov, { providerId: meta.id, address: prov.s.address, data: prov.s, createdAt: new Date().toISOString(), localSeen: [] });
        this.setBusy(false);
        const dup = this.inboxes.find((i) => i.address === ib.address);
        if (dup) { this.setActive(dup); this.toast('That address is already open', 'info'); return; }
        if (addTab || !this.active) this.addInbox(ib); else this.replaceInbox(this.active, ib);
        this.addHistory(ib.session);
        this.setStatus(`Ready · via ${meta.name}`, 'ok', ib);
        this.toast(`New address ready (${meta.name})`, 'success');
        this.renderServices();
        return;
      } catch (e) {
        console.warn(`${meta.name} failed:`, e);
        if (username && meta.id === providerId && (e.status === 422 || e.status === 400)) {
          this.setBusy(false);
          if (this.active) this.renderActive();
          this.toast('That username is taken on this domain', 'error');
          return;
        }
        this.health[meta.id] = 'fail';
        this.renderServices();
      }
    }
    this.saveProbeCache();
    this.setBusy(false);
    if (this.active) this.renderActive();
    this.setStatus(navigator.onLine ? 'All services failed – retry in a moment' : 'You are offline', 'err', null);
    this.toast('Could not create an address', 'error');
  },

  /* ----- tabs ----- */
  addInbox(ib, activate = true) {
    this.inboxes.push(ib);
    if (activate) this.setActive(ib); else this.renderTabs();
    this.saveInboxes();
    this.poll(ib);
  },
  replaceInbox(old, ib) {
    const idx = this.inboxes.indexOf(old);
    if (old) this.stopInbox(old);
    if (idx === -1) this.inboxes.push(ib); else this.inboxes[idx] = ib;
    this.setActive(ib);
    this.saveInboxes();
    this.poll(ib);
  },
  stopInbox(ib) { ib.closed = true; clearTimeout(ib.timer); },
  async closeInbox(ib) {
    const idx = this.inboxes.indexOf(ib);
    if (idx === -1) return;
    this.stopInbox(ib);
    this.inboxes.splice(idx, 1);
    if (this.active === ib) {
      this.active = null;
      const next = this.inboxes[Math.min(idx, this.inboxes.length - 1)];
      if (next) this.setActive(next);
    }
    this.saveInboxes();
    this.renderTabs();
    if (!this.inboxes.length) await this.create();
  },
  setActive(ib, animate = true) {
    if (!ib) return;
    const change = () => { this.active = ib; ib.newCode = false; this.lastSig = ''; this.renderActive(); };
    if (animate && this.active && this.active !== ib) this.transition(change); else change();
    this.renderTabs();
    this.saveInboxes();
  },
  saveInboxes() {
    store.set(KEYS.inboxes, { active: this.active?.address, list: this.inboxes.map((i) => i.snapshot()) });
    store.del(KEYS.session);
  },
  transition(fn) {
    if (document.startViewTransition && !matchMedia('(prefers-reduced-motion: reduce)').matches) document.startViewTransition(fn);
    else fn();
  },

  renderTabs() {
    const box = $('inboxTabs');
    const many = this.inboxes.length > 1;
    box.classList.toggle('single', !many);
    box.innerHTML = this.inboxes.map((ib, i) => {
      const local = ib.address.split('@')[0];
      const unread = ib.unread;
      const isActive = ib === this.active;
      return `
        <div class="itab ${isActive ? 'active' : ''} ${ib.newCode ? 'has-code' : ''}" role="tab" tabindex="0" aria-selected="${isActive}" data-tab-i="${i}" title="${esc(ib.address)} · ${esc(ib.meta.name)}">
          <span class="itab-dot ${ib.meta.priv ? 'priv' : 'pub'}"></span>
          <span class="itab-name">${esc(local.length > 11 ? local.slice(0, 10) + '…' : local)}</span>
          ${ib.newCode ? `<span class="itab-code">${icon('key')}</span>` : ''}
          ${unread ? `<span class="itab-badge">${unread}</span>` : ''}
          ${many ? `<button class="itab-x" data-close-i="${i}" aria-label="Stop watching ${esc(ib.address)}">${icon('x')}</button>` : ''}
        </div>`;
    }).join('') + (this.inboxes.length < MAX_INBOXES
      ? `<button class="itab-add" data-action="add-inbox" title="Watch another inbox (A)">${icon('plus')}<span>${many ? 'Add' : 'Add inbox'}</span></button>`
      : '');
    box.querySelector('.itab.active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    const total = this.inboxes.reduce((n, i) => n + i.unread, 0);
    document.title = (total ? `(${total}) ` : '') + 'TempMail Pro';
  },

  renderActive() {
    const ib = this.active;
    if (!ib) return;
    const [local, dom] = ib.address.split('@');
    $('addressText').innerHTML = `${esc(local)}<span class="dom">@${esc(dom)}</span>`;   // wrap before the domain, never inside it
    $('providerPill').innerHTML = `${icon(ib.meta.priv ? 'lock' : 'globe')} ${esc(ib.meta.name)}`;
    $('providerPill').title = ib.meta.priv ? 'Private inbox: only this browser can read it' : 'Public inbox: anyone who knows the address can read it';
    $('copyBtn').disabled = false;
    $('qrBtn').disabled = false;
    $('inboxAddr').textContent = this.inboxes.length > 1 ? ib.address : '';
    if (ib.lastOtp) this.showOtp(ib, ib.lastOtp, false); else $('otpPanel').hidden = true;
    $('messageList').replaceChildren();
    this.lastSig = '';
    this.renderMessages();
    this.setStatus(ib.status.text, ib.status.kind, ib);
    this.renderCountdown();
    this.renderHistory();
  },

  /* ----- polling (per inbox): adaptive, backs off on errors, pauses offline ----- */
  schedule(ib) {
    clearTimeout(ib.timer);
    if (ib.closed || !this.settings.auto || !navigator.onLine) { ib.nextPollAt = 0; if (ib === this.active) this.renderCountdown(); return; }
    let secs = Math.min(120, Math.max(5, +this.settings.interval || 8));
    if (Date.now() - new Date(ib.session.createdAt).getTime() < FAST_WINDOW) secs = Math.min(secs, 4);
    if (ib !== this.active) secs = Math.ceil(secs * 1.5);      // background tabs: a little gentler
    if (document.hidden) secs *= 3;
    if (ib.failures) secs = Math.min(120, secs * 2 ** Math.min(ib.failures, 4));
    ib.nextPollAt = Date.now() + secs * 1000;
    ib.timer = setTimeout(() => this.poll(ib), secs * 1000);
  },

  async poll(ib = this.active, manual = false) {
    if (!ib || ib.closed || ib.polling) return;
    ib.polling = true;
    const isActive = () => ib === this.active;
    if (isActive()) $('refreshBtn').classList.add('spin');
    try {
      const list = await ib.prov.messages();
      if (ib.closed) return;
      ib.failures = 0;
      list.forEach((m) => { if (m.seen === undefined) m.seen = ib.localSeen.has(m.id); m.intro ||= ib.messages.find((x) => x.id === m.id)?.intro || ''; });
      list.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
      const fresh = list.filter((m) => !ib.known.has(m.id));
      list.forEach((m) => ib.known.add(m.id));
      ib.messages = list;
      for (const m of fresh) { const quick = OTP.extract(m.subject, m.intro); if (quick) ib.otpById.set(m.id, { code: quick }); }
      if (isActive()) this.renderMessages();

      const wasFirst = ib.firstLoad;
      ib.firstLoad = false;
      if (!wasFirst && fresh.length) this.announce(ib, fresh);
      await pool(fresh.slice(0, 12), 3, (m) => this.analyse(ib, m, !wasFirst));

      this.setStatus(list.length
        ? `${list.length} message${list.length > 1 ? 's' : ''} · checked ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}`
        : `Listening for new mail · ${ib.meta.name}`, 'ok', ib);
      if (manual && !wasFirst && !fresh.length) this.toast('No new mail yet', 'info');
      this.renderTabs();
      this.saveInboxes();
    } catch (e) {
      console.error(e);
      if (e.status === 410) {
        this.toast(`${ib.address} expired on the service`, 'warning');
        this.removeHistory(ib.address);
        await this.closeInbox(ib);
        return;
      }
      ib.failures++;
      this.setStatus(navigator.onLine ? 'Could not reach the mail service – retrying' : 'Offline – will resume when you reconnect', 'warn', ib);
    } finally {
      ib.polling = false;
      if (isActive()) $('refreshBtn').classList.remove('spin');
      this.schedule(ib);
    }
  },

  async analyse(ib, m, isNew) {
    try {
      const full = await ib.prov.message(m.id);
      if (!full) return;
      ib.details.set(m.id, full);
      const text = full.text || htmlToText(full.html);
      const code = OTP.extract(full.subject, text) || OTP.extract(full.subject, htmlToText(full.html));
      const link = OTP.verifyLink(full.html, text);
      if (!m.intro && text) m.intro = text.slice(0, 160);
      if (code || link) ib.otpById.set(m.id, { code, link }); else ib.otpById.delete(m.id);
      if (ib === this.active) this.renderMessages();
      if ((code || link) && (isNew || !ib.lastOtp)) {
        ib.lastOtp = { code, link, m };
        if (ib === this.active) this.showOtp(ib, ib.lastOtp, isNew);
        else if (isNew) this.backgroundCode(ib, code, link);
      }
    } catch (e) { console.warn('analyse failed', e); }
  },

  /** A code arrived in a tab you're not looking at. */
  backgroundCode(ib, code, link) {
    ib.newCode = true;
    this.renderTabs();
    if (code && this.settings.autoCopy) this.copy(code, `Code ${code} copied (from ${ib.address.split('@')[0]})`);
    else this.toast(code ? `Code ${code} in ${ib.address}` : `Verify link in ${ib.address}`, 'info');
    if (code && this.settings.notify && document.hidden && 'Notification' in window && Notification.permission === 'granted') {
      new Notification(`Code: ${code}`, { body: ib.address, tag: `otp-${ib.address}` });
    }
  },

  announce(ib, fresh) {
    const m = fresh[0];
    const from = m.from?.name || m.from?.address || 'someone';
    this.toast(ib === this.active ? `📬 New mail from ${from}` : `📬 New mail in ${ib.address.split('@')[0]} from ${from}`, 'info');
    if (this.settings.sound) this.beep();
    if (this.settings.notify && 'Notification' in window && Notification.permission === 'granted' && document.hidden) {
      const n = new Notification(m.subject || 'New email', { body: `From ${from} · ${ib.address}`, tag: m.id });
      n.onclick = () => { window.focus(); this.setActive(ib); n.close(); };
    }
  },

  showOtp(ib, { code, link, m }, isNew) {
    $('otpPanel').hidden = false;
    $('otpCode').textContent = code || '—';
    $('otpCode').dataset.code = code || '';
    $('otpFrom').textContent = `from ${m.from?.name || m.from?.address || 'unknown'} · ${timeAgo(m.createdAt)}`;
    const a = $('otpLink');
    if (link) { a.href = link; a.hidden = false; } else a.hidden = true;
    document.querySelector('[data-action="copy-otp"]').hidden = !code;
    if (!isNew) return;
    const p = $('otpPanel'); p.style.animation = 'none'; void p.offsetWidth; p.style.animation = '';
    if (code && this.settings.autoCopy) this.copy(code, `Code ${code} copied`);
    if (code && this.settings.notify && document.hidden && 'Notification' in window && Notification.permission === 'granted') {
      new Notification(`Code: ${code}`, { body: m.subject || '', tag: `otp-${m.id}` });
    }
  },

  /* ----- message list (keyed: only changed rows are touched) ----- */
  msgHTML(ib, m) {
    const name = m.from?.name || m.from?.address || 'Unknown';
    const otp = ib.otpById.get(m.id);
    return `
      <div class="avatar" style="background:${colorFor(m.from?.address || name)}">${esc(name.trim()[0]?.toUpperCase() || '?')}</div>
      <div class="msg-main">
        <div class="msg-from" title="${esc(m.from?.address)}">${esc(name)}</div>
        <div class="msg-subject">${esc(m.subject || '(no subject)')}</div>
        <div class="msg-preview">${esc(m.intro || '')}</div>
      </div>
      <div class="msg-side">
        <span class="msg-time" title="${esc(new Date(m.createdAt).toLocaleString())}">${esc(timeAgo(m.createdAt))}</span>
        ${otp?.code ? `<button class="chip" data-copy="${esc(otp.code)}" title="Copy code">${esc(otp.code)}</button>` : ''}
        ${m.hasAttachments ? `<span class="clip">${icon('clip')}</span>` : ''}
      </div>`;
  },
  renderMessages() {
    const ib = this.active;
    const msgs = ib?.messages || [];
    const q = $('searchBox').value.trim().toLowerCase();
    const items = msgs.filter((m) => !q || `${m.subject} ${m.intro} ${m.from?.address} ${m.from?.name}`.toLowerCase().includes(q));
    $('inboxCount').textContent = msgs.length;
    $('emptyState').hidden = items.length > 0;
    $('emptyState').querySelector('strong').textContent = msgs.length && !items.length ? 'No matches' : 'Waiting for emails…';
    const sig = (ib?.address || '') + '|' + q + '|' + items.map((m) => `${m.id}:${m.seen ? 1 : 0}:${ib.otpById.get(m.id)?.code || ''}:${(m.intro || '').length}`).join(',');
    if (sig === this.lastSig) return;
    this.lastSig = sig;
    const list = $('messageList');
    const existing = new Map([...list.children].map((li) => [li.dataset.id, li]));
    const frag = document.createDocumentFragment();
    for (const m of items) {
      let li = existing.get(m.id);
      const html = this.msgHTML(ib, m);
      if (!li) {
        li = document.createElement('li');
        li.className = 'msg enter';
        li.dataset.id = m.id;
        li.tabIndex = 0;
        li.setAttribute('role', 'button');
        li.addEventListener('animationend', () => li.classList.remove('enter'), { once: true });
      }
      if (li._html !== html) { li.innerHTML = html; li._html = html; }
      li.classList.toggle('unread', !m.seen);
      li.setAttribute('aria-label', `Open message: ${m.subject || 'No subject'}`);
      frag.append(li);
    }
    list.replaceChildren(frag);
  },

  renderServices() {
    const labels = { ok: 'Online', fail: 'Unavailable', checking: 'Checking…', untested: 'Ready' };
    $('serviceList').innerHTML = PROVIDERS.map((p) => {
      const on = !!this.settings.services[p.id];
      const hasKey = !p.key || (this.settings.keys[p.id] || '').trim();
      const st = !on ? 'off' : !hasKey ? 'token' : this.health[p.id] || 'untested';
      const label = st === 'off' ? 'Off' : st === 'token' ? 'Needs key' : labels[st];
      const n = this.domainCache[p.id]?.length;
      return `
        <li class="svc">
          <label class="switch"><input type="checkbox" data-svc="${p.id}" ${on ? 'checked' : ''} aria-label="Use ${esc(p.name)}"><span></span></label>
          <div class="svc-main">
            <div class="svc-name">${esc(p.name)}
              ${p.priv ? `<span class="badge priv">${icon('lock')} private</span>` : `<span class="badge pub">${icon('globe')} public</span>`}
              ${p.beta ? '<span class="badge beta">beta</span>' : ''}
              ${n ? `<small class="muted">· ${n} domain${n > 1 ? 's' : ''}</small>` : ''}</div>
            <div class="svc-note">${esc(p.note)}</div>
          </div>
          <span class="svc-state ${st}">${esc(label)}</span>
          ${p.key && on ? `<div class="svc-key">${icon('key')}<input data-key="${p.id}" value="${esc(this.settings.keys[p.id] || '')}" placeholder="${esc(p.key.label)}" autocomplete="off" spellcheck="false"><a href="${esc(p.key.url)}" target="_blank" rel="noopener">Get one</a></div>` : ''}
        </li>`;
    }).join('');
    const on = this.enabledProviders();
    const total = on.reduce((n, p) => n + (this.domainCache[p.id]?.length || 0), 0);
    $('serviceCount').textContent = `${on.length} on${total ? ` · ${total}+ domains` : ''}`;
  },

  renderDomainSelect() {
    const groups = this.enabledProviders().filter((p) => this.health[p.id] !== 'fail').map((p) => {
      const doms = this.domainCache[p.id] || [];
      const opts = doms.length ? doms.map((d) => `<option value="${esc(p.id)}|${esc(d)}">@${esc(d)}</option>`).join('') : `<option value="${esc(p.id)}|">Random domain</option>`;
      return `<optgroup label="${esc(p.name)}${p.priv ? ' (private)' : ''}">${opts}</optgroup>`;
    });
    $('domainSelect').innerHTML = '<option value="">Any service · random domain</option>' + groups.join('');
  },

  renderCountdown() {
    const el = $('countdown');
    const ib = this.active;
    if (!ib?.nextPollAt) { el.textContent = !navigator.onLine ? 'paused (offline)' : this.settings.auto ? '' : 'auto-refresh off'; return; }
    const watching = this.inboxes.length > 1 ? ` · watching ${this.inboxes.length}` : '';
    el.textContent = (ib.polling ? 'checking…' : `next check ${Math.max(0, Math.ceil((ib.nextPollAt - Date.now()) / 1000))}s`) + watching;
  },

  /** inbox: the tab this status belongs to (null = global, e.g. while creating) */
  setStatus(text, kind = 'ok', inbox = this.active) {
    if (inbox) inbox.status = { text, kind };
    if (inbox && inbox !== this.active) return;
    $('status').className = `status ${kind}`;
    $('statusText').textContent = text;
  },

  setBusy(on, text) {
    this.busy = on;
    $('addressBox').classList.toggle('loading', on);
    document.querySelectorAll('[data-action="new"],[data-action="create-custom"],[data-action="add-inbox"]').forEach((b) => (b.disabled = on));
    if (on) { this.setStatus(text, 'busy', null); $('addressText').textContent = text; }
  },

  updateOnline() {
    $('offlinePill').hidden = navigator.onLine;
    this.inboxes.forEach((ib) => { if (navigator.onLine) { ib.failures = 0; this.poll(ib); } else this.schedule(ib); });
  },

  /* ----- QR code ----- */
  readImportHash() {
    const m = location.hash.match(/^#import=([\w-]+)/);
    if (!m) return null;
    history.replaceState(null, '', location.pathname + location.search);
    try {
      const b64 = m[1].replace(/-/g, '+').replace(/_/g, '/');
      const json = new TextDecoder().decode(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)));
      const { p, d } = JSON.parse(json);
      if (!metaById(p) || !d?.address) throw new Error('bad payload');
      return { providerId: p, address: d.address, data: d, createdAt: new Date().toISOString(), localSeen: [] };
    } catch (e) { console.warn('bad import link', e); this.toast('That QR link is not valid', 'error'); return null; }
  },
  importLink(ib) {
    const d = { ...ib.prov.s };
    if (d.password) delete d.token;                 // mail.tm/gw log in again with the password: smaller QR
    const bytes = new TextEncoder().encode(JSON.stringify({ p: ib.meta.id, d }));
    const b64 = btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    return `${location.origin}${location.pathname}#import=${b64}`;
  },
  openQR() {
    if (!this.active) return;
    this.renderQR();
    const dlg = $('qrDialog');
    if (!dlg.open) dlg.showModal();
  },
  renderQR() {
    const ib = this.active;
    const hosted = location.protocol.startsWith('http');
    const mode = hosted ? this.qrMode : 'address';
    document.querySelectorAll('[data-qr-mode]').forEach((b) => {
      b.classList.toggle('active', b.dataset.qrMode === mode);
      b.setAttribute('aria-pressed', b.dataset.qrMode === mode);
      if (b.dataset.qrMode === 'inbox') b.disabled = !hosted;
    });
    const content = mode === 'inbox' ? this.importLink(ib) : ib.address;
    try { $('qrBox').innerHTML = QR.svg(content); } catch { $('qrBox').textContent = 'Too long for a QR code'; }
    $('qrAddr').textContent = ib.address;
    $('qrHint').innerHTML = mode === 'inbox'
      ? `${icon('warn')} Opens <strong>this exact inbox</strong> on your phone. Anyone who scans it can read your mail, so don't share it.`
      : hosted
        ? 'Scan with your phone camera to copy the address.'
        : `Scan with your phone camera to copy the address. To open the <strong>whole inbox</strong> on your phone, host the app online (for example on GitHub Pages).`;
    $('qrCopyLink').hidden = mode !== 'inbox';
    $('qrCopyLink').dataset.link = mode === 'inbox' ? content : '';
  },

  /* ----- viewer ----- */
  async open(id) {
    const ib = this.active;
    const m = ib?.messages.find((x) => x.id === id);
    if (!m) return;
    this.current = { ib, m };
    const dlg = $('viewer');
    $('viewerSubject').textContent = m.subject || '(no subject)';
    $('viewerFrom').textContent = `${m.from?.name ? m.from.name + ' · ' : ''}${m.from?.address || ''} · ${new Date(m.createdAt).toLocaleString()}`;
    $('viewerFrame').srcdoc = '<p style="font-family:sans-serif;color:#888;padding:20px">Loading…</p>';
    $('viewerText').textContent = '';
    $('viewerOtp').hidden = true;
    $('viewerAttachments').hidden = true;
    document.querySelector('[data-action="viewer-delete"]').hidden = !ib.prov.canDelete;
    this.switchTab('html');
    if (!dlg.open) dlg.showModal();
    try {
      const full = ib.details.get(id) || (await ib.prov.message(id));
      ib.details.set(id, full);
      this.renderViewer(ib, full);
      if (!m.seen) {
        m.seen = true;
        ib.localSeen.add(id);
        this.saveInboxes();
        this.renderMessages();
        this.renderTabs();
        ib.prov.markSeen(id).catch(() => {});
      }
    } catch {
      $('viewerFrame').srcdoc = '<p style="font-family:sans-serif;color:#c00;padding:20px">Could not load this message.</p>';
    }
  },

  renderViewer(ib, full, forceImages = false) {
    const html = full.html || '';
    const text = full.text || htmlToText(html);
    const allowImages = forceImages || this.settings.images;
    const csp = `default-src 'none'; style-src 'unsafe-inline' data: https:; font-src data: https:; img-src data: cid: ${allowImages ? 'https: http:' : ''};`;
    const body = html || `<pre style="white-space:pre-wrap;font-family:system-ui">${esc(text)}</pre>`;
    $('viewerFrame').srcdoc = `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${csp}"><base target="_blank"><style>body{font-family:system-ui,sans-serif;margin:16px;color:#222;overflow-wrap:anywhere}img{max-width:100%;height:auto}</style></head><body>${body}</body></html>`;
    $('viewerText').textContent = text || '(empty)';
    $('imgNote').hidden = allowImages || !/<img[^>]+src=["']?https?:/i.test(html);
    const otp = ib.otpById.get(full.id) || { code: OTP.extract(full.subject, text), link: OTP.verifyLink(html, text) };
    const box = $('viewerOtp');
    if (otp.code || otp.link) {
      box.hidden = false;
      box.innerHTML = `
        ${otp.code ? `${icon('key')} <strong>Code:</strong> <button class="chip" data-copy="${esc(otp.code)}">${esc(otp.code)}</button>` : ''}
        ${otp.link ? `<a class="btn btn-ghost" style="min-height:34px;padding:4px 12px" href="${esc(otp.link)}" target="_blank" rel="noopener noreferrer">${icon('link')} Open verify link</a>` : ''}`;
    }
    const atts = full.attachments || [];
    $('viewerAttachments').hidden = !atts.length;
    $('viewerAttachments').innerHTML = atts.map((a, i) => `<button class="btn btn-ghost" data-att="${i}">${icon('clip')} ${esc(a.filename)} <small class="muted">${Math.ceil((a.size || 0) / 1024)} KB</small></button>`).join('');
  },

  switchTab(tab) {
    document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.dataset.tab === tab));
    $('viewerFrame').hidden = tab !== 'html';
    $('viewerText').hidden = tab !== 'text';
  },

  async downloadAttachment(i) {
    const { ib, m } = this.current || {};
    const a = ib?.details.get(m.id)?.attachments?.[i];
    if (!a) return;
    try {
      const url = URL.createObjectURL(await ib.prov.attachment(a));
      const link = Object.assign(document.createElement('a'), { href: url, download: a.filename });
      document.body.append(link); link.click(); link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    } catch { this.toast('Download failed', 'error'); }
  },

  async deleteCurrent() {
    const { ib, m } = this.current || {};
    if (!m) return;
    try {
      await ib.prov.deleteMessage(m.id);
      ib.messages = ib.messages.filter((x) => x.id !== m.id);
      this.renderMessages();
      this.renderTabs();
      $('viewer').close();
      this.toast('Message deleted', 'success');
    } catch (e) { this.toast(e.message || 'Could not delete message', 'error'); }
  },

  async deleteInbox() {
    const ib = this.active;
    if (!ib) return;
    if (!confirm(`Delete ${ib.address} and all its mail? This can't be undone.`)) return;
    try { await ib.prov.deleteAccount(); } catch (e) { console.warn(e); }
    this.removeHistory(ib.address);
    this.toast('Inbox deleted', 'success');
    await this.closeInbox(ib);
  },

  /* ----- history ----- */
  addHistory(s) {
    const h = store.get(KEYS.history, []).filter((x) => x.address !== s.address);
    h.unshift(s);
    store.set(KEYS.history, h.slice(0, 12));
    this.renderHistory();
  },
  removeHistory(address) {
    store.set(KEYS.history, store.get(KEYS.history, []).filter((x) => x.address !== address));
    this.renderHistory();
  },
  renderHistory() {
    const h = store.get(KEYS.history, []).filter((s) => s.data && metaById(s.providerId));
    const openSet = new Set(this.inboxes.map((i) => i.address));
    $('historyCount').textContent = h.length;
    $('historyList').innerHTML = h.length
      ? h.map((s) => `
        <li class="${s.address === this.active?.address ? 'current' : ''}">
          <span class="h-addr" title="${esc(s.address)}">${esc(s.address)}</span>
          <small class="muted">${openSet.has(s.address) ? 'open' : esc(metaById(s.providerId).name)}</small>
          ${s.address === this.active?.address ? '' : `<button class="icon-btn" data-hist-open="${esc(s.address)}" aria-label="Open ${esc(s.address)}">${icon('enter')}</button>`}
          <button class="icon-btn" data-hist-copy="${esc(s.address)}" aria-label="Copy ${esc(s.address)}">${icon('copy')}</button>
        </li>`).join('')
      : '<li class="empty-h">Addresses you create will show up here so you can come back to them.</li>';
  },
  async switchTo(address) {
    const s = store.get(KEYS.history, []).find((x) => x.address === address);
    if (!s) return;
    if (!(await this.openSession(s, `Watching ${s.address}`)) && !this.inboxes.find((i) => i.address === address)) this.removeHistory(address);
  },

  /* ----- utilities ----- */
  async copy(text, msg = 'Copied!') {
    try { await navigator.clipboard.writeText(text); }
    catch {
      const ta = Object.assign(document.createElement('textarea'), { value: text });
      ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.append(ta); ta.select(); document.execCommand('copy'); ta.remove();
    }
    this.toast(msg, 'success');
  },

  toast(message, type = 'info') {
    const icons = { success: 'ok', error: 'err', warning: 'warn', info: 'info' };
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    el.innerHTML = `${icon(icons[type] || 'info')}<span>${esc(message)}</span>`;
    const box = $('toasts');
    box.append(el);
    while (box.children.length > 3) box.firstChild.remove();
    setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 300); }, 2800);
  },

  beep() {
    try {
      const ctx = this.audio || (this.audio = new (window.AudioContext || window.webkitAudioContext)());
      [880, 1320].forEach((f, i) => {
        const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime + i * 0.12;
        o.frequency.value = f; o.type = 'sine';
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.15, t + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
        o.connect(g).connect(ctx.destination);
        o.start(t); o.stop(t + 0.2);
      });
    } catch {}
  },

  /* ----- settings ----- */
  applySettingsToUI() {
    const s = this.settings;
    $('setAuto').checked = s.auto;
    $('setInterval').value = s.interval;
    $('setAutoCopy').checked = s.autoCopy;
    $('setSound').checked = s.sound;
    $('setNotify').checked = s.notify && 'Notification' in window && Notification.permission === 'granted';
    $('setImages').checked = s.images;
    $('setPrivate').checked = s.preferPrivate;
  },
  saveSettings() { store.set(KEYS.settings, this.settings); },

  cycleTheme() {
    const order = ['system', 'light', 'dark'];
    const next = order[(order.indexOf(store.get(KEYS.theme, 'system')) + 1) % order.length];
    store.set(KEYS.theme, next);
    if (next === 'system') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = next;
    this.toast(`Theme: ${next}`, 'info');
  },

  /* ----- events ----- */
  bindUI() {
    document.addEventListener('click', (e) => {
      const chip = e.target.closest('[data-copy]');
      if (chip) { e.stopPropagation(); this.copy(chip.dataset.copy, `Code ${chip.dataset.copy} copied`); return; }
      const close = e.target.closest('[data-close-i]');
      if (close) { e.stopPropagation(); this.closeInbox(this.inboxes[+close.dataset.closeI]); return; }
      const act = e.target.closest('[data-action]')?.dataset.action;
      if (act) {
        switch (act) {
          case 'copy': if (this.active) this.copy(this.active.address, 'Address copied'); break;
          case 'new': this.create(); break;
          case 'add-inbox': this.create({ addTab: true }); break;
          case 'refresh': this.poll(this.active, true); break;
          case 'delete': this.deleteInbox(); break;
          case 'qr': this.openQR(); break;
          case 'qr-close': $('qrDialog').close(); break;
          case 'qr-copy-link': this.copy($('qrCopyLink').dataset.link, 'Inbox link copied – keep it private'); break;
          case 'copy-otp': { const c = $('otpCode').dataset.code; if (c) this.copy(c, `Code ${c} copied`); break; }
          case 'create-custom': {
            const user = $('customUser').value.trim().toLowerCase();
            if (user && !/^[a-z0-9._-]{3,30}$/.test(user)) { this.toast('Username: 3–30 chars, letters/numbers/._-', 'warning'); break; }
            const [providerId, domain] = ($('domainSelect').value || '|').split('|');
            this.create({ username: user || undefined, domain: domain || undefined, providerId: providerId || undefined, addTab: $('customNewTab').checked });
            break;
          }
          case 'recheck': this.probeAll(); break;
          case 'viewer-close': $('viewer').close(); break;
          case 'viewer-delete': this.deleteCurrent(); break;
          case 'load-images': { const c = this.current; const f = c && c.ib.details.get(c.m.id); if (f) this.renderViewer(c.ib, f, true); break; }
        }
        return;
      }
      const qrMode = e.target.closest('[data-qr-mode]');
      if (qrMode && !qrMode.disabled) { this.qrMode = qrMode.dataset.qrMode; this.renderQR(); return; }
      const tabEl = e.target.closest('[data-tab-i]');
      if (tabEl) { this.setActive(this.inboxes[+tabEl.dataset.tabI]); return; }
      const att = e.target.closest('[data-att]');
      if (att) { this.downloadAttachment(+att.dataset.att); return; }
      const hOpen = e.target.closest('[data-hist-open]');
      if (hOpen) { this.switchTo(hOpen.dataset.histOpen); return; }
      const hCopy = e.target.closest('[data-hist-copy]');
      if (hCopy) { this.copy(hCopy.dataset.histCopy, 'Address copied'); return; }
      const tab = e.target.closest('.tab');
      if (tab) { this.switchTab(tab.dataset.tab); return; }
      const msg = e.target.closest('.msg');
      if (msg) this.open(msg.dataset.id);
    });

    $('inboxTabs').addEventListener('keydown', (e) => {
      const t = e.target.closest('[data-tab-i]');
      if (!t) return;
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); this.setActive(this.inboxes[+t.dataset.tabI]); }
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        const i = (+t.dataset.tabI + (e.key === 'ArrowRight' ? 1 : -1) + this.inboxes.length) % this.inboxes.length;
        this.setActive(this.inboxes[i]);
        $('inboxTabs').querySelector(`[data-tab-i="${i}"]`)?.focus();
      }
    });

    $('serviceList').addEventListener('change', (e) => {
      const svc = e.target.dataset.svc, key = e.target.dataset.key;
      if (svc) {
        this.settings.services[svc] = e.target.checked;
        this.saveSettings();
        if (e.target.checked && this.enabledProviders().some((p) => p.id === svc)) this.probe(metaById(svc));
        else { this.renderServices(); this.renderDomainSelect(); }
      } else if (key) {
        this.settings.keys[key] = e.target.value.trim();
        this.saveSettings();
        if (this.settings.keys[key]) this.probe(metaById(key)); else { this.renderServices(); this.renderDomainSelect(); }
      }
    });
    $('setPrivate').addEventListener('change', (e) => { this.settings.preferPrivate = e.target.checked; this.saveSettings(); });

    $('messageList').addEventListener('keydown', (e) => {
      const msg = e.target.closest('.msg');
      if (msg && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); this.open(msg.dataset.id); }
    });
    $('addressText').addEventListener('click', () => this.active && this.copy(this.active.address, 'Address copied'));
    $('otpCode').addEventListener('click', (e) => { const c = e.currentTarget.dataset.code; if (c) this.copy(c, `Code ${c} copied`); });
    for (const id of ['viewer', 'qrDialog']) $(id).addEventListener('click', (e) => { if (e.target === e.currentTarget) e.currentTarget.close(); });
    $('searchBox').addEventListener('input', debounce(() => this.renderMessages(), 120));
    $('themeBtn').addEventListener('click', () => this.cycleTheme());

    $('setAuto').addEventListener('change', (e) => { this.settings.auto = e.target.checked; this.saveSettings(); this.inboxes.forEach((ib) => this.schedule(ib)); });
    $('setInterval').addEventListener('change', (e) => {
      const v = Math.min(120, Math.max(5, parseInt(e.target.value, 10) || 8));
      e.target.value = v; this.settings.interval = v; this.saveSettings(); this.inboxes.forEach((ib) => this.schedule(ib));
    });
    $('setAutoCopy').addEventListener('change', (e) => { this.settings.autoCopy = e.target.checked; this.saveSettings(); });
    $('setSound').addEventListener('change', (e) => { this.settings.sound = e.target.checked; this.saveSettings(); if (e.target.checked) this.beep(); });
    $('setImages').addEventListener('change', (e) => { this.settings.images = e.target.checked; this.saveSettings(); });
    $('setNotify').addEventListener('change', async (e) => {
      if (e.target.checked) {
        if (!('Notification' in window)) { e.target.checked = false; this.toast('Notifications not supported here', 'warning'); return; }
        if ((await Notification.requestPermission()) !== 'granted') { e.target.checked = false; this.toast('Notification permission denied', 'warning'); return; }
      }
      this.settings.notify = e.target.checked; this.saveSettings();
    });

    document.addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey || $('viewer').open || $('qrDialog').open) return;
      if (/^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement?.tagName)) return;
      const k = e.key.toLowerCase();
      if (k === 'c' && this.active) this.copy(this.active.address, 'Address copied');
      else if (k === 'r') this.poll(this.active, true);
      else if (k === 'n') this.create();
      else if (k === 'a') this.create({ addTab: true });
      else if (k === 'q') this.openQR();
      else if (/^[1-5]$/.test(k) && this.inboxes[+k - 1]) this.setActive(this.inboxes[+k - 1]);
    });

    document.addEventListener('visibilitychange', () => this.inboxes.forEach((ib) => (document.hidden ? this.schedule(ib) : this.poll(ib))));
    addEventListener('online', () => this.updateOnline());
    addEventListener('offline', () => this.updateOnline());

    setInterval(() => {
      this.renderCountdown();
      if (document.hidden || !this.active) return;
      for (const li of $('messageList').children) {
        const m = this.active.messages.find((x) => x.id === li.dataset.id);
        const t = li.querySelector('.msg-time');
        const v = m && timeAgo(m.createdAt);
        if (t && v && t.textContent !== v) t.textContent = v;
      }
    }, 1000);
  },
};

document.addEventListener('DOMContentLoaded', () => App.init());

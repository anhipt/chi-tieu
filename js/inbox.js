// Kéo các khoản đã nói với Siri từ hộp thư Cloudflare về máy.
import { getMeta, setMeta } from './db.js';

let cfgP = null;
const URL_RE = /^(https:\/\/[a-z0-9.-]+\.workers\.dev|http:\/\/localhost:\d+)$/;
export function normalizeUrl(u) {
  const m = String(u || '').trim().match(/^(https?:\/\/[^/\s]+)/i);
  const o = m ? m[1].toLowerCase() : '';
  return URL_RE.test(o) ? o : null;
}
export async function setInboxUrl(u) {
  const url = normalizeUrl(u);
  if (!url) throw new Error('Địa chỉ phải có dạng https://...workers.dev');
  await setMeta('inboxUrl', url);
  cfgP = Promise.resolve(url);
  return url;
}
export function inboxUrl() {
  if (!cfgP) {
    cfgP = getMeta('inboxUrl', null).then((saved) => saved || fetch('inbox.json', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => (j ? normalizeUrl(j.url) : null))
      .catch(() => null));
  }
  return cfgP;
}

export async function clearInboxUrl() {
  await setMeta('inboxUrl', null);
  cfgP = null;
}

export async function inboxKey() { return getMeta('inboxKey', null); }

function newKey() {
  const a = new Uint8Array(18);
  crypto.getRandomValues(a);
  return btoa(String.fromCharCode(...a)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function call(path, { method = 'GET', body, key } = {}) {
  const url = await inboxUrl();
  if (!url) throw new Error('Hộp thư chưa được đưa lên');
  let r;
  try {
    r = await fetch(url + path, {
    method,
    headers: { ...(key ? { Authorization: 'Bearer ' + key } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    });
  } catch (e) {
    const err = new Error('Không tới được hộp thư ở địa chỉ ' + url.replace(/^https?:\/\//, '') + '. Hộp thư chưa được tạo trên Cloudflare, hoặc địa chỉ bị sai.');
    err.code = 'unreachable';
    throw err;
  }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(j.error || 'HTTP ' + r.status); e.code = j.error; throw e; }
  return j;
}

/** Kết nối lần đầu: tạo mã khoá ngẫu nhiên và đăng ký với hộp thư. */
export async function connect(existingKey) {
  const key = existingKey || (await inboxKey()) || newKey();
  await call('/setup', { method: 'POST', body: { key } });
  await setMeta('inboxKey', key);
  return key;
}

export async function status() {
  const url = await inboxUrl();
  if (!url) return { url: null };
  const key = await inboxKey();
  try {
    const j = await call('/');
    return { url, key, claimed: j.claimed, online: true };
  } catch (e) { return { url, key, online: false }; }
}

/** Gửi bản thu (WAV base64) lên hộp thư để Whisper chuyển thành chữ. */
export async function transcribe(audio) {
  const key = await inboxKey();
  if (!key) { const e = new Error('Chưa kết nối hộp thư'); e.code = 'no_key'; throw e; }
  const j = await call('/stt', { method: 'POST', key, body: { audio } });
  return j.text || '';
}

/** Lấy các khoản đang chờ; onItems lưu vào sổ, xong thì xoá khỏi hộp thư. */
export async function pull(onItems) {
  const key = await inboxKey();
  if (!key) return 0;
  const { items } = await call('/items', { key });
  if (!items || !items.length) return 0;
  const done = await onItems(items);
  if (done.length) await call('/ack', { method: 'POST', key, body: { ids: done } });
  return done.length;
}

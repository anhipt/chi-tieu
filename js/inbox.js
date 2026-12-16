// Kéo các khoản đã nói với Siri từ hộp thư Cloudflare về máy.
import { getMeta, setMeta } from './db.js';

let cfgP = null;
export function inboxUrl() {
  if (!cfgP) {
    cfgP = fetch('inbox.json', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => (j && /^(https:\/\/[a-z0-9.-]+\.workers\.dev|http:\/\/localhost:\d+)$/.test(j.url) ? j.url : null))
      .catch(() => null);
  }
  return cfgP;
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
  const r = await fetch(url + path, {
    method,
    headers: { ...(key ? { Authorization: 'Bearer ' + key } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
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

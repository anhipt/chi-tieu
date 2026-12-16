// Hộp thư Siri trên GitHub: phím tắt "Ghi chi" tạo một issue trong kho riêng tư anhipt/chi-tieu-inbox,
// app đọc các issue đang mở, ghi vào sổ rồi đóng issue lại. Mã GitHub (token) chỉ lưu trên máy này.
import { getMeta, setMeta } from './db.js';

export const GH_REPO = 'anhipt/chi-tieu-inbox';
export const GH_ISSUES_URL = `https://api.github.com/repos/${GH_REPO}/issues`;
const API = `https://api.github.com/repos/${GH_REPO}`;

export async function ghToken() { return getMeta('ghToken', null); }
export function looksLikeToken(s) { return /^(github_pat_[A-Za-z0-9_]{20,}|ghp_[A-Za-z0-9]{30,})$/.test(String(s || '').trim()); }

async function gh(path, { method = 'GET', body, token } = {}) {
  let r;
  try {
    r = await fetch(API + path, {
      method,
      cache: 'no-store',
      headers: {
        Authorization: 'Bearer ' + token,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (e) {
    throw Object.assign(new Error('Không tới được GitHub, kiểm tra mạng'), { code: 'unreachable' });
  }
  if (r.status === 401) throw Object.assign(new Error('Mã GitHub sai hoặc đã hết hạn'), { code: 'bad_token' });
  if (r.status === 403 || r.status === 404) throw Object.assign(new Error('Mã GitHub chưa có quyền Issues trên kho chi-tieu-inbox'), { code: 'no_access' });
  if (!r.ok) throw Object.assign(new Error('GitHub báo lỗi ' + r.status), { code: 'http' });
  return r.status === 204 ? null : r.json();
}

/** Kiểm tra mã: đọc được kho và đọc được issue thì lưu lại. */
export async function ghConnect(token) {
  token = String(token || '').trim();
  if (!looksLikeToken(token)) throw Object.assign(new Error('Mã GitHub phải bắt đầu bằng github_pat_'), { code: 'format' });
  await gh('', { token });
  await gh('/issues?state=open&per_page=1', { token });
  await setMeta('ghToken', token);
  return token;
}
export async function ghDisconnect() { await setMeta('ghToken', null); }

export async function ghStatus() {
  const token = await ghToken();
  if (!token) return { token: null };
  try { await gh('', { token }); return { token, online: true }; } catch (e) { return { token, online: false, error: e }; }
}

/** Lấy các câu đã nói với Siri (issue đang mở), lưu vào sổ, xong thì đóng issue. */
export async function ghPull(onItems) {
  const token = await ghToken();
  if (!token) return 0;
  const list = await gh('/issues?state=open&per_page=100&sort=created&direction=asc', { token });
  const items = (list || []).filter((i) => !i.pull_request).map((i) => ({
    id: 'gh-' + i.number,
    number: i.number,
    text: [i.title, i.body].filter(Boolean).join(' ').trim(),
    created: Date.parse(i.created_at),
    source: 'siri',
  }));
  if (!items.length) return 0;
  const done = await onItems(items);
  for (const id of done) {
    const it = items.find((x) => x.id === id);
    if (it) await gh('/issues/' + it.number, { method: 'PATCH', token, body: { state: 'closed', state_reason: 'completed' } });
  }
  return done.length;
}

// Sao lưu tự động vào kho GitHub riêng tư của người dùng (kho hộp thư Siri), file sao-luu/chi-tieu.json.
// Mỗi lần sao lưu là một commit, nên lịch sử kho giữ được các bản cũ.
// Chỉ ghi vào kho riêng tư. File sao lưu không chứa mã GitHub (exportAll bỏ mã ra).
import { ghConfig } from './ghinbox.js';
import { exportAll, importAll, getMeta, setMeta } from './db.js';

export const BACKUP_PATH = 'sao-luu/chi-tieu.json';
const todayKey = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const err = (code, message) => Object.assign(new Error(message), { code });

async function req(token, url, { method = 'GET', body, raw = false } = {}) {
  let r;
  try {
    r = await fetch(url, {
      method, cache: 'no-store',
      headers: {
        Authorization: 'Bearer ' + token,
        Accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (e) { throw err('unreachable', 'Chưa tới được GitHub, kiểm tra mạng'); }
  return r;
}

function toB64(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
function fromB64(b64) {
  const bin = atob(String(b64).replace(/\s+/g, ''));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}
const NO_PERM = 'Mã GitHub chưa có quyền ghi file. Sửa mã trên GitHub: Repository permissions, Contents chọn Read and write, rồi bấm Update. Mã giữ nguyên, không cần dán lại';

async function target() {
  const { token, repo } = await ghConfig();
  if (!token || !repo) throw err('no_token', 'Chưa kết nối GitHub. Vào Tiện ích, Ghi bằng Siri để dán mã trước');
  const r = await req(token, `https://api.github.com/repos/${repo}`);
  if (r.status === 401) throw err('bad_token', 'GitHub báo mã sai hoặc đã hết hạn');
  if (!r.ok) throw err('no_access', `Không mở được kho ${repo}`);
  const info = await r.json();
  // Không bao giờ để số liệu chi tiêu nằm trong kho công khai.
  if (!info.private) throw err('public', `Kho ${repo} đang công khai nên app không sao lưu vào đó. Chuyển kho sang Private rồi thử lại`);
  return { token, repo, url: `https://api.github.com/repos/${repo}/contents/${BACKUP_PATH}` };
}

/** Đọc bản sao lưu đang có trên kho. Không có thì trả về null. */
async function readRemote(t) {
  const r = await req(t.token, t.url);
  if (r.status === 404) return null;
  if (r.status === 401) throw err('bad_token', 'GitHub báo mã sai hoặc đã hết hạn');
  if (r.status === 403) throw err('no_perm', NO_PERM);
  if (!r.ok) throw err('http', 'GitHub báo lỗi ' + r.status);
  const j = await r.json();
  let text = j.content ? fromB64(j.content) : '';
  if (!text) { // file trên 1MB: lấy dạng thô
    const rr = await req(t.token, t.url, { raw: true });
    if (!rr.ok) throw err('http', 'GitHub báo lỗi ' + rr.status);
    text = await rr.text();
  }
  let data = null;
  try { data = JSON.parse(text); } catch (e) { data = null; }
  return { sha: j.sha, data };
}

/**
 * Sao lưu lên kho. auto = true: bỏ qua khi máy chưa có khoản nào, hoặc khi bản trên kho nhiều khoản hơn hẳn
 * (máy mới cài lại, chưa khôi phục), để không ghi đè bản tốt bằng dữ liệu trống.
 */
export async function backupNow({ auto = false, force = false } = {}) {
  const data = await exportAll();
  const local = (data.tx || []).length;
  if (auto && !local) return { skipped: 'empty' };
  const t = await target();
  const remote = await readRemote(t);
  const remoteCount = remote && remote.data && Array.isArray(remote.data.tx) ? remote.data.tx.length : 0;
  if (!force && remoteCount > local * 1.5 + 10) {
    if (auto) await setMeta('lastBackupErr', { day: todayKey(), code: 'remote_bigger', remoteCount });
    throw err('remote_bigger', `Bản trên kho có ${remoteCount} khoản, máy này chỉ có ${local}. Có thể máy vừa cài lại: hãy khôi phục trước`);
  }
  const body = { message: `Sao lưu ${new Date().toISOString().slice(0, 16).replace('T', ' ')} (${local} khoản)`, content: toB64(JSON.stringify(data)) };
  if (remote) body.sha = remote.sha;
  const r = await req(t.token, t.url, { method: 'PUT', body });
  if (r.status === 401) throw err('bad_token', 'GitHub báo mã sai hoặc đã hết hạn');
  if (r.status === 403 || r.status === 404) throw err('no_perm', NO_PERM);
  if (r.status === 409) throw err('http', 'Bản sao lưu vừa đổi ở nơi khác, thử lại');
  if (!r.ok) throw err('http', 'GitHub báo lỗi ' + r.status);
  const info = { at: new Date().toISOString(), day: todayKey(), count: local, repo: t.repo };
  await setMeta('lastBackup', info);
  await setMeta('lastBackupErr', null);
  return info;
}

/** Mỗi ngày một lần, khi mở app. Lỗi quyền thì chờ người dùng tự bấm lại, không thử liên tục. */
export async function autoBackup() {
  const { token } = await ghConfig();
  if (!token) return null;
  const last = await getMeta('lastBackup', null);
  if (last && last.day === todayKey()) return null;
  const e0 = await getMeta('lastBackupErr', null);
  if (e0 && e0.day === todayKey()) return null;
  try { return await backupNow({ auto: true }); } catch (e) {
    if (e.code !== 'unreachable') await setMeta('lastBackupErr', { day: todayKey(), code: e.code, message: e.message });
    return null;
  }
}

/** Lấy bản sao lưu trên kho để xem trước (số khoản, ngày). */
export async function peekRemote() {
  const t = await target();
  const remote = await readRemote(t);
  if (!remote || !remote.data || remote.data.app !== 'chitieu') return null;
  return { repo: t.repo, data: remote.data, count: (remote.data.tx || []).length, at: remote.data.exportedAt };
}

export async function restoreFrom(data) { await importAll(data); }

// Hộp thư Siri trên GitHub: phím tắt "Ghi chi" tạo một issue trong kho riêng tư của từng người
// (mặc định <tài-khoản>/chi-tieu-inbox), app đọc các issue đang mở, ghi vào sổ rồi đóng issue lại.
// Mã GitHub (token) và tên kho chỉ lưu trên máy này: IndexedDB, chép thêm một bản ở localStorage.
// Mã chỉ bị xoá khi người dùng bấm "Ngắt kết nối". Lỗi mạng hay lỗi mã không bao giờ tự xoá mã.
import { getMeta, setMeta } from './db.js';

export const DEFAULT_REPO_NAME = 'chi-tieu-inbox';
// Máy đã kết nối trước bản 1.5 chỉ lưu mã, kho khi đó cố định là kho này.
const LS_TOKEN = 'chitieu.ghToken';
const LS_REPO = 'chitieu.ghRepo';

export function looksLikeToken(s) { return /^(github_pat_[A-Za-z0-9_]{20,}|ghp_[A-Za-z0-9]{30,})$/.test(String(s || '').trim()); }

/** Nhận "ten/kho", link github.com/ten/kho hoặc link api, trả về "ten/kho" hoặc ''. */
export function normalizeRepo(s) {
  const v = String(s || '').trim().replace(/^https?:\/\//i, '').replace(/^(www\.)?github\.com\//i, '')
    .replace(/^api\.github\.com\/repos\//i, '').replace(/\/issues.*$/i, '').replace(/\.git$/i, '').replace(/\/+$/, '');
  const m = v.match(/^([A-Za-z0-9](?:[A-Za-z0-9-]{0,38}))\/([A-Za-z0-9._-]{1,100})$/);
  return m ? `${m[1]}/${m[2]}` : '';
}
export function issuesUrl(repo) { return `https://api.github.com/repos/${repo}/issues`; }

function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
function lsSet(k, v) { try { if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); } catch (e) { /* bỏ qua */ } }

/** Đọc cấu hình, tự vá nếu một trong hai nơi lưu bị mất. */
export async function ghConfig() {
  let token = await getMeta('ghToken', null);
  let repo = await getMeta('ghRepo', null);
  const lsToken = lsGet(LS_TOKEN), lsRepo = lsGet(LS_REPO);
  if (!token && looksLikeToken(lsToken)) { token = lsToken; await setMeta('ghToken', token); }
  if (!repo && normalizeRepo(lsRepo)) { repo = normalizeRepo(lsRepo); await setMeta('ghRepo', repo); }
  if (token && !repo) {
    // Máy cũ có mã mà chưa lưu tên kho: lấy tên tài khoản GitHub của chính mã đó
    try { const r = await fetch('https://api.github.com/user', { headers: { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json' } }); const u = r.ok ? await r.json() : null; if (u && u.login) { repo = `${u.login}/${DEFAULT_REPO_NAME}`; await setMeta('ghRepo', repo); } } catch (e) { /* lần sau thử lại */ }
  }
  if (token && lsToken !== token) lsSet(LS_TOKEN, token);
  if (repo && lsRepo !== repo) lsSet(LS_REPO, repo);
  return { token: token || null, repo: repo || null };
}

async function call(url, { method = 'GET', body, token, repo } = {}) {
  let r;
  try {
    r = await fetch(url, {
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
    throw Object.assign(new Error('Chưa tới được GitHub, kiểm tra mạng'), { code: 'unreachable' });
  }
  if (r.status === 401) throw Object.assign(new Error('GitHub báo mã sai hoặc đã hết hạn'), { code: 'bad_token' });
  if (r.status === 403 || r.status === 404) {
    throw Object.assign(new Error(repo ? `Không thấy kho ${repo}, hoặc mã chưa có quyền Issues trên kho này` : 'Mã chưa có quyền này trên GitHub'), { code: 'no_access' });
  }
  if (!r.ok) throw Object.assign(new Error('GitHub báo lỗi ' + r.status), { code: 'http' });
  return r.status === 204 ? null : r.json();
}
const gh = (repo, path, opts = {}) => call(`https://api.github.com/repos/${repo}${path}`, { ...opts, repo });

/** Kiểm tra mã trên kho. Để trống kho thì dùng <tài khoản của mã>/chi-tieu-inbox. Chỉ lưu khi kiểm tra đạt. */
export async function ghConnect(token, repoInput) {
  token = String(token || '').trim();
  if (!looksLikeToken(token)) throw Object.assign(new Error('Mã GitHub phải bắt đầu bằng github_pat_'), { code: 'format' });
  // Lỡ dán mã vào ô Kho thì coi như ô Kho để trống.
  if (looksLikeToken(repoInput)) repoInput = '';
  let repo = normalizeRepo(repoInput);
  if (String(repoInput || '').trim() && !repo) throw Object.assign(new Error('Tên kho phải có dạng tên-github/tên-kho'), { code: 'format' });
  if (!repo) {
    let me;
    try { me = await call('https://api.github.com/user', { token }); } catch (e) {
      if (e.code === 'no_access') e.message = 'Không đọc được tài khoản của mã, hãy gõ tên kho vào ô Kho';
      throw e;
    }
    if (!me || !me.login) throw Object.assign(new Error('Không đọc được tài khoản của mã, hãy gõ tên kho'), { code: 'no_access' });
    repo = `${me.login}/${DEFAULT_REPO_NAME}`;
  }
  let info;
  try { info = await gh(repo, '', { token }); } catch (e) {
    if (e.code === 'no_access') e.message = `Mã này không mở được kho ${repo}. Khi tạo mã, mục Repository access phải chọn Only select repositories và chọn đúng kho này`;
    throw e;
  }
  try { await gh(repo, '/issues?state=open&per_page=1', { token }); } catch (e) {
    if (e.code === 'no_access') e.message = 'Mã mở được kho nhưng thiếu quyền Issues. Sửa mã: Repository permissions, Issues chọn Read and write';
    throw e;
  }
  repo = info && info.full_name ? info.full_name : repo;
  await setMeta('ghToken', token); await setMeta('ghRepo', repo);
  lsSet(LS_TOKEN, token); lsSet(LS_REPO, repo);
  return { token, repo, isPrivate: !!(info && info.private) };
}

/** Chỉ gọi khi người dùng tự bấm Ngắt kết nối. */
export async function ghDisconnect() {
  await setMeta('ghToken', null); await setMeta('ghRepo', null);
  lsSet(LS_TOKEN, null); lsSet(LS_REPO, null);
}

export async function ghStatus() {
  const { token, repo } = await ghConfig();
  if (!token) return { token: null, repo };
  try { const info = await gh(repo, '', { token }); return { token, repo, online: true, isPrivate: !!(info && info.private) }; }
  catch (e) { return { token, repo, online: false, error: e }; }
}

/** Lấy các câu đã nói với Siri (issue đang mở), lưu vào sổ, xong thì đóng issue. */
export async function ghPull(onItems) {
  const { token, repo } = await ghConfig();
  if (!token) return 0;
  const legacy = await getMeta('ghLegacyRepo', null);
  const list = await gh(repo, '/issues?state=open&per_page=100&sort=created&direction=asc', { token });
  const items = (list || []).filter((i) => !i.pull_request).map((i) => ({
    // Kho cũ giữ dạng mã cũ để không ghi trùng; kho khác thì kèm tên kho để đổi kho không đụng số issue cũ.
    id: legacy && legacy === repo ? 'gh-' + i.number : `gh-${repo.toLowerCase()}#${i.number}`,
    number: i.number,
    text: [i.title, i.body].filter(Boolean).join(' ').trim(),
    created: Date.parse(i.created_at),
    source: 'siri',
  }));
  if (!items.length) return 0;
  const done = await onItems(items);
  for (const id of done) {
    const it = items.find((x) => x.id === id);
    if (it) await gh(repo, '/issues/' + it.number, { method: 'PATCH', token, body: { state: 'closed', state_reason: 'completed' } });
  }
  return done.length;
}

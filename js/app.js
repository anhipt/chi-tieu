import { db, getMeta, setMeta, uid, exportAll, importAll, wipeAll, requestPersist } from './db.js';
import { DEFAULT_CATEGORIES, DEFAULT_WALLETS } from './categories.js';
import { parseQuick, parseReceipt, parseAgribankSms, formatVND, formatShort, toLocalISO, ruleKey, matchRule, guessCategory, pad, stripVN } from './parse.js';
import { quickPicks, weekSummary, findDup } from './smart.js';
import { backupNow, autoBackup, peekRemote, restoreFrom } from './backup.js';
import { toLunar } from './lunar.js';
import { parseQuery, runQuery, isQuestion } from './query.js';
import { pull as inboxPull, status as inboxStatus, connect as inboxConnect, setInboxUrl, clearInboxUrl } from './inbox.js';
import { ghPull, ghStatus, ghConnect, ghDisconnect, ghConfig, looksLikeToken, issuesUrl, DEFAULT_REPO_NAME } from './ghinbox.js';
import { BACKGROUNDS, ACCENTS, DEFAULT_THEME, loadTheme, saveTheme } from './theme.js';
import { balanceOf, parseTransfer, accrueInterest, recurringDue, firstRecurringMonth, nextRecurringDate, balanceCandidates, addDays, parseBalanceScreen, matchWallet, goalSaved, parseSaving, parseDebt, debtLeft, debtFlow, runningBalances, parseBankNotice, isNotice, effectOn, walletFromText, parseNewLoan, parseSplit, splitEqual, findLentDebt } from './money.js';

// ================= Trạng thái =================
const S = {
  tab: 'ghi', soView: 'lich', userName: '',
  txs: [], wallets: [], goals: [], cats: [], rules: {}, budgets: [], recurring: [],
  calMonth: firstOfMonth(new Date()), calSel: dayKey(new Date()),
  repMonth: firstOfMonth(new Date()),
  comp: { text: '', type: 'expense', typeManual: false, catId: null, catManual: false, walletId: 'tien-mat', date: null },
  lastWallet: 'tien-mat',
};

const $ = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function firstOfMonth(d) { return new Date(d.getFullYear(), d.getMonth(), 1); }
function dayKey(d) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
function parseDay(k) { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); }
const WD = ['Chủ Nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
const cat = (id) => S.cats.find((c) => c.id === id);
const wallet = (id) => S.wallets.find((w) => w.id === id);
const isMove = (t) => t.type === 'transfer' || t.type === 'saving' || t.type === 'debt';
const signed = (t) => (t.type === 'income' ? t.amount : isMove(t) ? 0 : -t.amount);
const debt = (id) => S.debts.find((d) => d.id === id);
const leftOf = (d) => debtLeft(d, S.txs);
const goal = (id) => S.goals.find((g) => g.id === id);
const savedOf = (g) => goalSaved(g, S.txs);
const SVG = {
  scan: '<svg viewBox="0 0 24 24"><rect x="3" y="5" width="14" height="12" rx="2.5"/><circle cx="8" cy="10" r="1.5"/><path d="M3 15l4-3 3 2 3-3 4 3"/><circle cx="17.5" cy="16.5" r="3"/><path d="M19.7 18.7L22 21"/></svg>',
  paste: '<svg viewBox="0 0 24 24"><rect x="6" y="4" width="12" height="17" rx="2.5"/><path d="M9.5 4V3h5v1"/><path d="M9 10h6M9 14h6M9 18h3"/></svg>',
  mic: '<svg viewBox="0 0 24 24"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21"/></svg>',
  plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
};

// ================= Dữ liệu =================
async function load() {
  const seededBefore = await getMeta('seeded', false);
  if (seededBefore && (await getMeta('walletsSetup', null)) === null) await setMeta('walletsSetup', true);
  if (!seededBefore) {
    await setMeta('walletsSetup', false);
    await db.putMany('wallets', DEFAULT_WALLETS.map((w) => ({ ...w, balanceSet: false })));
    await db.putMany('categories', DEFAULT_CATEGORIES.map((c, i) => ({ ...c, order: i })));
    await setMeta('seeded', true);
  }
  [S.txs, S.wallets, S.goals, S.cats] = await Promise.all([db.all('tx'), db.all('wallets'), db.all('goals'), db.all('categories')]);
  // Máy cài từ bản cũ: thêm danh mục Lãi và Phí ngân hàng (bản 1.6)
  const add = [['phi', 'khac'], ['lai', 'thu-khac']].filter(([id]) => !S.cats.some((c) => c.id === id)).map(([id, beforeId]) => {
    const ref = S.cats.find((c) => c.id === beforeId);
    return { ...DEFAULT_CATEGORIES.find((c) => c.id === id), order: ref ? (ref.order ?? 0) - 0.5 : 999 };
  });
  if (add.length) { await db.putMany('categories', add); S.cats.push(...add); }
  for (const g of S.goals) if (g.base === undefined) { g.base = g.saved || 0; await db.put('goals', g); }
  S.cats.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  S.wallets.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  S.rules = await getMeta('rules', {});
  S.budgets = await getMeta('budgets', []);
  S.recurring = await getMeta('recurring', []);
  S.debts = await getMeta('debts', []);
  S.topup = await getMeta('topup', {});
  S.siriPending = await getMeta('siriPending', []);
  S.walletsSetup = await getMeta('walletsSetup', true);
  // Kho hộp thư cũ dùng mã issue dạng gh-số: nhớ tên kho đó trên máy này thay vì ghi cứng trong mã nguồn
  if ((await getMeta('ghLegacyRepo', null)) === null) {
    const r = await getMeta('ghRepo', null);
    await setMeta('ghLegacyRepo', r && S.txs.some((t) => /^siri-gh-\d+$/.test(t.id)) ? r : '');
  }
  S.tbLog = await getMeta('tbLog', []);
  S.tbIgnored = await getMeta('tbIgnored', []);
  // Bản 2.5: khoản từ Siri không có số tiền trước đây vào sổ thành "Thiếu số tiền". Chuyển sang danh sách câu nói chờ xem, câu nhắc tối thì bỏ.
  if (!(await getMeta('mig25', false))) {
    const bad = S.txs.filter((t) => t.source === 'siri' && !t.amount && t.type !== 'transfer');
    for (const t of bad) {
      if (!isReminderText(t.raw || t.note) && !S.siriPending.some((x) => x.id === t.id)) S.siriPending.push({ id: t.id, text: t.raw || t.note || '', created: t.createdAt || Date.parse(t.date), walletId: t.walletId });
      await db.del('tx', t.id);
    }
    if (bad.length) S.txs = S.txs.filter((t) => !bad.includes(t));
    await setMeta('siriPending', S.siriPending); await setMeta('mig25', true);
  }
  S.lastWallet = await getMeta('lastWallet', 'tien-mat');
  S.userName = await getMeta('userName', '');
  S.weekSeen = await getMeta('weekSeen', '');
  S.comp.walletId = S.lastWallet;
  sortTx();
}
function sortTx() { S.txs.sort((a, b) => (b.date > a.date ? 1 : b.date < a.date ? -1 : (b.createdAt || 0) - (a.createdAt || 0))); }

async function saveTx(t) {
  const isNew = !t.id;
  if (isNew) { t.id = uid(); t.createdAt = Date.now(); }
  await db.put('tx', t);
  const i = S.txs.findIndex((x) => x.id === t.id);
  if (i >= 0) S.txs[i] = t; else S.txs.push(t);
  sortTx();
  S._bal = null;
  return t;
}
async function deleteTx(id) { await db.del('tx', id); S.txs = S.txs.filter((t) => t.id !== id); S._bal = null; }

// Số dư ví trước và sau từng khoản. Tính lại theo thời gian mỗi lần vẽ, nên sửa hay xoá khoản cũ vẫn đúng.
function balMap() {
  const now = performance.now();
  if (!S._bal || now - S._balAt > 150) { S._bal = runningBalances(S.wallets, S.txs); S._balAt = now; }
  return S._bal;
}
function balLine(t) {
  const rows = (balMap().get(t.id) || []).filter((r) => { const w = wallet(r.walletId); return w && w.balanceSet !== false; });
  if (!rows.length || !t.amount) return '';
  return `<div class="tx-bal">${rows.map((r) => `<div><span>${esc(wallet(r.walletId).name)}</span> ${formatVND(r.before)} → <b class="num">${formatVND(r.after)}</b></div>`).join('')}</div>`;
}

async function learnRule(t) {
  const key = ruleKey(t.party || t.note || '');
  if (!key || !t.categoryId) return 0;
  if (S.rules[key] === t.categoryId) return 0;
  S.rules[key] = t.categoryId;
  await setMeta('rules', S.rules);
  // Xếp luôn các khoản chưa có danh mục của cùng người nhận
  let n = 0;
  for (const x of S.txs) {
    if (!x.categoryId && x.id !== t.id && x.type === t.type && matchRule(x.party || x.note || x.content || '', { [key]: t.categoryId })) {
      x.categoryId = t.categoryId; await db.put('tx', x); n++;
    }
  }
  return n;
}

function walletBalance(w) { return balanceOf(w, S.txs); }
const walletTxCount = (w) => S.txs.filter((t) => t.walletId === w.id || t.toWalletId === w.id).length;

// ================= Giao diện chung =================
let toastTimer;
function toast(msg) {
  const el = $('#toast');
  el.textContent = msg; el.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('show'), 2400);
}

let snackTimer;
/** Thông báo dưới màn hình có một nút (vd Hoàn tác), tự ẩn sau 5 giây. */
function snack(msg, label, fn) {
  let el = $('#snack');
  if (!el) { el = document.createElement('div'); el.id = 'snack'; el.className = 'snack'; el.setAttribute('role', 'status'); document.body.appendChild(el); }
  el.innerHTML = `<span>${esc(msg)}</span><button>${esc(label)}</button>`;
  requestAnimationFrame(() => el.classList.add('show'));
  $('button', el).onclick = async () => { clearTimeout(snackTimer); el.classList.remove('show'); await fn(); };
  clearTimeout(snackTimer); snackTimer = setTimeout(() => el.classList.remove('show'), 5000);
}

const sheets = [];
function openSheet({ title = '', left = 'Huỷ', right = null, rightAccent = true, body = '', onRight, onMount, onClose }) {
  const root = $('#sheet-root');
  const back = document.createElement('div'); back.className = 'sheet-back';
  const sh = document.createElement('div'); sh.className = 'sheet';
  sh.innerHTML = `<div class="sheet-head"><button class="pill-btn sh-left">${esc(left)}</button><div class="sh-title">${esc(title)}</div>${right ? `<button class="pill-btn ${rightAccent ? 'solid' : ''} sh-right">${esc(right)}</button>` : '<span></span>'}</div><div class="sheet-body">${body}</div>`;
  root.append(back, sh);
  const api = {
    el: sh,
    close() {
      sh.classList.remove('show'); back.classList.remove('show');
      setTimeout(() => { sh.remove(); back.remove(); }, 260);
      const i = sheets.indexOf(api); if (i >= 0) sheets.splice(i, 1);
      onClose && onClose();
    },
  };
  sheets.push(api);
  back.onclick = api.close;
  $('.sh-left', sh).onclick = api.close;
  if (right) $('.sh-right', sh).onclick = () => onRight && onRight(api);
  requestAnimationFrame(() => { back.classList.add('show'); sh.classList.add('show'); });
  onMount && onMount(sh, api);
  return api;
}

function txIcon(t) {
  if (t.type === 'debt') return `<div class="tx-ic" style="background:${t.flow === 'in' ? 'rgba(61,220,151,.16)' : 'rgba(255,90,90,.16)'}">🤝</div>`;
  if (t.type === 'saving') return '<div class="tx-ic" style="background:#ff5a8a2e">🐷</div>';
  if (t.type === 'transfer') return '<div class="tx-ic transfer">⇄</div>';
  const c = cat(t.categoryId);
  if (!c) return '<div class="tx-ic unknown">?</div>';
  return `<div class="tx-ic" style="background:${c.color}2e">${c.icon}</div>`;
}
function debtTitle(t) {
  const d = debt(t.debtId), n = d ? d.name : 'khoản nợ đã xoá';
  if (t.split && t.dir === 'add' && d && d.dir === 'lent') return `${n} nợ phần chia`;
  const more = t.first ? '' : ' thêm';
  if (!d || d.dir === 'owe') return t.dir === 'pay' ? `Trả nợ ${n}` : `Vay${more} ${n}`;
  return t.dir === 'pay' ? `${n} trả nợ` : `Cho ${n} vay${more}`;
}
function txRow(t) {
  if (t.type === 'debt') {
    const w = wallet(t.walletId);
    const sub = [t.date.slice(11, 16), w ? (t.flow === 'in' ? 'vào ' : 'từ ') + w.name : ''].filter(Boolean).join(' · ');
    return `<button class="tx" data-tx="${t.id}">${txIcon(t)}<div class="tx-main"><div class="tx-title${t.note ? ' w2' : ''}">${esc(debtTitle(t) + (t.note ? ' ' + t.note.charAt(0).toLowerCase() + t.note.slice(1) : ''))}</div><div class="tx-sub">${esc(sub)}</div></div><div class="tx-right"><div class="tx-amt num">${formatVND(t.amount)}</div><span class="tag">Nợ</span></div>${balLine(t)}</button>`;
  }
  if (t.type === 'saving') {
    const g = goal(t.goalId), w = wallet(t.walletId);
    const title = `${t.dir === 'out' ? 'Rút từ' : 'Bỏ vào'} ${g ? g.name : 'quỹ đã xoá'}`;
    const sub = [t.date.slice(11, 16), w ? (t.dir === 'out' ? 'về ' : 'từ ') + w.name : ''].filter(Boolean).join(' · ');
    return `<button class="tx" data-tx="${t.id}">${txIcon(t)}<div class="tx-main"><div class="tx-title">${esc(title)}</div><div class="tx-sub">${esc(sub)}</div></div><div class="tx-right"><div class="tx-amt num">${formatVND(t.amount)}</div><span class="tag">Tiết kiệm</span></div>${balLine(t)}</button>`;
  }
  if (t.type === 'transfer') {
    const a = wallet(t.walletId), b = wallet(t.toWalletId);
    const route = `${a ? a.name : '?'} → ${b ? b.name : '?'}`;
    const vw = t.source === 'topup' && wallet(t.via);
    const title = t.source === 'topup' ? `Nạp ${b ? b.name : '?'}` : t.note || route;
    const sub = [t.date.slice(11, 16), t.source === 'topup' ? `từ ${a ? a.name : '?'}${vw ? ' qua ' + vw.name : ''}` : t.note ? route : ''].filter(Boolean).join(' · ');
    return `<button class="tx" data-tx="${t.id}">${txIcon(t)}<div class="tx-main"><div class="tx-title">${esc(title)}</div><div class="tx-sub">${esc(sub)}</div></div><div class="tx-right"><div class="tx-amt num">${formatVND(t.amount)}</div><span class="tag">Chuyển ví</span></div>${balLine(t)}</button>`;
  }
  const c = cat(t.categoryId);
  const w = wallet(t.walletId);
  const title = t.party || t.note || (c ? c.name : 'Khoản chi');
  const sub = [t.date.slice(11, 16), w ? w.name : '', t.party && t.note ? t.note : (t.party && t.content ? t.content : '')].filter(Boolean).join(' · ');
  const tag = !t.amount ? '<span class="tag warn">Thiếu số tiền</span>' : c ? `<span class="tag">${esc(c.name)}</span>` : '<span class="tag warn">Chưa chọn mục</span>';
  return `<button class="tx" data-tx="${t.id}">${txIcon(t)}<div class="tx-main"><div class="tx-title">${esc(title)}</div><div class="tx-sub">${esc(sub)}</div></div><div class="tx-right">${t.amount ? `<div class="tx-amt num ${t.type === 'income' ? 'pos' : 'neg'}">${formatVND(signed(t), true)}</div>` : '<div class="tx-amt num muted">—</div>'}${tag}</div>${balLine(t)}</button>`;
}
function bindTxRows(el) { $$('[data-tx]', el).forEach((b) => (b.onclick = () => { const t = S.txs.find((x) => x.id === b.dataset.tx); t.type === 'saving' ? openSavingTxSheet(t) : t.type === 'debt' ? openDebtTxSheet(t) : openTxSheet(t); })); }
function needsReview(t) { return isMove(t) ? !t.amount : !t.categoryId || !t.amount; }
function sumDay(list) { return list.reduce((s, t) => s + signed(t), 0); }

// ================= Điều hướng =================
function setTab(tab) {
  S.tab = tab;
  $$('.tab').forEach((b) => b.classList.toggle('on', b.dataset.tab === tab));
  render();
  window.scrollTo(0, 0);
}
function render() {
  const v = $('#view');
  if (S.tab !== 'ghi') S.comp.open = false;
  v.classList.toggle('has-composer', S.tab === 'ghi' && !!S.comp.open);
  ({ ghi: renderGhi, so: renderSo, vi: renderVi, them: renderThem })[S.tab](v);
  refreshFinSheet();
  $('#composer-slot').innerHTML = '';
  if (S.tab === 'ghi' && S.comp.open) renderComposer();
}

// ================= Tab Ghi =================
const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
const isStandalone = () => window.navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;

// ---------- Tổng quan (Hướng B) ----------
const VN_MONTH = (d) => `Tháng ${d.getMonth() + 1}`;
function greeting() {
  const h = new Date().getHours();
  const part = h < 11 ? 'Chào buổi sáng' : h < 14 ? 'Chào buổi trưa' : h < 18 ? 'Chào buổi chiều' : 'Chào buổi tối';
  return S.userName ? `${part}, ${S.userName}` : part;
}
const initial = () => (S.userName ? S.userName.trim().split(/\s+/).pop().charAt(0).toUpperCase() : '☺');
function monthStats() {
  const mk = monthKey();
  let out = 0, inc = 0;
  for (const t of S.txs) if (t.date.startsWith(mk)) { if (t.type === 'expense') out += t.amount; else if (t.type === 'income') inc += t.amount; }
  const bTotal = S.budgets.reduce((s, b) => s + b.limit, 0);
  const bSpent = S.budgets.reduce((s, b) => s + budgetInfo(b).spent, 0);
  const now = new Date(), daysLeft = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate() - now.getDate();
  return { out, inc, bTotal, bSpent, daysLeft };
}
function ring(pct, size = 86, stroke = 9, color = '#fff', track = 'rgba(255,255,255,.22)', label = '') {
  const r = (size - stroke) / 2, c = 2 * Math.PI * r, len = Math.max(0, Math.min(1, pct)) * c;
  return `<svg viewBox="0 0 ${size} ${size}" width="${size}" height="${size}"><circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="${track}" stroke-width="${stroke}"/><circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="${color}" stroke-width="${stroke}" stroke-linecap="round" stroke-dasharray="${len} ${c}" transform="rotate(-90 ${size / 2} ${size / 2})"/>${label ? `<text x="50%" y="50%" dominant-baseline="central" text-anchor="middle" fill="currentColor" font-size="${size * 0.21}" font-weight="800">${label}</text>` : ''}</svg>`;
}
function renderGhi(v) {
  const today = dayKey(new Date());
  const todayTx = S.txs.filter((t) => t.date.startsWith(today));
  const weekAgo = dayKey(new Date(Date.now() - 7 * 864e5));
  const recent = S.txs.filter((t) => !t.date.startsWith(today) && t.date.slice(0, 10) >= weekAgo).slice(0, 20);
  const review = S.txs.filter(needsReview);
  const tbOff = tbMismatch();
  const showInstall = isIOS && !isStandalone() && !localStorage.getItem('hideInstall');
  const m = monthStats(), now = new Date();
  const pct = m.bTotal ? m.bSpent / m.bTotal : 0;
  const daySum = sumDay(todayTx);
  const picks = quickPicks(S.txs, now).filter((g) => wallet(g.walletId) && cat(g.categoryId));
  const wk = weekSummary(S.txs, now);
  const showWk = wk && S.weekSeen !== wk.weekKey && (wk.total || wk.prevTotal);
  v.innerHTML = `
    <div class="hdr"><div class="hello"><span>${WD[now.getDay()]}, ${now.getDate()}/${now.getMonth() + 1}</span><b>${esc(greeting())}</b></div><button class="avatar" id="btn-name" aria-label="Tên của bạn">${esc(initial())}</button></div>
    <button class="hero" id="hero"><div class="hero-main"><div class="h-l">${VN_MONTH(now)} đã chi</div><div class="h-v num">${formatVND(m.out)}</div>
      <div class="h-s">${m.bTotal ? `Ngân sách ${formatShort(m.bTotal)} · còn ${m.daysLeft} ngày` : `Đã thu ${formatVND(m.inc)} · bấm để đặt ngân sách`}</div></div>
      ${m.bTotal ? `<div class="hero-ring">${ring(pct, 86, 9, pct > 1 ? '#ffd0d4' : '#fff', 'rgba(255,255,255,.22)', Math.round(pct * 100) + '%')}</div>` : ''}</button>
    <div class="acts">
      <button class="act" id="act-type"><i style="background:var(--accent-soft)">⌨️</i>Gõ nhanh</button>
      <button class="act" id="act-voice"><i style="background:rgba(61,220,151,.16)">🎙</i>Nói</button>
      <button class="act" id="act-scan"><i style="background:rgba(59,140,255,.16)">🧾</i>Quét ảnh</button>
      <button class="act" id="act-paste"><i style="background:rgba(255,176,32,.16)">📋</i>Dán chữ</button></div>
    ${picks.length ? `<div class="sh"><span>Ghi một chạm</span></div><div class="quick">${picks.map((g, i) => { const c = cat(g.categoryId); return `<button class="qk" data-qk="${i}"><i style="background:${c.color}2e">${c.icon}</i><span><b>${esc(g.note || c.name)}</b><em class="num">${formatShort(g.amount)} · ${esc(wallet(g.walletId).name)}</em></span></button>`; }).join('')}</div>` : ''}
    ${showWk ? weekCard(wk) : ''}
    ${showInstall ? `<button class="banner info" id="b-install"><span>📲</span><span class="grow">Cài app: bấm nút Chia sẻ rồi chọn "Thêm vào MH chính"</span><span id="b-install-x">✕</span></button>` : ''}
    ${tbOff ? `<button class="banner" id="b-tbbal"><span>🏦</span><span class="grow">${esc(wallet(tbOff.walletId).name)} báo số dư ${formatVND(tbOff.bal)}, app tính ${formatVND(tbOff.appBal)}</span><span>›</span></button>` : ''}
    ${S.siriPending.length ? `<button class="banner info" id="b-pend"><span>🎙</span><span class="grow">${S.siriPending.length} câu nói chưa có số tiền</span><span>›</span></button>` : ''}
    ${review.length ? `<button class="banner" id="b-review"><span>⚠️</span><span class="grow">${review.length} khoản cần xem lại</span><span>›</span></button>` : ''}
    <div class="sh"><span>Hôm nay</span><span class="num ${daySum < 0 ? 'neg' : daySum > 0 ? 'pos' : 'muted'}">${formatVND(daySum, daySum !== 0)}</span></div>
    <div class="card">${todayTx.length ? todayTx.map(txRow).join('') : `<div class="empty">Chưa ghi khoản nào hôm nay.<br>Bấm <b>+</b> rồi gõ <b>50 ăn trưa</b>, hoặc <b>Quét ảnh</b> chuyển khoản.</div>`}</div>
    ${recent.length ? `<div class="sh"><span>Gần đây</span><button class="link" id="see-all">Xem sổ ›</button></div><div class="card">${recent.map(txRow).join('')}</div>` : ''}`;
  bindTxRows(v);
  $$('[data-qk]', v).forEach((b) => (b.onclick = () => quickSave(picks[+b.dataset.qk])));
  if ($('#wk-x', v)) $('#wk-x', v).onclick = async () => { S.weekSeen = wk.weekKey; await setMeta('weekSeen', wk.weekKey); render(); };
  $('#act-type').onclick = () => openComposer(false);
  $('#act-voice').addEventListener('pointerdown', (e) => { e.preventDefault(); openComposer(true); });
  $('#act-scan').onclick = startScan;
  $('#act-paste').onclick = startPaste;
  $('#btn-name').onclick = openNameSheet;
  $('#hero').onclick = () => (m.bTotal ? setTab('vi') : openBudgetSheet(null));
  if ($('#see-all')) $('#see-all').onclick = () => setTab('so');
  if (review.length) $('#b-review').onclick = openReview;
  if ($('#b-pend')) $('#b-pend').onclick = openPendingSheet;
  if (tbOff) $('#b-tbbal').onclick = async () => { tbOff.balDone = true; await setMeta('tbLog', S.tbLog); openReconcileSheet(wallet(tbOff.walletId), walletBalance(wallet(tbOff.walletId)) + (tbOff.bal - tbOff.appBal)); render(); };
  if (showInstall) $('#b-install').onclick = (e) => { if (e.target.id === 'b-install-x') { localStorage.setItem('hideInstall', '1'); render(); } else setTab('them'); };
}

async function quickSave(g) {
  const c = cat(g.categoryId);
  const t = await saveTx({ type: 'expense', amount: g.amount, categoryId: g.categoryId, walletId: g.walletId, date: toLocalISO(new Date()), note: g.note, party: '', source: 'quick' });
  render();
  snack(`Đã ghi ${g.note || c.name} ${formatVND(g.amount)}${budgetNote(t)}`, 'Hoàn tác', async () => { await deleteTx(t.id); render(); toast('Đã bỏ khoản vừa ghi'); });
}

function weekCard(wk) {
  const ct = wk.top && cat(wk.top.categoryId);
  const top = wk.top ? `${ct ? ct.icon + ' ' + esc(ct.name) : 'Chưa có danh mục'} <b class="num">${formatVND(wk.top.amount)}</b>` : 'Chưa chi khoản nào';
  let cmp;
  if (!wk.prevTotal) cmp = `Tổng <b class="num">${formatVND(wk.total)}</b>, cùng kỳ tuần trước chưa ghi khoản nào`;
  else {
    const d = Math.round(((wk.total - wk.prevTotal) / wk.prevTotal) * 100);
    cmp = `Tổng <b class="num">${formatVND(wk.total)}</b>, ${d === 0 ? 'bằng' : d > 0 ? `nhiều hơn <b class="neg">${d}%</b> so với` : `ít hơn <b class="pos">${-d}%</b> so với`} cùng kỳ tuần trước`;
  }
  const bs = S.budgets.map((b) => ({ b, i: budgetInfo(b), c: cat(b.catId) })).filter((x) => x.c && x.i.level !== 'ok').sort((a, b) => b.i.pct - a.i.pct);
  const bud = !S.budgets.length ? 'Chưa đặt ngân sách tháng'
    : bs.length ? bs.slice(0, 2).map((x) => `${x.c.icon} ${esc(x.c.name)} <b class="${x.i.level === 'over' ? 'neg' : 'warn'}">${x.i.level === 'over' ? 'đã vượt' : 'đã dùng ' + Math.round(x.i.pct * 100) + '%'}</b>`).join(', ')
    : 'Chưa mục nào sắp vượt ngân sách tháng';
  const s0 = wk.start.split('-'), e0 = wk.end.split('-');
  const endD = new Date(+e0[0], +e0[1] - 1, +e0[2] - 1);
  return `<div class="sh"><span>${wk.label} <small class="muted">${+s0[2]}/${+s0[1]} – ${endD.getDate()}/${endD.getMonth() + 1}</small></span><button class="link" id="wk-x" aria-label="Ẩn tóm tắt tuần">Ẩn</button></div>
    <div class="card week"><div class="wk-row"><i>🏷</i><span>Chi nhiều nhất: ${top}</span></div><div class="wk-row"><i>📊</i><span>${cmp}</span></div><div class="wk-row"><i>🎯</i><span>${bud}</span></div></div>`;
}

// Ô ghi nhanh chỉ hiện khi bấm +, Gõ nhanh hoặc Nói. Bàn phím phải bật trong cùng cú bấm nên render rồi focus ngay.
function openComposer(voice) {
  S.comp.open = true;
  if (S.tab !== 'ghi') { S.tab = 'ghi'; $$('.tab').forEach((b) => b.classList.toggle('on', b.dataset.tab === 'ghi')); render(); }
  else if (!$('#composer')) renderComposer();
  $('#view').classList.add('has-composer');
  const input = $('#c-text');
  input.focus();
  if (voice) { S.comp.dictating = true; showDictateHint(true); }
}
function closeComposer() {
  S.comp.open = false; stopDictate();
  $('#composer-slot').innerHTML = '';
  $('#view').classList.remove('has-composer');
}

function walletHint() {
  const w = S.wallets.find((x) => x.id !== 'tien-mat' && !x.rate) || S.wallets[0];
  return `120 nghìn đi chợ ${w ? w.name.toLowerCase() : 'tiền mặt'}`;
}
/** Ảnh chuyển khoản: tên app đọc được (vd 'momo', 'agribank') → ví trong app của người này. */
function scanWallet(label) {
  if (label && wallet(label)) return label;
  const m = label ? matchWallet(label, S.wallets) : null;
  return m || S.lastWallet;
}

// ---------- Chọn ví lúc mở app lần đầu (bản 3.2) ----------
const WALLET_PRESETS = [
  ['Tiền mặt', '💵', '#2f9e44', 'cash'],
  ['Vietcombank', '🏦', '#0b7a3e', 'bank'], ['Techcombank', '🏦', '#e31837', 'bank'], ['MB', '🏦', '#1e3a8a', 'bank'], ['BIDV', '🏦', '#0f6a6a', 'bank'],
  ['VietinBank', '🏦', '#0a4ea3', 'bank'], ['Agribank', '🏦', '#a4123f', 'bank'], ['ACB', '🏦', '#1d4ed8', 'bank'], ['TPBank', '🏦', '#6b21a8', 'bank'],
  ['VPBank', '🏦', '#15803d', 'bank'], ['Sacombank', '🏦', '#0369a1', 'bank'], ['Cake', '🏦', '#db2777', 'bank'], ['Timo', '🏦', '#0f766e', 'bank'],
  ['MoMo', '📱', '#a50064', 'ewallet'], ['ZaloPay', '📱', '#0068ff', 'ewallet'], ['ShopeePay', '📱', '#ee4d2d', 'ewallet'], ['Viettel Money', '📱', '#e11d48', 'ewallet'],
];
function openWalletSetup() {
  const have = new Set(S.wallets.map((w) => stripVN(w.name)));
  const picked = new Map(S.wallets.map((w) => [stripVN(w.name), { name: w.name, icon: w.icon, color: w.color, id: w.id, bal: w.balanceSet ? walletBalance(w) : '' }]));
  openSheet({
    title: 'Ví của bạn', left: 'Để sau', right: 'Xong',
    body: `<p class="note" style="padding:0 4px 12px">Chọn những nơi bạn để tiền. Thêm, sửa hay xoá sau ở Tài chính.</p>
      <div class="ws-chips" id="ws-chips">${WALLET_PRESETS.map(([n, ic]) => `<button data-n="${esc(n)}" class="${have.has(stripVN(n)) ? 'on' : ''}">${ic} ${esc(n)}</button>`).join('')}</div>
      <div class="ws-add"><input id="ws-new" placeholder="Ví khác, vd: Shinhan, ví tiết kiệm" autocomplete="off"><button id="ws-add-btn">Thêm</button></div>
      <div class="section-h"><span>Số dư hiện có</span><span class="muted">không bắt buộc</span></div>
      <div class="card" id="ws-list"></div>`,
    onMount(el, api) {
      const draw = () => {
        $('#ws-list', el).innerHTML = [...picked.values()].map((w, i) => `<div class="ws-row"><span class="ws-ic">${w.icon}</span><span class="ws-n">${esc(w.name)}</span><input class="num" data-i="${i}" inputmode="numeric" placeholder="Số dư" value="${w.bal !== '' && w.bal != null ? String(w.bal).replace(/\B(?=(\d{3})+(?!\d))/g, '.') : ''}"></div>`).join('') || '<div class="empty" style="padding:18px">Chưa chọn ví nào.</div>';
        const arr = [...picked.values()];
        $$('#ws-list input', el).forEach((x) => (x.oninput = () => { const n = parseInt(x.value.replace(/\D/g, ''), 10); x.value = isNaN(n) ? '' : String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.'); arr[+x.dataset.i].bal = isNaN(n) ? '' : n; }));
      };
      $$('#ws-chips [data-n]', el).forEach((b) => (b.onclick = () => {
        const n = b.dataset.n, k = stripVN(n);
        if (picked.has(k)) { picked.delete(k); b.classList.remove('on'); }
        else { const p = WALLET_PRESETS.find((x) => x[0] === n); picked.set(k, { name: n, icon: p[1], color: p[2], bal: '' }); b.classList.add('on'); }
        draw();
      }));
      const add = () => { const v = $('#ws-new', el).value.trim(); if (!v) return; const k = stripVN(v); if (!picked.has(k)) picked.set(k, { name: v, icon: /tiet kiem|sinh loi|tui than tai/.test(k) ? '💰' : '🏦', color: '#3b8cff', bal: '' }); $('#ws-new', el).value = ''; draw(); };
      $('#ws-add-btn', el).onclick = add;
      $('#ws-new', el).onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } };
      draw();
    },
    onClose() { S.walletsSetup = true; setMeta('walletsSetup', true); },
    async onRight(api) {
      const list = [...picked.values()];
      if (!list.length) { toast('Chọn ít nhất một ví'); return; }
      const keep = new Set();
      let order = 0;
      for (const w of list) {
        const old = w.id && wallet(w.id);
        const o = old ? { ...old } : { id: stripVN(w.name) === 'tien mat' ? 'tien-mat' : uid(), name: w.name, icon: w.icon, color: w.color, opening: 0, balanceSet: false };
        if (!old && wallet(o.id)) o.id = uid();
        o.order = order++;
        if (w.bal !== '' && w.bal != null) { const net = old ? walletBalance(old) - (old.opening || 0) : 0; o.opening = w.bal - net; o.balanceSet = true; }
        await db.put('wallets', o);
        const i = S.wallets.findIndex((x) => x.id === o.id); if (i >= 0) S.wallets[i] = o; else S.wallets.push(o);
        keep.add(o.id);
      }
      for (const w of [...S.wallets]) {
        if (keep.has(w.id) || S.txs.some((t) => t.walletId === w.id || t.toWalletId === w.id)) continue;
        await db.del('wallets', w.id); S.wallets = S.wallets.filter((x) => x.id !== w.id);
      }
      const first = S.wallets.find((w) => w.id !== 'tien-mat') || S.wallets[0];
      S.lastWallet = first.id; await setMeta('lastWallet', first.id); S.comp.walletId = first.id;
      S.walletsSetup = true; await setMeta('walletsSetup', true);
      api.close(); render(); toast(`Đã lưu ${list.length} ví`);
    },
  });
}

function openNameSheet() {
  openSheet({
    title: 'Tên của bạn', left: 'Bỏ qua', right: 'Lưu',
    body: `<p class="note" style="padding:0 4px 12px">App dùng tên này để chào bạn. Tên chỉ lưu trên máy này.</p>
      <div class="card"><div class="field"><label>Tên</label><input id="nm" value="${esc(S.userName)}" placeholder="VD: Minh" autocomplete="given-name" maxlength="30"></div></div>`,
    onMount(el) { setTimeout(() => $('#nm', el).focus(), 300); },
    onClose() { setMeta('askedName', true); if (!S.walletsSetup) setTimeout(openWalletSetup, 350); },
    async onRight(api) {
      S.userName = $('#nm', api.el).value.trim().slice(0, 30);
      await setMeta('userName', S.userName); await setMeta('askedName', true);
      api.close(); render();
    },
  });
}

// ---------- Sổ: Lịch và Báo cáo ----------
function renderSo(v) {
  v.innerHTML = `<div class="hdr"><div class="hello"><span>Sổ chi tiêu</span><b>${S.soView === 'lich' ? 'Lịch' : 'Báo cáo'}</b></div>
      ${S.soView === 'lich' ? '<button class="pill-btn" id="cal-today">Hôm nay</button>' : ''}</div>
    <button class="ask-bar" id="ask-open">${SVG_SEARCH}<span>Hỏi sổ, vd: ăn uống tháng này</span></button>
    <div class="pills"><button data-so="lich" class="${S.soView === 'lich' ? 'on' : ''}">Lịch</button><button data-so="baocao" class="${S.soView === 'baocao' ? 'on' : ''}">Báo cáo</button></div>
    <div id="so-body"></div>`;
  $$('[data-so]', v).forEach((b) => (b.onclick = () => { S.soView = b.dataset.so; render(); }));
  $('#ask-open', v).onclick = () => openAskSheet('');
  (S.soView === 'lich' ? renderLich : renderBaoCao)($('#so-body'));
}

// ---------- Hỏi sổ (bản 3.0) ----------
const SVG_SEARCH = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>';
const ASK_EXAMPLES = () => ['Tháng này chi bao nhiêu', 'Ăn uống tuần này', 'Cà phê tháng này', 'Thu chi tháng trước', `${(S.wallets.find((w) => w.id !== 'tien-mat' && !w.rate) || S.wallets[0] || { name: 'Tiền mặt' }).name} hôm qua`, 'Trên 500k tháng này', '7 ngày qua', 'Lương năm nay'];
function askResultHtml(text) {
  const q = parseQuery(text, { cats: S.cats, wallets: S.wallets, debts: S.debts, now: new Date() });
  const r = runQuery(S.txs, q, { cats: S.cats });
  const bits = [q.period];
  if (q.walletId && wallet(q.walletId)) bits.push(wallet(q.walletId).name);
  if (q.catIds.length) bits.push(q.catIds.map((id) => cat(id)?.name).filter(Boolean).join(', '));
  if (q.keyword) bits.push(`có chữ "${q.keywordText || q.keyword}"`);
  if (q.min != null) bits.push('từ ' + formatShort(q.min));
  if (q.max != null) bits.push('dưới ' + formatShort(q.max));
  const list = r.list.slice(0, 60);
  const more = r.count - list.length;
  if (q.debtId) {
    const d = debt(q.debtId);
    const left = leftOf(d);
    return `<div class="ask-sum"><div class="as-l">${esc(d.name)} · ${d.dir === 'owe' ? 'mình nợ' : 'nợ mình'}</div>
      <div class="as-v num ${d.dir === 'owe' ? 'neg' : 'pos'}">${formatVND(left)}</div>
      <div class="as-s">${left > 0 ? 'Còn nợ' : d.dir === 'owe' ? 'Đã trả xong' : 'Đã thu xong'} · ${r.count} lần vay, trả</div></div>
      ${list.length ? `<div class="section-h"><span>Lịch sử</span></div><div class="card">${list.map(txRow).join('')}</div>` : ''}`;
  }
  const head = q.type === 'all'
    ? `<div class="as-l">Thu và chi · ${esc(bits.join(' · '))}</div>
       <div class="as-row"><div><span>Thu</span><b class="num pos">${formatVND(r.inc)}</b></div><div><span>Chi</span><b class="num neg">${formatVND(r.exp)}</b></div><div><span>Còn</span><b class="num ${r.inc - r.exp < 0 ? 'neg' : 'pos'}">${formatVND(r.inc - r.exp, true)}</b></div></div>`
    : `<div class="as-l">${q.type === 'income' ? 'Đã thu' : 'Đã chi'} · ${esc(bits.join(' · '))}</div>
       <div class="as-v num ${q.type === 'income' ? 'pos' : 'neg'}">${formatVND(r.total)}</div>
       <div class="as-s">${r.count} khoản${r.count && r.days > 1 ? ` · trung bình ${formatShort(Math.round(r.total / r.days))}/ngày` : ''}</div>`;
  const top = r.byCat.slice(0, 6), max = top[0] ? top[0].total : 1;
  const cats = top.length > 1 ? `<div class="section-h"><span>Theo danh mục</span></div><div class="card ask-cats">${top.map((b) => { const c = cat(b.catId) || { name: 'Chưa phân loại', icon: '?', color: '#8e8e93' };
      return `<button class="ac-row" data-acat="${esc(b.catId)}"><span class="ac-ic" style="background:${c.color}2e">${c.icon}</span><div class="ac-main"><div class="ac-top"><span>${esc(c.name)}</span><b class="num">${formatVND(b.total)}</b></div><div class="ac-bar"><i style="width:${Math.max(4, Math.round(b.total / max * 100))}%;background:${c.color}"></i></div></div></button>`; }).join('')}</div>` : '';
  return `<div class="ask-sum">${head}</div>${cats}
    ${list.length ? `<div class="section-h"><span>Các khoản</span>${more > 0 ? `<span class="muted">60 / ${r.count}</span>` : ''}</div><div class="card">${list.map(txRow).join('')}</div>` : '<div class="empty" style="padding:28px 8px">Không có khoản nào khớp.</div>'}`;
}
function openAskSheet(initial) {
  openSheet({
    title: 'Hỏi sổ', left: 'Xong',
    body: `<div class="ask-in"><span class="ai-ic">${SVG_SEARCH}</span><input id="ask-q" placeholder="Ăn uống tháng này bao nhiêu" autocomplete="off" autocorrect="off" enterkeyhint="search" value="${esc(initial || '')}"><button id="ask-x" aria-label="Xoá">✕</button></div>
      <div class="ask-ex" id="ask-ex">${ASK_EXAMPLES().map((x) => `<button data-ex="${esc(x)}">${esc(x)}</button>`).join('')}</div>
      <div id="ask-res"></div>`,
    onMount(el) {
      const input = $('#ask-q', el);
      const draw = () => {
        const v = input.value.trim();
        $('#ask-x', el).hidden = !v;
        $('#ask-res', el).innerHTML = askResultHtml(v || 'tháng này');
        bindTxRows($('#ask-res', el));
        $$('[data-acat]', el).forEach((b) => (b.onclick = () => { const c = cat(b.dataset.acat); if (!c) return; const base = input.value.trim() || 'tháng này'; input.value = `${c.name} ${base.replace(new RegExp('^' + c.name + '\\s*', 'i'), '')}`.trim(); draw(); }));
      };
      input.addEventListener('input', draw);
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); input.blur(); } });
      $$('[data-ex]', el).forEach((b) => (b.onclick = () => { input.value = b.dataset.ex; draw(); }));
      $('#ask-x', el).onclick = () => { input.value = ''; draw(); input.focus(); };
      draw();
      if (!initial) setTimeout(() => input.focus(), 300);
    },
  });
}

// ---------- Tài chính ----------
function lighten(hex, k) {
  const n = parseInt(hex.replace('#', ''), 16);
  const f = (x) => Math.round(x + (255 - x) * k);
  return `rgb(${f((n >> 16) & 255)}, ${f((n >> 8) & 255)}, ${f(n & 255)})`;
}
const GOAL_COLORS = ['#ff5a8a', '#64d2ff', '#ffb020', '#3ddc97', '#a78bfa', '#ff7a45'];
function walletCard(w) {
  const bal = walletBalance(w);
  const sub = !w.balanceSet ? 'Chưa nhập số dư' : w.rate ? `Lãi ${String(w.rate).replace('.', ',')}%/năm` : `${walletTxCount(w)} khoản đã ghi`;
  const col = /^#[0-9a-f]{6}$/i.test(w.color || '') ? w.color : '#3b8cff';
  return `<button class="wcard" data-w="${w.id}" style="background:linear-gradient(135deg, ${col}, ${lighten(col, 0.28)})"><div class="wc-n">${w.icon} ${esc(w.name)}</div><div><div class="wc-v num">${formatVND(bal)}</div><div class="wc-s ${w.balanceSet ? '' : 'warn'}">${sub}</div></div></button>`;
}
// Tài chính kiểu Hướng C (bản 2.6): thẻ tài sản ròng + 4 ô. Bấm ô mở danh sách trong một tấm trượt lên;
// tấm đó tự vẽ lại mỗi khi dữ liệu đổi (sau khi sửa ví, quỹ, nợ...).
function finNumbers() {
  const total = S.wallets.reduce((s, w) => s + walletBalance(w), 0);
  const savings = S.goals.reduce((s, g) => s + savedOf(g), 0);
  const open = S.debts.filter((d) => leftOf(d) > 0);
  const owe = open.filter((d) => d.dir === 'owe').reduce((a, d) => a + leftOf(d), 0);
  const lent = open.filter((d) => d.dir === 'lent').reduce((a, d) => a + leftOf(d), 0);
  return { total, savings, owe, lent, net: total + savings + lent - owe };
}
function renderVi(v) {
  const f = finNumbers();
  const m = monthStats();
  const target = S.goals.reduce((a, g) => a + (g.target || 0), 0);
  const gPct = target ? f.savings / target : 0;
  const bPct = m.bTotal ? m.bSpent / m.bTotal : 0;
  const top = [...S.wallets].sort((a, b) => walletBalance(b) - walletBalance(a))[0];
  const debtNet = f.lent - f.owe;
  const chev = '<span class="fin-chev">›</span>';
  const tt = topupTargets()[0];
  v.innerHTML = `
    <div class="hdr"><div class="hello"><span>Tài chính</span><b>Của ${esc(S.userName ? S.userName.trim().split(/\s+/).pop() : 'bạn')}</b></div><button class="pill-btn accent" id="bal-scan">${SVG.scan}Quét số dư</button></div>
    <div class="fin-hero"><div class="fh-l">Tài sản ròng</div><div class="fh-v num">${formatVND(f.net)}</div>
      <div class="fh-chips"><div>Trong ví<b class="num">${formatShort(f.total)}</b></div><div>Tiết kiệm<b class="num">${formatShort(f.savings)}</b></div><div>Nợ ròng<b class="num">${debtNet ? (debtNet < 0 ? '−' : '+') + formatShort(debtNet) : '0'}</b></div></div></div>
    <div class="fin-grid">
      <button class="fin-tile" data-fin="vi"><div class="ft-top"><span class="ft-ic" style="background:rgba(59,140,255,.16)">💳</span>${chev}</div><div class="ft-n">Ví</div><div class="ft-v num ${f.total < 0 ? 'neg' : ''}">${formatShort(f.total)}</div><div class="ft-x">${S.wallets.length} ví · bấm để xem</div></button>
      <button class="fin-tile" data-fin="tk"><div class="ft-top"><span class="ft-ic" style="background:rgba(255,90,138,.16)">🐷</span>${target ? `<span class="ft-ring">${ring(gPct, 44, 5, '#ff5a8a', 'var(--surface-2)', Math.min(999, Math.round(gPct * 100)) + '%')}</span>` : chev}</div><div class="ft-n">Tiết kiệm</div><div class="ft-v num">${formatShort(f.savings)}</div><div class="ft-x">${S.goals.length ? S.goals.length + ' quỹ' : 'Chưa có quỹ'}</div></button>
      <button class="fin-tile" data-fin="no"><div class="ft-top"><span class="ft-ic" style="background:rgba(255,90,90,.16)">🤝</span>${chev}</div><div class="ft-n">Khoản nợ</div><div class="ft-v num ${f.owe ? 'neg' : ''}">${f.owe ? '−' + formatShort(f.owe) : 'Không nợ'}</div><div class="ft-x">${f.lent ? 'Nợ mình ' + formatShort(f.lent) : S.debts.length ? 'Không ai nợ mình' : 'Chưa ghi khoản nào'}</div></button>
      <button class="fin-tile" data-fin="kh"><div class="ft-top"><span class="ft-ic" style="background:rgba(255,176,32,.16)">🎯</span>${m.bTotal ? `<span class="ft-ring">${ring(bPct, 44, 5, bPct > 1 ? 'var(--expense)' : '#ffb020', 'var(--surface-2)', Math.round(bPct * 100) + '%')}</span>` : chev}</div><div class="ft-n">Ngân sách</div><div class="ft-v num">${m.bTotal ? `${formatShort(m.bSpent)} / ${formatShort(m.bTotal)}` : 'Chưa đặt'}</div><div class="ft-x">Định kỳ: ${S.recurring.length} khoản</div></button>
    </div>
    <div class="fin-btns">${tt ? `<button class="fin-btn pri" data-topup="${tt.id}">${tt.icon} Nạp ${esc(tt.name)}</button><button class="fin-btn" id="fin-tr">⇄ Chuyển ví</button><button class="fin-btn wide" data-split>🧾 Chia hoá đơn</button>` : '<button class="fin-btn pri" data-split>🧾 Chia hoá đơn</button><button class="fin-btn" id="fin-tr">⇄ Chuyển ví</button>'}</div>`;
  $('#bal-scan').onclick = startBalanceScan;
  $$('[data-fin]', v).forEach((b) => (b.onclick = () => openFinSheet(b.dataset.fin)));
  bindFin(v);
}
const FIN_TITLE = { vi: 'Ví', tk: 'Tiết kiệm', no: 'Khoản nợ', kh: 'Ngân sách' };
function finHtml(kind) {
  if (kind === 'vi') {
    const f = finNumbers();
    const ws = S.wallets.map((w) => [w, walletBalance(w)]).sort((a, b) => b[1] - a[1]);
    const tt = topupTargets();
    return `<div class="fin-sum"><span>Tổng tiền trong ví</span><b class="num ${f.total < 0 ? 'neg' : ''}">${formatVND(f.total)}</b></div>
      <div class="card">${ws.map(([w, bal]) => { const col = /^#[0-9a-f]{6}$/i.test(w.color || '') ? w.color : '#3b8cff';
        const sub = !w.balanceSet ? 'Chưa nhập số dư' : w.rate ? `Lãi ${String(w.rate).replace('.', ',')}%/năm` : `${walletTxCount(w)} khoản đã ghi`;
        return `<button class="row" data-w="${w.id}"><div class="tx-ic" style="background:${col}33">${w.icon}</div><div class="r-main"><div class="r-title">${esc(w.name)}</div><div class="r-sub ${w.balanceSet ? '' : 'warn'}">${sub}</div></div><div class="num fin-amt ${bal < 0 ? 'neg' : ''}">${formatVND(bal)}</div><span class="chev">›</span></button>`; }).join('')}
        <button class="row" id="w-add"><div class="tx-ic" style="background:var(--surface-2)">＋</div><div class="r-main"><div class="r-title" style="color:var(--accent)">Thêm ví</div><div class="r-sub">Ngân hàng, ví điện tử</div></div></button>
        ${tt.length ? '' : '<button class="row" id="w-add-ttt"><div class="tx-ic" style="background:rgba(255,176,32,.16)">💰</div><div class="r-main"><div class="r-title" style="color:var(--accent)">Thêm Túi Thần Tài</div><div class="r-sub">Ví sinh lời, app tự cộng lãi mỗi ngày</div></div></button>'}</div>
      ${tt.map((w) => `<button class="topup-btn" data-topup="${w.id}"><span class="tb-ic">${w.icon}</span><span class="tb-t"><b>Nạp ${esc(w.name)}</b><em>${esc(topupRouteLabel(w))}</em></span><span class="chev">›</span></button>`).join('')}
      <button class="topup-btn" id="fin-tr"><span class="tb-ic" style="background:rgba(59,140,255,.16)">⇄</span><span class="tb-t"><b>Chuyển tiền giữa các ví</b><em>Không tính là thu hay chi</em></span><span class="chev">›</span></button>
      <p class="note" style="padding:12px 4px 0">Bấm vào một ví để sửa số dư, đối soát với số dư thật hoặc xem lịch sử ví.</p>`;
  }
  if (kind === 'tk') {
    const savings = S.goals.reduce((s, g) => s + savedOf(g), 0);
    return `<div class="fin-sum"><span>Đang để dành</span><b class="num">${formatVND(savings)}</b></div>
      ${S.goals.length ? `<div class="tiles">${S.goals.map((g, i) => { const sv = savedOf(g); const pct = g.target ? sv / g.target : 0; const col = GOAL_COLORS[i % GOAL_COLORS.length];
        return `<button class="tile" data-g="${g.id}"><div class="tile-top"><span class="tile-ic">🐷</span>${g.target ? `<span class="mini-ring">${ring(pct, 46, 5, col, 'var(--surface-2)', Math.min(999, Math.round(pct * 100)) + '%')}</span>` : ''}</div><div class="tile-n">${esc(g.name)}</div><div class="tile-v num">${formatShort(sv)}${g.target ? ' / ' + formatShort(g.target) : ''}</div></button>`; }).join('')}</div>`
      : '<div class="card"><div class="empty">Chưa có quỹ nào. Bấm <b>+ Quỹ</b> để mở quỹ, ví dụ IELTS.</div></div>'}
      <p class="note" style="padding:12px 4px 0">Bấm vào quỹ để bỏ thêm hoặc rút ra, chọn ví lấy tiền hoặc ví nhận tiền.</p>`;
  }
  if (kind === 'no') return '<button class="split-cta" data-split><span>🧾</span><span class="grow"><b>Chia hoá đơn</b><em>Mình trả trước, mỗi người nợ lại phần của họ</em></span><span class="chev">›</span></button>' + debtSection().replace(/^<div class="sh"><span>Khoản nợ<\/span><button class="link" id="d-add">\+ Thêm<\/button><\/div>/, '');
  return `<div class="sh"><span>Ngân sách ${VN_MONTH(new Date()).toLowerCase()}${S.budgets.length ? ` · <span class="num">${formatShort(S.budgets.reduce((a, b) => a + b.limit, 0))}</span>` : ''}</span><button class="link" id="b-add">+ Thêm</button></div>
    <div class="card">${S.budgets.length ? S.budgets.map((b) => budgetRow(b)).join('') : '<div class="empty">Chưa đặt ngân sách. Ví dụ Ăn uống 3 triệu một tháng.</div>'}</div>
    <div class="sh"><span>Khoản định kỳ hằng tháng</span><button class="link" id="r-add">+ Thêm</button></div>
    <div class="card">${S.recurring.length ? S.recurring.map(recRow).join('') : '<div class="empty">Chưa có. Ví dụ phí quản lý tài khoản ngân hàng.</div>'}</div>`;
}
/** Gắn nút cho mọi phần của Tài chính có mặt trong el (trang chính hoặc tấm danh sách). */
function bindFin(el) {
  $$('[data-split]', el).forEach((b) => (b.onclick = () => openSplitSheet()));
  const on = (sel, fn) => { const b = $(sel, el); if (b) b.onclick = fn; };
  $$('[data-w]', el).forEach((b) => (b.onclick = () => openWalletSheet(wallet(b.dataset.w))));
  on('#w-add', () => openWalletSheet(null));
  on('#w-add-ttt', () => openWalletSheet(null, { name: '', icon: '💰', color: '#ffb020', saving: true }));
  on('#fin-tr', () => { const a = S.lastWallet, b = (S.wallets.find((w) => w.id !== a) || {}).id; openTxSheet({ type: 'transfer', amount: 0, walletId: a, toWalletId: b, date: toLocalISO(new Date()), note: '', party: '' }, { isNew: true }); });
  $$('[data-topup]', el).forEach((b) => (b.onclick = () => openTopupSheet(wallet(b.dataset.topup))));
  on('#r-add', () => openRecurringSheet(null));
  $$('[data-rec]', el).forEach((b) => (b.onclick = () => openRecurringSheet(S.recurring.find((r) => r.id === b.dataset.rec))));
  on('#b-add', () => openBudgetSheet(null));
  $$('[data-budget]', el).forEach((b) => (b.onclick = () => openBudgetSheet(S.budgets.find((x) => x.id === b.dataset.budget))));
  $$('[data-g]', el).forEach((b) => (b.onclick = () => openGoalSheet(S.goals.find((g) => g.id === b.dataset.g))));
  $$('[data-debt]', el).forEach((b) => (b.onclick = () => openDebtSheet(debt(b.dataset.debt))));
  on('#d-done', () => { S.showDoneDebts = !S.showDoneDebts; refreshFinSheet(); });
}
function openFinSheet(kind) {
  const right = { vi: '+ Ví', tk: '+ Quỹ', no: '+ Nợ' }[kind] || null;
  const api = openSheet({
    title: FIN_TITLE[kind], left: 'Xong', right,
    body: `<div id="fin-body"></div>`,
    onRight() { if (kind === 'vi') openWalletSheet(null); else if (kind === 'tk') openGoalSheet(null); else openDebtSheet(null); },
    onClose() { if (S.finSheet && S.finSheet.api === api) S.finSheet = null; },
  });
  S.finSheet = { kind, api };
  refreshFinSheet();
}
function refreshFinSheet() {
  const fs = S.finSheet; if (!fs) return;
  const box = $('#fin-body', fs.api.el); if (!box) { S.finSheet = null; return; }
  box.innerHTML = finHtml(fs.kind);
  bindFin(box);
}

// ---------- Tiện ích: ô, mỗi ô mở một phần ----------
function renderThem(v) {
  const url = location.origin + location.pathname;
  const tiles = [
    ['name', '👤', 'Tên của bạn', S.userName || 'Chưa đặt', 'rgba(124,108,255,.18)'],
    ['siri', '🎙', 'Ghi bằng Siri', 'Hộp thư GitHub', 'rgba(61,220,151,.16)'],
    ['scan', '🧾', 'Quét ảnh', 'Chuyển khoản, số dư', 'rgba(59,140,255,.16)'],
    ['tb', '🏦', 'Tự ghi thông báo', S.tbLog.length ? `${S.tbLog.filter((e) => e.kind === 'ok').length} khoản đã ghi` : 'Ngân hàng, ví điện tử', 'rgba(164,18,63,.2)'],
    ['theme', '🎨', 'Giao diện', (BACKGROUNDS[loadTheme().bg] || {}).name || '', 'rgba(216,74,166,.18)'],
    ['cats', '▦', 'Danh mục', `${S.cats.length} mục`, 'rgba(255,176,32,.16)'],
    ['backup', '⇪', 'Sao lưu', `${S.txs.length} khoản`, 'rgba(100,210,255,.16)'],
    ['install', '📲', 'Cài lên iPhone', 'Màn hình chính', 'rgba(255,122,69,.16)'],
    ['rec', '↻', 'Khoản định kỳ', `${S.recurring.length} khoản`, 'rgba(167,139,250,.16)'],
    ['backtap', '👆', 'Gõ mặt lưng', 'Ghi không cần mở app', 'rgba(61,220,151,.16)'],
    ['remind', '🔔', 'Nhắc 9 giờ tối', 'Phím tắt tự động', 'rgba(255,176,32,.16)'],
  ];
  v.innerHTML = `
    <div class="hdr"><div class="hello"><span>Cài đặt</span><b>Tiện ích</b></div><button class="avatar" id="btn-name">${esc(initial())}</button></div>
    <div class="tiles">${tiles.map(([k, ic, n, s, bg]) => `<button class="tile tool" data-tool="${k}"><span class="tool-ic" style="background:${bg}">${ic}</span><div class="tile-n">${esc(n)}</div><div class="tile-v">${esc(s)}</div></button>`).join('')}</div>
    <button class="danger" id="wipe">Xoá toàn bộ dữ liệu</button>
    <p class="note" style="text-align:center;padding-top:14px">Chi Tiêu · bản 3.4.3</p>`;
  $('#btn-name').onclick = openNameSheet;
  const tools = {
    name: openNameSheet,
    tb: openNoticeSheet,
    rec: () => setTab('vi'),
    theme: () => openSheet({ title: 'Giao diện', left: 'Xong', body: '<div class="card" id="theme-card"></div>', onMount() { renderThemeCard(); }, onClose: render }),
    siri: () => openSheet({ title: 'Ghi bằng Siri', left: 'Xong',
      body: `<div class="card" id="gh-card"><div class="row"><div class="r-main"><div class="r-sub">Đang kiểm tra kho GitHub…</div></div></div></div>
        <div class="section-h"><span>Hộp thư Cloudflare (không bắt buộc)</span></div>
        <p class="note" style="padding:0 4px 10px">Cách cũ, dùng thay cho kho GitHub. Đã chuyển sang GitHub thì bỏ qua phần này.</p>
        <div class="card" id="siri-card"><div class="row"><div class="r-main"><div class="r-sub">Đang kiểm tra hộp thư…</div></div></div></div>`,
      onMount() { renderGhCard(); renderSiriCard(); } }),
    scan: () => openSheet({ title: 'Quét ảnh', left: 'Xong',
      body: `<div class="card"><p class="note" style="padding-top:16px">Ảnh chuyển khoản: chuyển khoản xong thì chụp màn hình, ở Tổng quan bấm <b>Quét ảnh</b> rồi chọn ảnh. App tự đọc số tiền, người nhận, giờ, nội dung.</p>
        <p class="note">Ảnh số dư: ở Tài chính bấm <b>Quét số dư</b>, chọn ảnh màn hình số dư MoMo hoặc ngân hàng. App điền số dư từng ví để bạn xem lại.</p>
        <p class="note">Nhiều ảnh một lúc: bấm <b>Quét ảnh</b>, chọn nhiều ảnh. App đọc lần lượt, cho xem lại rồi lưu một lượt, khoản trùng bỏ chọn sẵn.</p>
        <p class="note">Phím tắt iPhone (đọc chữ chuẩn hơn): tạo phím tắt "Ghi CK", gán vào chạm 3 lần mặt lưng. Chụp màn hình xong, gõ 3 lần mặt lưng, mở app bấm <b>Dán chữ</b>.</p>
        <ol class="steps">
          <li>Mở app <b>Phím tắt</b>, bấm dấu <b>+</b>, đặt tên <b>Ghi CK</b>. Mỗi tác vụ dưới đây: gõ tên vào ô <b>Tìm kiếm</b> ở dưới rồi chọn.</li>
          <li>Thêm tác vụ <b>Tìm ảnh</b> (Find Photos): thêm bộ lọc <b>Là ảnh chụp màn hình</b>, sắp xếp <b>Ngày tạo · Mới nhất trước</b>, bật <b>Giới hạn 1</b>.</li>
          <li>Thêm <b>Trích xuất văn bản từ hình ảnh</b> (Extract Text from Image).</li>
          <li>Thêm <b>Sao chép vào bảng tạm</b> (Copy to Clipboard).</li>
          <li>Thêm <b>Hiển thị thông báo</b>, gõ: Đã đọc xong, mở Chi Tiêu bấm Dán chữ.</li>
          <li>Vào <b>Cài đặt → Trợ năng → Cảm ứng → Chạm vào mặt sau → Chạm ba lần</b>, chọn <b>Ghi CK</b>. Chạm hai lần để dành cho Ghi chi.</li>
        </ol></div>
</div>` }),
    cats: () => openSheet({ title: 'Danh mục', left: 'Xong',
      body: `<div class="card"><button class="row" id="cat-add"><div class="r-main"><div class="r-title">Thêm danh mục</div><div class="r-sub">${S.cats.filter((c) => c.type === 'expense').length} mục chi, ${S.cats.filter((c) => c.type === 'income').length} mục thu</div></div><span class="chev">›</span></button>
        <button class="row" id="rules"><div class="r-main"><div class="r-title">Đã nhớ danh mục</div><div class="r-sub">${Object.keys(S.rules).length} nội dung, người nhận</div></div><span class="chev">›</span></button></div>`,
      onMount(el) { $('#cat-add', el).onclick = openCatSheet; $('#rules', el).onclick = openRulesSheet; } }),
    backtap: () => openSheet({ title: 'Gõ mặt lưng', left: 'Xong',
      body: `<div class="card"><p class="note" style="padding-top:16px">Gõ 2 cái vào mặt lưng iPhone là Siri hỏi khoản chi, không cần mở app hay gọi "Hey Siri".</p>
        <ol class="steps">
          <li>Làm phím tắt <b>Ghi chi</b> trước: Tiện ích → <b>Ghi bằng Siri</b>.</li>
          <li>Mở <b>Cài đặt → Trợ năng → Cảm ứng → Chạm vào mặt sau</b>.</li>
          <li>Chọn <b>Chạm hai lần</b>, kéo xuống mục Phím tắt, chọn <b>Ghi chi</b>.</li>
          <li>Thử: gõ 2 cái vào lưng máy, nói <b>"25k cà phê"</b>. Mở app là khoản đó vào sổ.</li>
        </ol>
        <p class="note">Chạm ba lần có thể gán cho phím tắt <b>Ghi CK</b> để đọc ảnh chụp màn hình chuyển khoản.</p></div>
        <button class="primary" id="bt-siri" style="margin-top:14px">Mở cài đặt Ghi bằng Siri</button>`,
      onMount(el, api) { $('#bt-siri', el).onclick = () => { api.close(); tools.siri(); }; } }),
    remind: () => openSheet({ title: 'Nhắc ghi buổi tối', left: 'Xong',
      body: `<div class="card"><p class="note" style="padding-top:16px">iPhone tự nhắc mỗi tối bằng app Phím tắt, không cần mở Chi Tiêu.</p>
        <ol class="steps">
          <li>Mở app <b>Phím tắt</b>, chọn tab <b>Tự động hoá</b>, bấm <b>+</b>, chọn <b>Thời gian trong ngày</b>.</li>
          <li>Đặt <b>Lúc 21:00</b>, Lặp lại <b>Mỗi ngày</b>.</li>
          <li>Tắt <b>Xác nhận trước khi chạy</b> (iOS cũ: chọn <b>Chạy ngay lập tức</b>). Thông báo bật hay tắt đều được.</li>
          <li>Gõ <b>Hiển thị thông báo</b> vào ô <b>Tìm kiếm</b> ở dưới, chọn nó, rồi gõ: <b>Ghi chi tiêu hôm nay nha</b>. (iOS cũ: chọn Tự động hoá trống mới rồi thêm tác vụ.)</li>
          <li>Chỉ để một tác vụ thông báo này. Đừng thêm <b>Chạy phím tắt</b> Ghi chi vào sau, vì câu thông báo sẽ bị gửi nhầm thành một khoản.</li>
          <li>Bấm <b>‹</b> ở góc trên để lưu.</li>
        </ol>
        <p class="note">Thấy thông báo thì gõ 2 lần mặt lưng hoặc nói "Hey Siri, Ghi chi" rồi đọc khoản chi.</p>
        <p class="note">Tóm tắt tuần hiện ở Tổng quan vào thứ 7, Chủ nhật (tuần này) và thứ 2 (tuần trước): chi nhiều nhất vào đâu, so với tuần trước, mục nào sắp vượt ngân sách.</p></div>` }),
    backup: () => openSheet({ title: 'Sao lưu dữ liệu', left: 'Xong',
      body: `<div class="section-h" style="margin-top:0"><span>Tự sao lưu lên GitHub</span></div><div class="card" id="cloud-card"><div class="row"><div class="r-main"><div class="r-sub">Đang kiểm tra…</div></div></div></div>
        <div class="section-h"><span>File trên máy</span></div>
        <div class="card"><p class="note" style="padding-top:16px">Xuất file cất vào Tệp hoặc iCloud. File sao lưu không chứa mã GitHub.</p>
        <button class="row" id="bk-export"><div class="r-main"><div class="r-title">Xuất file sao lưu</div><div class="r-sub">${S.txs.length} khoản, ${S.wallets.length} ví</div></div><span class="chev">›</span></button>
        <button class="row" id="bk-import"><div class="r-main"><div class="r-title">Nhập từ file sao lưu</div><div class="r-sub">Ghi đè dữ liệu hiện có</div></div><span class="chev">›</span></button></div>`,
      onMount(el, api) {
        renderCloudCard(api);
        $('#bk-export', el).onclick = doExport;
        $('#bk-import', el).onclick = () => {
          const f = $('#file-backup'); f.value = '';
          f.onchange = async () => {
            const file = f.files[0]; if (!file) return;
            try {
              const data = JSON.parse(await file.text());
              if (!window.confirm('Nhập file này sẽ thay toàn bộ dữ liệu hiện tại. Tiếp tục?')) return;
              await importAll(data); await load(); api.close(); render(); toast('Đã nhập dữ liệu');
            } catch (e) { toast('File không hợp lệ'); }
          };
          f.click();
        };
      } }),
    install: () => openSheet({ title: 'Cài và mời bạn', left: 'Xong',
      body: `<div class="card"><ol class="steps" style="padding-top:16px"><li>Mở link app bằng <b>Safari</b>.</li><li>Bấm nút <b>Chia sẻ</b> (ô vuông có mũi tên lên).</li><li>Chọn <b>Thêm vào MH chính</b> → <b>Thêm</b>.</li></ol><p class="note">Link app: <code class="inline">${esc(url)}</code></p>
        <p class="note">Luôn mở app bằng biểu tượng trên màn hình chính. Mở bằng Safari là một bộ dữ liệu khác.</p></div>
        <div class="card" style="margin-top:12px"><button class="row" id="inv-share"><div class="r-main"><div class="r-title">Mời người khác dùng</div><div class="r-sub">Gửi trang cài đặt có mã QR và hướng dẫn</div></div><span class="chev">›</span></button></div>`,
      onMount: () => {
        const link = new URL('cai-dat/', location.href).href;
        $('#inv-share').onclick = async () => {
          if (navigator.share) { try { await navigator.share({ title: 'Chi Tiêu', text: 'App ghi thu chi bằng một câu. Cài theo hướng dẫn ở link này:', url: link }); } catch (e) {} return; }
          try { await navigator.clipboard.writeText(link); toast('Đã chép link cài đặt'); } catch (e) { window.prompt('Chép link này:', link); }
        };
      } }),
  };
  $$('[data-tool]', v).forEach((b) => (b.onclick = () => tools[b.dataset.tool]()));
  $('#wipe').onclick = async () => {
    if (!window.confirm('Xoá hết mọi khoản, ví và mục tiêu? Không lấy lại được nếu chưa sao lưu.')) return;
    await wipeAll(); await load(); render(); toast('Đã xoá dữ liệu');
  };
}

function openReview() {
  const list = () => S.txs.filter(needsReview);
  openSheet({
    title: 'Cần xem lại', left: 'Đóng',
    body: `<div class="card" id="rv-list">${list().map(txRow).join('')}</div><p class="note" style="padding:12px 4px">Chọn danh mục một lần, lần sau người nhận đó tự vào đúng mục.</p>`,
    onMount(el, api) {
      const bind = () => $$('[data-tx]', el).forEach((b) => (b.onclick = () => openTxSheet(S.txs.find((t) => t.id === b.dataset.tx), {
        afterSave() { const l = list(); if (!l.length) api.close(); else { $('#rv-list', el).innerHTML = l.map(txRow).join(''); bind(); } },
      })));
      bind();
    },
  });
}

// ---------- Ô ghi nhanh ----------
function renderComposer() {
  const c = S.comp;
  $('#composer-slot').innerHTML = `
    <div class="composer" id="composer">
      <div class="composer-row"><div class="c-amount num" id="c-amt">0đ</div>
        <div class="seg" id="c-seg"><button data-type="expense">Chi</button><button data-type="income">Thu</button></div><button class="c-close" id="c-close" aria-label="Đóng">✕</button></div>
      <div class="composer-row"><div class="chips">
        <button class="chip" id="c-date"><span id="c-date-l"></span></button>
        <button class="chip" id="c-wallet"><span id="c-wallet-l"></span></button>
        <button class="chip" id="c-cat"><span id="c-cat-l"></span></button></div></div>
      <div class="dict-hint hidden" id="c-hint">🎤 Bấm nút micro ở góc dưới bàn phím rồi nói, ví dụ "năm mươi nghìn ăn trưa". Nói xong app tự ghi.</div>
      <div class="composer-row">
        <input class="c-input" id="c-text" placeholder='VD: gõ "50 ăn trưa"' autocomplete="off" autocorrect="off" enterkeyhint="done" value="${esc(c.text)}">
        <button class="mic" id="c-mic" aria-label="Nói">${SVG.mic}</button>
        <button class="save-btn" id="c-save">Ghi</button></div>
    </div>`;
  const input = $('#c-text');
  input.oninput = () => { c.text = input.value; updateComposer(); onDictateInput(); };
  input.onblur = () => setTimeout(() => {
    if (document.activeElement === input) return;
    stopDictate();
    if (!c.text.trim() && !sheets.length) closeComposer();
  }, 300);
  $('#c-close').onclick = () => { c.text = ''; closeComposer(); };
  input.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); composerSave(); } };
  $$('#c-seg button').forEach((b) => (b.onclick = () => { c.type = b.dataset.type; c.typeManual = true; if (c.catManual && cat(c.catId)?.type !== c.type) { c.catId = null; c.catManual = false; } updateComposer(); }));
  $('#c-date').onclick = pickComposerDate;
  $('#c-wallet').onclick = () => { const cur = composerParsed().walletId || c.walletId; pickWallet(cur, (id) => { c.walletId = id; c.walletManual = true; updateComposer(); }); };
  $('#c-cat').onclick = () => pickCategory(c.type, c.catId, (id) => { c.catId = id; c.catManual = true; updateComposer(); });
  $('#c-save').onclick = composerSave;
  const micBtn = $('#c-mic');
  micBtn.addEventListener('pointerdown', (e) => { e.preventDefault(); startVoice(); });
  micBtn.onclick = (e) => e.preventDefault();
  updateComposer();
}

function composerParsed() {
  const c = S.comp;
  const db0 = c.typeManual ? null : parseDebt(c.text, S.debts, S.wallets, { lastWallet: c.walletId, openIds: new Set(S.debts.filter((d) => leftOf(d) > 0).map((d) => d.id)) });
  if (db0) return { type: 'debt', amount: db0.amount, walletId: db0.walletId, debtId: db0.debtId, dir: db0.dir, flow: db0.flow, categoryId: null, note: '', date: c.date || db0.date };
  const nl = c.typeManual ? null : parseNewLoan(c.text, S.wallets, { lastWallet: c.walletId });
  if (nl) return { type: 'debt', amount: nl.amount, walletId: c.walletManual ? c.walletId : nl.walletId, debtId: null, newDebt: { name: nl.name, dir: nl.dir }, dir: 'add', flow: debtFlow(nl.dir, 'add'), categoryId: null, note: nl.note, date: c.date || nl.date };
  const sv = c.typeManual ? null : parseSaving(c.text, S.goals, S.wallets, { lastWallet: c.walletId });
  if (sv) return { type: 'saving', amount: sv.amount, walletId: sv.walletId, goalId: sv.goalId, dir: sv.dir, categoryId: null, note: '', date: c.date || sv.date };
  const tr = c.typeManual ? null : parseTransfer(c.text, S.wallets, { lastWallet: S.lastWallet });
  if (tr) return { type: 'transfer', amount: tr.amount, walletId: tr.from, toWalletId: tr.to, categoryId: null, note: '', date: c.date || tr.date };
  const wt = c.walletManual ? null : walletFromText(c.text, S.wallets);
  const p = parseQuick(wt ? wt.text : c.text, { categories: S.cats, rules: S.rules }) || { amount: 0, type: 'expense', categoryId: null, note: '', date: toLocalISO(new Date()) };
  return {
    ...p,
    walletId: wt ? wt.walletId : c.walletId,
    type: c.typeManual ? c.type : p.type,
    categoryId: c.catManual ? c.catId : (p.categoryId && cat(p.categoryId)?.type === (c.typeManual ? c.type : p.type) ? p.categoryId : null),
    date: c.date || p.date,
  };
}

function updateComposer() {
  const c = S.comp;
  if (!$('#composer')) return;
  const p = composerParsed();
  if (!c.typeManual) c.type = p.type;
  const amt = $('#c-amt');
  const spl = !c.typeManual && parseSplit(c.text, S.wallets);
  $('#composer').classList.toggle('asking', !!spl);
  if (spl) { amt.textContent = 'Chia ' + formatShort(spl.amount); amt.className = 'c-amount has ask'; amt.style.fontSize = ''; $('#c-save').textContent = 'Chia'; $('#c-save').classList.add('ready'); return; }
  const ask = !c.typeManual && isQuestion(c.text);
  $('#composer').classList.toggle('asking', ask);
  $('#c-save').textContent = ask ? 'Xem' : 'Ghi';
  if (ask) { amt.textContent = 'Hỏi sổ'; amt.className = 'c-amount has ask'; amt.style.fontSize = ''; $('#c-save').classList.add('ready'); return; }
  amt.textContent = !p.amount ? '0đ' : isMove(p) ? formatVND(p.amount) : formatVND(p.type === 'income' ? p.amount : -p.amount, true);
  amt.className = `c-amount num ${p.amount ? 'has ' + p.type : ''}`;
  { const n = amt.textContent.length; amt.style.fontSize = n <= 7 ? '' : n <= 9 ? '23px' : n <= 11 ? '20px' : '17px'; }
  $$('#c-seg button').forEach((b) => b.classList.toggle('on', b.dataset.type === c.type) || b.classList.toggle(b.dataset.type, b.dataset.type === c.type));
  $$('#c-seg button').forEach((b) => { b.classList.toggle('expense', b.dataset.type === 'expense' && c.type === 'expense'); b.classList.toggle('income', b.dataset.type === 'income' && c.type === 'income'); });
  const d = p.date.slice(0, 10);
  const today = dayKey(new Date()), yest = dayKey(new Date(Date.now() - 864e5));
  $('#c-date-l').textContent = '📅 ' + (d === today ? 'Hôm nay' : d === yest ? 'Hôm qua' : `${d.slice(8, 10)}/${d.slice(5, 7)}`);
  const isTr = isMove(p);
  const w = wallet(p.walletId || c.walletId) || S.wallets[0];
  $('#c-wallet-l').textContent = `${w.icon} ${w.name}`;
  const ct = cat(p.categoryId), tw = isTr && wallet(p.toWalletId);
  const gl = p.type === 'saving' && goal(p.goalId);
  const dl = p.type === 'debt' && (debt(p.debtId) || (p.newDebt && { name: p.newDebt.name + ' (mới)' }));
  $('#c-cat-l').textContent = dl ? `${p.flow === 'out' ? '→' : '←'} 🤝 ${dl.name}` : gl ? `${p.dir === 'out' ? '←' : '→'} 🐷 ${gl.name}` : isTr ? `→ ${tw.icon} ${tw.name}` : ct ? `${ct.icon} ${ct.name}` : '▦ Danh mục';
  $('#c-cat').disabled = isTr; $('#c-wallet').disabled = isTr;
  $('#c-save').classList.toggle('ready', !!p.amount);
}

async function composerSave() {
  const c = S.comp;
  stopDictate();
  const sp = !c.typeManual && parseSplit(c.text, S.wallets);
  if (sp) {
    Object.assign(c, { text: '', typeManual: false, catId: null, catManual: false, walletManual: false, date: null, voice: false, type: 'expense', open: false });
    closeComposer(); openSplitSheet(sp); return;
  }
  if (!c.typeManual && isQuestion(c.text)) {
    const q = c.text;
    Object.assign(c, { text: '', typeManual: false, catId: null, catManual: false, walletManual: false, date: null, voice: false, type: 'expense', open: false });
    closeComposer(); openAskSheet(q); return;
  }
  const p = composerParsed();
  if (!p.amount) { toast('Chưa thấy số tiền. Gõ kiểu "50 ăn trưa", hoặc hỏi "ăn uống tháng này bao nhiêu?"'); $('#c-text').focus(); return; }
  if (p.type === 'debt') {
    if (p.newDebt) {
      const nd = await newDebtFromLoan(p.newDebt);
      const t = await saveTx({ type: 'debt', amount: p.amount, walletId: p.walletId, debtId: nd.id, dir: 'add', flow: p.flow, first: true, date: p.date, note: p.note || '', source: c.voice ? 'voice' : 'manual' });
      S.lastWallet = p.walletId; setMeta('lastWallet', p.walletId);
      Object.assign(c, { text: '', typeManual: false, catId: null, catManual: false, walletManual: false, date: null, voice: false, type: 'expense', open: false });
      toast(debtToast(t)); render(); return;
    }
    const d = debt(p.debtId);
    if (p.dir === 'pay' && p.amount > leftOf(d)) { toast(leftOf(d) > 0 ? `${d.name} chỉ còn nợ ${formatVND(leftOf(d))}` : `Khoản nợ ${d.name} đã trả xong`); return; }
    const t = await saveTx({ type: 'debt', amount: p.amount, walletId: p.walletId, debtId: p.debtId, dir: p.dir, flow: p.flow, date: p.date, note: '', source: c.voice ? 'voice' : 'manual' });
    Object.assign(c, { text: '', typeManual: false, catId: null, catManual: false, date: null, voice: false, type: 'expense', open: false });
    toast(debtToast(t)); render(); return;
  }
  if (p.type === 'saving') {
    const g = goal(p.goalId);
    if (p.dir === 'out' && p.amount > savedOf(g)) { toast(`Quỹ ${g.name} chỉ còn ${formatVND(savedOf(g))}`); return; }
    const t = await saveTx({ type: 'saving', amount: p.amount, walletId: p.walletId, goalId: p.goalId, dir: p.dir, date: p.date, note: '', source: c.voice ? 'voice' : 'manual' });
    Object.assign(c, { text: '', typeManual: false, catId: null, catManual: false, date: null, voice: false, type: 'expense', open: false });
    toast(savingToast(t)); render(); return;
  }
  if (p.type === 'transfer') {
    const t = await saveTx({ type: 'transfer', amount: p.amount, walletId: p.walletId, toWalletId: p.toWalletId, date: p.date, note: '', party: '', source: c.voice ? 'voice' : 'manual' });
    Object.assign(c, { text: '', typeManual: false, catId: null, catManual: false, date: null, voice: false, type: 'expense', open: false });
    toast(`Đã chuyển ${formatVND(t.amount)} từ ${wallet(t.walletId).name} sang ${wallet(t.toWalletId).name}`);
    render(); return;
  }
  const t = await saveTx({
    type: p.type, amount: p.amount, categoryId: p.categoryId, walletId: p.walletId || c.walletId,
    date: p.date, note: p.note, party: '', source: c.voice ? 'voice' : 'manual',
  });
  if (c.catManual && p.note) await learnRule(t);
  if (c.walletManual || p.walletId === c.walletId) { S.lastWallet = c.walletId; setMeta('lastWallet', c.walletId); }
  Object.assign(c, { text: '', typeManual: false, catId: null, catManual: false, walletManual: false, date: null, voice: false, type: 'expense', open: false });
  const ct = cat(t.categoryId);
  toast(`Đã ghi ${formatVND(signed(t), true)}${budgetNote(t) || (ct ? ' · ' + ct.name : '')}`);
  render();
}

function pickComposerDate() {
  const c = S.comp;
  const cur = composerParsed().date;
  const opts = [0, 1, 2].map((n) => { const d = new Date(Date.now() - n * 864e5); return { label: ['Hôm nay', 'Hôm qua', 'Hôm kia'][n], v: dayKey(d) }; });
  openSheet({
    title: 'Ngày ghi', left: 'Đóng',
    body: `<div class="card">${opts.map((o) => `<button class="row" data-d="${o.v}"><div class="r-main"><div class="r-title">${o.label}</div><div class="r-sub">${o.v.split('-').reverse().join('/')}</div></div>${cur.startsWith(o.v) ? '<span class="pos">✓</span>' : ''}</button>`).join('')}</div>
      <div class="section-h"><span>Chọn ngày khác</span></div><div class="card"><div class="field"><label>Ngày giờ</label><input type="datetime-local" id="pd-dt" value="${cur}"></div></div>
      <button class="primary" id="pd-ok">Xong</button>`,
    onMount(el, api) {
      $$('[data-d]', el).forEach((b) => (b.onclick = () => { const now = new Date(); c.date = `${b.dataset.d}T${pad(now.getHours())}:${pad(now.getMinutes())}`; if (b.dataset.d === dayKey(now)) c.date = null; updateComposer(); api.close(); }));
      $('#pd-ok', el).onclick = () => { const v = $('#pd-dt', el).value; if (v) c.date = v.slice(0, 16); updateComposer(); api.close(); };
    },
  });
}

function pickWallet(current, cb) {
  openSheet({
    title: 'Chọn ví', left: 'Đóng',
    body: `<div class="card">${S.wallets.map((w) => `<button class="row" data-w="${w.id}"><div class="tx-ic" style="background:${w.color}33">${w.icon}</div><div class="r-main"><div class="r-title">${esc(w.name)}</div></div>${w.id === current ? '<span class="pos">✓</span>' : ''}</button>`).join('')}</div>`,
    onMount(el, api) { $$('[data-w]', el).forEach((b) => (b.onclick = () => { cb(b.dataset.w); api.close(); })); },
  });
}

function catGrid(type, selected) {
  return `<div class="cat-grid">${S.cats.filter((c) => c.type === type).map((c) => `<button class="cat ${c.id === selected ? 'on' : ''}" data-cat="${c.id}"><div class="tx-ic" style="background:${c.color}33">${c.icon}</div><span>${esc(c.name)}</span></button>`).join('')}</div>`;
}
function pickCategory(type, current, cb) {
  openSheet({
    title: 'Danh mục', left: 'Đóng',
    body: `<div class="card">${catGrid(type, current)}</div>`,
    onMount(el, api) { $$('[data-cat]', el).forEach((b) => (b.onclick = () => { cb(b.dataset.cat); api.close(); })); },
  });
}

// ---------- Giọng nói ----------
// Web app không tự bật được micro đọc chính tả của iOS. Cách gần nhất: bấm micro trong app là mở bàn phím
// ngay (phải focus trong cùng cú bấm thì iPhone mới bật bàn phím), hiện gợi ý chỉ vào nút micro của bàn phím.
// Nói xong, chữ ngừng thay đổi khoảng 1,8 giây và đã có số tiền thì app tự ghi.
let dictTimer = 0;
function startVoice() {
  const input = $('#c-text');
  input.focus();
  S.comp.dictating = true;
  showDictateHint(true);
}
function showDictateHint(on) {
  const h = $('#c-hint');
  if (h) h.classList.toggle('hidden', !on);
  const mic = $('#c-mic');
  if (mic) mic.classList.toggle('listening', on);
}
function onDictateInput() {
  if (!S.comp.dictating) return;
  clearTimeout(dictTimer);
  dictTimer = setTimeout(() => {
    if (!S.comp.dictating) return;
    if (composerParsed().amount) composerSave();
  }, 1800);
}
function stopDictate() {
  clearTimeout(dictTimer);
  S.comp.dictating = false;
  showDictateHint(false);
}

// ================= Nhập từ ảnh / chữ dán =================
function startScan() {
  const f = $('#file-scan');
  f.value = ''; f.multiple = true;
  f.onchange = async () => {
    const files = [...(f.files || [])];
    if (files.length > 1) return batchScan(files);
    const file = files[0]; if (!file) return;
    const prog = openSheet({ title: 'Đang đọc ảnh', left: 'Huỷ', body: `<div class="progress-ocr"><div class="spinner"></div><div id="ocr-msg">Đang mở bộ đọc chữ…</div></div>` });
    let cancelled = false; const origClose = prog.close; prog.close = () => { cancelled = true; origClose(); };
    try {
      const { ocrImage, ocrImageStrips } = await import('./scan.js');
      const progress = (m) => {
        const el = $('#ocr-msg', prog.el); if (!el) return;
        if (m.status === 'recognizing text') el.textContent = 'Đang đọc chữ…';
        else if (/load/.test(m.status)) el.textContent = 'Lần đầu cần tải bộ đọc chữ (khoảng 5MB)…';
      };
      let text = await ocrImage(file, progress);
      if (cancelled) return;
      if (!parseReceipt(text, { categories: S.cats, rules: S.rules }).ok) {
        const el = $('#ocr-msg', prog.el); if (el) el.textContent = 'Đọc kỹ lại lần nữa…';
        const t2 = await ocrImageStrips(file, progress);
        if (cancelled) return;
        if (parseReceipt(t2, { categories: S.cats, rules: S.rules }).ok) text = t2;
      }
      origClose();
      handleImportText(text, 'scan');
    } catch (e) {
      origClose();
      toast('Không đọc được ảnh: ' + (e.message || e));
    }
  };
  f.click();
}

function draftFromText(text, source) {
  const opts = { categories: S.cats, rules: S.rules };
  const p = parseAgribankSms(text, opts) || parseReceipt(text, opts);
  if (!p.ok) return null;
  return {
    type: p.type, amount: p.amount, categoryId: p.categoryId, walletId: scanWallet(p.wallet),
    date: p.date, note: '', party: p.party, partyAccount: p.partyAccount, partyBank: p.partyBank,
    content: p.content, txRef: p.txRef, fee: p.fee, source, raw: text,
  };
}

/** Chọn nhiều ảnh: đọc lần lượt, xem lại một lượt, khoản trùng để sẵn ở trạng thái bỏ qua. */
async function batchScan(files) {
  let cancelled = false;
  const prog = openSheet({ title: 'Đang đọc ảnh', left: 'Huỷ', body: `<div class="progress-ocr"><div class="spinner"></div><div id="ocr-msg">Đang mở bộ đọc chữ…</div></div>`, onClose() { cancelled = true; } });
  const items = [];
  try {
    const { ocrImage, ocrImageStrips } = await import('./scan.js');
    for (let i = 0; i < files.length; i++) {
      if (cancelled) return;
      const msg = $('#ocr-msg', prog.el); if (msg) msg.textContent = `Đang đọc ảnh ${i + 1}/${files.length}…`;
      let text = '';
      try {
        text = await ocrImage(files[i]);
        if (!draftFromText(text, 'scan')) { const t2 = await ocrImageStrips(files[i]); if (draftFromText(t2, 'scan')) text = t2; }
      } catch (e) { text = ''; }
      const d = draftFromText(text, 'scan');
      const item = { n: i + 1, d, on: false, why: '' };
      if (!d) item.why = 'Không thấy số tiền';
      else {
        const dupOld = findDup(d, S.txs);
        const dupNew = findDup(d, items.filter((x) => x.d && !x.why).map((x) => x.d));
        if (dupOld) item.why = 'Trùng khoản đã ghi';
        else if (dupNew) item.why = 'Trùng ảnh khác trong lượt này';
        else item.on = true;
      }
      items.push(item);
    }
  } catch (e) { prog.close(); toast('Không đọc được ảnh: ' + (e.message || e)); return; }
  if (cancelled) return;
  prog.close();
  openBatchSheet(items);
}

function openBatchSheet(items) {
  const count = () => items.filter((x) => x.on && !x.saved).length;
  const row = (x, i) => {
    if (!x.d) return `<div class="row bt off"><span class="bt-check none">!</span><div class="r-main"><div class="r-title">Ảnh ${x.n}</div><div class="r-sub warn">${x.why}</div></div></div>`;
    const d = x.d, c = cat(d.categoryId), w = wallet(d.walletId);
    const name = d.party || d.content || (c ? c.name : 'Chuyển khoản');
    const sub = `${d.date.slice(11, 16)} ${d.date.slice(8, 10)}/${d.date.slice(5, 7)} · ${w ? esc(w.name) : ''}${c ? ' · ' + esc(c.name) : ' · chưa có danh mục'}`;
    return `<div class="row bt ${x.saved ? 'done' : x.on ? '' : 'off'}" data-bi="${i}"><button class="bt-check" data-bt="${i}" aria-label="Chọn">${x.saved ? '✓' : x.on ? '✓' : ''}</button>
      <div class="r-main" data-be="${i}"><div class="r-title">${esc(name)}</div><div class="r-sub ${x.why ? 'warn' : ''}">${x.saved ? 'Đã lưu' : x.why ? x.why : sub}</div></div>
      <div class="num ${d.type === 'income' ? 'pos' : ''}" style="font-weight:700" data-be="${i}">${formatVND(d.type === 'income' ? d.amount : -d.amount, true)}</div></div>`;
  };
  openSheet({
    title: `${items.length} ảnh`, left: 'Huỷ', right: `Lưu ${count()}`,
    body: `<p class="note" style="padding:0 4px 10px">Bấm ô tròn để chọn hoặc bỏ. Bấm vào khoản để sửa trước khi lưu. Khoản trùng đã bỏ chọn sẵn.</p><div class="card" id="bt-list">${items.map(row).join('')}</div>`,
    onMount(el, api) {
      const paint = () => {
        $('#bt-list', el).innerHTML = items.map(row).join('');
        const rb = $('.sh-right', api.el);
        if (rb) rb.textContent = `Lưu ${count()}`;
        bind();
      };
      const bind = () => {
        $$('[data-bt]', el).forEach((b) => (b.onclick = () => { const x = items[+b.dataset.bt]; if (x.saved) return; x.on = !x.on; paint(); }));
        $$('[data-be]', el).forEach((b) => (b.onclick = () => {
          const x = items[+b.dataset.be]; if (x.saved) return;
          openTxSheet(x.d, { isNew: true, confirm: true, dup: x.why ? findDup(x.d, S.txs) : null, afterSave() { x.saved = true; x.on = false; paint(); } });
        }));
      };
      bind();
    },
    async onRight(api) {
      const list = items.filter((x) => x.on && !x.saved);
      if (!list.length) { api.close(); return; }
      for (const x of list) { await saveTx({ ...x.d }); x.saved = true; }
      api.close(); render();
      const noCat = list.filter((x) => !x.d.categoryId && x.d.type !== 'transfer').length;
      toast(`Đã ghi ${list.length} khoản${noCat ? `, ${noCat} khoản cần chọn danh mục` : ''}`);
    },
  });
}

async function startPaste() {
  let text = '';
  try { text = await navigator.clipboard.readText(); } catch (e) { /* iOS có thể chặn */ }
  if (text && text.trim()) return handleImportText(text, 'paste');
  openSheet({
    title: 'Dán chữ giao dịch', left: 'Huỷ', right: 'Đọc',
    body: `<p class="note" style="padding:0 2px 10px">Trong Ảnh, giữ tay lên chữ của ảnh chuyển khoản → Chọn tất cả → Sao chép, rồi dán vào đây. Phím tắt "Ghi CK" cũng tự chép sẵn.</p><textarea class="paste" id="paste-t" placeholder="Dán chữ ở đây"></textarea>`,
    onMount(el) { setTimeout(() => $('#paste-t', el).focus(), 300); },
    onRight(api) { const t = $('#paste-t', api.el).value; if (!t.trim()) return; api.close(); handleImportText(t, 'paste'); },
  });
}

function handleImportText(text, source) {
  const opts = { categories: S.cats, rules: S.rules };
  const p = parseAgribankSms(text, opts) || parseReceipt(text, opts);
  if (!p.ok) {
    openSheet({
      title: 'Chưa thấy số tiền', left: 'Đóng', right: 'Nhập tay',
      body: `<p class="note" style="padding:0 2px">Ảnh này không thấy số tiền rõ ràng. Bạn xem chữ đọc được bên dưới, rồi bấm Nhập tay.</p><div class="raw">${esc(text || '(trống)')}</div>`,
      onRight(api) { api.close(); openTxSheet({ type: 'expense', amount: 0, walletId: S.lastWallet, date: toLocalISO(new Date()), party: p.party, content: p.content, source }, { isNew: true }); },
    });
    return;
  }
  const draft = {
    type: p.type, amount: p.amount, categoryId: p.categoryId, walletId: scanWallet(p.wallet),
    date: p.date, note: '', party: p.party, partyAccount: p.partyAccount, partyBank: p.partyBank,
    content: p.content, txRef: p.txRef, fee: p.fee, source, raw: text,
  };
  const dup = findDup(draft, S.txs);
  openTxSheet(draft, { isNew: true, confirm: true, dup });
}

// ================= Sửa / thêm một khoản =================
function openTxSheet(t, { isNew = false, confirm = false, dup = null, afterSave } = {}) {
  const d = { ...t };
  if (!d.walletId) d.walletId = S.lastWallet;
  const title = confirm ? 'Xác nhận khoản' : isNew ? 'Thêm khoản' : 'Sửa khoản';
  const amountStr = (n) => (n ? Math.abs(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.') : '');
  const body = () => `
    <div class="seg" style="display:flex;margin:0 auto 12px;width:max-content" id="tx-seg"><button data-type="expense">Chi</button><button data-type="income">Thu</button><button data-type="transfer">Chuyển ví</button></div>
    <div class="amount-box ${d.type}" id="tx-amt-box"><span class="sign">${d.type === 'income' ? '+' : d.type === 'transfer' ? '' : '−'}</span><input id="tx-amt" inputmode="numeric" value="${amountStr(d.amount)}" placeholder="0"><span class="cur">đ</span></div>
    ${dup ? `<div class="dup-warn">Có vẻ khoản này đã ghi rồi (${formatVND(dup.amount)} lúc ${dup.date.slice(11, 16)} ngày ${dup.date.slice(8, 10)}/${dup.date.slice(5, 7)}). Lưu nữa sẽ thành 2 khoản.</div>` : ''}
    <div id="tx-cat-wrap"><div class="section-h"><span>Danh mục</span></div>
    <div class="card" id="tx-cats">${d.type === 'transfer' ? '' : catGrid(d.type, d.categoryId)}</div></div>
    <div class="section-h"><span id="tx-w-label">Ví</span></div>
    <div class="card"><div class="wallet-pick" id="tx-wallets">${S.wallets.map((w) => `<button data-w="${w.id}" class="${w.id === d.walletId ? 'on' : ''}">${w.icon} ${esc(w.name)}</button>`).join('')}</div></div>
    <div id="tx-to-wrap" hidden><div class="section-h"><span>Sang ví</span></div>
    <div class="card"><div class="wallet-pick" id="tx-to">${S.wallets.map((w) => `<button data-w="${w.id}" class="${w.id === d.toWalletId ? 'on' : ''}">${w.icon} ${esc(w.name)}</button>`).join('')}</div></div></div>
    <div class="section-h"><span>Chi tiết</span>${d.raw ? '' : ''}</div>
    <div class="card">
      <div class="field"><label>Thời gian</label><input type="datetime-local" id="tx-date" value="${esc(d.date)}"></div>
      <div class="field"><label>Ghi chú</label><input id="tx-note" value="${esc(d.note)}" placeholder="Không bắt buộc"></div>
      <div class="field pf"><label>${d.type === 'income' ? 'Người gửi' : 'Người nhận'}</label><input id="tx-party" value="${esc(d.party)}" placeholder="Không có"></div>
      <div class="field pf"><label>Số TK / SĐT</label><input id="tx-acc" value="${esc(d.partyAccount)}" placeholder="Không có"></div>
      <div class="field pf"><label>Ngân hàng nhận</label><input id="tx-bank" value="${esc(d.partyBank)}" placeholder="Không có"></div>
      <div class="field pf"><label>Nội dung CK</label><input id="tx-content" value="${esc(d.content)}" placeholder="Không có"></div>
      ${d.txRef ? `<div class="field"><label>Mã GD</label><input id="tx-ref" value="${esc(d.txRef)}"></div>` : ''}
    </div>
    ${d.raw ? `<details><summary>Xem chữ đọc từ ảnh</summary><div class="raw">${esc(d.raw)}</div></details>` : ''}
    ${!isNew ? '<button class="danger" id="tx-del">Xoá khoản này</button>' : ''}`;

  openSheet({
    title, left: 'Huỷ', right: confirm ? 'Lưu' : 'Xong', body: body(),
    onMount(el) {
      const bindCats = () => $$('#tx-cats [data-cat]', el).forEach((b) => (b.onclick = () => {
        d.categoryId = b.dataset.cat; $$('#tx-cats .cat', el).forEach((x) => x.classList.toggle('on', x === b));
      }));
      const markTo = () => $$('#tx-to button', el).forEach((x) => x.classList.toggle('on', x.dataset.w === d.toWalletId));
      const setType = (type) => {
        d.type = type;
        const tr = type === 'transfer';
        $$('#tx-seg button', el).forEach((b) => { const on = b.dataset.type === type; b.classList.remove('on', 'expense', 'income', 'transfer'); if (on) b.classList.add('on', type); });
        $('#tx-amt-box', el).className = `amount-box ${type}`;
        $('#tx-amt-box .sign', el).textContent = type === 'income' ? '+' : tr ? '' : '−';
        $('#tx-cat-wrap', el).hidden = tr; $('#tx-to-wrap', el).hidden = !tr;
        $$('.pf', el).forEach((f) => (f.hidden = tr));
        $('#tx-w-label', el).textContent = tr ? 'Từ ví' : 'Ví';
        if (tr) {
          d.categoryId = null;
          if (!d.toWalletId || d.toWalletId === d.walletId) d.toWalletId = (S.wallets.find((w) => w.id !== d.walletId) || {}).id;
          markTo(); return;
        }
        if (cat(d.categoryId)?.type !== type) d.categoryId = null;
        $('#tx-cats', el).innerHTML = catGrid(type, d.categoryId); bindCats();
      };
      $$('#tx-to [data-w]', el).forEach((b) => (b.onclick = () => { d.toWalletId = b.dataset.w; markTo(); }));
      $$('#tx-seg button', el).forEach((b) => (b.onclick = () => setType(b.dataset.type)));
      setType(d.type || 'expense');
      const amt = $('#tx-amt', el);
      const fit = () => { const v = amt.value; amt.style.width = Math.max(1.6, v.replace(/\D/g, '').length * 1.02 + (v.match(/\./g) || []).length * 0.4 + 0.2) + 'ch'; };
      amt.oninput = () => { const n = parseInt(amt.value.replace(/\D/g, ''), 10) || 0; d.amount = n; amt.value = amountStr(n); fit(); };
      fit();
      $$('#tx-wallets [data-w]', el).forEach((b) => (b.onclick = () => { d.walletId = b.dataset.w; $$('#tx-wallets button', el).forEach((x) => x.classList.toggle('on', x === b)); }));
      const del = $('#tx-del', el);
      if (del) del.onclick = async () => {
        if (!window.confirm('Xoá khoản này?')) return;
        await deleteTx(d.id); sheets.at(-1).close(); toast('Đã xoá'); render(); afterSave && afterSave();
      };
    },
    async onRight(api) {
      const el = api.el;
      if (!d.amount) { toast('Nhập số tiền'); return; }
      if (d.type === 'transfer') {
        if (!d.toWalletId || d.toWalletId === d.walletId) { toast('Chọn ví nhận khác ví chuyển'); return; }
        d.categoryId = null;
      } else delete d.toWalletId;
      d.date = ($('#tx-date', el).value || toLocalISO(new Date())).slice(0, 16);
      d.note = $('#tx-note', el).value.trim();
      d.party = $('#tx-party', el).value.trim();
      d.partyAccount = $('#tx-acc', el).value.trim();
      d.partyBank = $('#tx-bank', el).value.trim();
      d.content = $('#tx-content', el).value.trim();
      if ($('#tx-ref', el)) d.txRef = $('#tx-ref', el).value.trim();
      const catChanged = d.categoryId && d.categoryId !== t.categoryId;
      const saved = await saveTx(d);
      let n = 0;
      if (saved.type !== 'transfer' && saved.categoryId && (catChanged || confirm) && (saved.party || (!isNew && saved.note))) n = await learnRule(saved);
      api.close();
      if (saved.type === 'transfer') { toast(`Đã lưu chuyển ${formatVND(saved.amount)} sang ${wallet(saved.toWalletId).name}`); render(); afterSave && afterSave(); return; }
      toast((n ? `Đã lưu, xếp luôn ${n} khoản giống vậy` : confirm ? `Đã ghi ${formatVND(signed(saved), true)}` : 'Đã lưu') + budgetNote(saved));
      render(); afterSave && afterSave();
    },
  });
}

// ================= Tab Lịch =================
function dayTotals() {
  const m = new Map();
  for (const t of S.txs) {
    if (isMove(t)) continue;
    const k = t.date.slice(0, 10);
    const o = m.get(k) || { in: 0, out: 0 };
    if (t.type === 'income') o.in += t.amount; else o.out += t.amount;
    m.set(k, o);
  }
  return m;
}
function renderLich(v) {
  const m = S.calMonth, y = m.getFullYear(), mo = m.getMonth();
  const days = new Date(y, mo + 1, 0).getDate();
  const offset = (m.getDay() + 6) % 7;
  const rows = Math.ceil((offset + days) / 7);
  const tot = dayTotals();
  const todayK = dayKey(new Date());
  const l1 = toLunar(1, mo + 1, y), l2 = toLunar(days, mo + 1, y);
  let cells = '';
  for (let i = 0; i < rows * 7; i++) {
    const d = new Date(y, mo, i - offset + 1);
    const k = dayKey(d), lu = toLunar(d.getDate(), d.getMonth() + 1, d.getFullYear());
    const o = tot.get(k);
    const wd = d.getDay();
    const cls = ['cal-day', d.getMonth() !== mo ? 'other' : '', k === todayK ? 'today' : '', k === S.calSel ? 'sel' : '', wd === 6 ? 'sat' : '', wd === 0 ? 'sun' : ''].join(' ');
    cells += `<button class="${cls}" data-day="${k}"><div class="d-top"><span class="d-num">${d.getDate()}</span><span class="d-lunar ${lu.day === 1 ? 'first' : ''}">${lu.day === 1 ? `1/${lu.month}` : lu.day}</span></div>${o && o.in ? `<span class="d-in num">+${formatShort(o.in)}</span>` : ''}${o && o.out ? `<span class="d-out num" ${o.in ? '' : 'style="margin-top:auto"'}>−${formatShort(o.out)}</span>` : ''}</button>`;
  }
  const monthTx = S.txs.filter((t) => t.date.startsWith(`${y}-${pad(mo + 1)}`));
  const inc = monthTx.filter((t) => t.type === 'income').reduce((s, t) => s + t.amount, 0);
  const exp = monthTx.filter((t) => t.type === 'expense').reduce((s, t) => s + t.amount, 0);
  const sel = parseDay(S.calSel), selL = toLunar(sel.getDate(), sel.getMonth() + 1, sel.getFullYear());
  const selTx = S.txs.filter((t) => t.date.startsWith(S.calSel));
  v.innerHTML = `
    <div class="month-nav"><button id="cal-prev">‹</button><div><div class="m-title">${pad(mo + 1)}/${y}</div><div class="m-sub">Âm lịch: ${l1.day}/${l1.month} – ${l2.day}/${l2.month}</div></div><button id="cal-next">›</button></div>
    <div class="cal"><div class="cal-head"><div>T2</div><div>T3</div><div>T4</div><div>T5</div><div>T6</div><div class="sat">T7</div><div class="sun">CN</div></div><div class="cal-grid">${cells}</div></div>
    <div class="totals"><div><div class="t-label">Thu nhập</div><div class="t-val num pos">${formatVND(inc)}</div></div><div><div class="t-label">Chi tiêu</div><div class="t-val num neg">${formatVND(exp)}</div></div><div><div class="t-label">Tổng</div><div class="t-val num ${inc - exp >= 0 ? 'pos' : 'neg'}">${formatVND(inc - exp)}</div></div></div>
    <div class="day-h"><div><div class="dh-title">${WD[sel.getDay()]}, ${sel.getDate()}/${sel.getMonth() + 1}/${sel.getFullYear()}</div><div class="dh-sub">${selL.day}/${selL.month}${selL.leap ? ' nhuận' : ''} âm lịch${selTx.length ? ' · ' + formatVND(sumDay(selTx), true) : ''}</div></div><button class="pill-btn solid" id="cal-add">${SVG.plus}Thêm khoản</button></div>
    <div class="card">${selTx.length ? selTx.map(txRow).join('') : '<div class="empty">Ngày này chưa có khoản nào.</div>'}</div>`;
  bindTxRows(v);
  $$('[data-day]', v).forEach((b) => (b.onclick = () => {
    S.calSel = b.dataset.day;
    const d = parseDay(b.dataset.day);
    if (d.getMonth() !== mo) S.calMonth = firstOfMonth(d);
    render();
  }));
  $('#cal-prev').onclick = () => { S.calMonth = new Date(y, mo - 1, 1); render(); };
  $('#cal-next').onclick = () => { S.calMonth = new Date(y, mo + 1, 1); render(); };
  $('#cal-today').onclick = () => { S.calMonth = firstOfMonth(new Date()); S.calSel = dayKey(new Date()); render(); };
  $('#cal-add').onclick = () => {
    const now = new Date();
    openTxSheet({ type: 'expense', amount: 0, walletId: S.lastWallet, date: `${S.calSel}T${pad(now.getHours())}:${pad(now.getMinutes())}`, source: 'manual' }, { isNew: true });
  };
}

// ================= Tab Báo cáo =================
function renderBaoCao(v) {
  const m = S.repMonth, y = m.getFullYear(), mo = m.getMonth();
  const prefix = `${y}-${pad(mo + 1)}`;
  const tx = S.txs.filter((t) => t.date.startsWith(prefix));
  const exp = tx.filter((t) => t.type === 'expense'), inc = tx.filter((t) => t.type === 'income');
  const sExp = exp.reduce((s, t) => s + t.amount, 0), sInc = inc.reduce((s, t) => s + t.amount, 0);
  const byCat = new Map();
  for (const t of exp) byCat.set(t.categoryId || '', (byCat.get(t.categoryId || '') || 0) + t.amount);
  const rows = [...byCat.entries()].sort((a, b) => b[1] - a[1]);
  const isCur = prefix === dayKey(new Date()).slice(0, 7);
  const nDays = isCur ? new Date().getDate() : new Date(y, mo + 1, 0).getDate();
  // Biểu đồ vòng
  let acc = 0; const R = 54, C = 2 * Math.PI * R;
  const arcs = rows.map(([id, v2]) => {
    const c = cat(id); const len = sExp ? (v2 / sExp) * C : 0;
    const s = `<circle r="${R}" cx="70" cy="70" fill="none" stroke="${c ? c.color : '#5a5a62'}" stroke-width="18" stroke-dasharray="${len} ${C - len}" stroke-dashoffset="${-acc}" transform="rotate(-90 70 70)"/>`;
    acc += len; return s;
  }).join('');
  const byParty = new Map();
  for (const t of exp) if (t.party) byParty.set(t.party, (byParty.get(t.party) || 0) + t.amount);
  const topParty = [...byParty.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
  v.innerHTML = `
    <div class="month-nav"><button id="rp-prev">‹</button><div><div class="m-title">Tháng ${mo + 1}/${y}</div><div class="m-sub">${tx.length} khoản</div></div><button id="rp-next">›</button></div>
    <div class="stat-row"><div class="stat"><div class="s-label">Thu</div><div class="s-val num pos">${formatShort(sInc)}</div></div><div class="stat"><div class="s-label">Chi</div><div class="s-val num neg">${formatShort(sExp)}</div></div><div class="stat"><div class="s-label">Còn lại</div><div class="s-val num ${sInc - sExp >= 0 ? 'pos' : 'neg'}">${sInc - sExp < 0 ? '−' : ''}${formatShort(sInc - sExp)}</div></div></div>
    ${exp.length ? `
    <div class="card" style="margin-top:12px"><div class="donut-wrap"><svg width="140" height="140" viewBox="0 0 140 140"><circle r="${R}" cx="70" cy="70" fill="none" stroke="var(--surface-3)" stroke-width="18"/>${arcs}<text x="70" y="66" text-anchor="middle" fill="var(--text-2)" font-size="12">Chi tiêu</text><text x="70" y="84" text-anchor="middle" fill="var(--text)" font-size="17" font-weight="800">${formatShort(sExp)}</text></svg></div>
    <p class="note" style="text-align:center;padding-bottom:14px">Trung bình ${formatVND(Math.round(sExp / Math.max(1, nDays)))} mỗi ngày</p></div>
    <div class="section-h"><span>Theo danh mục</span></div>
    <div class="card">${rows.map(([id, val]) => { const c = cat(id); const pct = Math.round((val / sExp) * 100); return `<button class="bar-row" data-rc="${id}">${c ? `<div class="tx-ic" style="background:${c.color}2e">${c.icon}</div>` : '<div class="tx-ic unknown">?</div>'}<div class="b-name">${esc(c ? c.name : 'Chưa chọn danh mục')} <span class="muted" style="font-weight:500">${pct}%</span></div><div class="b-val num">${formatVND(val)}</div><div class="bar"><i style="width:${pct}%;background:${c ? c.color : '#5a5a62'}"></i></div></button>`; }).join('')}</div>
    ${topParty.length ? `<div class="section-h"><span>Chuyển nhiều nhất</span></div><div class="card">${topParty.map(([p, val]) => `<div class="row"><div class="r-main"><div class="r-title" style="font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(p)}</div></div><div class="r-val num neg">${formatVND(val)}</div></div>`).join('')}</div>` : ''}
    ` : '<div class="card" style="margin-top:12px"><div class="empty">Tháng này chưa có khoản chi nào.</div></div>'}`;
  $('#rp-prev').onclick = () => { S.repMonth = new Date(y, mo - 1, 1); render(); };
  $('#rp-next').onclick = () => { S.repMonth = new Date(y, mo + 1, 1); render(); };
  $$('[data-rc]', v).forEach((b) => (b.onclick = () => {
    const id = b.dataset.rc; const c = cat(id);
    const list = exp.filter((t) => (t.categoryId || '') === id);
    openSheet({ title: c ? c.name : 'Chưa chọn danh mục', left: 'Đóng', body: `<div class="card">${list.map(txRow).join('')}</div>`, onMount(el) { bindTxRows(el); } });
  }));
}

// ================= Tab Tài chính =================

function moneyInput(id, value, placeholder = '0') {
  return `<input id="${id}" inputmode="numeric" class="num" value="${value ? value.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.') : ''}" placeholder="${placeholder}">`;
}
function bindMoney(el, id) {
  const i = $('#' + id, el);
  const neg = () => i.value.trim().startsWith('-');
  i.oninput = () => { const n = parseInt(i.value.replace(/\D/g, ''), 10); i.value = isNaN(n) ? (neg() ? '-' : '') : (neg() ? '-' : '') + n.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.'); };
  return () => { const n = parseInt(i.value.replace(/\D/g, ''), 10) || 0; return neg() ? -n : n; };
}

function openWalletSheet(w, preset = null) {
  const isNew = !w;
  const pre = preset || {};
  const cur = w ? walletBalance(w) : 0;
  const net = w ? cur - (w.opening || 0) : 0;
  openSheet({
    title: isNew ? 'Thêm ví' : w.name, left: 'Huỷ', right: 'Lưu',
    body: `<div class="card">
      <div class="field"><label>Tên ví</label><input id="w-name" value="${esc(w ? w.name : pre.name || '')}" placeholder="VD: Vietcombank"></div>
      <div class="field"><label>Biểu tượng</label><input id="w-icon" value="${esc(w ? w.icon : pre.icon || '🏦')}" style="max-width:80px"></div>
      <div class="field"><label>Số dư hiện tại</label>${moneyInput('w-bal', w && w.balanceSet ? cur : '', 'Chưa nhập')}</div>
      <div class="field"><label>Lãi suất %/năm</label><input id="w-rate" inputmode="decimal" autocomplete="off" value="${w && w.rate ? String(w.rate).replace('.', ',') : ''}" placeholder="${pre.saving ? 'VD: 4,5' : 'Không có'}"></div></div>
      <p class="note" style="padding:12px 4px">Nhập số dư đang có trong tài khoản, app tự cộng trừ các khoản ghi sau đó. Ví sinh lời (vd Túi Thần Tài của MoMo, tài khoản sinh lời của ngân hàng): nhập lãi suất năm, mỗi sáng app tự cộng lãi của ngày hôm trước.</p>
      ${!isNew && w.balanceSet ? '<div class="card"><button class="row" id="w-rec"><div class="r-main"><div class="r-title" style="color:var(--accent)">Đối soát số dư</div><div class="r-sub">Gõ hoặc quét ảnh số dư thật, app ghi phần chênh</div></div><span class="chev">›</span></button></div>' : ''}
      ${!isNew ? (() => { const h = S.txs.filter((t) => t.walletId === w.id || t.toWalletId === w.id).slice(0, 30); return h.length ? `<div class="section-h"><span>Lịch sử ví</span></div><div class="card">${h.map(txRow).join('')}</div>` : ''; })() : ''}
      ${!isNew && S.wallets.length > 1 ? '<button class="danger" id="w-del">Xoá ví</button>' : ''}`,
    onMount(el, api) {
      bindTxRows(el);
      const getBal = bindMoney(el, 'w-bal');
      api.getBal = getBal;
      if ($('#w-rec', el)) $('#w-rec', el).onclick = () => { api.close(); openReconcileSheet(w); };
      const del = $('#w-del', el);
      if (del) del.onclick = async () => {
        if (S.txs.some((t) => t.walletId === w.id || t.toWalletId === w.id)) { toast('Ví đang có khoản ghi, chưa xoá được'); return; }
        if (!window.confirm('Xoá ví này?')) return;
        await db.del('wallets', w.id); S.wallets = S.wallets.filter((x) => x.id !== w.id); api.close(); render();
      };
    },
    async onRight(api) {
      const el = api.el;
      const name = $('#w-name', el).value.trim(); if (!name) { toast('Nhập tên ví'); return; }
      const balRaw = $('#w-bal', el).value.trim();
      const o = w ? { ...w } : { id: uid(), color: pre.color || '#3b8cff', order: S.wallets.length, opening: 0, balanceSet: false };
      o.name = name; o.icon = $('#w-icon', el).value.trim() || '🏦';
      const rateRaw = $('#w-rate', el).value.trim();
      const rate = parseFloat(rateRaw.replace(',', '.'));
      if (rateRaw && !(rate > 0 && rate < 100)) { toast('Lãi suất là số phần trăm một năm, ví dụ 4,5'); return; }
      if (rate > 0) { if (!o.rate) o.accruedTo = dayKey(new Date(Date.now() - 864e5)); o.rate = Math.round(rate * 1000) / 1000; }
      else { delete o.rate; delete o.accruedTo; }
      if (balRaw) { o.opening = api.getBal() - net; o.balanceSet = true; }
      await db.put('wallets', o);
      const i = S.wallets.findIndex((x) => x.id === o.id); if (i >= 0) S.wallets[i] = o; else S.wallets.push(o);
      api.close(); render(); toast('Đã lưu ví');
    },
  });
}

function savingToast(t) {
  const g = goal(t.goalId), w = wallet(t.walletId);
  return t.dir === 'out'
    ? `Đã rút ${formatVND(t.amount)} từ ${g.name} về ${w.name}. Quỹ còn ${formatVND(savedOf(g))}`
    : `Đã bỏ ${formatVND(t.amount)} vào ${g.name} từ ${w.name}. Quỹ có ${formatVND(savedOf(g))}`;
}

// Quỹ tiết kiệm. Bỏ vào: trừ tiền ví đã chọn. Rút ra: cộng vào ví đã chọn. Không tính là thu hay chi.
// "Đã có" là số trong quỹ hiện tại; sửa tay thì app chỉnh số gốc, không đụng tới ví nào.
function openGoalSheet(g) {
  const isNew = !g;
  let walletId = S.lastWallet;
  const hist = g ? S.txs.filter((t) => t.type === 'saving' && t.goalId === g.id).slice(0, 10) : [];
  openSheet({
    title: isNew ? 'Mục tiêu tiết kiệm' : g.name, left: 'Huỷ', right: 'Lưu',
    body: `<div class="card">
      <div class="field"><label>Tên</label><input id="g-name" value="${esc(g ? g.name : '')}" placeholder="VD: IELTS, Mua xe"></div>
      <div class="field"><label>Mục tiêu</label>${moneyInput('g-target', g ? g.target : '', 'Không bắt buộc')}</div>
      <div class="field"><label>Đang có</label>${moneyInput('g-saved', g ? savedOf(g) : '')}</div></div>
      ${isNew ? '<p class="note" style="padding:12px 4px 0">Đang có: số tiền đã để dành từ trước, không trừ vào ví nào. Sau khi lưu, mở lại quỹ để bỏ thêm hoặc rút ra theo ví.</p>' : `
      <div class="section-h"><span>Bỏ thêm hoặc rút ra</span></div>
      <div class="card"><div class="field"><label>Số tiền</label>${moneyInput('g-move', '')}</div></div>
      <div class="section-h"><span>Ví</span></div>
      <div class="card"><div class="wallet-pick" id="g-w">${S.wallets.map((w) => `<button data-w="${w.id}" class="${w.id === walletId ? 'on' : ''}">${w.icon} ${esc(w.name)}</button>`).join('')}</div></div>
      <p class="note" style="padding:10px 4px 0">Bỏ vào thì trừ tiền ví đã chọn, rút ra thì cộng vào ví đó. Không tính là thu hay chi.</p>
      <div class="move-btns"><button class="primary" id="g-in">+ Bỏ vào</button><button class="primary alt" id="g-out">− Rút ra</button></div>
      ${hist.length ? `<div class="section-h"><span>Gần đây</span></div><div class="card">${hist.map(txRow).join('')}</div>` : ''}
      <button class="danger" id="g-del">Xoá mục tiêu</button>`}`,
    onMount(el, api) {
      api.t = bindMoney(el, 'g-target'); api.s = bindMoney(el, 'g-saved');
      if (isNew) return;
      bindTxRows(el);
      const mv = bindMoney(el, 'g-move');
      $$('#g-w [data-w]', el).forEach((b) => (b.onclick = () => { walletId = b.dataset.w; $$('#g-w button', el).forEach((x) => x.classList.toggle('on', x === b)); }));
      const move = async (dir) => {
        const n = Math.abs(mv()); if (!n) { toast('Nhập số tiền'); return; }
        if (dir === 'out' && n > savedOf(g)) { toast(`Quỹ chỉ còn ${formatVND(savedOf(g))}`); return; }
        const t = await saveTx({ type: 'saving', amount: n, walletId, goalId: g.id, dir, date: toLocalISO(new Date()), note: '', source: 'manual' });
        api.close(); render(); toast(savingToast(t));
      };
      $('#g-in', el).onclick = () => move('in'); $('#g-out', el).onclick = () => move('out');
      $('#g-del', el).onclick = async () => {
        if (savedOf(g) > 0) { toast(`Rút hết ${formatVND(savedOf(g))} về ví trước khi xoá quỹ`); return; }
        if (!window.confirm('Xoá mục tiêu này?')) return;
        await db.del('goals', g.id); S.goals = S.goals.filter((x) => x.id !== g.id); api.close(); render();
      };
    },
    async onRight(api) {
      const name = $('#g-name', api.el).value.trim(); if (!name) { toast('Nhập tên'); return; }
      const o = g ? { ...g } : { id: uid(), base: 0 };
      const moves = g ? savedOf(g) - (g.base ?? g.saved ?? 0) : 0;
      o.name = name; o.target = api.t(); o.base = Math.max(0, api.s()) - moves; delete o.saved;
      await db.put('goals', o);
      const i = S.goals.findIndex((x) => x.id === o.id); if (i >= 0) S.goals[i] = o; else S.goals.push(o);
      api.close(); render();
    },
  });
}

// ================= Nạp ví sinh lời một chạm =================
// Ngân hàng → MoMo → Túi Thần Tài ghi thành một khoản chuyển ví: ví nguồn trừ, ví sinh lời cộng.
// Ví đi qua (MoMo) chỉ là đường đi nên số dư giữ nguyên; tên ví đi qua ghi vào ghi chú.
const topupTargets = () => S.wallets.filter((w) => w.rate);
function topupPref(w) {
  const all = S.topup || {}; const p = all[w.id] || {};
  const pick = (id, fb) => (id && wallet(id) && id !== w.id ? id : fb);
  const from = pick(p.from, wallet('agribank') ? 'agribank' : (S.wallets.find((x) => x.id !== w.id && !x.rate) || {}).id);
  const via = p.via === '' ? '' : pick(p.via, wallet('momo') && from !== 'momo' ? 'momo' : '');
  return { from, via: via === from ? '' : via };
}
function topupRouteLabel(w) {
  const p = topupPref(w), f = wallet(p.from), v = wallet(p.via);
  return f ? `Từ ${f.name}${v ? ' qua ' + v.name : ''}` : 'Chọn ví nguồn';
}
function openTopupSheet(w) {
  if (!w) return;
  const pref = topupPref(w);
  let from = pref.from, via = pref.via;
  const others = S.wallets.filter((x) => x.id !== w.id);
  const pickRow = (id, cur, withNone) => `<div class="wallet-pick" id="${id}">${withNone ? `<button data-w="" class="${!cur ? 'on' : ''}">Không</button>` : ''}${others.map((x) => `<button data-w="${x.id}" class="${x.id === cur ? 'on' : ''}">${x.icon} ${esc(x.name)}</button>`).join('')}</div>`;
  openSheet({
    title: `Nạp ${w.name}`, left: 'Huỷ', right: 'Nạp',
    body: `<div class="card"><div class="field"><label>Số tiền</label>${moneyInput('tp-amt', '')}</div>
      <div class="tp-chips">${[100000, 200000, 500000, 1000000].map((n) => `<button data-amt="${n}">${formatShort(n)}</button>`).join('')}</div></div>
      <div class="section-h"><span>Từ ví</span><span class="muted" id="tp-bal"></span></div>
      <div class="card">${pickRow('tp-from', from, false)}</div>
      <div class="section-h"><span>Đi qua</span></div>
      <div class="card">${pickRow('tp-via', via, true)}</div>
      <p class="note" style="padding:10px 4px 0">Ghi thành một khoản chuyển ví: ví nguồn trừ, ${esc(w.name)} cộng. Ví đi qua chỉ là đường đi nên số dư giữ nguyên. Không tính là thu hay chi. App nhớ lựa chọn cho lần sau.</p>`,
    onMount(el, api) {
      api.amt = bindMoney(el, 'tp-amt');
      const inp = $('#tp-amt', el);
      setTimeout(() => inp.focus(), 300);
      $$('[data-amt]', el).forEach((b) => (b.onclick = () => { inp.value = (+b.dataset.amt).toLocaleString('vi-VN').replace(/,/g, '.'); }));
      const showBal = () => { const f = wallet(from); $('#tp-bal', el).textContent = f ? `Đang có ${formatVND(walletBalance(f))}` : ''; };
      const bindPick = (id, set) => $$(`#${id} [data-w]`, el).forEach((b) => (b.onclick = () => { set(b.dataset.w); $$(`#${id} button`, el).forEach((x) => x.classList.toggle('on', x === b)); showBal(); }));
      bindPick('tp-from', (v) => { from = v; if (via === from) { via = ''; $$('#tp-via button', el).forEach((x) => x.classList.toggle('on', x.dataset.w === '')); } });
      bindPick('tp-via', (v) => { via = v === from ? '' : v; });
      showBal();
    },
    async onRight(api) {
      const n = Math.abs(api.amt()); if (!n) { toast('Nhập số tiền'); return; }
      if (!wallet(from)) { toast('Chọn ví nguồn'); return; }
      const v = wallet(via);
      const t = await saveTx({ type: 'transfer', amount: n, walletId: from, toWalletId: w.id, via: v ? v.id : '', date: toLocalISO(new Date()), note: `Nạp ${w.name}${v ? ' qua ' + v.name : ''}`, party: '', source: 'topup' });
      S.topup = { ...(S.topup || {}), [w.id]: { from, via: v ? v.id : '' } }; await setMeta('topup', S.topup);
      api.close(); render();
      snack(`Đã nạp ${formatVND(n)} vào ${w.name}. ${w.name} có ${formatVND(walletBalance(w))}`, 'Hoàn tác', async () => { await deleteTx(t.id); render(); toast('Đã bỏ khoản nạp'); });
    },
  });
}

// ================= Khoản nợ =================
// Mình nợ (owe): trả nợ trừ ví, vay thêm cộng ví. Người ta nợ mình (lent): họ trả cộng ví, cho vay thêm trừ ví.
// Không tính là thu hay chi. "Còn nợ" sửa tay thì app chỉnh số gốc, không đụng ví nào.
const DEBT_WORDS = {
  owe: { who: 'Mình nợ', pay: 'Trả nợ', add: 'Vay thêm', payNote: 'Trả nợ thì trừ tiền ví đã chọn, vay thêm thì cộng vào ví đó.' },
  lent: { who: 'Nợ mình', pay: 'Thu nợ', add: 'Cho vay thêm', payNote: 'Thu nợ thì cộng vào ví đã chọn, cho vay thêm thì trừ ví đó.' },
};
async function saveDebts() { await setMeta('debts', S.debts); }
async function newDebtFromLoan({ name, dir }) {
  const o = { id: uid(), name, dir, base: 0, createdAt: Date.now() };
  S.debts.push(o); await saveDebts();
  return o;
}
// ---------- Chia hoá đơn (bản 3.1) ----------
function guessCat(note) {
  const p = note ? parseQuick('1 ' + note, { categories: S.cats, rules: S.rules }) : null;
  return (p && p.categoryId && cat(p.categoryId)?.type === 'expense') ? p.categoryId : 'an-uong';
}
/** Ghi một lần chia: phần mình là khoản chi, phần mỗi người là khoản nợ "người ta nợ mình". Tiền ra khỏi ví đúng bằng tổng. */
async function saveSplit({ total, note, walletId, catId, date, mine, people, source = 'manual', idBase = null, raw = '' }) {
  const splitId = idBase || uid();
  const made = [];
  if (mine > 0) {
    const t = { type: 'expense', amount: mine, categoryId: catId, walletId, date, note: note ? `${note} (phần mình)` : 'Phần mình', party: '', source, split: splitId };
    if (idBase) { t.id = idBase; t.createdAt = Date.now(); t.raw = raw; await db.put('tx', t); S.txs.push(t); } else await saveTx(t);
    made.push(t);
  }
  let i = 0;
  for (const p of people) {
    if (!p.amount) continue;
    let d = findLentDebt(p.name, S.debts);
    if (!d) d = await newDebtFromLoan({ name: p.name, dir: 'lent' });
    const t = { type: 'debt', amount: p.amount, walletId, debtId: d.id, dir: 'add', flow: 'out', split: splitId, date, note: note || '', source };
    if (idBase) { t.id = `${idBase}-p${i}`; t.createdAt = Date.now() + i + 1; await db.put('tx', t); S.txs.push(t); } else await saveTx(t);
    made.push(t); i++;
  }
  sortTx(); S._bal = null;
  if (walletId) { S.lastWallet = walletId; setMeta('lastWallet', walletId); }
  return made;
}
function openSplitSheet(pre = null) {
  const st = {
    total: pre ? pre.amount : 0,
    note: pre ? pre.note : '',
    walletId: (pre && pre.walletId) || S.lastWallet || (S.wallets[0] || {}).id,
    catId: guessCat(pre ? pre.note : ''),
    mine: true, equal: true,
    people: [],
  };
  const names = pre ? pre.names : [];
  const count = pre ? Math.max(names.length, (pre.n || 0) - 1, 1) : 1;
  for (let i = 0; i < count; i++) st.people.push({ name: names[i] || '', amount: 0 });
  const recalc = () => {
    if (!st.equal) return;
    const n = st.people.length + (st.mine ? 1 : 0);
    const sh = splitEqual(st.total, n);
    if (st.mine) { st.myShare = sh[0]; st.people.forEach((p, i) => (p.amount = sh[i + 1] || 0)); }
    else { st.myShare = 0; st.people.forEach((p, i) => (p.amount = sh[i] || 0)); }
  };
  const myShareOf = () => st.equal ? st.myShare : (st.mine ? st.total - st.people.reduce((a, p) => a + (p.amount || 0), 0) : 0);
  const recent = [...new Set(S.debts.filter((d) => d.dir === 'lent').map((d) => d.name))].slice(0, 8);
  openSheet({
    title: 'Chia hoá đơn', left: 'Huỷ', right: 'Lưu',
    body: `<div class="card">
        <div class="field"><label>Tổng tiền</label>${moneyInput('sp-total', st.total || '')}</div>
        <div class="field"><label>Nội dung</label><input id="sp-note" value="${esc(st.note)}" placeholder="VD: Ăn nhậu, karaoke" autocomplete="off"></div>
        <button class="row" id="sp-cat"><div class="r-main"><div class="r-title">Danh mục phần mình</div></div><span class="r-val" id="sp-cat-l"></span><span class="chev">›</span></button></div>
      <div class="section-h"><span>Mình trả bằng ví</span></div>
      <div class="card"><div class="wallet-pick" id="sp-w">${S.wallets.map((w) => `<button data-w="${w.id}" class="${w.id === st.walletId ? 'on' : ''}">${w.icon} ${esc(w.name)}</button>`).join('')}</div></div>
      <div class="section-h"><span>Chia</span></div>
      <div class="seg sp-seg" id="sp-mode"><button data-m="eq">Chia đều</button><button data-m="own">Tự nhập</button></div>
      <div class="card" id="sp-people"></div>
      ${recent.length ? `<div class="sp-recent" id="sp-recent">${recent.map((n) => `<button data-rn="${esc(n)}">+ ${esc(n)}</button>`).join('')}</div>` : ''}
      <div class="sp-sum" id="sp-sum"></div>
      <p class="note" style="padding:8px 4px 0">Phần mình tính là khoản chi. Phần mỗi người vào Khoản nợ, mục người ta nợ mình. Khi họ trả, gõ "Tuấn trả 250k vào momo".</p>`,
    onMount(el, api) {
      const getTotal = bindMoney(el, 'sp-total');
      const drawPeople = () => {
        recalc();
        const my = myShareOf();
        $('#sp-people', el).innerHTML = `
          <div class="sp-row me"><label class="sp-me"><input type="checkbox" id="sp-mine" ${st.mine ? 'checked' : ''}><span>Mình</span></label><span class="sp-amt num ${my < 0 ? 'neg' : ''}">${st.mine ? formatVND(my) : 'không tính'}</span></div>
          ${st.people.map((p, i) => `<div class="sp-row"><input class="sp-name" data-i="${i}" value="${esc(p.name)}" placeholder="Tên người ${i + 1}" autocomplete="off" autocapitalize="words">
            ${st.equal ? `<span class="sp-amt num">${formatVND(p.amount || 0)}</span>` : `<input class="sp-amt-in num" data-a="${i}" inputmode="numeric" value="${p.amount ? String(p.amount).replace(/\B(?=(\d{3})+(?!\d))/g, '.') : ''}" placeholder="0">`}
            <button class="sp-del" data-del="${i}" aria-label="Bỏ">✕</button></div>`).join('')}
          <button class="row" id="sp-add"><div class="r-main"><div class="r-title" style="color:var(--accent)">+ Thêm người</div></div></button>`;
        $('#sp-mine', el).onchange = (e) => { st.mine = e.target.checked; drawPeople(); };
        $$('[data-rn]', el).forEach((b) => (b.hidden = st.people.some((p) => p.name.trim().toLowerCase() === b.dataset.rn.toLowerCase())));
        $$('.sp-name', el).forEach((x) => (x.oninput = () => { st.people[+x.dataset.i].name = x.value; $$('[data-rn]', el).forEach((b) => (b.hidden = st.people.some((p) => p.name.trim().toLowerCase() === b.dataset.rn.toLowerCase()))); drawSum(); }));
        $$('.sp-amt-in', el).forEach((x) => (x.oninput = () => { const n = parseInt(x.value.replace(/\D/g, ''), 10) || 0; x.value = n ? String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.') : ''; st.people[+x.dataset.a].amount = n; const my2 = myShareOf(); const m = $('.sp-row.me .sp-amt', el); m.textContent = st.mine ? formatVND(my2) : 'không tính'; m.classList.toggle('neg', my2 < 0); drawSum(); }));
        $$('[data-del]', el).forEach((b) => (b.onclick = () => { if (st.people.length <= 1) { st.people[0] = { name: '', amount: 0 }; } else st.people.splice(+b.dataset.del, 1); drawPeople(); }));
        $('#sp-add', el).onclick = () => { st.people.push({ name: '', amount: 0 }); drawPeople(); const ins = $$('.sp-name', el); ins[ins.length - 1].focus(); };
        drawSum();
      };
      const drawSum = () => {
        const others = st.people.reduce((a, p) => a + (p.amount || 0), 0);
        const my = myShareOf();
        const named = st.people.filter((p) => p.name.trim() && p.amount > 0).length;
        const bad = !st.equal && (st.mine ? my < 0 : others !== st.total);
        $('#sp-sum', el).innerHTML = st.total ? `<div class="${bad ? 'neg' : ''}">${bad ? (st.mine ? `Các phần cộng lại vượt tổng ${formatVND(-my)}` : `Các phần cộng lại ${formatVND(others)}, tổng là ${formatVND(st.total)}`)
          : `Ví ${esc((wallet(st.walletId) || {}).name || '')} trừ ${formatVND(st.total)} · phần mình ${formatVND(st.mine ? my : 0)} · ${named} người nợ mình ${formatVND(others)}`}</div>` : '';
      };
      const paintMode = () => $$('#sp-mode button', el).forEach((b) => b.classList.toggle('on', (b.dataset.m === 'eq') === st.equal));
      $('#sp-total', el).addEventListener('input', () => { st.total = Math.abs(getTotal()); drawPeople(); });
      $('#sp-note', el).oninput = (e) => { st.note = e.target.value; if (!st.catManual) { st.catId = guessCat(st.note); $('#sp-cat-l', el).textContent = `${cat(st.catId).icon} ${cat(st.catId).name}`; } };
      $('#sp-cat-l', el).textContent = `${cat(st.catId).icon} ${cat(st.catId).name}`;
      $('#sp-cat', el).onclick = () => pickCategory('expense', st.catId, (id) => { st.catId = id; st.catManual = true; $('#sp-cat-l', el).textContent = `${cat(id).icon} ${cat(id).name}`; });
      $$('#sp-w [data-w]', el).forEach((b) => (b.onclick = () => { st.walletId = b.dataset.w; $$('#sp-w button', el).forEach((x) => x.classList.toggle('on', x === b)); drawSum(); }));
      $$('#sp-mode button', el).forEach((b) => (b.onclick = () => { st.equal = b.dataset.m === 'eq'; paintMode(); drawPeople(); }));
      $$('[data-rn]', el).forEach((b) => (b.onclick = () => { const empty = st.people.find((p) => !p.name.trim()); if (empty) empty.name = b.dataset.rn; else st.people.push({ name: b.dataset.rn, amount: 0 }); drawPeople(); }));
      api.st = st;
      paintMode(); drawPeople();
      if (!st.total) setTimeout(() => $('#sp-total', el).focus(), 300);
    },
    async onRight(api) {
      recalc();
      if (!st.total) { toast('Nhập tổng tiền'); return; }
      const people = st.people.map((p) => ({ name: p.name.trim(), amount: p.amount || 0 })).filter((p) => p.amount > 0);
      if (!people.length) { toast('Thêm ít nhất một người'); return; }
      if (people.some((p) => !p.name)) { toast('Nhập tên từng người'); return; }
      const others = people.reduce((a, p) => a + p.amount, 0);
      const mine = st.mine ? st.total - others : 0;
      if (mine < 0 || (!st.mine && others !== st.total)) { toast('Các phần chưa khớp với tổng tiền'); return; }
      await saveSplit({ total: st.total, note: st.note.trim(), walletId: st.walletId, catId: st.catId, date: toLocalISO(new Date()), mine, people });
      api.close(); render();
      toast(`Đã chia ${formatVND(st.total)}: phần mình ${formatVND(mine)}, ${people.length} người nợ mình ${formatVND(others)}`);
    },
  });
}
function debtToast(t) {
  const d = debt(t.debtId), w = wallet(t.walletId), left = leftOf(d);
  const tail = left > 0 ? `Còn ${formatVND(left)}` : d.dir === 'owe' ? 'Đã trả xong' : 'Đã thu xong';
  return `${debtTitle(t)} ${formatVND(t.amount)} ${t.flow === 'in' ? 'vào' : 'từ'} ${w.name}. ${tail}`;
}
function debtRow(d) {
  const left = leftOf(d);
  const paid = paidOf(d), pct = paid + left > 0 ? Math.min(1, paid / (paid + Math.max(0, left))) : 0, done = left <= 0;
  const sub = done ? (d.dir === 'owe' ? 'Đã trả xong' : 'Đã thu xong') : `${DEBT_WORDS[d.dir].who}${paid ? ` · đã ${d.dir === 'owe' ? 'trả' : 'thu'} ${formatShort(paid)}` : ''}`;
  return `<button class="row budget debt ${done ? 'done' : ''}" data-debt="${d.id}"><div class="tx-ic" style="background:${d.dir === 'owe' ? 'rgba(255,90,90,.16)' : 'rgba(61,220,151,.16)'}">${d.dir === 'owe' ? '📕' : '📗'}</div>
    <div class="r-main"><div class="b-top"><span class="r-title">${esc(d.name)}</span><span class="b-limit num ${done ? 'muted' : d.dir === 'owe' ? 'neg' : 'pos'}">${done ? '✓' : formatVND(left)}</span></div>
    <div class="r-sub">${sub}</div>${done ? '' : `<div class="progress"><i style="width:${Math.round(pct * 100)}%;background:${d.dir === 'owe' ? 'var(--income)' : 'var(--accent)'}"></i></div>`}</div></button>`;
}
function paidOf(d) { let s = 0; for (const t of S.txs) if (t.type === 'debt' && t.debtId === d.id && t.dir === 'pay') s += t.amount; return s; }
function debtSection() {
  const open = S.debts.filter((d) => leftOf(d) > 0), done = S.debts.filter((d) => leftOf(d) <= 0);
  const owe = open.filter((d) => d.dir === 'owe').reduce((a, d) => a + leftOf(d), 0);
  const lent = open.filter((d) => d.dir === 'lent').reduce((a, d) => a + leftOf(d), 0);
  const sorted = [...open].sort((a, b) => (a.dir === b.dir ? leftOf(b) - leftOf(a) : a.dir === 'owe' ? -1 : 1));
  return `<div class="sh"><span>Khoản nợ</span><button class="link" id="d-add">+ Thêm</button></div>
    ${owe || lent ? `<div class="debt-sum"><div><span>Mình nợ</span><b class="num neg">${formatVND(owe)}</b></div><div><span>Người ta nợ mình</span><b class="num pos">${formatVND(lent)}</b></div></div>` : ''}
    <div class="card">${open.length ? sorted.map(debtRow).join('') : `<div class="empty">${S.debts.length ? 'Không còn khoản nợ nào.' : 'Chưa ghi khoản nợ nào. Bấm <b>+ Thêm</b> để ghi số nợ hiện có.'}</div>`}
    ${done.length ? `<button class="row" id="d-done"><div class="r-main"><div class="r-sub">${S.showDoneDebts ? 'Ẩn' : 'Xem'} ${done.length} khoản đã xong</div></div><span class="chev">›</span></button>${S.showDoneDebts ? done.map(debtRow).join('') : ''}` : ''}</div>`;
}
function openDebtSheet(d) {
  const isNew = !d;
  let dir = d ? d.dir : 'owe';
  let walletId = S.lastWallet;
  const hist = d ? S.txs.filter((t) => t.type === 'debt' && t.debtId === d.id).slice(0, 10) : [];
  const W = () => DEBT_WORDS[dir];
  openSheet({
    title: isNew ? 'Ghi khoản nợ' : d.name, left: 'Huỷ', right: 'Lưu',
    body: `${isNew ? `<div class="seg" style="display:flex;margin:0 auto 12px;width:max-content" id="d-seg"><button data-dir="owe">Mình nợ</button><button data-dir="lent">Người ta nợ mình</button></div>` : ''}
      <div class="card">
      <div class="field"><label id="d-name-l">${dir === 'owe' ? 'Nợ ai' : 'Ai nợ'}</label><input id="d-name" value="${esc(d ? d.name : '')}" placeholder="VD: Anh Tuấn, Thẻ tín dụng" autocomplete="off"></div>
      ${isNew ? `<div class="field"><label id="d-left-l">Số tiền</label>${moneyInput('d-left', '')}</div>` : `
      <div class="field"><label>Còn nợ</label><div class="d-left-v"><b class="num ${d.dir === 'owe' ? 'neg' : 'pos'}">${formatVND(leftOf(d))}</b><button class="link" id="d-fix">Sửa số nợ</button></div></div>
      <div class="field" id="d-fix-f" hidden><label>Số nợ đúng</label>${moneyInput('d-left', leftOf(d))}</div>`}</div>
      ${isNew ? '' : '<p class="note" id="d-fix-n" hidden style="padding:8px 4px 0">Chỉ sửa lại số nợ cho đúng, không trừ hay cộng ví. Trả một phần thì dùng ô Số tiền và nút bên dưới.</p>'}
      ${isNew ? `<div class="section-h"><span>Khoản này</span></div>
      <div class="card" id="d-kind"><button class="row" data-k="old"><div class="r-main"><div class="r-title">Nợ có từ trước</div><div class="r-sub">Chỉ ghi số nợ, không trừ hay cộng ví nào</div></div><span class="pos" data-ck="old">✓</span></button>
        <button class="row" data-k="new"><div class="r-main"><div class="r-title" id="d-new-t"></div><div class="r-sub" id="d-new-s"></div></div><span class="pos" data-ck="new">✓</span></button></div>
      <div id="d-new-w" hidden><div class="section-h"><span id="d-w-l"></span></div><div class="card"><div class="wallet-pick" id="d-w">${S.wallets.map((w) => `<button data-w="${w.id}" class="${w.id === walletId ? 'on' : ''}">${w.icon} ${esc(w.name)}</button>`).join('')}</div></div></div>
      <p class="note" style="padding:12px 4px 0">Sau đó trả nợ hay vay thêm thì mở lại khoản này, hoặc gõ "trả nợ anh Tuấn 500k từ momo".</p>` : `
      <div class="section-h"><span>${W().pay} hoặc ${W().add.toLowerCase()}</span></div>
      <div class="card"><div class="field"><label>Số tiền</label>${moneyInput('d-move', '')}</div></div>
      <div class="section-h"><span>Ví</span></div>
      <div class="card"><div class="wallet-pick" id="d-w">${S.wallets.map((w) => `<button data-w="${w.id}" class="${w.id === walletId ? 'on' : ''}">${w.icon} ${esc(w.name)}</button>`).join('')}</div></div>
      <p class="note" style="padding:10px 4px 0">${W().payNote} Không tính là thu hay chi.</p>
      <div class="move-btns"><button class="primary" id="d-pay">${W().pay}</button><button class="primary alt" id="d-more">${W().add}</button></div>
      ${hist.length ? `<div class="section-h"><span>Lịch sử</span></div><div class="card">${hist.map(txRow).join('')}</div>` : ''}
      <button class="danger" id="d-del">Xoá khoản nợ</button>`}`,
    onMount(el, api) {
      api.left = bindMoney(el, 'd-left');
      if (isNew) {
        const paint = () => {
          $$('#d-seg button', el).forEach((b) => { const on = b.dataset.dir === dir; b.classList.toggle('on', on); b.classList.toggle('expense', on && dir === 'owe'); b.classList.toggle('income', on && dir === 'lent'); });
          $('#d-name-l', el).textContent = dir === 'owe' ? 'Nợ ai' : 'Ai nợ';
          $('#d-new-t', el).textContent = dir === 'owe' ? 'Vừa vay, tiền vào ví' : 'Vừa cho vay, tiền ra từ ví';
          $('#d-new-s', el).textContent = dir === 'owe' ? 'Cộng số tiền vào ví bạn chọn' : 'Trừ số tiền ở ví bạn chọn';
          $('#d-w-l', el).textContent = dir === 'owe' ? 'Tiền vào ví' : 'Lấy tiền từ ví';
          $$('[data-ck]', el).forEach((x) => (x.style.visibility = x.dataset.ck === api.kind ? 'visible' : 'hidden'));
          $('#d-new-w', el).hidden = api.kind !== 'new';
        };
        api.kind = 'old'; api.walletId = walletId;
        $$('#d-seg button', el).forEach((b) => (b.onclick = () => { dir = b.dataset.dir; paint(); }));
        $$('#d-kind [data-k]', el).forEach((b) => (b.onclick = () => { api.kind = b.dataset.k; paint(); }));
        $$('#d-w [data-w]', el).forEach((b) => (b.onclick = () => { api.walletId = b.dataset.w; $$('#d-w button', el).forEach((x) => x.classList.toggle('on', x === b)); }));
        paint(); setTimeout(() => $('#d-name', el).focus(), 300);
        return;
      }
      bindTxRows(el);
      const mv = bindMoney(el, 'd-move');
      api.mv = mv; api.fixing = false;
      $('#d-fix', el).onclick = () => { api.fixing = true; $('#d-fix-f', el).hidden = false; $('#d-fix-n', el).hidden = false; $('#d-fix', el).hidden = true; setTimeout(() => $('#d-left', el).focus(), 50); };
      $$('#d-w [data-w]', el).forEach((b) => (b.onclick = () => { walletId = b.dataset.w; $$('#d-w button', el).forEach((x) => x.classList.toggle('on', x === b)); }));
      const move = async (txDir) => {
        const n = Math.abs(mv()); if (!n) { toast('Nhập số tiền'); return; }
        if (txDir === 'pay' && n > leftOf(d)) { toast(leftOf(d) > 0 ? `Chỉ còn nợ ${formatVND(leftOf(d))}` : 'Khoản nợ này đã xong'); return; }
        const t = await saveTx({ type: 'debt', amount: n, walletId, debtId: d.id, dir: txDir, flow: debtFlow(d.dir, txDir), date: toLocalISO(new Date()), note: '', source: 'manual' });
        S.lastWallet = walletId; setMeta('lastWallet', walletId);
        api.close(); render(); toast(debtToast(t));
      };
      api.move = move;
      $('#d-pay', el).onclick = () => move('pay'); $('#d-more', el).onclick = () => move('add');
      $('#d-del', el).onclick = async () => {
        if (!window.confirm(hist.length ? 'Xoá khoản nợ này? Các lần trả đã ghi vẫn giữ trong sổ để số dư ví không đổi.' : 'Xoá khoản nợ này?')) return;
        S.debts = S.debts.filter((x) => x.id !== d.id); await saveDebts(); api.close(); render(); toast('Đã xoá khoản nợ');
      };
    },
    async onRight(api) {
      const name = $('#d-name', api.el).value.trim(); if (!name) { toast('Nhập tên người hoặc khoản nợ'); return; }
      // Đã nhập số tiền trả mà bấm Lưu: hiểu là trả nợ (thu nợ) phần đó, trừ hoặc cộng ví đã chọn
      if (!isNew && api.mv && api.mv() && !api.fixing) {
        if (name !== d.name) { d.name = name; await saveDebts(); }
        await api.move('pay'); return;
      }
      const left = Math.abs(api.left());
      if (isNew && !left) { toast('Nhập số còn nợ'); return; }
      const o = d ? { ...d } : { id: uid(), dir, createdAt: Date.now() };
      const fresh = isNew && api.kind === 'new';
      const moves = d ? leftOf(d) - (d.base || 0) : 0;
      o.name = name; o.base = fresh ? 0 : left - moves;
      const i = S.debts.findIndex((x) => x.id === o.id); if (i >= 0) S.debts[i] = o; else S.debts.push(o);
      await saveDebts();
      if (fresh) {
        await saveTx({ type: 'debt', amount: left, walletId: api.walletId, debtId: o.id, dir: 'add', flow: debtFlow(dir, 'add'), date: toLocalISO(new Date()), note: '', source: 'manual' });
        S.lastWallet = api.walletId; setMeta('lastWallet', api.walletId);
      }
      api.close(); render();
      if (isNew) toast(fresh ? `Đã ghi ${dir === 'owe' ? 'vay' : 'cho vay'} ${name} ${formatVND(left)}, ${dir === 'owe' ? 'cộng vào' : 'trừ'} ${wallet(api.walletId).name}` : `Đã ghi ${dir === 'owe' ? 'mình nợ' : 'nợ mình'} ${name} ${formatVND(left)}`);
    },
  });
}
function openDebtTxSheet(t) {
  const d0 = { ...t };
  const d = debt(t.debtId);
  openSheet({
    title: debtTitle(t), left: 'Huỷ', right: 'Xong',
    body: `<div class="card">
      <div class="row">${txIcon(t)}<div class="r-main"><div class="r-title">${esc(d ? d.name : 'Khoản nợ đã xoá')}</div><div class="r-sub">${d ? (leftOf(d) > 0 ? 'Còn nợ ' + formatVND(leftOf(d)) : 'Đã xong') : ''}</div></div></div>
      <div class="field"><label>Số tiền</label>${moneyInput('dt-amt', d0.amount)}</div>
      <div class="field"><label>Thời gian</label><input type="datetime-local" id="dt-date" value="${esc(d0.date)}"></div></div>
      <div class="section-h"><span>${t.flow === 'in' ? 'Vào ví' : 'Từ ví'}</span></div>
      <div class="card"><div class="wallet-pick" id="dt-w">${S.wallets.map((w) => `<button data-w="${w.id}" class="${w.id === d0.walletId ? 'on' : ''}">${w.icon} ${esc(w.name)}</button>`).join('')}</div></div>
      <button class="danger" id="dt-del">Xoá lần ghi này</button>`,
    onMount(el, api) {
      api.amt = bindMoney(el, 'dt-amt');
      $$('#dt-w [data-w]', el).forEach((b) => (b.onclick = () => { d0.walletId = b.dataset.w; $$('#dt-w button', el).forEach((x) => x.classList.toggle('on', x === b)); }));
      $('#dt-del', el).onclick = async () => {
        if (!window.confirm('Xoá lần ghi này? Số nợ và số dư ví trở lại như trước khi ghi.')) return;
        await deleteTx(t.id); api.close(); render(); toast('Đã xoá');
      };
    },
    async onRight(api) {
      d0.amount = Math.abs(api.amt()); if (!d0.amount) { toast('Nhập số tiền'); return; }
      d0.date = ($('#dt-date', api.el).value || d0.date).slice(0, 16);
      if (d && d0.dir === 'pay' && d0.amount - t.amount > leftOf(d)) { toast(`Chỉ còn nợ ${formatVND(leftOf(d))}`); return; }
      await saveTx(d0); api.close(); render(); toast('Đã lưu');
    },
  });
}

function openSavingTxSheet(t) {
  const d = { ...t };
  const g = goal(t.goalId);
  openSheet({
    title: t.dir === 'out' ? 'Rút từ quỹ' : 'Bỏ vào quỹ', left: 'Huỷ', right: 'Xong',
    body: `<div class="card">
      <div class="row"><div class="tx-ic" style="background:#ff5a8a2e">🐷</div><div class="r-main"><div class="r-title">${esc(g ? g.name : 'Quỹ đã xoá')}</div><div class="r-sub">${g ? 'Quỹ đang có ' + formatVND(savedOf(g)) : ''}</div></div></div>
      <div class="field"><label>Số tiền</label>${moneyInput('st-amt', d.amount)}</div>
      <div class="field"><label>Thời gian</label><input type="datetime-local" id="st-date" value="${esc(d.date)}"></div></div>
      <div class="section-h"><span>${t.dir === 'out' ? 'Trả về ví' : 'Lấy từ ví'}</span></div>
      <div class="card"><div class="wallet-pick" id="st-w">${S.wallets.map((w) => `<button data-w="${w.id}" class="${w.id === d.walletId ? 'on' : ''}">${w.icon} ${esc(w.name)}</button>`).join('')}</div></div>
      <button class="danger" id="st-del">Xoá khoản này</button>`,
    onMount(el, api) {
      api.amt = bindMoney(el, 'st-amt');
      $$('#st-w [data-w]', el).forEach((b) => (b.onclick = () => { d.walletId = b.dataset.w; $$('#st-w button', el).forEach((x) => x.classList.toggle('on', x === b)); }));
      $('#st-del', el).onclick = async () => {
        if (!window.confirm('Xoá khoản này? Số tiền trả lại ví như trước khi ghi.')) return;
        await deleteTx(t.id); api.close(); render(); toast('Đã xoá');
      };
    },
    async onRight(api) {
      d.amount = Math.abs(api.amt()); if (!d.amount) { toast('Nhập số tiền'); return; }
      d.date = ($('#st-date', api.el).value || d.date).slice(0, 16);
      if (g && d.dir === 'out' && d.amount - t.amount > savedOf(g)) { toast(`Quỹ chỉ còn ${formatVND(savedOf(g))}`); return; }
      await saveTx(d); api.close(); render(); toast('Đã lưu');
    },
  });
}

// ================= Tự ghi: lãi ví sinh lời, khoản định kỳ =================
let autoRunning = false;
async function runAutomations() {
  if (autoRunning) return 0;
  autoRunning = true;
  const made = [];
  try {
    const today = new Date(), tk = dayKey(today);
    let changed = false;
    for (const r of S.recurring) {
      const res = recurringDue(r, today);
      for (const t of res.txs) if (!S.txs.some((x) => x.id === t.id)) { await db.put('tx', t); S.txs.push(t); made.push(t); }
      if (res.nextMonth !== r.nextMonth) { r.nextMonth = res.nextMonth; changed = true; }
    }
    if (changed) await setMeta('recurring', S.recurring);
    for (const w of S.wallets) {
      if (!w.rate || !w.accruedTo || w.accruedTo >= addDays(tk, -1)) continue;
      const res = accrueInterest(w, S.txs, tk);
      for (const t of res.txs) { await db.put('tx', t); S.txs.push(t); made.push(t); }
      w.accruedTo = res.accruedTo;
      await db.put('wallets', w);
    }
  } catch (e) { /* lần mở sau chạy lại */ }
  finally { autoRunning = false; }
  if (made.length) {
    sortTx();
    const lai = made.filter((t) => t.source === 'interest'), dk = made.filter((t) => t.source === 'recurring');
    const parts = [];
    if (lai.length) parts.push(`lãi ${formatVND(lai.reduce((s, t) => s + t.amount, 0), true)}`);
    if (dk.length) parts.push(`${dk.length} khoản định kỳ`);
    toast('Đã tự ghi ' + parts.join(' và '));
    render();
  }
  return made.length;
}

// ---------- Khoản định kỳ ----------
function recRow(r) {
  const c = cat(r.categoryId), w = wallet(r.walletId);
  const nd = nextRecurringDate(r);
  return `<button class="row" data-rec="${r.id}">${c ? `<div class="tx-ic" style="background:${c.color}2e">${c.icon}</div>` : '<div class="tx-ic unknown">?</div>'}<div class="r-main"><div class="r-title">${esc(r.note || (c ? c.name : 'Khoản định kỳ'))}</div><div class="r-sub">Ngày ${r.day} · ${esc(w ? w.name : '')} · tới ${nd.slice(8, 10)}/${nd.slice(5, 7)}</div></div><div class="r-val num ${r.type === 'income' ? 'pos' : 'neg'}">${formatVND(r.type === 'income' ? r.amount : -r.amount, true)}</div><span class="chev">›</span></button>`;
}
function openRecurringSheet(r) {
  const isNew = !r;
  const d = r ? { ...r } : { id: uid(), type: 'expense', amount: 0, walletId: wallet('agribank') ? 'agribank' : S.lastWallet, categoryId: 'phi', note: '', day: 1 };
  openSheet({
    title: isNew ? 'Khoản định kỳ' : (d.note || 'Khoản định kỳ'), left: 'Huỷ', right: 'Lưu',
    body: `
      <div class="seg" style="display:flex;margin:0 auto 12px;width:max-content" id="rr-seg"><button data-type="expense">Chi</button><button data-type="income">Thu</button></div>
      <div class="card">
        <div class="field"><label>Tên</label><input id="rr-note" value="${esc(d.note)}" placeholder="VD: Phí quản lý tài khoản"></div>
        <div class="field"><label>Số tiền</label>${moneyInput('rr-amt', d.amount)}</div>
        <div class="field"><label>Ngày trong tháng</label><input id="rr-day" inputmode="numeric" value="${d.day}" style="max-width:80px"></div></div>
      <p class="note" style="padding:12px 4px 0">Tới ngày này mỗi tháng app tự ghi. Tháng ít ngày hơn thì ghi vào ngày cuối tháng.${!isNew ? ` Lần tới: ${nextRecurringDate(r).split('-').reverse().join('/')}.` : ''}</p>
      <div class="section-h"><span>Ví</span></div>
      <div class="card"><div class="wallet-pick" id="rr-w">${S.wallets.map((w) => `<button data-w="${w.id}" class="${w.id === d.walletId ? 'on' : ''}">${w.icon} ${esc(w.name)}</button>`).join('')}</div></div>
      <div class="section-h"><span>Danh mục</span></div>
      <div class="card" id="rr-cats"></div>
      ${!isNew ? '<button class="danger" id="rr-del">Xoá khoản định kỳ</button>' : ''}`,
    onMount(el, api) {
      api.amt = bindMoney(el, 'rr-amt');
      const bindCats = () => $$('#rr-cats [data-cat]', el).forEach((b) => (b.onclick = () => { d.categoryId = b.dataset.cat; $$('#rr-cats .cat', el).forEach((x) => x.classList.toggle('on', x === b)); }));
      const setType = (type) => {
        d.type = type;
        $$('#rr-seg button', el).forEach((b) => { const on = b.dataset.type === type; b.classList.remove('on', 'expense', 'income'); if (on) b.classList.add('on', type); });
        if (cat(d.categoryId)?.type !== type) d.categoryId = null;
        $('#rr-cats', el).innerHTML = catGrid(type, d.categoryId); bindCats();
      };
      $$('#rr-seg button', el).forEach((b) => (b.onclick = () => setType(b.dataset.type)));
      setType(d.type);
      $$('#rr-w [data-w]', el).forEach((b) => (b.onclick = () => { d.walletId = b.dataset.w; $$('#rr-w button', el).forEach((x) => x.classList.toggle('on', x === b)); }));
      const del = $('#rr-del', el);
      if (del) del.onclick = async () => {
        if (!window.confirm('Xoá khoản định kỳ này? Các khoản đã ghi trước đó vẫn giữ.')) return;
        S.recurring = S.recurring.filter((x) => x.id !== d.id); await setMeta('recurring', S.recurring); api.close(); render();
      };
    },
    async onRight(api) {
      const el = api.el;
      d.amount = Math.abs(api.amt());
      d.note = $('#rr-note', el).value.trim();
      const day = parseInt($('#rr-day', el).value, 10);
      if (!d.amount) { toast('Nhập số tiền'); return; }
      if (!(day >= 1 && day <= 31)) { toast('Ngày trong tháng từ 1 đến 31'); return; }
      if (!d.categoryId) { toast('Chọn danh mục'); return; }
      if (isNew || day !== r.day) d.nextMonth = firstRecurringMonth(day, new Date());
      d.day = day;
      const i = S.recurring.findIndex((x) => x.id === d.id);
      if (i >= 0) S.recurring[i] = d; else S.recurring.push(d);
      await setMeta('recurring', S.recurring);
      api.close(); render();
      const nd = nextRecurringDate(d);
      if (!(await runAutomations())) toast(`Đã lưu. Lần ghi tới: ${nd.slice(8, 10)}/${nd.slice(5, 7)}`);
    },
  });
}

// ---------- Đối soát số dư ----------
const isLargeDiff = (diff, bal) => Math.abs(diff) > Math.max(50000, Math.abs(bal) * 0.01);
function diffKinds(diff) {
  return diff > 0
    ? [['lai', 'Lãi'], ['transfer', 'Tiền nạp vào chưa ghi'], ['thu-khac', 'Thu khác']]
    : [['phi', 'Phí ngân hàng'], ['transfer', 'Tiền rút ra chưa ghi'], ['khac', 'Chi khác']];
}
function defaultOther(w) {
  const pref = w.rate ? (w.sourceId || (wallet('momo') ? 'momo' : S.lastWallet)) : 'tien-mat';
  return (S.wallets.find((x) => x.id === pref && x.id !== w.id) || S.wallets.find((x) => x.id !== w.id) || {}).id;
}
function diffTx(w, diff, kind, otherId) {
  const base = { amount: Math.abs(diff), date: toLocalISO(new Date()), note: 'Đối soát số dư', party: '', source: 'reconcile' };
  if (kind === 'transfer') return diff > 0 ? { ...base, type: 'transfer', walletId: otherId, toWalletId: w.id } : { ...base, type: 'transfer', walletId: w.id, toWalletId: otherId };
  return { ...base, type: diff > 0 ? 'income' : 'expense', categoryId: kind, walletId: w.id };
}

function openReconcileSheet(w, prefill = null) {
  const appBal = walletBalance(w);
  let real = null, kind = null, other = defaultOther(w), lastDiff = null;
  const result = () => {
    if (real == null) return '';
    const diff = real - appBal;
    if (!diff) return '<p class="ok-note">Khớp với app, không cần ghi gì.</p>';
    const large = isLargeDiff(diff, appBal);
    if (diff !== lastDiff) { kind = large ? null : (diff > 0 ? 'lai' : 'phi'); lastDiff = diff; }
    const kinds = diffKinds(diff);
    if (large) kinds.unshift(kinds.splice(1, 1)[0]);
    return `<div class="rc-diff"><div class="t-label">Chênh lệch</div><div class="d-val num ${diff > 0 ? 'pos' : 'neg'}">${formatVND(diff, true)}</div>
      <div class="d-note">${large ? 'Chênh lớn. Nếu bạn đã nạp hoặc rút mà chưa ghi, chọn dòng chuyển tiền.' : 'Chênh nhỏ, thường là lãi hoặc phí.'}</div></div>
      <div class="section-h"><span>Phần chênh là</span></div>
      <div class="card">${kinds.map(([k, label]) => `<button class="row" data-k="${k}"><div class="r-main"><div class="r-title">${label}</div></div>${kind === k ? '<span class="pos">✓</span>' : ''}</button>`).join('')}</div>
      ${kind === 'transfer' ? `<div class="section-h"><span>${diff > 0 ? 'Từ ví' : 'Sang ví'}</span></div><div class="card"><div class="wallet-pick" id="rc-other">${S.wallets.filter((x) => x.id !== w.id).map((x) => `<button data-w="${x.id}" class="${x.id === other ? 'on' : ''}">${x.icon} ${esc(x.name)}</button>`).join('')}</div></div>` : ''}`;
  };
  openSheet({
    title: 'Đối soát ' + w.name, left: 'Huỷ', right: 'Ghi',
    body: `<div class="card">
        <div class="row"><div class="r-main"><div class="r-title">Số dư trong app</div></div><div class="r-val num">${formatVND(appBal)}</div></div>
        <div class="field"><label>Số dư thật</label>${moneyInput('rc-real', '', 'Gõ số dư')}</div>
        <button class="row" id="rc-scan"><div class="r-main"><div class="r-title" style="color:var(--accent)">Quét ảnh số dư</div><div class="r-sub">Ảnh chụp màn hình số dư trong MoMo hoặc Agribank</div></div><span class="chev">›</span></button>
        <div class="rc-cands" id="rc-cands" hidden></div></div>
      <div id="rc-result"></div>`,
    onMount(el, api) {
      const get = bindMoney(el, 'rc-real');
      const input = $('#rc-real', el);
      const draw = () => {
        $('#rc-result', el).innerHTML = result();
        $$('#rc-result [data-k]', el).forEach((b) => (b.onclick = () => { kind = b.dataset.k; draw(); }));
        $$('#rc-other [data-w]', el).forEach((b) => (b.onclick = () => { other = b.dataset.w; draw(); }));
      };
      api.draw = draw;
      input.addEventListener('input', () => { real = input.value.trim() ? get() : null; draw(); });
      if (prefill != null) { input.value = Math.round(prefill).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.'); input.dispatchEvent(new Event('input')); }
      $('#rc-scan', el).onclick = () => {
        const f = $('#file-scan'); f.value = '';
        f.onchange = async () => {
          const file = f.files[0]; if (!file) return;
          const box = $('#rc-cands', el); box.hidden = false; box.innerHTML = '<span class="muted">Đang đọc ảnh…</span>';
          try {
            const { ocrImage } = await import('./scan.js');
            const text = await ocrImage(file);
            const cands = balanceCandidates(text);
            if (!cands.length) { box.innerHTML = '<span class="muted">Không thấy số tiền trong ảnh, bạn gõ tay giúp.</span>'; return; }
            box.innerHTML = cands.map((n, i) => `<button class="chip ${i === 0 ? 'on' : ''}" data-amt="${n}"><span class="num">${formatVND(n)}</span></button>`).join('');
            const pick = (n) => { input.value = n.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.'); real = n; $$('#rc-cands .chip', el).forEach((c) => c.classList.toggle('on', +c.dataset.amt === n)); draw(); };
            $$('#rc-cands [data-amt]', el).forEach((c) => (c.onclick = () => pick(+c.dataset.amt)));
            pick(cands[0]);
          } catch (e) { box.innerHTML = '<span class="muted">Không đọc được ảnh, bạn gõ tay giúp.</span>'; }
        };
        f.click();
      };
    },
    async onRight(api) {
      if (real == null) { toast('Nhập số dư thật'); return; }
      const diff = real - appBal;
      if (!diff) { api.close(); toast('Số dư đã khớp'); return; }
      if (!kind) { toast('Chọn phần chênh là gì'); return; }
      if (kind === 'transfer' && !other) { toast('Chọn ví'); return; }
      const t = await saveTx(diffTx(w, diff, kind, other));
      api.close(); render();
      toast(`Đã ghi ${formatVND(t.type === 'transfer' ? t.amount : signed(t), t.type !== 'transfer')}. Số dư ${w.name} giờ là ${formatVND(walletBalance(w))}`);
    },
  });
}

// ---------- Quét ảnh màn hình số dư (Trung Tâm Tài Chính của MoMo) ----------
function startBalanceScan() {
  const f = $('#file-scan'); f.value = ''; f.multiple = false;
  f.onchange = async () => {
    const file = f.files[0]; if (!file) return;
    const prog = openSheet({ title: 'Đang đọc ảnh', left: 'Huỷ', body: `<div class="progress-ocr"><div class="spinner"></div><div id="ocr-msg">Đang mở bộ đọc chữ…</div></div>` });
    let cancelled = false; const origClose = prog.close; prog.close = () => { cancelled = true; origClose(); };
    try {
      const { ocrImage, ocrImageStrips } = await import('./scan.js');
      const progress = (m) => { const el = $('#ocr-msg', prog.el); if (!el) return; if (m.status === 'recognizing text') el.textContent = 'Đang đọc số dư…'; else if (/load/.test(m.status)) el.textContent = 'Lần đầu cần tải bộ đọc chữ (khoảng 5MB)…'; };
      let text = await ocrImage(file, progress);
      if (cancelled) return;
      let rows = parseBalanceScreen(text);
      if (rows.length < 2) {
        const el = $('#ocr-msg', prog.el); if (el) el.textContent = 'Đọc kỹ lại lần nữa…';
        const t2 = await ocrImageStrips(file, progress);
        if (cancelled) return;
        const r2 = parseBalanceScreen(t2);
        if (r2.length > rows.length) { rows = r2; text = t2; }
      }
      origClose();
      if (!rows.length) {
        openSheet({ title: 'Chưa thấy số dư', left: 'Đóng', body: `<p class="note" style="padding:0 2px">Ảnh này không thấy dòng tài khoản kèm số dư. Bạn thử chụp màn hình Trung Tâm Tài Chính trong MoMo, hoặc mở từng ví và bấm Đối soát số dư.</p><div class="raw">${esc(text || '(trống)')}</div>` });
        return;
      }
      openBalanceScanSheet(rows);
    } catch (e) { origClose(); toast('Không đọc được ảnh: ' + (e.message || e)); }
  };
  f.click();
}

function prettyWalletName(label) {
  const n = stripVN(label).replace(/\s+/g, ' ').trim();
  if (/cac tai san con lai/.test(n)) return 'Tài sản khác (MoMo)';
  if (/^vi ?momo$/.test(n)) return 'MoMo';
  if (/tui than tai/.test(n)) return 'Túi Thần Tài';
  return label.charAt(0).toUpperCase() + label.slice(1);
}
function openBalanceScanSheet(found) {
  const rows = found.map((r) => ({ ...r, map: matchWallet(r.label, S.wallets) || 'new' }));
  const kinds = {}, others = {};
  let pairOff = false;
  // Tính trước: số dư trong app, phần chênh, cặp nạp/rút chưa ghi giữa hai ví trong ảnh, phần chênh còn lại của từng ví.
  const plan = () => {
    const live = rows.map((r) => {
      const w = r.map !== 'new' && r.map !== 'skip' ? wallet(r.map) : null;
      const bal = w && w.balanceSet ? walletBalance(w) : null;
      return { r, w, bal, diff: bal == null ? 0 : r.amount - bal };
    });
    let pair = null;
    const big = live.filter((x) => x.diff && isLargeDiff(x.diff, x.bal));
    const pos = big.filter((x) => x.diff > 0).sort((a, b) => b.diff - a.diff)[0];
    const neg = big.filter((x) => x.diff < 0).sort((a, b) => a.diff - b.diff)[0];
    if (pos && neg) pair = { from: neg, to: pos, amount: Math.min(pos.diff, -neg.diff) };
    for (const x of live) {
      x.res = x.diff - (pair && !pairOff ? (x === pair.to ? pair.amount : x === pair.from ? -pair.amount : 0) : 0);
      x.key = x.r.map + (x.res > 0 ? '+' : '-');
      x.kind = kinds[x.key] !== undefined ? kinds[x.key] : x.res && !isLargeDiff(x.res, x.bal) ? (x.res > 0 ? 'lai' : 'phi') : null;
      x.other = others[x.r.map] || (x.w ? defaultOther(x.w) : null);
    }
    return { live, pair };
  };
  const rowHtml = (x, i) => {
    const { r, w, bal, res } = x;
    let st;
    if (r.map === 'skip') st = 'Không ghi dòng này.';
    else if (r.map === 'new') st = `Sẽ tạo ví mới “${esc(prettyWalletName(r.label))}” với số dư này.`;
    else if (bal == null) st = 'Ví chưa có số dư trong app, lấy số này làm số dư.';
    else if (!x.diff) st = 'Khớp với app.';
    else st = `Trong app ${formatVND(bal)}.${res ? ` Còn chênh <b class="${res > 0 ? 'pos' : 'neg'}">${formatVND(res, true)}</b>.` : ''}${res && isLargeDiff(res, bal) && x.kind !== 'transfer' ? ' Chênh lớn, nếu đã nạp hoặc rút mà chưa ghi thì chọn dòng chuyển tiền.' : ''}`;
    const walletOpts = S.wallets.map((o) => `<option value="${o.id}" ${o.id === r.map ? 'selected' : ''}>${esc(o.name)}</option>`).join('')
      + `<option value="new" ${r.map === 'new' ? 'selected' : ''}>Tạo ví mới</option><option value="skip" ${r.map === 'skip' ? 'selected' : ''}>Bỏ qua</option>`;
    const kindRow = res ? `<div class="field"><label>Phần chênh là</label><select data-i="${i}" data-f="kind"><option value="" ${!x.kind ? 'selected' : ''}>Chọn…</option>${diffKinds(res).map(([k, l]) => `<option value="${k}" ${x.kind === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div>` : '';
    const otherRow = res && x.kind === 'transfer' ? `<div class="field"><label>${res > 0 ? 'Từ ví' : 'Sang ví'}</label><select data-i="${i}" data-f="other">${S.wallets.filter((o) => o.id !== r.map).map((o) => `<option value="${o.id}" ${o.id === x.other ? 'selected' : ''}>${esc(o.name)}</option>`).join('')}</select></div>` : '';
    return `<div class="section-h"><span>${esc(w ? w.name : prettyWalletName(r.label))}</span>${r.hint ? `<span>${esc(r.hint)}</span>` : ''}</div><div class="card">
      <div class="field"><label>Số dư đọc được</label>${moneyInput('bs-amt-' + i, r.amount)}</div>
      <div class="field"><label>Ví trong app</label><select data-i="${i}" data-f="map">${walletOpts}</select></div>
      ${kindRow}${otherRow}
      <div class="row"><div class="r-main"><div class="r-sub wrap">${st}</div></div></div></div>`;
  };
  const pairHtml = (pair) => !pair ? '' : `<div class="card pair-card"><div class="row"><div class="r-main"><div class="r-title">Có vẻ đã chuyển ${formatVND(pair.amount)} từ ${esc(pair.from.w.name)} sang ${esc(pair.to.w.name)} mà chưa ghi</div><div class="r-sub wrap">${pairOff ? 'Đang để từng ví tự ghi phần chênh.' : 'App ghi một khoản chuyển ví, không tính là thu hay chi.'}</div></div></div>
    <div class="field"><label>Ghi phần này là</label><select id="bs-pair"><option value="on" ${pairOff ? '' : 'selected'}>Chuyển giữa 2 ví</option><option value="off" ${pairOff ? 'selected' : ''}>Tự chọn từng ví</option></select></div></div>`;
  openSheet({
    title: 'Số dư từ ảnh', left: 'Huỷ', right: 'Lưu',
    body: `<p class="note" style="padding:0 4px 4px">Xem lại số đọc được rồi bấm Lưu. Hạn mức trả sau, vay, thẻ tín dụng không phải tiền đang có nên app bỏ qua.</p><div id="bs-pairs"></div><div id="bs-rows"></div>`,
    onMount(el) {
      const draw = () => {
        const { live, pair } = plan();
        $('#bs-pairs', el).innerHTML = pairHtml(pair);
        $('#bs-rows', el).innerHTML = live.map(rowHtml).join('');
        rows.forEach((r, i) => {
          const get = bindMoney(el, 'bs-amt-' + i);
          $('#bs-amt-' + i, el).addEventListener('change', () => { r.amount = Math.abs(get()); draw(); });
        });
        $$('#bs-rows select', el).forEach((s) => (s.onchange = () => {
          const x = live[+s.dataset.i];
          if (s.dataset.f === 'map') x.r.map = s.value;
          else if (s.dataset.f === 'kind') kinds[x.key] = s.value || null;
          else others[x.r.map] = s.value;
          draw();
        }));
        if ($('#bs-pair', el)) $('#bs-pair', el).onchange = (e) => { pairOff = e.target.value === 'off'; draw(); };
      };
      draw();
    },
    async onRight(api) {
      $$('#bs-rows input', api.el).forEach((i) => i.dispatchEvent(new Event('change')));
      const { live, pair } = plan();
      for (const x of live) if (x.r.map !== 'skip' && x.res && !x.kind) { toast(`Chọn phần chênh của ${x.w.name}`); return; }
      let nWallets = 0, nTx = 0, newSaving = null;
      for (const x of live) {
        const r = x.r;
        if (r.map === 'skip') continue;
        if (r.map === 'new') {
          const saving = /tui than tai/.test(stripVN(r.label));
          const o = { id: uid(), name: prettyWalletName(r.label), icon: saving ? '💰' : '🗂️', color: saving ? '#ffb020' : '#7c8a9e', order: S.wallets.length, opening: r.amount, balanceSet: true };
          await db.put('wallets', o); S.wallets.push(o); nWallets++;
          if (saving) newSaving = o;
        } else if (x.bal == null) {
          const net = walletBalance(x.w) - (x.w.opening || 0);
          const o = { ...x.w, opening: r.amount - net, balanceSet: true };
          await db.put('wallets', o); S.wallets[S.wallets.findIndex((y) => y.id === o.id)] = o; nWallets++;
        } else if (x.diff) nWallets++;
      }
      if (pair && !pairOff) {
        await saveTx({ type: 'transfer', amount: pair.amount, walletId: pair.from.w.id, toWalletId: pair.to.w.id, date: toLocalISO(new Date()), note: 'Đối soát số dư', party: '', source: 'reconcile' });
        nTx++;
      }
      for (const x of live) {
        if (x.r.map === 'skip' || x.bal == null || !x.res) continue;
        await saveTx(diffTx(x.w, x.res, x.kind, x.other)); nTx++;
      }
      api.close(); render();
      toast(`Đã cập nhật ${nWallets} ví${nTx ? `, ghi ${nTx} khoản chênh` : ''}`);
      if (newSaving) setTimeout(() => { openWalletSheet(newSaving); toast('Nhập lãi suất năm để app tự cộng lãi mỗi ngày'); }, 400);
    },
  });
}

// ================= Tab Tiện ích =================

async function doExport() {
  const data = await exportAll();
  const name = `chitieu-${dayKey(new Date())}.json`;
  const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
  const file = new File([blob], name, { type: 'application/json' });
  try {
    if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: name }); return; }
  } catch (e) { if (e.name === 'AbortError') return; }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

function openCatSheet() {
  let type = 'expense';
  openSheet({
    title: 'Thêm danh mục', left: 'Huỷ', right: 'Lưu',
    body: `<div class="seg" style="display:flex;margin:0 auto 12px;width:max-content" id="nc-seg"><button data-type="expense" class="on expense">Chi</button><button data-type="income">Thu</button></div>
      <div class="card"><div class="field"><label>Tên</label><input id="nc-name" placeholder="VD: Cà phê"></div><div class="field"><label>Biểu tượng</label><input id="nc-icon" value="🏷️" style="max-width:80px"></div><div class="field"><label>Từ khoá tự nhận</label><input id="nc-kw" placeholder="cafe, highlands"></div></div>
      <p class="note" style="padding:12px 4px">Gõ ghi chú có từ khoá này, app tự xếp vào danh mục mới.</p>`,
    onMount(el) { $$('#nc-seg button', el).forEach((b) => (b.onclick = () => { type = b.dataset.type; $$('#nc-seg button', el).forEach((x) => { const on = x === b; x.classList.toggle('on', on); x.classList.toggle('expense', on && type === 'expense'); x.classList.toggle('income', on && type === 'income'); }); })); },
    async onRight(api) {
      const el = api.el; const name = $('#nc-name', el).value.trim(); if (!name) { toast('Nhập tên'); return; }
      const kw = $('#nc-kw', el).value.split(',').map((s) => ruleKey(s)).filter(Boolean);
      const palette = ['#ff7a45', '#34c759', '#3b8cff', '#d84aa6', '#ffb020', '#8e6bf5', '#2bb3a3', '#ff5a8a'];
      const c = { id: uid(), type, name, icon: $('#nc-icon', el).value.trim() || '🏷️', color: palette[S.cats.length % palette.length], kw, order: S.cats.length };
      await db.put('categories', c); S.cats.push(c); api.close(); render(); toast('Đã thêm danh mục');
    },
  });
}

function openRulesSheet() {
  const entries = Object.entries(S.rules);
  openSheet({
    title: 'Đã nhớ danh mục', left: 'Đóng',
    body: entries.length ? `<div class="card">${entries.map(([k, id]) => { const c = cat(id); return `<div class="row"><div class="r-main"><div class="r-title" style="font-weight:500;text-transform:uppercase;font-size:14px">${esc(k)}</div><div class="r-sub">${c ? c.icon + ' ' + esc(c.name) : ''}</div></div><button class="pill-btn" data-rm="${esc(k)}">Bỏ</button></div>`; }).join('')}</div>` : '<div class="empty">Chưa nhớ gì. Sửa danh mục của một khoản là app nhớ nội dung hoặc người nhận đó, lần sau tự xếp đúng.</div>',
    onMount(el, api) { $$('[data-rm]', el).forEach((b) => (b.onclick = async () => { delete S.rules[b.dataset.rm]; await setMeta('rules', S.rules); b.closest('.row').remove(); })); },
  });
}

// ================= Ngân sách tháng =================
// Mỗi ngân sách gắn với 1 danh mục chi, hạn mức tính theo tháng dương lịch.
function monthKey(d = new Date()) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; }
function spentIn(catId, month) {
  let s = 0;
  for (const t of S.txs) if (t.type === 'expense' && t.categoryId === catId && t.date.startsWith(month)) s += t.amount;
  return s;
}
function budgetInfo(b, month = monthKey()) {
  const spent = spentIn(b.catId, month);
  const left = b.limit - spent;
  const pct = b.limit ? spent / b.limit : 0;
  return { spent, left, pct, level: pct >= 1 ? 'over' : pct >= 0.8 ? 'near' : 'ok' };
}
const LEVEL_COLOR = { ok: 'var(--income)', near: 'var(--warn)', over: 'var(--expense)' };
function budgetRow(b, compact = false) {
  const c = cat(b.catId); if (!c) return '';
  const i = budgetInfo(b);
  const sub = i.left >= 0 ? `Đã chi ${formatVND(i.spent)} · còn ${formatVND(i.left)}` : `Đã chi ${formatVND(i.spent)} · vượt ${formatVND(-i.left)}`;
  return `<button class="row budget ${compact ? 'compact' : ''}" data-budget="${b.id}"><div class="tx-ic" style="background:${c.color}2e">${c.icon}</div>
    <div class="r-main"><div class="b-top"><span class="r-title">${esc(c.name)}</span><span class="b-limit num ${i.level === 'over' ? 'neg' : ''}">${compact ? `${formatShort(i.spent)} / ${formatShort(b.limit)}` : formatVND(b.limit)}</span></div>
    ${compact ? '' : `<div class="r-sub ${i.level === 'ok' ? '' : i.level === 'near' ? 'warn' : 'neg'}">${sub}</div>`}
    <div class="progress"><i style="width:${Math.min(100, Math.round(i.pct * 100))}%;background:${LEVEL_COLOR[i.level]}"></i></div></div></button>`;
}
/** Câu báo ngân sách sau khi ghi một khoản chi. */
function budgetNote(t) {
  if (!t || t.type !== 'expense' || !t.categoryId || !t.amount) return '';
  const b = S.budgets.find((x) => x.catId === t.categoryId);
  if (!b || !t.date.startsWith(monthKey())) return '';
  const i = budgetInfo(b);
  const name = cat(b.catId)?.name || '';
  return i.left >= 0 ? ` · ${name} còn ${formatVND(i.left)}` : ` · ${name} vượt ${formatVND(-i.left)}`;
}
async function saveBudgets() { await setMeta('budgets', S.budgets); }

function openBudgetSheet(b) {
  const isNew = !b;
  const d = b ? { ...b } : { id: uid(), catId: null, limit: 0 };
  const used = new Set(S.budgets.filter((x) => x.id !== d.id).map((x) => x.catId));
  const grid = () => `<div class="cat-grid">${S.cats.filter((c) => c.type === 'expense' && !used.has(c.id)).map((c) => `<button class="cat ${c.id === d.catId ? 'on' : ''}" data-cat="${c.id}"><div class="tx-ic" style="background:${c.color}33">${c.icon}</div><span>${esc(c.name)}</span></button>`).join('')}</div>`;
  openSheet({
    title: isNew ? 'Thêm ngân sách' : 'Sửa ngân sách', left: 'Huỷ', right: 'Lưu',
    body: `<div class="section-h"><span>Hạn mức mỗi tháng</span></div>
      <div class="amount-box" id="bg-box"><input id="bg-limit" inputmode="text" autocomplete="off" placeholder="VD: 3tr" value="${d.limit ? d.limit.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.') : ''}"></div>
      <p class="note" id="bg-hint" style="padding:8px 4px 0;text-align:center">Gõ 3tr, 500k hoặc 3.000.000</p>
      <div class="section-h"><span>Danh mục</span></div>
      <div class="card" id="bg-cats">${grid()}</div>
      ${isNew ? '' : '<button class="danger" id="bg-del">Xoá ngân sách này</button>'}`,
    onMount(el, api) {
      const inp = $('#bg-limit', el), hint = $('#bg-hint', el);
      inp.style.width = '100%'; inp.style.textAlign = 'center';
      const read = () => {
        const v = inp.value.trim();
        if (!v) return 0;
        if (/^[\d.]+$/.test(v) && v.replace(/\./g, '').length >= 4) return parseInt(v.replace(/\./g, ''), 10);
        const p = parseQuick(v, { categories: S.cats, rules: {} });
        return p ? p.amount : 0;
      };
      inp.oninput = () => { const n = read(); d.limit = n; hint.textContent = n ? formatVND(n) + ' mỗi tháng' : 'Gõ 3tr, 500k hoặc 3.000.000'; };
      $$('#bg-cats [data-cat]', el).forEach((x) => (x.onclick = () => { d.catId = x.dataset.cat; $$('#bg-cats .cat', el).forEach((y) => y.classList.toggle('on', y === x)); }));
      api.read = read;
      const del = $('#bg-del', el);
      if (del) del.onclick = async () => {
        if (!window.confirm('Xoá ngân sách này?')) return;
        S.budgets = S.budgets.filter((x) => x.id !== d.id); await saveBudgets(); api.close(); render(); toast('Đã xoá ngân sách');
      };
    },
    async onRight(api) {
      d.limit = api.read();
      if (!d.limit) { toast('Nhập hạn mức, ví dụ 3tr'); return; }
      if (!d.catId) { toast('Chọn danh mục'); return; }
      const i = S.budgets.findIndex((x) => x.id === d.id);
      if (i >= 0) S.budgets[i] = d; else S.budgets.push(d);
      await saveBudgets(); api.close(); render();
      toast(`${cat(d.catId).name}: ${formatVND(d.limit)} mỗi tháng`);
    },
  });
}

// ================= Hộp thư Siri =================
let pulling = false;
const REMINDER_RE = /ghi chi tieu hom nay|nho ghi chi tieu|ghi so chi tieu/;
function isReminderText(text) { return REMINDER_RE.test(stripVN(String(text || '')).toLowerCase().replace(/\s+/g, ' ')); }
function openPendingSheet() {
  const row = (x) => `<div class="row pend" data-pend="${esc(x.id)}"><div class="tx-ic unknown">🎙</div><div class="r-main" data-pe="${esc(x.id)}"><div class="r-title">${esc(x.text)}</div><div class="r-sub">${(() => { const d = new Date(x.created); return `${pad(d.getHours())}:${pad(d.getMinutes())} ${d.getDate()}/${d.getMonth() + 1}`; })()} · bấm để nhập tiền</div></div><button class="pill-btn" data-pdrop="${esc(x.id)}">Bỏ</button></div>`;
  openSheet({
    title: 'Chưa có số tiền', left: 'Đóng',
    body: `<p class="note" style="padding:0 4px 10px">Siri gửi về những câu này nhưng không có số tiền nên app chưa ghi vào sổ. Bấm vào câu để nhập số tiền, hoặc bấm Bỏ.</p><div class="card" id="pend-list">${S.siriPending.map(row).join('')}</div>`,
    onMount(el, api) {
      const drop = async (id) => { S.siriPending = S.siriPending.filter((x) => x.id !== id); await setMeta('siriPending', S.siriPending); };
      const bind = () => {
        $$('[data-pdrop]', el).forEach((b) => (b.onclick = async () => { await drop(b.dataset.pdrop); if (!S.siriPending.length) { api.close(); render(); return; } $('#pend-list', el).innerHTML = S.siriPending.map(row).join(''); bind(); render(); }));
        $$('[data-pe]', el).forEach((b) => (b.onclick = () => {
          const x = S.siriPending.find((y) => y.id === b.dataset.pe); if (!x) return;
          openTxSheet({ type: 'expense', amount: 0, walletId: x.walletId || S.lastWallet, date: toLocalISO(new Date(x.created)), note: x.text, party: '', source: 'siri', raw: x.text }, { isNew: true,
            async afterSave() { await drop(x.id); if (!S.siriPending.length) api.close(); else { $('#pend-list', el).innerHTML = S.siriPending.map(row).join(''); bind(); } render(); } });
        }));
      };
      bind();
    },
  });
}

// ---------- Tự ghi từ thông báo Agribank, MoMo (bản 2.7) ----------
// Phím tắt "Khi nhận thông báo" gửi "TB Agribank: ..." hoặc "TB MoMo: ..." vào hộp thư GitHub như câu nói với Siri.
const TB_NAME = { agribank: 'Agribank', momo: 'MoMo' }; // nhật ký cũ (trước bản 3.2) lưu mã ví
const tbName = (app) => TB_NAME[app] || app;
const NEAR_MIN = 20;
function tbWallet(app) { return wallet(app) ? app : matchWallet(app, S.wallets); }
function tbLog(entry) { S.tbLog.unshift(entry); S.tbLog = S.tbLog.slice(0, 40); }
/** Ghi một thông báo. Trả true khi có khoản mới hoặc gộp thành chuyển ví. */
async function handleNotice(it, id) {
  const p = parseBankNotice(it.text, { now: new Date(it.created) });
  const base = { id, at: it.created, app: p.app, text: p.skip === 'otp' ? '' : p.body };
  const name = tbName(p.app);
  if (!p.ok && ['promo', 'weak', 'noamount'].includes(p.skip)) {
    // quảng cáo, tin không phải giao dịch: không vào nhật ký chính, chỉ giữ ở mục Đã bỏ qua
    S.tbIgnored.unshift({ id, at: it.created, app: p.app, text: p.body, why: p.skip });
    S.tbIgnored = S.tbIgnored.slice(0, 30);
    S.tbDirty = true;
    return false;
  }
  if (!p.ok) {
    tbLog({ ...base, kind: 'skip', msg: p.skip === 'otp' ? 'Thông báo mã OTP, app không giữ chữ' : p.skip === 'noamount' ? 'Không có số tiền, bỏ qua' : 'Có số tiền nhưng không rõ tiền vào hay ra, chưa ghi' });
    return false;
  }
  const wid = tbWallet(p.app);
  if (!wid) { tbLog({ ...base, kind: 'skip', msg: `Chưa có ví ${name} trong app` }); return false; }
  const sign = p.dir === 'in' ? 1 : -1;
  const T = p.date.getTime();
  const near = (t) => Math.abs(Date.parse(t.date) - T) <= NEAR_MIN * 60000 || Math.abs((t.createdAt || 0) - it.created) <= NEAR_MIN * 60000;
  // Đã ghi tay (hoặc nút Nạp Túi Thần Tài) đúng số tiền, đúng ví, gần giờ đó: không ghi lại
  // Hai thông báo giống hệt nhau trong vài phút là iPhone chạy trùng; còn khoản ghi tay thì so trong 20 phút
  const dup = S.txs.find((t) => effectOn(t, wid) === sign * p.amount && (t.source === 'tb' ? t.raw === p.body && Math.abs((t.createdAt || 0) - it.created) <= 3 * 60000 : near(t)));
  if (dup) { tbLog({ ...base, kind: 'dup', msg: `Trùng với khoản đã có: ${dup.note || cat(dup.categoryId).name || 'chuyển ví'}`, txId: dup.id }); return false; }
  const when = toLocalISO(p.date);
  const ttt = p.ttt ? S.wallets.find((x) => x.rate && x.id !== wid) : null;
  if (ttt) {
    const t = { id, createdAt: it.created, type: 'transfer', amount: p.amount, walletId: sign < 0 ? wid : ttt.id, toWalletId: sign < 0 ? ttt.id : wid,
      date: when, note: sign < 0 ? 'Nạp Túi Thần Tài' : 'Rút từ Túi Thần Tài', party: '', source: 'tb', raw: p.body };
    await db.put('tx', t); S.txs.push(t); S._bal = null;
    tbLog({ ...base, kind: 'ok', msg: `Ghi chuyển ví ${formatShort(p.amount)} ${sign < 0 ? wallet(wid).name + ' → ' + ttt.name : ttt.name + ' → ' + wallet(wid).name}`, txId: id });
    return true;
  }
  // Tiền ra ở ví này, tiền vào ở ví kia (vd Agribank → MoMo) cùng số tiền, gần giờ: gộp thành một lần chuyển ví
  const mate = S.txs.find((t) => t.source === 'tb' && (t.type === 'income' || t.type === 'expense') && t.walletId !== wid && t.amount === p.amount && (t.type === 'income') === (sign < 0) && near(t));
  if (mate) {
    const from = sign < 0 ? wid : mate.walletId, to = sign < 0 ? mate.walletId : wid;
    Object.assign(mate, { type: 'transfer', walletId: from, toWalletId: to, note: 'Chuyển ví (từ thông báo)' });
    delete mate.categoryId;
    await db.put('tx', mate); S._bal = null;
    tbLog({ ...base, kind: 'ok', msg: `Gộp thành chuyển ví ${formatShort(p.amount)} ${wallet(from).name} → ${wallet(to).name}`, txId: mate.id });
    const old = S.tbLog.find((x) => x.txId === mate.id && x.id !== id); if (old) old.msg = `Đã gộp với thông báo ${name} thành chuyển ví`;
    checkNoticeBalance(p, wid, base);
    return true;
  }
  const type = sign > 0 ? 'income' : 'expense';
  const sameP = p.party && p.content && stripVN(p.content).toLowerCase().includes(stripVN(p.party).toLowerCase());
  const note = (sameP ? p.content : [p.party, p.content].filter(Boolean).join(' · ')) || p.desc || `${type === 'income' ? 'Tiền vào' : 'Tiền ra'} ${name}`;
  const key = [p.party, p.content].filter(Boolean).join(' ') || p.desc || '';
  const categoryId = (key && (matchRule(p.party, S.rules, type, S.cats) || matchRule(key, S.rules, type, S.cats) || guessCategory(key, type, { categories: S.cats, rules: S.rules }))) || (type === 'income' ? 'thu-khac' : 'khac');
  const t = { id, createdAt: it.created, type, amount: p.amount, categoryId: cat(categoryId) ? categoryId : (type === 'income' ? 'thu-khac' : 'khac'), walletId: wid,
    date: when, note, party: '', source: 'tb', raw: p.body };
  await db.put('tx', t); S.txs.push(t); S._bal = null;
  tbLog({ ...base, kind: 'ok', msg: `Ghi ${type === 'income' ? '+' : '−'}${formatShort(p.amount)} ${cat(t.categoryId).name} vào ${wallet(wid).name}`, txId: id });
  checkNoticeBalance(p, wid, base);
  return true;
}
/** Thông báo có số dư thì so với số app đang tính ở thời điểm đó. Lệch thì hiện ở Tổng quan để đối soát. */
function checkNoticeBalance(p, wid, base) {
  if (p.balance == null) return;
  const w = wallet(wid);
  const T = p.date.getTime();
  const later = S.txs.reduce((s, t) => s + (Date.parse(t.date) > T ? effectOn(t, wid) : 0), 0);
  const appBal = walletBalance(w) - later;
  const e = S.tbLog[0];
  if (e && e.id === base.id) { e.bal = p.balance; e.appBal = appBal; e.walletId = wid; e.balOff = appBal !== p.balance; }
}
function tbMismatch() {
  const seen = new Set();
  for (const e of S.tbLog) {
    if (e.bal == null || seen.has(e.walletId)) continue;
    seen.add(e.walletId);
    if (e.balOff && !e.balDone && wallet(e.walletId)) return e;
  }
  return null;
}
function openNoticeSheet() {
  const fmtT = (ms) => { const d = new Date(ms); return `${pad(d.getHours())}:${pad(d.getMinutes())} ${d.getDate()}/${d.getMonth() + 1}`; };
  const row = (e) => `<div class="row tb-row"><div class="tx-ic ${e.kind === 'ok' ? 'tb-ok' : 'unknown'}">${e.kind === 'ok' ? '✓' : e.kind === 'dup' ? '=' : '·'}</div><div class="r-main">
      <div class="r-title wrap">${esc(e.msg)}</div>
      <div class="r-sub">${esc(tbName(e.app) || '')} · ${fmtT(e.at)}${e.bal != null ? ` · báo số dư ${formatVND(e.bal)}${e.balOff ? `, app tính ${formatVND(e.appBal)}` : ', khớp app'}` : ''}</div>
      ${e.text ? `<div class="r-sub tb-raw">${esc(e.text)}</div>` : ''}</div></div>`;
  const mask = (x) => String(x || '').replace(/\d{6,}/g, (m) => '•••' + m.slice(-3));
  openSheet({
    title: 'Ghi từ thông báo', left: 'Xong',
    body: `<div class="card"><p class="note" style="padding-top:16px">Mỗi khi app ngân hàng hoặc ví điện tử báo tiền vào, tiền ra trên iPhone, Phím tắt gửi chữ của thông báo vào kho GitHub riêng của bạn (cùng kho với Ghi bằng Siri). Mở Chi Tiêu là khoản đó vào sổ. Cần iOS 27 trở lên.</p>
        <p class="note">App ngân hàng phải bật thông báo biến động số dư. Một số ngân hàng thu phí cho dịch vụ này.</p></div>
      <div class="section-h"><span>Cài cho từng app</span></div>
      <div class="card"><p class="note" style="padding-top:16px">Mỗi app ngân hàng hoặc ví là một phím tắt riêng. Chữ TB cho từng ví của bạn, bấm để chép:</p>
      <div class="tb-tags">${S.wallets.filter((w) => w.id !== 'tien-mat' && !w.rate).map((w) => `<button data-copy="TB ${esc(w.name)}:">TB ${esc(w.name)}:</button>`).join('') || '<span class="muted">Thêm ví ngân hàng hoặc ví điện tử ở Tài chính trước.</span>'}</div>
      <ol class="steps">
        <li>Làm phím tắt <b>Ghi chi</b> trước (Tiện ích → Ghi bằng Siri) nếu chưa có.</li>
        <li>Mở app <b>Phím tắt</b>, giữ ngón tay trên <b>Ghi chi</b>, chọn <b>Nhân bản</b>. Đổi tên bản mới thành <b>TB</b> và tên ví, vd <b>TB MoMo</b>.</li>
        <li>Xoá tác vụ <b>Đọc chính tả văn bản</b> và <b>Đọc văn bản</b>.</li>
        <li>Thêm khối <b>Khi tôi nhận được thông báo từ</b>, chọn app của ví đó, kéo khối lên trên cùng. Tắt <b>Xác nhận trước khi chạy</b>.</li>
        <li>Không bắt buộc: trong khối đó có thể thêm bộ lọc theo nội dung thông báo, vd chỉ chạy khi có chữ <b>số dư</b>. Chỉ lọc cho ngân hàng luôn ghi số dư trong thông báo; ví điện tử thường không ghi, lọc sẽ sót khoản.</li>
        <li>Ngay dưới khối đó, thêm tác vụ <b>Văn bản</b>: dán chữ <b>TB tên ví:</b> đã chép ở trên, cách một khoảng, rồi chèn biến <b>Đầu vào phím tắt</b>.</li>
        <li>Ở tác vụ <b>Lấy nội dung của URL</b>, trường <b>title</b>: xoá biến cũ, chọn biến <b>Văn bản</b>.</li>
        <li>Làm lại từ bước 2 cho từng app khác bạn dùng.</li>
      </ol>
      <p class="note">Tên ví sau chữ TB phải giống tên ví trong Chi Tiêu, app mới biết tiền vào ví nào.</p>
      <p class="note">iOS cũ không có khối thông báo trong phím tắt: vào tab <b>Tự động hoá</b> → <b>+</b> → <b>Thông báo</b>, chọn app, tắt Xác nhận trước khi chạy. Thêm tác vụ <b>Văn bản</b> như bước 5, rồi <b>Chạy phím tắt</b> chọn bản nhân bản Ghi chi (đã xoá hai tác vụ đọc, trường title chọn biến <b>Đầu vào phím tắt</b>), đầu vào là biến Văn bản.</p>
      <p class="note">Chuyển giữa hai ví của bạn (vd ngân hàng sang ví điện tử): hai thông báo cùng số tiền được gộp thành một lần chuyển ví. Đã ghi tay rồi thì thông báo trùng được bỏ qua. Thông báo quảng cáo, khuyến mãi và tin không phải giao dịch thì app tự bỏ qua, không vào sổ. Thông báo mã OTP thì app không giữ chữ, nhưng chữ vẫn nằm trong kho GitHub riêng của bạn.</p>
      <p class="note">iPhone có lúc bỏ sót thông báo khi nhiều cái đến cùng lúc. Thông báo nào có số dư thì app so số dư, lệch là báo ở Tổng quan để đối soát.</p></div>
      <div class="section-h"><span>Thông báo nhận gần đây</span>${S.tbLog.length ? '<button class="link" id="tb-copy">Chép mẫu</button>' : ''}</div>
      <div class="card">${S.tbLog.length ? S.tbLog.map(row).join('') : '<div class="empty">Chưa nhận thông báo nào.</div>'}</div>
      ${S.tbLog.length ? '<p class="note" style="padding:8px 4px 0">Chép mẫu: chép chữ các thông báo (số tài khoản đã che) để gửi nhờ chỉnh cách đọc.</p>' : ''}
      ${S.tbIgnored.length ? `<div class="section-h"><span>Đã bỏ qua (${S.tbIgnored.length})</span><button class="link" id="tb-ign">Xem</button></div>
      <div class="card" id="tb-ign-list" hidden>${S.tbIgnored.map((e) => `<div class="row tb-row"><div class="tx-ic unknown">·</div><div class="r-main"><div class="r-title wrap">${e.why === 'promo' ? 'Quảng cáo, khuyến mãi' : e.why === 'noamount' ? 'Không có số tiền' : 'Không giống giao dịch'}</div><div class="r-sub">${esc(tbName(e.app) || '')} · ${fmtT(e.at)}</div><div class="r-sub tb-raw">${esc(mask(e.text))}</div></div></div>`).join('')}</div>
      <p class="note" style="padding:8px 4px 0">Thông báo nào thật ra là giao dịch mà bị bỏ qua, bấm Chép mẫu ở mục này gửi để chỉnh.</p>` : ''}`,
    onMount(el) {
      $$('.tb-tags [data-copy]', el).forEach((b) => (b.onclick = async () => { try { await navigator.clipboard.writeText(b.dataset.copy); toast('Đã chép ' + b.dataset.copy); } catch (e) { toast('Không chép được'); } }));
      if ($('#tb-ign', el)) $('#tb-ign', el).onclick = async () => {
        const box = $('#tb-ign-list', el);
        if (box.hidden) { box.hidden = false; $('#tb-ign', el).textContent = 'Chép mẫu'; return; }
        const txt = S.tbIgnored.slice(0, 12).map((e) => `[${tbName(e.app)}] ${mask(e.text)}\n→ bỏ qua (${e.why})`).join('\n\n');
        try { await navigator.clipboard.writeText(txt); toast('Đã chép mẫu thông báo bị bỏ qua'); } catch (e) { toast('Không chép được'); }
      };
      if ($('#tb-copy', el)) $('#tb-copy', el).onclick = async () => {
        const txt = S.tbLog.filter((e) => e.text).slice(0, 12).map((e) => `[${tbName(e.app)}] ${mask(e.text)}\n→ ${e.msg}`).join('\n\n');
        try { await navigator.clipboard.writeText(txt); toast('Đã chép mẫu thông báo'); } catch (e) { toast('Không chép được'); }
      };
    },
  });
}

async function pullInbox() {
  if (pulling || document.hidden) return;
  pulling = true;
  try {
    let n = 0, pend = 0, tbN = 0;
    const save = async (items) => {
      const done = [];
      for (const it of items) {
        const id = 'siri-' + it.id;
        if (isNotice(it.text)) { if (!S.tbLog.some((x) => x.id === id) && !S.tbIgnored.some((x) => x.id === id) && !S.txs.some((t) => t.id === id)) { if (await handleNotice(it, id)) tbN++; } done.push(it.id); continue; }
        if (!S.txs.some((t) => t.id === id)) {
          const whenT = toLocalISO(new Date(it.created));
          const dv = parseDebt(it.text, S.debts, S.wallets, { lastWallet: S.lastWallet, now: whenT, openIds: new Set(S.debts.filter((d) => leftOf(d) > 0).map((d) => d.id)) });
          if (dv && !(dv.dir === 'pay' && dv.amount > leftOf(debt(dv.debtId)))) {
            const t = { id, createdAt: it.created, type: 'debt', amount: dv.amount, walletId: dv.walletId, debtId: dv.debtId, dir: dv.dir, flow: dv.flow,
              date: dv.date && dv.date.slice(0, 10) !== whenT.slice(0, 10) ? dv.date : whenT, note: '', party: '', source: it.source || 'siri', raw: it.text };
            await db.put('tx', t); S.txs.push(t); done.push(it.id); continue;
          }
          const spx = parseSplit(it.text, S.wallets, { now: whenT });
          if (spx && spx.names.length && (!spx.n || spx.n === spx.names.length + 1)) {
            const shares = splitEqual(spx.amount, spx.names.length + 1);
            await saveSplit({ total: spx.amount, note: spx.note, walletId: spx.walletId || S.lastWallet, catId: guessCat(spx.note), date: whenT, mine: shares[0],
              people: spx.names.map((name, i) => ({ name, amount: shares[i + 1] })), source: it.source || 'siri', idBase: id, raw: it.text });
            done.push(it.id); continue;
          }
          const nl = parseNewLoan(it.text, S.wallets, { lastWallet: S.lastWallet, now: whenT });
          if (nl) {
            const nd = await newDebtFromLoan(nl);
            const t = { id, createdAt: it.created, type: 'debt', amount: nl.amount, walletId: nl.walletId, debtId: nd.id, dir: 'add', flow: debtFlow(nl.dir, 'add'), first: true,
              date: nl.date && nl.date.slice(0, 10) !== whenT.slice(0, 10) ? nl.date : whenT, note: nl.note || '', party: '', source: it.source || 'siri', raw: it.text };
            await db.put('tx', t); S.txs.push(t); done.push(it.id); continue;
          }
          const sv = parseSaving(it.text, S.goals, S.wallets, { lastWallet: S.lastWallet, now: whenT });
          if (sv && !(sv.dir === 'out' && sv.amount > savedOf(goal(sv.goalId)))) {
            const t = { id, createdAt: it.created, type: 'saving', amount: sv.amount, walletId: sv.walletId, goalId: sv.goalId, dir: sv.dir,
              date: sv.date && sv.date.slice(0, 10) !== whenT.slice(0, 10) ? sv.date : whenT, note: '', party: '', source: it.source || 'siri', raw: it.text };
            await db.put('tx', t); S.txs.push(t); done.push(it.id); continue;
          }
          const tr = parseTransfer(it.text, S.wallets, { lastWallet: S.lastWallet, now: whenT });
          if (tr) {
            const t = { id, createdAt: it.created, type: 'transfer', amount: tr.amount, walletId: tr.from, toWalletId: tr.to,
              date: tr.date && tr.date.slice(0, 10) !== whenT.slice(0, 10) ? tr.date : whenT, note: '', party: '', source: it.source || 'siri', raw: it.text };
            await db.put('tx', t); S.txs.push(t); done.push(it.id); continue;
          }
          const wt = walletFromText(it.text, S.wallets);
          const text = wt ? wt.text : it.text;
          const walletId = wt ? wt.walletId : S.lastWallet;
          const when = toLocalISO(new Date(it.created));
          const p = parseQuick(text, { now: when, categories: S.cats, rules: S.rules }) || { amount: 0, type: 'expense', note: text, categoryId: null };
          if (!p.amount) {
            // Câu không có số tiền (vd câu nhắc tối bị chuyển nhầm vào Ghi chi): không ghi vào sổ.
            // Câu nhắc của chính app thì bỏ luôn; câu khác để ở mục "câu nói chưa có số tiền" cho người dùng xem.
            if (!isReminderText(it.text) && !S.siriPending.some((x) => x.id === id)) { S.siriPending.push({ id, text: it.text, created: it.created, walletId }); await setMeta('siriPending', S.siriPending); pend++; }
            done.push(it.id); continue;
          }
          const t = { id, createdAt: it.created, type: p.type, amount: p.amount || 0, categoryId: p.categoryId, walletId,
            date: p.date && p.date.slice(0, 10) !== when.slice(0, 10) ? p.date : when, note: p.note || it.text, party: '', source: it.source || 'siri', raw: it.text };
          await db.put('tx', t);
          S.txs.push(t);
        }
        done.push(it.id);
      }
      sortTx();
      return done;
    };
    const before = S.txs.length;
    try { await ghPull(save); } catch (e) { /* mất mạng hoặc mã hỏng thì lần sau kéo */ }
    try { await inboxPull(save); } catch (e) { /* như trên */ }
    n = S.txs.length - before - tbN;
    if (tbN) await setMeta('tbLog', S.tbLog);
    if (S.tbDirty) { S.tbDirty = false; await setMeta('tbIgnored', S.tbIgnored); }
    if (n > 0 || pend || tbN) {
      const parts = [];
      if (tbN) parts.push(`${tbN} khoản từ thông báo ngân hàng`);
      if (n > 0) parts.push(`${n} khoản từ Siri`);
      toast(parts.length ? `Đã ghi ${parts.join(', ')}${pend ? `, ${pend} câu chưa có số tiền` : ''}` : `${pend} câu nói với Siri chưa có số tiền, xem ở Tổng quan`);
      render();
    }
  } catch (e) { /* bỏ qua */ }
  finally { pulling = false; }
}


// ---------- Hộp thư Siri trên GitHub ----------

const cleanToken = (s) => String(s || '').replace(/^\s*Bearer\s+/i, '').replace(/\s+/g, '');
async function readTokenFromUser(typed) {
  if (looksLikeToken(cleanToken(typed))) return cleanToken(typed);
  let v = '';
  try { v = cleanToken(await navigator.clipboard.readText()); } catch (e) { /* iOS có thể chặn */ }
  if (!looksLikeToken(v)) v = cleanToken(window.prompt('Dán mã GitHub (github_pat_…):') || '');
  return v;
}

// Lỗi khi dán mã hiện ngay trong thẻ cho tới lần thử sau, không chỉ thoáng qua.
function ghError(e) {
  const el = $('#gh-err');
  const msg = (e && e.message) || 'Không kết nối được';
  if (el) { el.textContent = msg; el.hidden = false; } else toast(msg);
}
function ghBusy(on) {
  const el = $('#gh-err'); if (!el) return;
  el.hidden = !on; el.textContent = on ? 'Đang kiểm tra mã với GitHub…' : '';
  el.classList.toggle('busy', on);
}

async function renderGhCard() {
  const box = $('#gh-card'); if (!box) return;
  const st = await ghStatus();
  if (!$('#gh-card')) return;
  const browserNote = isIOS && !isStandalone()
    ? `<p class="note warn-note">Bạn đang mở bằng Safari. Safari và app trên màn hình chính lưu dữ liệu riêng, mã dán ở đây không sang app. Hãy mở bằng biểu tượng Chi Tiêu trên màn hình chính.</p>` : '';
  if (!st.token) {
    const tokenUrl = 'https://github.com/settings/personal-access-tokens/new';
    box.innerHTML = `${browserNote}
      <p class="note" style="padding-top:16px">Phím tắt "Ghi chi" gửi câu bạn nói vào một kho GitHub riêng tư của bạn. Mở app là tự kéo về. Mỗi người dùng kho và mã của riêng mình:</p>
      <ol class="steps">
        <li>Mở <a href="https://github.com/new" target="_blank" rel="noopener" style="color:var(--accent)">trang tạo kho GitHub</a>. <b>Repository name</b>: ${DEFAULT_REPO_NAME}, chọn <b>Private</b>, bấm <b>Create repository</b>. Đã có kho thì bỏ qua.</li>
        <li>Mở <a href="${tokenUrl}" target="_blank" rel="noopener" style="color:var(--accent)">trang tạo mã GitHub</a>. <b>Token name</b>: chi-tieu-inbox. <b>Expiration</b>: chọn thời hạn dài nhất.</li>
        <li><b>Repository access</b>: Only select repositories → chọn kho vừa tạo.</li>
        <li><b>Permissions</b> → Repository permissions → <b>Issues</b>: Read and write, <b>Contents</b>: Read and write (để tự sao lưu).</li>
        <li>Bấm <b>Generate token</b>, rồi <b>Copy</b> mã (bắt đầu bằng github_pat_).</li>
      </ol>
      <div class="field gh-repo"><label>Kho</label><input id="gh-repo" placeholder="tự nhận ${DEFAULT_REPO_NAME}" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" value="${esc(st.repo || '')}"></div>
      <p class="note gh-repo-note">Để trống nếu kho tên ${DEFAULT_REPO_NAME}. Kho tên khác thì gõ tên-github/tên-kho.</p>
      <button class="row" id="gh-paste"><div class="r-main"><div class="r-title" style="color:var(--accent)">Dán mã GitHub</div><div class="r-sub">Chỉ lưu trên máy này, cập nhật không mất</div></div><span class="chev">›</span></button>
      <p class="note warn-note gh-err" id="gh-err" hidden></p>`;
    $('#gh-paste').onclick = async () => {
      const repoIn = $('#gh-repo').value;
      const v = await readTokenFromUser(repoIn);
      if (!v) return;
      ghBusy(true);
      try {
        const r = await ghConnect(v, repoIn);
        toast(r.isPrivate ? `Đã kết nối kho ${r.repo}` : `Đã kết nối ${r.repo}. Kho đang công khai, nên chuyển sang Private`);
        renderGhCard(); pullInbox();
      } catch (e) { ghBusy(false); ghError(e); }
    };
    return;
  }
  if (!st.online) {
    const code = st.error && st.error.code;
    const msg = code === 'unreachable' ? 'Chưa tới được GitHub. Mã vẫn lưu trên máy, có mạng là app tự kéo tiếp.'
      : esc(st.error ? st.error.message : '') + '. Mã cũ vẫn giữ cho tới khi mã mới kiểm tra đạt.';
    box.innerHTML = `${browserNote}<div class="row"><div class="r-main"><div class="r-title" style="color:var(--warn)">Không đọc được kho ${esc(st.repo)}</div><div class="r-sub wrap">${msg}</div></div></div>
      <button class="row" id="gh-retry"><div class="r-main"><div class="r-title">Thử lại</div></div><span class="chev">›</span></button>
      ${code === 'unreachable' ? '' : `<button class="row" id="gh-new"><div class="r-main"><div class="r-title">Dán mã GitHub mới</div><div class="r-sub">Dùng khi mã cũ hết hạn hoặc đã xoá</div></div><span class="chev">›</span></button><p class="note warn-note gh-err" id="gh-err" hidden></p>`}
      <button class="row" id="gh-off"><div class="r-main"><div class="r-title" style="color:var(--expense)">Ngắt kết nối GitHub</div></div></button>`;
    $('#gh-retry').onclick = () => { box.innerHTML = '<div class="row"><div class="r-main"><div class="r-sub">Đang kiểm tra kho GitHub…</div></div></div>'; renderGhCard(); };
    if ($('#gh-new')) $('#gh-new').onclick = async () => {
      const v = await readTokenFromUser();
      if (!v) return;
      ghBusy(true);
      try { await ghConnect(v, st.repo); toast('Đã thay mã GitHub'); renderGhCard(); pullInbox(); } catch (e) { ghBusy(false); ghError(e); }
    };
    $('#gh-off').onclick = async () => { if (!window.confirm('Ngắt kết nối và xoá mã GitHub trên máy này?')) return; await ghDisconnect(); renderGhCard(); };
    return;
  }
  const url = issuesUrl(st.repo);
  box.innerHTML = `${browserNote}
    <div class="row"><div class="r-main"><div class="r-title">Đã kết nối kho ${esc(st.repo)}</div><div class="r-sub">Mở app là tự kéo các câu đã nói với Siri về</div></div></div>
    ${st.isPrivate ? '' : '<p class="note warn-note">Kho này đang công khai, ai cũng đọc được câu bạn nói. Nên chuyển kho sang Private trong phần Settings của kho.</p>'}
    <button class="row" data-copy="${esc(url)}"><div class="r-main"><div class="r-title">Chép địa chỉ URL</div><div class="r-sub">${esc(url)}</div></div><span class="chev">⧉</span></button>
    <button class="row" data-copy="Bearer ${esc(st.token)}"><div class="r-main"><div class="r-title">Chép mã khoá</div><div class="r-sub">Bearer ${esc(st.token.slice(0, 11))}••••••${esc(st.token.slice(-4))}</div></div><span class="chev">⧉</span></button>
    <ol class="steps" style="padding-top:12px">
      <li>Mở app <b>Phím tắt</b>, bấm <b>+</b>, đặt tên <b>Ghi chi</b>. Mỗi tác vụ dưới đây: gõ tên vào ô <b>Tìm kiếm</b> ở dưới rồi chọn.</li>
      <li>Thêm <b>Đọc chính tả văn bản</b> (Dictate Text), mục Ngôn ngữ chọn <b>Tiếng Việt</b>.</li>
      <li>Thêm <b>Nhận nội dung của URL</b> (Get Contents of URL), dán <b>địa chỉ URL</b> ở trên. Mở rộng tác vụ: Phương thức <b>POST</b>. Tiêu đề thêm 2 dòng: <b>Authorization</b> = dán <b>mã khoá</b>; <b>Accept</b> = application/vnd.github+json. Nội dung yêu cầu chọn <b>JSON</b>, thêm trường Văn bản tên <b>title</b>, giá trị chọn biến <b>Văn bản đã đọc chính tả</b> (đừng chọn Đầu vào phím tắt).</li>
      <li>Thêm <b>Đọc văn bản</b> (Speak Text), gõ "Đã ghi" rồi chèn biến <b>Văn bản đã đọc chính tả</b>.</li>
      <li>Thử: nói <b>"Hey Siri, Ghi chi"</b>, rồi nói <b>"50 ăn trưa"</b>. Mở app là khoản đó vào sổ.</li>
    </ol>
    <p class="note">Nói thêm tên ví để ghi vào đúng ví, vd "${esc(walletHint())}".</p>
    <button class="row" id="gh-off"><div class="r-main"><div class="r-title" style="color:var(--expense)">Ngắt kết nối GitHub</div></div></button>`;
  $$('[data-copy]', box).forEach((b) => (b.onclick = async () => {
    try { await navigator.clipboard.writeText(b.dataset.copy); toast('Đã chép'); } catch (e) { window.prompt('Chép thủ công:', b.dataset.copy); }
  }));
  $('#gh-off').onclick = async () => { if (!window.confirm('Ngắt kết nối và xoá mã GitHub trên máy này?')) return; await ghDisconnect(); renderGhCard(); };
}

// ---------- Sao lưu lên kho GitHub riêng tư ----------
function fmtWhen(iso) { const d = new Date(iso); return `${pad(d.getHours())}:${pad(d.getMinutes())} ${d.getDate()}/${d.getMonth() + 1}/${d.getFullYear()}`; }
async function renderCloudCard(sheetApi) {
  const box = $('#cloud-card'); if (!box) return;
  const { token, repo } = await ghConfig();
  const last = await getMeta('lastBackup', null);
  const lastErr = await getMeta('lastBackupErr', null);
  if (!$('#cloud-card')) return;
  if (!token) {
    box.innerHTML = `<p class="note" style="padding-top:16px">Kết nối GitHub ở <b>Ghi bằng Siri</b> trước. Sau đó mỗi ngày app tự sao lưu vào kho riêng tư đó, mất máy vẫn lấy lại được sổ.</p>
      <button class="row" id="cl-siri"><div class="r-main"><div class="r-title" style="color:var(--accent)">Kết nối GitHub</div></div><span class="chev">›</span></button>`;
    $('#cl-siri').onclick = () => { $$('[data-tool=siri]')[0]?.click(); };
    return;
  }
  const permSteps = `<ol class="steps"><li>Mở <a href="https://github.com/settings/personal-access-tokens" target="_blank" rel="noopener" style="color:var(--accent)">trang mã GitHub</a>, bấm vào mã <b>chi-tieu-inbox</b>.</li>
    <li>Bấm <b>Edit</b>. Mục Repository permissions, <b>Contents</b> chọn <b>Read and write</b>.</li><li>Bấm <b>Update</b>. Mã giữ nguyên, không cần dán lại. Quay lại đây bấm <b>Sao lưu ngay</b>.</li></ol>`;
  const errHtml = lastErr ? `<p class="note warn-note">${esc(lastErr.message || '')}</p>${lastErr.code === 'no_perm' ? permSteps : ''}` : '';
  box.innerHTML = `<div class="row"><div class="r-main"><div class="r-title">Tự sao lưu mỗi ngày</div>
      <div class="r-sub wrap">Kho riêng tư ${esc(repo)}</div><div class="r-sub wrap">${last ? `Lần gần nhất ${fmtWhen(last.at)}, ${last.count} khoản` : 'Chưa sao lưu lần nào'}</div></div></div>
    ${!last && !lastErr ? `<p class="note">Mã GitHub cần thêm quyền ghi file:</p>${permSteps}` : errHtml}
    <p class="note warn-note gh-err" id="cl-err" hidden></p>
    <button class="row" id="cl-now"><div class="r-main"><div class="r-title" style="color:var(--accent)">Sao lưu ngay</div></div><span class="chev">›</span></button>
    <button class="row" id="cl-restore"><div class="r-main"><div class="r-title">Khôi phục từ bản sao lưu</div><div class="r-sub">Dùng khi đổi máy hoặc lỡ xoá app</div></div><span class="chev">›</span></button>`;
  const showErr = (e) => { const el = $('#cl-err'); if (el) { el.textContent = e.message || String(e); el.hidden = false; } };
  const busy = (on) => { $$('#cl-now, #cl-restore').forEach((b) => (b.disabled = on)); };
  $('#cl-now').onclick = async () => {
    busy(true);
    try { const r = await backupNow(); toast(`Đã sao lưu ${r.count} khoản`); renderCloudCard(sheetApi); }
    catch (e) {
      if (e.code === 'remote_bigger' && window.confirm(e.message + '. Vẫn ghi đè bản trên kho?')) {
        try { const r = await backupNow({ force: true }); toast(`Đã sao lưu ${r.count} khoản`); renderCloudCard(sheetApi); return; } catch (e2) { e = e2; }
      }
      busy(false); showErr(e);
    }
  };
  $('#cl-restore').onclick = async () => {
    busy(true);
    try {
      const r = await peekRemote();
      busy(false);
      if (!r) { showErr({ message: 'Kho chưa có bản sao lưu nào' }); return; }
      if (!window.confirm(`Bản sao lưu lúc ${fmtWhen(r.at)} có ${r.count} khoản. Khôi phục sẽ thay toàn bộ dữ liệu trên máy này (đang có ${S.txs.length} khoản). Tiếp tục?`)) return;
      await restoreFrom(r.data); await load(); sheetApi && sheetApi.close(); render(); toast(`Đã khôi phục ${r.count} khoản`);
    } catch (e) { busy(false); showErr(e); }
  };
}

// ---------- Giao diện ----------
function renderThemeCard() {
  const box = $('#theme-card'); if (!box) return;
  const t = loadTheme();
  const isCustom = !ACCENTS.some(([c]) => c.toLowerCase() === t.accent.toLowerCase());
  box.innerHTML = `
    <div class="theme-label">Nền</div>
    <div class="swatches bg">${Object.entries(BACKGROUNDS).map(([k, b]) => `<button class="bg-sw ${t.bg === k ? 'on' : ''}" data-bg="${k}"><span class="bg-dot" style="background:${b.vars.bg};border-color:${b.vars['surface-3']}"><i style="background:${b.vars.surface}"></i></span><span>${b.name}</span></button>`).join('')}</div>
    <div class="theme-label">Màu chủ đạo</div>
    <div class="swatches acc">${ACCENTS.map(([c, n]) => `<button class="acc-sw ${t.accent.toLowerCase() === c ? 'on' : ''}" data-acc="${c}" aria-label="${n}" style="background:${c}"></button>`).join('')}
      <label class="acc-sw custom ${isCustom ? 'on' : ''}" style="${isCustom ? `background:${t.accent}` : ''}" aria-label="Tự chọn màu"><input type="color" id="acc-pick" value="${t.accent}"><span>${isCustom ? '' : '+'}</span></label></div>
    <button class="row" id="theme-reset"><div class="r-main"><div class="r-title">Về mặc định</div></div><span class="chev">›</span></button>`;
  const set = (patch) => { saveTheme({ ...loadTheme(), ...patch }); renderThemeCard(); };
  $$('[data-bg]', box).forEach((b) => (b.onclick = () => set({ bg: b.dataset.bg })));
  $$('[data-acc]', box).forEach((b) => (b.onclick = () => set({ accent: b.dataset.acc })));
  const pick = $('#acc-pick', box);
  pick.oninput = () => { saveTheme({ ...loadTheme(), accent: pick.value }); };
  pick.onchange = () => set({ accent: pick.value });
  $('#theme-reset', box).onclick = () => set({ ...DEFAULT_THEME });
}

async function renderSiriCard() {
  const box = $('#siri-card'); if (!box) return;
  const st = await inboxStatus();
  if (!$('#siri-card')) return;
  if (!st.url) {
    box.innerHTML = `<button class="row" id="siri-url"><div class="r-main"><div class="r-title">Dán địa chỉ hộp thư</div><div class="r-sub">Địa chỉ dạng https://chi-tieu-inbox….workers.dev</div></div><span class="chev">›</span></button>`;
    $('#siri-url').onclick = async () => {
      let v = '';
      try { v = await navigator.clipboard.readText(); } catch (e) { /* iOS có thể chặn */ }
      if (!/^https:\/\/[^\s/]+\.workers\.dev\/?$/i.test((v || '').trim())) v = window.prompt('Dán địa chỉ hộp thư Cloudflare (dạng https://chi-tieu-inbox….workers.dev):') || '';
      if (!v.trim()) return;
      try { await setInboxUrl(v); toast('Đã lưu địa chỉ'); renderSiriCard(); } catch (e) { toast(e.message); }
    };
    return;
  }
  const host = st.url.replace(/^https?:\/\//, '');
  if (!st.online) {
    box.innerHTML = `<div class="row"><div class="r-main"><div class="r-title" style="color:var(--warn)">Không tới được hộp thư</div><div class="r-sub">${esc(host)}</div></div></div>
      <p class="note" style="padding-top:4px">Hộp thư ở địa chỉ này chưa có hoặc địa chỉ bị sai. Làm xong bước đưa hộp thư lên Cloudflare rồi bấm Thử lại, hoặc dán lại đúng địa chỉ Cloudflare hiện ra.</p>
      <button class="row" id="siri-retry"><div class="r-main"><div class="r-title">Thử lại</div></div><span class="chev">›</span></button>
      <button class="row" id="siri-change"><div class="r-main"><div class="r-title">Đổi địa chỉ hộp thư</div></div><span class="chev">›</span></button>`;
    $('#siri-retry').onclick = () => { box.innerHTML = '<div class="row"><div class="r-main"><div class="r-sub">Đang kiểm tra hộp thư…</div></div></div>'; renderSiriCard(); };
    $('#siri-change').onclick = async () => { await clearInboxUrl(); renderSiriCard(); };
    return;
  }
  if (!st.key) {
    box.innerHTML = `<button class="row" id="siri-connect"><div class="r-main"><div class="r-title">Kết nối Siri</div><div class="r-sub">${st.claimed ? 'Hộp thư đã có mã, cần dán mã cũ' : 'Bấm để tạo mã khoá cho máy này'}</div></div><span class="chev">›</span></button>`;
    $('#siri-connect').onclick = async () => {
      try {
        let key = null;
        if (st.claimed) { key = (window.prompt('Dán mã khoá hộp thư (có trong phím tắt Ghi chi):') || '').trim().replace(/^Bearer\s+/i, ''); if (!key) return; }
        await inboxConnect(key); toast('Đã kết nối hộp thư'); renderSiriCard();
      } catch (e) { toast(e.code === 'claimed' ? 'Mã không khớp với hộp thư' : e.code === 'unreachable' ? 'Không tới được hộp thư' : 'Không kết nối được: ' + e.message); renderSiriCard(); }
    };
    return;
  }
  const endpoint = st.url + '/siri';
  const header = 'Bearer ' + st.key;
  box.innerHTML = `
    <div class="row"><div class="r-main"><div class="r-title">Đã kết nối</div><div class="r-sub">Mở app là tự kéo các khoản đã nói với Siri về</div></div></div>
    <button class="row" data-copy="${esc(endpoint)}"><div class="r-main"><div class="r-title">Chép địa chỉ URL</div><div class="r-sub">${esc(endpoint)}</div></div><span class="chev">⧉</span></button>
    <button class="row" data-copy="${esc(header)}"><div class="r-main"><div class="r-title">Chép mã khoá</div><div class="r-sub">Bearer ••••••${esc(st.key.slice(-4))}</div></div><span class="chev">⧉</span></button>
    <ol class="steps" style="padding-top:12px">
      <li>Mở app <b>Phím tắt</b>, bấm <b>+</b>, đặt tên <b>Ghi chi</b>. Mỗi tác vụ dưới đây: gõ tên vào ô <b>Tìm kiếm</b> ở dưới rồi chọn.</li>
      <li>Thêm <b>Đọc chính tả văn bản</b> (Dictate Text), mục Ngôn ngữ chọn <b>Tiếng Việt</b>.</li>
      <li>Thêm <b>Nhận nội dung của URL</b> (Get Contents of URL), dán <b>địa chỉ URL</b> ở trên. Mở rộng tác vụ: Phương thức <b>POST</b>; Tiêu đề thêm khoá <b>Authorization</b>, giá trị dán <b>mã khoá</b>; Nội dung yêu cầu chọn <b>JSON</b>, thêm trường Văn bản tên <b>text</b>, giá trị chọn biến <b>Văn bản đã đọc chính tả</b> (đừng chọn Đầu vào phím tắt).</li>
      <li>Thêm <b>Đọc văn bản</b> (Speak Text) với <b>Nội dung của URL</b>.</li>
      <li>Thử: nói <b>"Hey Siri, Ghi chi"</b>, rồi nói <b>"50 ăn trưa"</b>. Siri đọc lại khoản vừa ghi.</li>
    </ol>
    <p class="note">Nói thêm tên ví để ghi vào đúng ví, vd "${esc(walletHint())}".</p>`;
  $$('[data-copy]', box).forEach((b) => (b.onclick = async () => {
    try { await navigator.clipboard.writeText(b.dataset.copy); toast('Đã chép'); } catch (e) { window.prompt('Chép thủ công:', b.dataset.copy); }
  }));
}

// ================= Bàn phím iPhone: giữ ô ghi nhanh trên bàn phím =================
function watchKeyboard() {
  const vv = window.visualViewport; if (!vv) return;
  const update = () => {
    const kb = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
    const open = kb > 80;
    document.body.classList.toggle('kb', open);
    const comp = $('#composer');
    $('#tabbar').style.display = open ? 'none' : '';
    if (comp) comp.style.bottom = open ? `${kb}px` : '';
  };
  vv.addEventListener('resize', update); vv.addEventListener('scroll', update);
}

// ================= Khởi động =================
async function boot() {
  await load();
  requestPersist();
  $$('.tab').forEach((b) => (b.onclick = () => setTab(b.dataset.tab)));
  $('#tab-plus').onclick = () => openComposer(false);
  setTab('ghi');
  if (!(await getMeta('askedName', false))) setTimeout(openNameSheet, 400);
  else if (!S.walletsSetup) setTimeout(openWalletSetup, 400);
  await runAutomations();
  watchKeyboard();
  // Nhận chữ từ link (?import=...) nếu mở bằng Safari
  const params = new URLSearchParams(location.search);
  const imp = params.get('import') || params.get('text');
  if (imp) { history.replaceState(null, '', location.pathname); handleImportText(imp, 'shortcut'); }
  if (params.get('scan') === '1') startScan();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { render(); runAutomations().then(pullInbox).then(autoBackup); } });
  pullInbox();
  setInterval(pullInbox, 60000);
  setTimeout(autoBackup, 4000);
}
boot().catch((e) => { document.body.innerHTML = `<p style="padding:40px 20px;color:#fff">Lỗi khởi động: ${esc(e.message)}</p>`; });

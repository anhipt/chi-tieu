// Phần tính toán thuần (không đụng giao diện, chạy được trong node để kiểm thử):
// chuyển tiền giữa ví, lãi ví sinh lời, khoản định kỳ, đọc số dư từ ảnh.
import { stripVN, parseQuick, pad } from './parse.js';

const norm = (s) => stripVN(s).replace(/\s+/g, ' ').trim();
export const dayKeyOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export function addDays(key, n) {
  const [y, m, d] = key.split('-').map(Number);
  return dayKeyOf(new Date(y, m - 1, d + n));
}
const monthAdd = (ym, n) => { const [y, m] = ym.split('-').map(Number); const d = new Date(y, m - 1 + n, 1); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; };
const daysIn = (ym) => { const [y, m] = ym.split('-').map(Number); return new Date(y, m, 0).getDate(); };

// ---------- Ảnh hưởng của một khoản lên số dư ví ----------
/** Số tiền khoản t làm thay đổi ví walletId (chuyển ví: trừ ví đi, cộng ví đến). */
export function effectOn(t, walletId) {
  // Khoản nợ: flow 'in' là tiền vào ví (vay thêm, được trả nợ), 'out' là tiền ra (trả nợ, cho vay thêm)
  if (t.type === 'debt') return t.walletId === walletId ? (t.flow === 'in' ? t.amount : -t.amount) : 0;
  if (t.type === 'saving') return t.walletId === walletId ? (t.dir === 'out' ? t.amount : -t.amount) : 0;
  if (t.type === 'transfer') return (t.toWalletId === walletId ? t.amount : 0) - (t.walletId === walletId ? t.amount : 0);
  if (t.walletId !== walletId) return 0;
  return t.type === 'income' ? t.amount : -t.amount;
}
/** Số dư ví vào cuối ngày dayKey (không truyền thì tính tất cả). */
export function balanceOf(w, txs, dayKey) {
  let s = w.opening || 0;
  for (const t of txs) if (!dayKey || t.date.slice(0, 10) <= dayKey) s += effectOn(t, w.id);
  return s;
}

// ---------- Câu chuyển tiền giữa ví ----------
const ALIASES = { momo: ['momo', 'vi momo'], agribank: ['agribank', 'agri'], 'tien-mat': ['tien mat', 'tm'] };
function walletNames(w) {
  const names = new Set([norm(w.name), ...(ALIASES[w.id] || [])]);
  if (/tui than tai/.test(norm(w.name))) ['tui than tai', 'ttt'].forEach((n) => names.add(n));
  const bank = BANKS.find(([re]) => new RegExp(re).test(norm(w.name)));
  if (bank) bank[0].split('|').map((x) => x.replace(/\\b/g, '').replace(/ \?/g, ' ').replace(/[^a-z0-9 ]/g, '').trim()).filter((x) => x.length >= 2).forEach((n) => names.add(n));
  return [...names].filter((n) => n.length >= 2);
}
/** Tìm các ví nhắc tới trong câu, theo thứ tự xuất hiện. */
function findWallets(t, wallets) {
  const hits = [];
  for (const w of wallets) {
    let best = null;
    for (const n of walletNames(w)) {
      const re = new RegExp(`(^|[^a-z0-9])(${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})($|[^a-z0-9])`);
      const m = re.exec(t);
      if (m && (!best || n.length > best.len)) best = { w, at: m.index + m[1].length, len: n.length };
    }
    if (best) hits.push(best);
  }
  // Bỏ ví nằm lọt trong tên ví khác (vd "momo" trong "túi thần tài momo")
  return hits.filter((h) => !hits.some((o) => o !== h && o.len > h.len && h.at >= o.at && h.at < o.at + o.len)).sort((a, b) => a.at - b.at);
}
const before = (t, h) => t.slice(Math.max(0, h.at - 8), h.at);
const isTo = (t, h) => /(^|\s)(sang|vao|qua|toi|den|ve)\s*(vi\s*)?$/.test(before(t, h));
const isFrom = (t, h) => /(^|\s)(tu|khoi|o)\s*(vi\s*)?$/.test(before(t, h));

/**
 * "chuyển 2tr từ momo sang túi thần tài", "nạp 2 triệu vào túi thần tài", "rút 1tr từ túi thần tài".
 * Trả về { amount, from, to, date, note } hoặc null nếu không phải chuyển giữa các ví của mình.
 */
// "nạp tiền điện thoại", "nạp thẻ", "nạp game"... là mua, không phải nạp tiền vào ví của mình
const NAP_BUY = /^nap (tien )?(dien thoai|dt|the|card|game|data|3g|4g|5g|sim|cho)\b/;
export function parseTransfer(text, wallets, { lastWallet, now } = {}) {
  const t = norm(text);
  const verb = (t.match(/^(chuyen tien|chuyen|nap tien|nap|rut tien|rut)\b/) || [])[1];
  if (!verb) return null;
  if (verb.startsWith('nap') && NAP_BUY.test(t)) return null;
  const hits = findWallets(t, wallets);
  if (!hits.length) return null;
  let from = null, to = null;
  if (hits.length >= 2) {
    const [a, b] = hits;
    if (isFrom(t, b) || isTo(t, a)) { from = b.w; to = a.w; } else { from = a.w; to = b.w; }
  } else {
    const h = hits[0];
    const saving = !!h.w.rate;
    if (verb.startsWith('rut') && (isFrom(t, h) || saving)) from = h.w;
    else if (verb.startsWith('nap') && !isFrom(t, h) && (isTo(t, h) || saving)) to = h.w;
    else if (verb.startsWith('chuyen') && isTo(t, h) && (saving || !/\bcho\b/.test(t))) to = h.w;
    else return null;
    const pick = (not, prefer) => wallets.find((w) => w.id === prefer && w.id !== not.id)
      || wallets.find((w) => w.id === lastWallet && w.id !== not.id && !w.rate)
      || wallets.find((w) => w.id !== not.id && !w.rate);
    if (from) to = pick(from, from.rate ? (from.sourceId || 'momo') : 'tien-mat');
    else from = pick(to, to.rate ? (to.sourceId || 'momo') : lastWallet);
  }
  if (!from || !to || from.id === to.id) return null;
  const p = parseQuick(text, { now }) || {};
  if (!p.amount) return null;
  return { amount: p.amount, from: from.id, to: to.id, date: p.date, note: '' };
}

// ---------- Lãi ví sinh lời ----------
/**
 * Lãi mỗi ngày đã trọn (trước hôm nay) kể từ ngày đã tính tới w.accruedTo.
 * Lãi ngày D = số dư cuối ngày D × lãi suất năm / 365, làm tròn xuống đồng, ghi vào sáng hôm sau.
 * Trả về { txs, accruedTo }.
 */
export function accrueInterest(w, txs, todayKey, maxDays = 400) {
  if (!w.rate || !w.accruedTo) return { txs: [], accruedTo: w.accruedTo };
  const out = [];
  const all = txs.slice();
  let d = addDays(w.accruedTo, 1), n = 0;
  while (d < todayKey && n < maxDays) {
    const bal = balanceOf(w, all, d);
    const amt = Math.floor((bal * w.rate) / 100 / 365);
    if (amt > 0) {
      const next = addDays(d, 1);
      const t = { id: `lai-${w.id}-${d}`, type: 'income', amount: amt, categoryId: 'lai', walletId: w.id,
        date: `${next}T06:00`, note: `Lãi ngày ${d.slice(8, 10)}/${d.slice(5, 7)}`, party: '', source: 'interest', createdAt: Date.now() };
      if (!all.some((x) => x.id === t.id)) { out.push(t); all.push(t); }
    }
    d = addDays(d, 1); n++;
  }
  return { txs: out, accruedTo: addDays(d, -1) };
}

// ---------- Khoản định kỳ hằng tháng ----------
/** Tháng đầu tiên sẽ ghi: tháng này nếu chưa qua ngày, không thì tháng sau. */
export function firstRecurringMonth(day, today) {
  const ym = dayKeyOf(today).slice(0, 7);
  return today.getDate() <= Math.min(day, daysIn(ym)) ? ym : monthAdd(ym, 1);
}
/** Các khoản tới hạn của một quy tắc tính đến hôm nay. Trả về { txs, nextMonth }. */
export function recurringDue(r, today) {
  const out = [];
  const cur = dayKeyOf(today).slice(0, 7);
  let ym = r.nextMonth, guard = 0;
  while (ym <= cur && guard++ < 60) {
    const dd = Math.min(r.day, daysIn(ym));
    if (ym === cur && today.getDate() < dd) break;
    out.push({ id: `dk-${r.id}-${ym}`, type: r.type, amount: r.amount, categoryId: r.categoryId, walletId: r.walletId,
      date: `${ym}-${pad(dd)}T07:00`, note: r.note || '', party: '', source: 'recurring', createdAt: Date.now() });
    ym = monthAdd(ym, 1);
  }
  return { txs: out, nextMonth: ym };
}
export function nextRecurringDate(r) { return `${r.nextMonth}-${pad(Math.min(r.day, daysIn(r.nextMonth)))}`; }

// ---------- Đọc số dư từ ảnh chụp màn hình ----------
/** Các số tiền đọc được, số có ký hiệu đ hoặc to nhất đứng trước. */
export function balanceCandidates(text) {
  const found = new Map();
  const re = /(\d{1,3}(?:[.,]\d{3})+|\d{4,})(?:[.,]\d{1,2})?\s*(đ|d|vnd|vnđ|₫)?(?![\d%])/gi;
  let m;
  while ((m = re.exec(String(text || '')))) {
    const before = text.slice(Math.max(0, m.index - 1), m.index);
    if (/[\d/:]/.test(before)) continue;
    const v = parseInt(m[1].replace(/[.,]/g, ''), 10);
    if (!(v >= 1000) || v > 1e12) continue;
    if (/^(19|20)\d{2}$/.test(m[1])) continue; // năm
    const o = found.get(v) || { amount: v, mark: false };
    o.mark = o.mark || !!m[2];
    found.set(v, o);
  }
  return [...found.values()].sort((a, b) => (b.mark - a.mark) || (b.amount - a.amount)).slice(0, 6).map((o) => o.amount);
}

// ---------- Ảnh chụp màn hình số dư (MoMo Trung Tâm Tài Chính, app ngân hàng, ví điện tử) ----------
const AMOUNT_RE = /(\d{1,3}(?:[.,]\d{3})+|\d+)\s*(đ|₫|d\b|vnd\b|vnđ)/i;
const AMOUNT_GROUPED = /(?:^|\s)(\d{1,3}(?:[.,]\d{3})+)(?=\s|$|>)/;
export const BANKS = [
  ['agribank', 'Agribank'], ['vietcombank|vcb', 'Vietcombank'], ['techcombank|tcb', 'Techcombank'], ['mb ?bank|mbbank|\\bmb\\b', 'MB'],
  ['vpbank', 'VPBank'], ['bidv', 'BIDV'], ['vietinbank', 'VietinBank'], ['\\bacb\\b', 'ACB'], ['tpbank', 'TPBank'], ['sacombank', 'Sacombank'],
  ['hdbank', 'HDBank'], ['\\bvib\\b', 'VIB'], ['seabank', 'SeABank'], ['\\bmsb\\b', 'MSB'], ['\\bocb\\b', 'OCB'], ['shb\\b', 'SHB'],
  ['\\bcake\\b', 'Cake'], ['\\btimo\\b', 'Timo'], ['zalo ?pay', 'ZaloPay'], ['shopee ?pay', 'ShopeePay'], ['viettel ?money', 'Viettel Money'], ['momo', 'MoMo'],
];
// Dòng có những chữ này là hạn mức, nợ, lãi suất hay thông tin khác, không phải tiền đang có
const NOT_BALANCE = /han muc|tra sau|\bvay\b|du no|tin dung|no can tra|can thanh toan|lai suat|so tien giao dich|phi giao dich|toi thieu|uu dai|hoan tien|so tai khoan|stk|ma giao dich/;
/**
 * Đọc các dòng (tên tài khoản hoặc "Số dư…") kèm số tiền. Bỏ tổng tài sản, dòng "So với…", dòng tăng giảm,
 * giao dịch có dấu +/−, hạn mức và nợ, và mọi thứ từ "Khoản dự phòng" trở xuống.
 * Trả về [{ label, amount, hint }]; label đã thay "Số dư…" bằng tên ngân hàng đọc được trên ảnh.
 */
export function parseBalanceScreen(text) {
  const lines = String(text || '').split(/\n+/);
  const all = norm(text);
  const bank = (BANKS.find(([re]) => new RegExp(re).test(all)) || [])[1] || '';
  const out = [];
  const pending = [];
  for (const line of lines) {
    const n = norm(line);
    if (/khoan du phong/.test(n)) break;
    // Tổng tài sản, "So với ngày…" (OCR hay đọc sót chữ đầu: "g tài sản hôm nay", "o với")
    const isTotal = /tai san hom nay|tong tai san|hom nay$|\bvoi \d|so voi/.test(n);
    if (!n || isTotal || NOT_BALANCE.test(n) || /thu gon|nhan ngay|tien loi|co hoi|phai tra|trung tam tai chinh/.test(n) || n === 'tai san') { if (isTotal || NOT_BALANCE.test(n)) pending.length = 0; continue; }
    if (/\*{3,}|•{3,}/.test(line)) { pending.length = 0; continue; } // số dư đang ẩn
    const m = line.match(AMOUNT_RE) || line.match(AMOUNT_GROUPED);
    const amount = m ? parseInt(m[1].replace(/[.,]/g, ''), 10) : null;
    // Bỏ ký tự rác do OCR đọc biểu tượng: chữ đơn lẻ ở đầu hoặc cuối ("Agribank G", "g …")
    const labelPart = (m ? line.slice(0, m.index) : line).replace(/[^\p{L}\s]/gu, ' ').replace(/\s+/g, ' ').trim()
      .split(' ').filter((w, i, a) => w.length > 1 || (i > 0 && i < a.length - 1)).join(' ');
    const letters = labelPart.replace(/\s/g, '').length;
    const isDelta = m && /^\s*[↑↓+\-−~^*tT4]\s*$/.test(line.slice(0, m.index));
    const signedTx = m && /[+\-−]\s*$/.test(line.slice(0, m.index)); // giao dịch +/−, không phải số dư
    if (signedTx) continue;
    if (amount != null && letters >= 3 && !isDelta) { out.push({ label: labelPart, amount }); continue; }
    // Chữ OCR theo cột: tên trước, số sau. Có dòng "Số dư…" đang chờ thì số thuộc dòng đó, không thì ghép theo thứ tự.
    if (amount == null && letters >= 3) { pending.push(labelPart); continue; }
    if (amount != null && pending.length && !isDelta) {
      const k = pending.map((p) => /^so du|tong so du/.test(norm(p))).lastIndexOf(true);
      out.push({ label: k >= 0 ? pending.splice(k, 1)[0] : pending.shift(), amount });
    }
  }
  let rows = out.filter((r) => r.amount >= 0 && r.amount < 1e12);
  // Có dòng "Số dư…" thì chỉ lấy những dòng đó (màn hình tài khoản ngân hàng: bỏ lịch sử giao dịch)
  const sd = rows.filter((r) => /^so du|tong so du/.test(norm(r.label)));
  if (sd.length) rows = sd.map((r) => ({ label: bank || r.label, amount: r.amount, hint: r.label }));
  const seen = new Set();
  return rows.filter((r) => { const k = norm(r.label) + '|' + r.amount; if (seen.has(k)) return false; seen.add(k); return true; });
}
/** Ghép tên đọc được với ví trong app. */
export function matchWallet(label, wallets) {
  const n = norm(label);
  if (/tui than tai/.test(n)) return (wallets.find((w) => w.rate) || wallets.find((w) => /tui than tai/.test(norm(w.name))) || {}).id || null;
  if (/^(vi )?momo$/.test(n)) return (wallets.find((w) => w.id === 'momo') || wallets.find((w) => /momo/.test(norm(w.name))) || {}).id || null;
  const hit = findWallets(n, wallets)[0];
  if (hit) return hit.w.id;
  // OCR dính chữ ("víMoMo"): so khi bỏ hết khoảng trắng
  const flat = n.replace(/\s/g, '');
  const w2 = wallets.map((w) => ({ w, k: norm(w.name).replace(/\s/g, '') })).filter((o) => o.k.length >= 4 && flat.includes(o.k)).sort((a, b) => b.k.length - a.k.length)[0];
  if (w2) return w2.w.id;
  const b = BANKS.find(([re]) => new RegExp(re).test(n));
  if (b) { const w = wallets.find((x) => norm(x.name).includes(norm(b[1]))); if (w) return w.id; }
  return null;
}

// ---------- Quỹ tiết kiệm: bỏ vào lấy tiền từ một ví, rút ra trả về một ví ----------
/** Số tiền đang có trong quỹ: số có sẵn từ trước (base) cộng các lần bỏ vào, trừ các lần rút ra. */
export function goalSaved(g, txs) {
  let s = g.base ?? g.saved ?? 0;
  for (const t of txs) if (t.type === 'saving' && t.goalId === g.id) s += t.dir === 'out' ? -t.amount : t.amount;
  return s;
}
/**
 * "bỏ 500k vào quỹ ielts từ momo", "rút 1tr quỹ ielts về tiền mặt", "gửi 200k ống heo".
 * Trả về { amount, goalId, walletId, dir, date } hoặc null.
 */
export function parseSaving(text, goals, wallets, { lastWallet, now } = {}) {
  const t = norm(text);
  const verb = (t.match(/^(bo|gui|cat|de danh|danh|nap|chuyen|rut|lay)\b/) || [])[1];
  if (!verb || !goals.length) return null;
  let goal = null, gAt = -1, gLen = 0;
  for (const g of goals) {
    const n = norm(g.name).replace(/^(quy|ong)\s+/, '');
    if (n.length < 2) continue;
    const re = new RegExp(`(^|[^a-z0-9])(?:(?:quy|ong)\\s+)?${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^a-z0-9])`);
    const m = re.exec(t);
    if (m && n.length > gLen) { goal = g; gAt = m.index; gLen = m[0].length; }
  }
  if (!goal) return null;
  const rest = t.slice(0, gAt) + ' '.repeat(gLen) + t.slice(gAt + gLen);
  const hit = findWallets(rest, wallets)[0];
  const w = hit ? hit.w : wallets.find((x) => x.id === lastWallet) || wallets[0];
  const p = parseQuick(text, { now }) || {};
  if (!p.amount || !w) return null;
  return { amount: p.amount, goalId: goal.id, walletId: w.id, dir: /^(rut|lay)$/.test(verb) ? 'out' : 'in', date: p.date };
}


// ---------- Khoản nợ (bản 2.2) ----------
// debt: { id, name, dir: 'owe' (mình nợ người ta) | 'lent' (người ta nợ mình), base: số nợ lúc ghi }
// tx type 'debt': { debtId, dir: 'pay' (nợ giảm) | 'add' (nợ tăng), flow: 'in' | 'out' (tiền vào/ra ví) }
export function debtFlow(debtDir, txDir) { return (debtDir === 'owe') === (txDir === 'add') ? 'in' : 'out'; }
export function debtLeft(d, txs) {
  let s = d.base || 0;
  for (const t of txs) if (t.type === 'debt' && t.debtId === d.id) s += t.dir === 'add' ? t.amount : -t.amount;
  return s;
}
const HONORIFIC = '(?:anh|chi|em|co|chu|bac|ong|ba|ban|thim|di|cau|mo|duong|no)';
/** "trả nợ anh Tuấn 500k từ momo", "Tuấn trả 300k vào agribank", "vay thêm Tuấn 1tr". Chỉ nhận khoản nợ đã có. */
export function parseDebt(text, debts, wallets, { lastWallet, now, openIds } = {}) {
  const t = norm(text);
  if (!debts || !debts.length) return null;
  const verb = (t.match(/(^|[^a-z0-9])(tra|thu|doi|vay|muon)($|[^a-z0-9])/) || [])[2];
  if (!verb) return null;
  let debt = null, dAt = -1, dLen = 0, coreLen = 0;
  for (const d of debts) {
    const core = norm(d.name).replace(new RegExp(`^${HONORIFIC}\\s+`), '');
    if (core.length < 2) continue;
    const re = new RegExp(`(^|[^a-z0-9])((?:${HONORIFIC}\\s+)?${core.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})($|[^a-z0-9])`);
    const m = re.exec(t);
    if (m && core.length > coreLen) { debt = d; dAt = m.index + m[1].length; dLen = m[2].length; coreLen = core.length; }
  }
  // "trả nợ 500k" không nói tên: chỉ có một khoản mình nợ còn mở thì trả vào khoản đó (thu nợ tương tự)
  if (!debt && openIds && /^\s*(tra no|tra tien no|thu no|doi no)\b/.test(t)) {
    const want = /^\s*(thu|doi)/.test(t) ? 'lent' : 'owe';
    const open = debts.filter((d) => d.dir === want && openIds.has(d.id));
    if (open.length === 1) debt = open[0];
  }
  if (!debt) return null;
  const rest = dAt < 0 ? t : t.slice(0, dAt) + ' '.repeat(dLen) + t.slice(dAt + dLen);
  const hit = findWallets(rest, wallets)[0];
  const w = hit ? hit.w : wallets.find((x) => x.id === lastWallet) || wallets[0];
  // Bỏ tên người và tên ví trước khi đọc số tiền, để số trong tên không bị đọc nhầm
  let clean = rest;
  if (hit) clean = clean.slice(0, hit.at) + ' '.repeat(hit.len) + clean.slice(hit.at + hit.len);
  const p = parseQuick(clean, { now }) || {};
  if (!p.amount || !w) return null;
  const dir = /^(vay|muon)$/.test(verb) ? 'add' : 'pay';
  return { amount: p.amount, debtId: debt.id, walletId: w.id, dir, flow: debtFlow(debt.dir, dir), date: p.date };
}

// ---------- Số dư trước / sau từng khoản (bản 2.3) ----------
/** Đi theo thứ tự thời gian (ngày giờ, rồi lúc ghi) để mỗi khoản biết số dư ví ngay trước và ngay sau nó. */
export function runningBalances(wallets, txs) {
  const out = new Map();
  const bal = new Map(wallets.map((w) => [w.id, w.opening || 0]));
  const sorted = [...txs].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : (a.createdAt || 0) - (b.createdAt || 0) || String(a.id).localeCompare(String(b.id))));
  for (const t of sorted) {
    const ids = t.type === 'transfer' ? [t.walletId, t.toWalletId] : [t.walletId];
    const rows = [];
    for (const id of ids) {
      if (!bal.has(id)) continue;
      const before = bal.get(id), after = before + effectOn(t, id);
      bal.set(id, after);
      rows.push({ walletId: id, before, after });
    }
    if (rows.length) out.set(t.id, rows);
  }
  return out;
}

// ---------- Thông báo của app Agribank, MoMo (bản 2.7) ----------
// Phím tắt "Khi nhận thông báo" gửi về câu dạng "TB Agribank: <nội dung thông báo>" hoặc "TB MoMo: ...".
// Chưa có mẫu thật nên đọc kiểu chung: số tiền có dấu +/− hoặc chữ chỉ chiều tiền, số dư sau "SD"/"Số dư", nội dung sau "ND"/"Nội dung".
// Bản 3.2: sau TB là tên ví trong app của mỗi người ("TB Vietcombank:", "TB ZaloPay:")
const NOTICE_TAG = /^\s*\[?\s*tb\s*[:\-]?\s*([^:\]\n]{2,40}?)\s*\]?\s*:\s*/i;
const EWALLET_RE = /momo|zalo ?pay|shopee ?pay|viettel ?money|vnpay|vi dien tu|\bvi\b/;
const NOTICE_AMT = /([+\-−]\s*)?(\d{1,3}(?:[.,]\d{3})+|\d{4,})(?:\s*(?:vnd|vnđ|đồng|dong|đ|₫|d)(?![a-zà-ỹ]))/gi;
const IN_WORDS = /\b(nhan duoc|da nhan|nhan tien|ban nhan|tien vao|ghi co|cong tien|duoc cong|hoan tien|hoan tra|nap tien thanh cong vao vi|nap thanh cong vao vi|tien ve)\b/;
const OUT_WORDS = /\b(thanh toan|chuyen tien|da chuyen|chuyen den|chuyen cho|chuyen toi|tru tien|bi tru|ghi no|rut tien|tien ra|da mua|mua hang|nap tien dien thoai|tra tien)\b/;
// Bản 3.4: app ngân hàng, ví gửi nhiều quảng cáo. Chỉ ghi khi thông báo giống biến động số dư thật.
const PROMO_RE = /uu dai|khuyen mai|\bgiam (gia|ngay|toi|den|them|\d)|voucher|ma giam|coupon|\bdeal\b|flash ?sale|freeship|mien phi|qua tang|tang ngay|\btang\b|trung thuong|co hoi|toi da|len den|chi tu|chi con|cashback|hoan tien (toi|len|den)|nhan ngay|san (sale|ngay|deal)|\d+ ?%|ngay vang|bat ngo|mo ngay|kham pha|dang ky|nhanh tay|dung ngay|thu ngay|xem ngay|chi voi|duy nhat|hap dan|soc|si[eê]u|lai suat|vay (ngay|nhanh|tieu dung)|han muc|bao hiem/;
const PERSONAL_RE = /(ban|quy khach|qk) (vua|da)\b|bien dong|ghi co|ghi no|\btk \S*\d|tai khoan \S*\d/;
const STRONG_RE = /bien dong|ghi co|ghi no|\bgd\b|giao dich|(ban|quy khach|qk) (vua|da)\b|\bda (nhan|chuyen|thanh toan|nap|rut|mua|tra)\b|nhan duoc|vua nhan|nhan tien|chuyen khoan|loi nhan|bi tru|duoc cong|tru tien|cong tien|thanh cong|\btk \S*\d|tai khoan \S*\d/;
export function isNotice(text) { return NOTICE_TAG.test(String(text || '')); }
export function parseBankNotice(text, { now } = {}) {
  // Phím tắt gửi tiêu đề và nội dung thông báo trên hai dòng: giữ chỗ ngắt thành dấu chấm
  const t = String(text || '').replace(/\s*\n\s*/g, '. ').replace(/\.\s*\./g, '.').replace(/\s+/g, ' ').trim();
  const tag = t.match(NOTICE_TAG);
  if (!tag) return null;
  const app = tag[1].trim();
  const isEw = EWALLET_RE.test(norm(app));
  const body = t.slice(tag[0].length).trim();
  const n = norm(body);
  if (/\botp\b|ma xac thuc|ma xac nhan|mat khau|dang nhap|ma kich hoat/.test(n)) return { app, body: '', skip: 'otp' };
  const nums = [...body.matchAll(NOTICE_AMT)].map((m) => {
    const before = norm(body.slice(Math.max(0, m.index - 22), m.index));
    return { sign: (m[1] || '').trim().replace('−', '-'), value: parseInt(m[2].replace(/[.,]/g, ''), 10), isBal: /(\bsd\b|so du)[^\d]*$/.test(before) };
  }).filter((x) => x.value > 0);
  const bal = nums.find((x) => x.isBal);
  const amt = nums.find((x) => !x.isBal);
  if (!amt) return { app, body, skip: 'noamount', balance: bal ? bal.value : null };
  const hasSign = !!amt.sign;
  if (!hasSign && !bal && PROMO_RE.test(n) && !PERSONAL_RE.test(n)) return { app, body, skip: 'promo' };
  if (!hasSign && !bal && !STRONG_RE.test(n)) return { app, body, skip: 'weak' };
  let dir = amt.sign === '+' ? 'in' : amt.sign === '-' ? 'out' : null;
  const ttt = /tui than tai/.test(n);
  if (!dir && ttt) dir = /\b(rut|chuyen ve vi|ve vi)\b/.test(n) ? 'in' : /\b(nap|gui|bo vao|chuyen vao|tich luy)\b/.test(n) ? 'out' : null;
  if (!dir && isEw && /\bnap (tien )?(thanh cong|vao vi)|\bda nap\b/.test(n) && !/dien thoai|data|the cao/.test(n)) dir = 'in';
  if (!dir) {
    const inn = IN_WORDS.test(n), out = OUT_WORDS.test(n);
    if (inn && !out) dir = 'in'; else if (out && !inn) dir = 'out';
    else if (inn && out) dir = n.search(IN_WORDS) < n.search(OUT_WORDS) ? 'in' : 'out';
  }
  if (!dir) return { app, body, skip: 'nodir', amount: amt.value, balance: bal ? bal.value : null };
  let nd = (body.match(/(?:\bND|N[ộo]i dung(?: (?:giao d[ịi]ch|chuy[ểe]n kho[ảa]n|chuy[ểe]n ti[ềe]n|CK|GD))?|L[ờo]i nh[ắa]n)\s*[:\-]\s*(.+?)\s*(?:\.\s*(?:SD|S[ốo] d[ưu])\b|$)/i) || [])[1] || '';
  nd = nd.replace(/[.\s]+$/, '').replace(/^["“”']+|["“”']+$/g, '').trim();
  if (/^[A-Z0-9_\-\/.]{8,}$/i.test(nd) && /\d/.test(nd) && !/\s/.test(nd)) nd = ''; // mã giao dịch như OL_3211..._CH_..., không phải nội dung
  const END = '(?=\\s*(?:[.,:;]|$|\\d|\\b(?:lúc|luc|vào|vao|với|voi|nội dung|noi dung|ND|SD)\\b))';
  const party = (body.match(new RegExp((dir === 'in' ? '(?:^|\\s)(?:từ|tu)\\s+' : '(?:^|\\s)(?:cho|tới|toi|đến|den)\\s+') + '([^.,:;\\d]{3,40}?)' + END, 'i')) || [])[1] || '';
  const d = body.match(/(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})/), tm = body.match(/(?:^|[^\d])(\d{1,2})[:h](\d{2})(?::\d{2})?(?!\d)/);
  const date = d ? new Date(+d[3], +d[2] - 1, +d[1], tm ? +tm[1] : 12, tm ? +tm[2] : 0) : (now ? new Date(now) : new Date());
  // Không có nội dung, người nhận: lấy phần mô tả còn lại của thông báo (vd "Nạp tiền điện thoại Viettel") để đặt tên và đoán danh mục
  let desc = '';
  if (!nd && !party.trim()) {
    const appRe = new RegExp(app.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
    desc = body.replace(appRe, ' ').replace(/n[ộo]i dung[^.]*|l[ờo]i nh[ắa]n[^.]*/gi, ' ').replace(NOTICE_AMT, ' ').replace(/\d{1,2}[:h]\d{2}(?::\d{2})?/g, ' ').replace(/\d{1,2}[\/\-.]\d{1,2}[\/\-.]\d{2,4}/g, ' ')
      .replace(/t[àa]i kho[ảa]n\s*\S*\d\S*/gi, ' ').replace(/\b\d{6,}\S*|\b\d{3,}x+\S*/gi, ' ')
      .replace(/(thanh to[áa]n|giao d[ịi]ch|chuy[ểe]n ti[ềe]n|n[ạa]p ti[ềe]n|r[úu]t ti[ềe]n)\s+th[àa]nh c[ôo]ng/gi, ' ')
      .replace(/s[ốo] ti[ềe]n|b[ạa]n (đã|vừa)|qu[ýy] kh[áa]ch|th[ôo]ng b[áa]o|^\s*[^\s:]+:/gi, ' ')
      .replace(/[\s.,:;\-–]+/g, ' ').trim();
    if (desc.length > 60) desc = desc.slice(0, 60).replace(/\s+\S*$/, '');
    desc = desc.charAt(0).toUpperCase() + desc.slice(1);
  }
  return { app, body, ok: true, dir, amount: amt.value, balance: bal ? bal.value : null, content: nd, party: party.trim(), desc, date, ttt };
}

// ---------- Ví nhắc trong câu chi, thu (bản 2.8) ----------
/** "nạp tiền điện thoại 100k cho cháu từ túi thần tài" → ví Túi Thần Tài, câu còn lại bỏ "từ túi thần tài".
 *  Chỉ nhận khi câu nhắc đúng một ví. Trả { walletId, text } hoặc null. */
export function walletFromText(text, wallets) {
  const t0 = String(text || '').normalize('NFC').replace(/\s+/g, ' ').trim();
  const t = stripVN(t0);
  if (t.length !== t0.length) return null;
  const hits = findWallets(t, wallets);
  if (hits.length !== 1) return null;
  const h = hits[0];
  const pre = t.slice(0, h.at).match(/(?:^|\s)((?:bang|qua|tu|trong|o|vao|sang|ve)\s+(?:vi\s+)?|vi\s+)$/);
  const start = pre ? h.at - pre[1].length : h.at;
  const rest = (t0.slice(0, start) + ' ' + t0.slice(h.at + h.len)).replace(/\s+/g, ' ').trim();
  return { walletId: h.w.id, text: rest };
}

// ---------- Cho mượn, mượn mới bằng câu gõ (bản 2.9) ----------
// "cho thằng boi mượn 100k tiền điện thoại từ túi thần tài", "Tuấn mượn 200k", "mượn anh Tuấn 500k vào momo".
// Chỉ dùng khi chưa có khoản nợ trùng tên (khoản đã có thì parseDebt lo).
export function cleanName(s) {
  const n = s.replace(/\s+/g, ' ').trim();
  const parts = n.split(' ');
  const lead = stripVN(parts[0]);
  const rest = /^(thang|thg|con|be|nho|th)$/.test(lead) && parts.length > 1 ? parts.slice(1) : parts;
  return rest.map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
}
export function parseNewLoan(text, wallets, { lastWallet, now } = {}) {
  const t0 = String(text || '').normalize('NFC').replace(/\s+/g, ' ').trim();
  const t = stripVN(t0);
  if (t.length !== t0.length) return null;
  let dir = null, nS = -1, nE = -1, cutE = 0;
  let m = /^cho\s+(.+?)\s+(muon|vay)(\s+them)?\b/.exec(t);
  if (m) { dir = 'lent'; nS = 4; nE = 4 + m[1].length; cutE = m[0].length; }
  if (!dir && (m = /^(muon|vay)\s+(?:tien\s+)?(?:cua\s+)?(.+?)\s+(?=\d)/.exec(t))) { dir = 'owe'; nS = m[0].length - m[2].length - 1; nE = nS + m[2].length; cutE = nE; }
  if (!dir && (m = /^(.+?)\s+(muon|vay)\s+(?:(?:minh|tao|toi|em)\s+)?(?=\d)/.exec(t))) { dir = 'lent'; nS = 0; nE = m[1].length; cutE = m[0].length; }
  if (!dir) return null;
  const nameRaw = t0.slice(nS, nE);
  const nameN = stripVN(nameRaw);
  if (/\d/.test(nameN) || nameN.split(' ').length > 4 || nameN.length < 2) return null;
  if (findWallets(nameN, wallets).length) return null;
  const rest = t0.slice(cutE).trim();
  const wt = walletFromText(rest, wallets);
  const p = parseQuick(wt ? wt.text : rest, { now }) || {};
  if (!p.amount) return null;
  const w = wt ? wt.walletId : ((wallets.find((x) => x.id === lastWallet) || wallets[0] || {}).id);
  if (!w) return null;
  return { dir, name: cleanName(nameRaw), amount: p.amount, walletId: w, date: p.date, note: (p.note || '').trim() };
}

// ---------- Chia hoá đơn bằng câu gõ (bản 3.1) ----------
// "ăn nhậu 1tr chia 4 với Tuấn, Nam, Hùng từ momo", "karaoke 800k chia đều với Nam và Hùng".
// Trả { amount, note, walletId, names, n } (n = tổng số phần nếu câu có nói, kể cả mình) hoặc null.
export function parseSplit(text, wallets, { now } = {}) {
  const t0 = String(text || '').normalize('NFC').replace(/\s+/g, ' ').trim();
  if (stripVN(t0).length !== t0.length) return null;
  const wt = walletFromText(t0, wallets);
  const s0 = wt ? wt.text : t0;
  const s = stripVN(s0);
  const m = /(^|\s)chia(\s|$)/.exec(s);
  if (!m) return null;
  const at = m.index + m[1].length;
  const head = s0.slice(0, at).trim();
  let tail = s.slice(at + 4).trim(), tail0 = s0.slice(at + 4).trim();
  let n = null;
  const nm = /^(?:deu\s+)?(?:lam\s+|thanh\s+|ra\s+)?(\d{1,2})(?:\s+(?:nguoi|phan|dua|thang))?\b/.exec(tail);
  if (nm) { n = +nm[1]; tail = tail.slice(nm[0].length).trim(); tail0 = tail0.slice(nm[0].length).trim(); }
  else { const dm = /^deu\b/.exec(tail); if (dm) { tail = tail.slice(dm[0].length).trim(); tail0 = tail0.slice(dm[0].length).trim(); } }
  let names = [];
  const wm = /^(voi|cung|cho)\s+/.exec(tail);
  if (wm) {
    const list = tail0.slice(wm[0].length);
    names = list.split(/\s*(?:,|;|\+|&|\s+va\s+|\s+và\s+|\s+voi\s+|\s+với\s+)\s*/i).map((x) => x.trim()).filter(Boolean)
      .filter((x) => !/^(minh|tao|toi|em)$/.test(stripVN(x)) && !/\d/.test(x) && stripVN(x).split(' ').length <= 4).map(cleanName);
  }
  const p = parseQuick(head, { now }) || {};
  if (!p.amount) return null;
  if (!names.length && !n) return null;
  if (n && n < 2) return null;
  return { amount: p.amount, note: (p.note || '').trim(), walletId: wt ? wt.walletId : null, names: [...new Set(names)], n, date: p.date };
}
/** Chia đều total cho n phần, tròn nghìn; phần đầu (mình, hoặc người đầu tiên) gánh phần lẻ. */
export function splitEqual(total, n) {
  if (!n || n < 1) return [];
  const step = total >= 10000 * n ? 1000 : 1;
  const share = Math.floor(total / n / step) * step;
  return [total - share * (n - 1), ...Array(n - 1).fill(share)];
}
/** Khoản nợ "người ta nợ mình" đã có, trùng tên (bỏ anh/chị/thằng...). */
export function findLentDebt(name, debts) {
  const core = (s) => stripVN(s).replace(/\s+/g, ' ').trim().replace(/^(?:anh|chi|em|co|chu|bac|ong|ba|ban|thim|di|cau|mo|duong|thang|thg|con|be)\s+/, '');
  const k = core(name);
  return (debts || []).find((d) => d.dir === 'lent' && core(d.name) === k) || null;
}

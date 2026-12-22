// Hỏi sổ (bản 3.0): "ăn uống tháng này bao nhiêu", "cà phê tuần trước", "thu tháng 11", "momo hôm qua", "trên 500k tháng này", "boi nợ bao nhiêu".
// Phần thuần, chạy được trong node để kiểm thử.
import { stripVN, parseQuick, pad } from './parse.js';

const norm = (s) => stripVN(String(s || '').normalize('NFC')).replace(/[?!.,;:]+/g, ' ').replace(/\s+/g, ' ').trim();
const key = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addD = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const fmtD = (k) => `${+k.slice(8, 10)}/${+k.slice(5, 7)}`;

/** Câu có phải câu hỏi (để ô gõ nhanh mở Hỏi sổ thay vì ghi khoản). */
export function isQuestion(text) {
  const t = norm(text);
  if (!t) return false;
  if (/\?\s*$/.test(String(text).trim())) return true;
  if (/\b(bao nhieu|bao nhiu|may tien|het bao|tong cong|tong chi|tong thu|liet ke|thong ke)\b/.test(t)) return true;
  if (/^(xem|hoi|tim)\b/.test(t)) return true;
  if (/\bno (minh )?bao nhieu|con no\b/.test(t)) return true;
  return false;
}

/**
 * Đọc câu hỏi. Trả { from, to, period, type, walletId, catIds, keyword, min, max, debtId }.
 * from/to là 'YYYY-MM-DD' (null = không giới hạn). type: 'expense' | 'income' | 'all'.
 */
export function parseQuery(text, { cats = [], wallets = [], debts = [], now = new Date() } = {}) {
  let t = ' ' + norm(text) + ' ';
  const today = new Date(now); today.setHours(12, 0, 0, 0);
  const cut = (re) => { const m = t.match(re); if (m) t = t.replace(re, ' '); return m; };
  let from = null, to = null, period = null, m;

  // ---- Thời gian ----
  const Y = today.getFullYear();
  const monthRange = (y, mo) => { const a = new Date(y, mo, 1, 12), b = new Date(y, mo + 1, 0, 12); return [key(a), key(b)]; };
  if ((m = cut(/\s(tu )?(ngay )?(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?\s(den|toi|-)\s(ngay )?(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?\s/))) {
    const a = new Date(+(m[5] || Y), +m[4] - 1, +m[3], 12), b = new Date(+(m[10] || Y), +m[9] - 1, +m[8], 12);
    from = key(a); to = key(b); period = `${fmtD(from)} – ${fmtD(to)}`;
  } else if (cut(/\shom nay\s/)) { from = to = key(today); period = 'Hôm nay'; }
  else if (cut(/\shom qua\s/)) { from = to = key(addD(today, -1)); period = 'Hôm qua'; }
  else if (cut(/\shom kia\s/)) { from = to = key(addD(today, -2)); period = 'Hôm kia'; }
  else if (cut(/\stuan nay\s/)) { const dow = (today.getDay() + 6) % 7; from = key(addD(today, -dow)); to = key(today); period = 'Tuần này'; }
  else if (cut(/\stuan (truoc|roi)\s/)) { const dow = (today.getDay() + 6) % 7; from = key(addD(today, -dow - 7)); to = key(addD(today, -dow - 1)); period = 'Tuần trước'; }
  else if (cut(/\sthang nay\s/)) { [from, to] = monthRange(Y, today.getMonth()); period = `Tháng ${today.getMonth() + 1}`; }
  else if (cut(/\sthang (truoc|roi)\s/)) { const d = new Date(Y, today.getMonth() - 1, 1, 12); [from, to] = monthRange(d.getFullYear(), d.getMonth()); period = `Tháng ${d.getMonth() + 1}/${d.getFullYear()}`; }
  else if ((m = cut(/\sthang (\d{1,2})(?:\s?(?:\/|nam)\s?(\d{4}))?\s/)) && +m[1] >= 1 && +m[1] <= 12) {
    let y = m[2] ? +m[2] : Y; if (!m[2] && +m[1] - 1 > today.getMonth()) y -= 1;
    [from, to] = monthRange(y, +m[1] - 1); period = `Tháng ${+m[1]}/${y}`;
  }
  else if (cut(/\snam nay\s/)) { from = `${Y}-01-01`; to = `${Y}-12-31`; period = `Năm ${Y}`; }
  else if (cut(/\snam (ngoai|truoc|roi)\s/)) { from = `${Y - 1}-01-01`; to = `${Y - 1}-12-31`; period = `Năm ${Y - 1}`; }
  else if ((m = cut(/\snam (20\d\d)\s/))) { from = `${m[1]}-01-01`; to = `${m[1]}-12-31`; period = `Năm ${m[1]}`; }
  else if ((m = cut(/\s(\d{1,3}) (ngay|tuan|thang) (qua|gan day|gan nhat|vua qua|truoc|nay)\s/))) {
    const n = +m[1], unit = m[2];
    const start = unit === 'ngay' ? addD(today, -(n - 1)) : unit === 'tuan' ? addD(today, -(n * 7 - 1)) : new Date(today.getFullYear(), today.getMonth() - n, today.getDate() + 1, 12);
    from = key(start); to = key(today); period = `${n} ${unit === 'ngay' ? 'ngày' : unit === 'tuan' ? 'tuần' : 'tháng'} qua`;
  }
  else if ((m = cut(/\s(ngay )?(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?\s/))) { const d = new Date(+(m[4] || Y), +m[3] - 1, +m[2], 12); from = to = key(d); period = `Ngày ${fmtD(from)}`; }
  else if (cut(/\s(tat ca|toan bo|tu truoc den nay|tu dau|tu truoc toi gio|tu truoc)\s/)) { period = 'Từ trước tới nay'; }

  // ---- Số tiền ----
  let min = null, max = null;
  const amt = (s) => (parseQuick(s) || {}).amount || null;
  if ((m = cut(/\s(tren|hon|lon hon|nhieu hon|tu|>=?)\s?((?:\d[\d.,]*|nua)\s?(?:k|tr|trieu|nghin|ngan|m|d|dong|xi|lit|chai|cu)?(?:\s(?:ruoi|\d)(?=\s))?)\s/))) min = amt(m[2]);
  if ((m = cut(/\s(duoi|it hon|nho hon|<=?)\s?((?:\d[\d.,]*|nua)\s?(?:k|tr|trieu|nghin|ngan|m|d|dong|xi|lit|chai|cu)?(?:\s(?:ruoi|\d)(?=\s))?)\s/))) max = amt(m[2]);

  // ---- Khoản nợ ----
  const HON = '(?:anh|chi|em|co|chu|bac|ong|ba|ban|thim|di|cau|mo|duong|no|thang|con)';
  let debtId = null, dLen = 0;
  for (const d of debts) {
    const core = norm(d.name).replace(new RegExp(`^${HON}\\s+`), '');
    if (core.length < 2) continue;
    const re = new RegExp(`\\s(?:${HON}\\s+)?${core.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s`);
    if (re.test(t) && core.length > dLen && /\b(no|muon|vay|tra|con)\b/.test(t)) { debtId = d.id; dLen = core.length; }
  }
  if (debtId) return { debtId, from, to, period, type: 'all', walletId: null, catIds: [], keyword: '', min, max };

  // ---- Chi hay thu ----
  let type = 'expense';
  if (cut(/\s(thu chi|chi thu|thu va chi|chi va thu|ca thu ca chi|vao ra)\s/)) type = 'all';
  else if (cut(/\s(thu nhap|thu ve|da thu|tien vao|kiem duoc|nhan duoc|duoc nhan|thu)\s/)) type = 'income';
  cut(/\s(chi tieu|chi ra|tien ra|da chi|da tieu|xai|tieu|chi|mat)\s/);
  t = t.replace(/\s(tieu|chi)\s/g, ' ');

  // ---- Ví ----
  let walletId = null;
  const names = wallets.map((w) => ({ w, ns: [norm(w.name), ...(/tui than tai/.test(norm(w.name)) ? ['tui than tai', 'ttt'] : []), ...(w.id === 'tien-mat' ? ['tien mat'] : [])] }));
  let best = null;
  for (const { w, ns } of names) for (const n of ns) if (n.length >= 2 && t.includes(` ${n} `) && (!best || n.length > best.n.length)) best = { w, n };
  if (best) { walletId = best.w.id; t = t.replace(new RegExp(`\\s(?:(?:bang|qua|tu|trong|o|vao)\\s)?(?:vi\\s)?${best.n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s`), ' '); }

  // ---- Bỏ chữ đệm ----
  const STOP = ['bao nhieu', 'bao nhiu', 'may tien', 'het bao', 'tong cong', 'tong', 'liet ke', 'thong ke', 'xem', 'hoi', 'tim', 'het', 'da', 'minh', 'tao', 'toi da', 'khoan', 'nhung', 'cac', 'cua', 'la', 'gi', 'roi', 'bang', 'nao', 'gom', 'duoc', 'bao', 'nhieu', 'trong vong', 'vay'];
  let rest = t;
  for (const s of STOP.sort((a, b) => b.length - a.length)) rest = rest.replace(new RegExp(`\\s${s}(?=\\s)`, 'g'), ' ');
  rest = rest.replace(/\s+/g, ' ').trim();

  // ---- Danh mục hay từ khoá ----
  let catIds = [], keyword = '';
  if (rest) {
    const pool = cats.filter((c) => type === 'all' || c.type === type);
    const byName = pool.filter((c) => { const n = norm(c.name); return n === rest || (rest.length >= 3 && n.includes(rest)) || (n.length >= 3 && rest.includes(n)); });
    if (byName.length) {
      catIds = byName.map((c) => c.id);
      if (type !== 'all' && !byName.some((c) => c.type === type)) type = byName[0].type;
    } else {
      // Tên danh mục thu (vd "lương") khi không nói thu: đổi sang thu
      const inc = cats.filter((c) => c.type === 'income' && norm(c.name) === rest);
      if (inc.length) { catIds = inc.map((c) => c.id); type = 'income'; }
      else keyword = rest;
    }
  }
  if (!from && !to && !period && !keyword && !catIds.length && !walletId && min == null && max == null) {
    // Không nói gì thêm: mặc định tháng này
    [from, to] = monthRange(Y, today.getMonth()); period = `Tháng ${today.getMonth() + 1}`;
  } else if (!from && !to && !period) {
    [from, to] = monthRange(Y, today.getMonth()); period = `Tháng ${today.getMonth() + 1}`;
  }
  // Từ khoá để hiện: lấy đúng chữ có dấu trong câu gốc
  let keywordText = keyword;
  if (keyword) {
    const ow = String(text).normalize('NFC').replace(/[?!.,;:]+/g, ' ').split(/\s+/).filter(Boolean);
    const nw = ow.map((w) => norm(w)), kw = keyword.split(' ');
    for (let i = 0; i + kw.length <= nw.length; i++) if (kw.every((k, j) => nw[i + j] === k)) { keywordText = ow.slice(i, i + kw.length).join(' '); break; }
  }
  return { from, to, period: period || 'Từ trước tới nay', type, walletId, catIds, keyword, keywordText, min, max, debtId: null };
}

// Từ cùng nghĩa khi tìm theo ghi chú
const SYN = [['ca phe', 'cafe', 'cf', 'coffee', 'highlands', 'phuc long', 'starbucks', 'trung nguyen', 'cong ca phe'], ['tra sua', 'trasua', 'milk tea', 'gong cha', 'koi'], ['xang', 'do xang', 'petrolimex'],
  ['grab', 'xanh sm', 'be', 'taxi', 'xe om', 'gojek'], ['dien thoai', 'nap dien thoai', 'nap the', 'card dien thoai'], ['an trua', 'com trua', 'trua'], ['an sang', 'sang'], ['an toi', 'toi']];

/** Lọc sổ theo câu hỏi đã đọc. */
export function runQuery(txs, q, { cats = [], kwOf = null } = {}) {
  const kw = q.keyword ? norm(q.keyword) : '';
  const catKw = (id) => (kwOf ? kwOf(id) : (cats.find((c) => c.id === id) || {}).kw || []);
  const list = txs.filter((t) => {
    const d = t.date.slice(0, 10);
    if (q.from && d < q.from) return false;
    if (q.to && d > q.to) return false;
    if (q.debtId) return t.type === 'debt' && t.debtId === q.debtId;
    if (t.type !== 'expense' && t.type !== 'income') return false;
    if (q.type !== 'all' && t.type !== q.type) return false;
    if (q.walletId && t.walletId !== q.walletId) return false;
    if (q.catIds.length && !q.catIds.includes(t.categoryId)) return false;
    if (q.min != null && t.amount < q.min) return false;
    if (q.max != null && t.amount > q.max) return false;
    if (kw) {
      const hay = ` ${norm([t.note, t.party, t.raw].filter(Boolean).join(' '))} `;
      const base = [kw, kw.replace(/^tien /, '')].filter((x, i, a) => x.length >= 2 && a.indexOf(x) === i);
      const alts = base.flatMap((k) => SYN.find((g) => g.includes(k)) || [k]);
      if (!alts.some((a) => hay.includes(` ${a} `) || (a.length >= 4 && hay.includes(a)))) return false;
    }
    return true;
  });
  const exp = list.filter((t) => t.type === 'expense').reduce((s, t) => s + t.amount, 0);
  const inc = list.filter((t) => t.type === 'income').reduce((s, t) => s + t.amount, 0);
  const by = new Map();
  for (const t of list) if (t.type !== 'debt') { const k = t.categoryId || ''; const o = by.get(k) || { catId: k, total: 0, count: 0 }; o.total += t.amount; o.count++; by.set(k, o); }
  const byCat = [...by.values()].sort((a, b) => b.total - a.total);
  let days = 1;
  if (q.from) { const end = q.to && q.to < key(new Date()) ? q.to : key(new Date()); days = Math.max(1, Math.round((Date.parse(end) - Date.parse(q.from)) / 864e5) + 1); }
  return { list, count: list.length, exp, inc, total: q.type === 'income' ? inc : q.type === 'expense' ? exp : inc - exp, byCat, days };
}

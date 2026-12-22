// Đọc số tiền tiếng Việt, câu ghi nhanh và chữ từ ảnh chuyển khoản (Agribank, MoMo).
import { DEFAULT_CATEGORIES } from './categories.js';
import { viNumberWords } from './numwords.js';

export function stripVN(s) {
  return String(s || '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd').replace(/Đ/g, 'D')
    .toLowerCase();
}
const norm = (s) => stripVN(s).replace(/[−–—]/g, '-').replace(/\s+/g, ' ').trim();
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// ---------- Số tiền ----------
const UNIT_TR = ['triệu', 'trieu', 'tr', 'củ', 'cu', 'm'];
const UNIT_K = ['nghìn', 'nghin', 'ngàn', 'ngan', 'k', 'ng'];
const UNIT_D = ['vnđ', 'vnd', 'đồng', 'dong', 'đ', 'd', '₫'];
const GROUPED = /^\d{1,3}([.,]\d{3})+$/;

function decimal(n) { return parseFloat(n.replace(',', '.')); }
function digitsOnly(n) { return parseInt(n.replace(/[.,]/g, ''), 10); }

export function moneyFrom(num, unit, tail) {
  unit = (unit || '').toLowerCase();
  let v;
  if (UNIT_TR.includes(unit)) {
    v = GROUPED.test(num) && num.length > 4 ? digitsOnly(num) : decimal(num) * 1e6;
    if (tail) v += parseInt(tail, 10) * Math.pow(10, 6 - tail.length);
  } else if (UNIT_K.includes(unit)) {
    v = GROUPED.test(num) ? digitsOnly(num) * 1000 : decimal(num) * 1000;
    if (tail) v += parseInt(tail, 10) * Math.pow(10, 3 - tail.length);
  } else if (UNIT_D.includes(unit)) {
    v = digitsOnly(num);
  } else if (GROUPED.test(num)) {
    v = digitsOnly(num);
  } else if (/[.,]/.test(num)) {
    v = decimal(num) * 1000;
  } else {
    v = parseInt(num, 10);
    if (v < 1000) v *= 1000;
  }
  return Math.round(v);
}

const UNITS_RE = [...UNIT_TR, ...UNIT_K, ...UNIT_D].sort((a, b) => b.length - a.length).map(escapeRe).join('|');
const QUICK_AMOUNT = new RegExp(`(^|[^\\p{L}\\d])([+\\-−]?)(\\d+(?:[.,]\\d+)*)\\s*(${UNITS_RE})?(\\d{1,3})?(?![\\p{L}\\d])`, 'giu');
const DATE_RE = /(\d{1,2})[\/\-](\d{1,2})(?:[\/\-](\d{2,4}))?/;

// ---------- Đơn vị tiền kiểu nói (bản 3.3) ----------
// "2 xị" = 200.000, "1 lít" = 100.000, "1 chai" = 1.000.000, "nửa chai" = 500.000, "1 chai rưỡi" = 1.500.000,
// "2 lít 5" = 250.000, "nửa củ" = 500.000. Câu đã có số tiền thật ("đổ 1 lít xăng 25k") hoặc đơn vị đi liền
// tên món ("2 chai bia", "1 xị rượu") thì xị, lít, chai là số lượng, không đổi thành tiền.
const SLANG_UNIT = { 'xi': 1e5, 'lit': 1e5, 'chai': 1e6, 'cu': 1e6 };
const SLANG_DIGIT = { 'mot': 1, 'mo': 1, 'hai': 2, 'ba': 3, 'bon': 4, 'tu': 4, 'nam': 5, 'sau': 6, 'bay': 7, 'tam': 8, 'chin': 9, 'muoi': 10, 'nua': 0.5 };
const COUNT_NOUN = /^\s*(ly|cai|chai|lon|goi|nguoi|phan|suat|chiec|bat|to|dia|coc|hop|kg|ky|can|lit|xi|thung|ket|bao|tui|qua|con|cuon|quyen|doi|bo)\b/;
const SLANG_GOODS = /^(xang|dau|nhot|nuoc|sua|bia|ruou|tra|coca|pepsi|sting|redbull|mat ong|gas|nem|vang|soju|nuoc mam|dau an)\b/;
const SLANG_NUM = '(\\d+(?:[.,]\\d+)?|một|mot|hai|ba|bốn|bon|tư|năm|nam|sáu|sau|bảy|bẩy|bay|tám|tam|chín|chin|mười|muoi|nửa|nua)';
const SLANG_RE = new RegExp(`(^|[^\\p{L}\\d])${SLANG_NUM}\\s*(xị|xi|lít|lit|chai|củ|cu)(?:\\s+(rưỡi|ruoi|\\d|một|hai|ba|bốn|tư|năm|lăm|sáu|bảy|tám|chín))?(?=$|[^\\p{L}\\d])`, 'giu');

function slangNum(w) {
  const k = stripVN(w);
  if (k in SLANG_DIGIT) return SLANG_DIGIT[k];
  const v = parseFloat(w.replace(',', '.'));
  return Number.isFinite(v) ? v : null;
}

export function slangMoney(text) {
  const hits = [];
  for (const m of text.matchAll(SLANG_RE)) {
    const [all, pre, num, unit0, extra] = m;
    const unit = stripVN(unit0);
    const n = slangNum(num);
    if (!n) continue;
    const start = m.index + pre.length;
    let value = n * SLANG_UNIT[unit];
    let end = m.index + all.length;
    if (extra) {
      const e = stripVN(extra);
      if (e === 'ruoi') value += SLANG_UNIT[unit] / 2;
      else {
        const d = /^\d$/.test(e) ? +e : (e === 'lam' ? 5 : SLANG_DIGIT[e]);
        const counted = COUNT_NOUN.test(stripVN(text.slice(end)));
        if (n === 0.5 || !d || d > 9 || counted) { end -= all.length - all.replace(/\s+\S+$/, '').length; }
        else value += d * SLANG_UNIT[unit] / 10;
      }
    }
    // đơn vị đi liền tên món: là số lượng
    if (SLANG_GOODS.test(stripVN(text.slice(end)).trim())) continue;
    if (unit === 'cu' && n !== 0.5 && !extra) continue; // "1 củ" đã có sẵn
    hits.push({ start, end, value: Math.round(value) });
  }
  if (!hits.length) return text;
  // câu còn số tiền khác (25k, 50, 1tr...) thì xị, lít, chai chỉ là số lượng
  let rest = text;
  for (const h of [...hits].reverse()) rest = rest.slice(0, h.start) + ' ' + rest.slice(h.end);
  QUICK_AMOUNT.lastIndex = 0;
  const realAmount = [...rest.matchAll(QUICK_AMOUNT)].some((m) => m[4] || m[5] || !COUNT_NOUN.test(stripVN(rest.slice(m.index + m[0].length))));
  if (realAmount) return text;
  let out = text;
  for (const h of [...hits].reverse()) out = out.slice(0, h.start) + `${h.value}đ` + out.slice(h.end);
  return out;
}

export function formatVND(n, withSign = false) {
  const s = Math.abs(Math.round(n)).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return (withSign ? (n < 0 ? '−' : '+') : (n < 0 ? '−' : '')) + s + 'đ';
}
export function formatShort(n) {
  const a = Math.abs(n);
  let s;
  if (a >= 1e9) s = (a / 1e9).toFixed(a >= 1e10 ? 0 : 1).replace(/\.0$/, '') + 'tỷ';
  else if (a >= 1e6) s = (a / 1e6).toFixed(2).replace(/\.?0+$/, '').replace('.', ',') + 'tr';
  else if (a >= 1e3) s = Math.round(a / 1e3) + 'k';
  else s = String(Math.round(a));
  return s;
}

// ---------- Ngày giờ ----------
export function pad(n) { return String(n).padStart(2, '0'); }
export function toLocalISO(d) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

// ---------- Danh mục ----------
const kwCache = new WeakMap();
function kwRegexes(cat) {
  if (!kwCache.has(cat)) {
    kwCache.set(cat, (cat.kw || []).map((k) => {
      const t = k.trim();
      return { len: t.length, re: new RegExp(`(^|[^a-z0-9])${escapeRe(t)}($|[^a-z0-9])`) };
    }));
  }
  return kwCache.get(cat);
}
export function ruleKey(s) { return norm(s).replace(/[^a-z0-9 ]/g, '').trim(); }

/**
 * Danh mục người dùng đã tự sửa trước đây. Khớp nguyên câu, hoặc khi câu mới chứa trọn cụm đã nhớ
 * (vd đã nhớ "ca phe" thì "ca phe sang voi nam" cũng vào mục đó). Cụm dài hơn thắng.
 */
export function matchRule(text, rules = {}, type = null, categories = null) {
  const key = ruleKey(text).replace(/\s+/g, ' ');
  if (!key) return null;
  const okType = (id) => !type || !categories || (categories.find((c) => c.id === id) || {}).type === type;
  for (const [k, id] of Object.entries(rules)) if (k.replace(/\s+/g, ' ') === key && okType(id)) return id;
  const hay = ` ${key} `;
  let best = null, bestLen = 0;
  for (const [k0, id] of Object.entries(rules)) {
    const k = k0.replace(/\s+/g, ' ').trim();
    if (k.length < 3 || k.length <= bestLen || /^\d+$/.test(k)) continue;
    if (hay.includes(` ${k} `) && okType(id)) { best = id; bestLen = k.length; }
  }
  return best;
}

export function guessCategory(text, type, { categories = DEFAULT_CATEGORIES, rules = {} } = {}) {
  const ruled = matchRule(text, rules, type, categories);
  if (ruled) return ruled;
  const t = norm(text);
  let best = null, bestLen = 0;
  for (const c of categories) {
    if (type && c.type !== type) continue;
    for (const { len, re } of kwRegexes(c)) {
      if (len > bestLen && re.test(t)) { best = c.id; bestLen = len; }
    }
  }
  return best;
}

const INCOME_HINTS = ['luong', 'thuong', 'nhan tien', 'duoc cho', 'duoc tang', 'li xi', 'hoan tien', 'thu tien', 'khach tra', 'ban duoc', 'tien ve', 'hoa hong', 'backcom', 'rebate'];

// ---------- Ghi nhanh: "50 ăn trưa", "1tr2 tiền nhà", "+5tr lương" ----------
export function parseQuick(input, opts = {}) {
  const now = opts.now ? new Date(opts.now) : new Date();
  let text = viNumberWords(String(input || '').trim()).replace(/[.。]+$/, '').trim();
  if (!text) return null;
  let date = new Date(now);
  const n0 = norm(text);
  if (/\bhom kia\b/.test(n0)) date.setDate(date.getDate() - 2);
  else if (/\bhom qua\b/.test(n0)) date.setDate(date.getDate() - 1);
  text = text.replace(/h[oô]m (qua|kia)/gi, ' ');
  const dm = text.match(new RegExp(`(^|\\s)(?:ngày\\s*|ngay\\s*)?${DATE_RE.source}(?=\\s|$)`));
  if (dm) {
    const d = +dm[2], m = +dm[3];
    let y = dm[4] ? +dm[4] : now.getFullYear();
    if (y < 100) y += 2000;
    if (d >= 1 && d <= 31 && m >= 1 && m <= 12) {
      date = new Date(y, m - 1, d, now.getHours(), now.getMinutes());
      text = text.replace(dm[0], ' ');
    }
  }

  let spokenSign = '';
  const sm = text.match(/^\s*(cộng|thu|trừ|chi)\s+(?=[\d+\-−])/i);
  if (sm) { spokenSign = /^(cộng|thu)$/i.test(sm[1]) ? '+' : '-'; text = text.slice(sm[0].length); }
  text = slangMoney(text);
  const found = [];
  for (const m of text.matchAll(QUICK_AMOUNT)) {
    const [, pre, sign, num, unit, tail] = m;
    const start = m.index + pre.length;
    // "2 chai bia", "1 lít xăng": số đứng trước xị, lít, chai là số lượng, không phải tiền
    if (!unit && !tail && /^\s*(xị|xi|lít|lit|chai)(?![\p{L}\d])/iu.test(text.slice(m.index + m[0].length))) continue;
    let end = m.index + m[0].length, tl = tail || '';
    if (!tl && unit && UNIT_TR.includes(unit.toLowerCase())) {
      const sp = text.slice(end).match(/^\s(\d{1,3})(?![\d\p{L}])/u);
      if (sp) { tl = sp[1]; end += sp[0].length; }
    }
    const counted = !unit && !tl && COUNT_NOUN.test(stripVN(text.slice(end)));
    found.push({ sign: sign || spokenSign, num, unit: unit || '', tail: tl, start, end, counted, value: moneyFrom(num, unit, tl) });
  }
  if (!found.length) return { amount: 0, note: text, type: 'expense', date: toLocalISO(date), categoryId: null };
  found.sort((a, b) => (a.counted ? 1 : 0) - (b.counted ? 1 : 0) || (b.unit ? 2 : 0) + (digitsOnly(b.num) >= 1000 ? 1 : 0) - ((a.unit ? 2 : 0) + (digitsOnly(a.num) >= 1000 ? 1 : 0)) || a.start - b.start);
  const tok = found[0];
  let note = (text.slice(0, tok.start) + ' ' + text.slice(tok.end)).replace(/\s+/g, ' ').trim();
  note = note.charAt(0).toUpperCase() + note.slice(1);

  let type = 'expense';
  const nn = norm(note);
  if (tok.sign === '+') type = 'income';
  else if (tok.sign !== '-' && tok.sign !== '−' && INCOME_HINTS.some((h) => new RegExp(`(^|\\s)${h}(\\s|$)`).test(nn))) type = 'income';
  const categoryId = note ? guessCategory(note, type, opts) : null;
  return { amount: tok.value, note, type, date: toLocalISO(date), categoryId };
}

// ---------- Ảnh chuyển khoản ----------
const LABELS = [
  ['amount', ['so tien giao dich', 'so tien chuyen', 'so tien thanh toan', 'so tien', 'tong tien', 'tong thanh toan', 'thanh tien']],
  ['party', ['ten nguoi thu huong', 'ten nguoi huong', 'nguoi thu huong', 'nguoi huong', 'ten nguoi nhan', 'nguoi nhan', 'ten tai khoan nhan', 'ten tai khoan huong', 'ten chu tai khoan', 'chu tai khoan', 'ten tai khoan', 'nha cung cap', 'ten don vi', 'cua hang', 'merchant', 'ten nguoi chuyen', 'nguoi chuyen', 'den', 'toi', 'tu']],
  ['account', ['so tai khoan nhan', 'so tai khoan huong', 'so tai khoan thu huong', 'tai khoan nhan', 'tai khoan huong', 'tai khoan thu huong', 'so tai khoan', 'so the', 'stk', 'so dien thoai', 'sdt']],
  ['bank', ['ngan hang nguoi nhan', 'ngan hang thu huong', 'ngan hang nhan', 'ngan hang huong', 'ngan hang']],
  ['content', ['noi dung chuyen tien', 'noi dung chuyen khoan', 'noi dung giao dich', 'noi dung ck', 'noi dung', 'loi nhan', 'dien giai', 'ghi chu', 'mo ta']],
  ['ref', ['ma giao dich', 'so tham chieu', 'ma tham chieu', 'ma gd', 'so but toan', 'ma yeu cau', 'so giao dich']],
  ['time', ['thoi gian giao dich', 'thoi gian thuc hien', 'thoi gian', 'ngay giao dich', 'ngay thuc hien', 'ngay gio', 'ngay']],
  ['fee', ['phi giao dich', 'phi chuyen tien', 'tong phi', 'phi dich vu', 'phi']],
  ['service', ['dich vu', 'loai dich vu']],
  ['ignore', ['tai khoan/the nguon', 'tai khoan the nguon', 'tai khoan nguon', 'tu tai khoan', 'nguon tien', 'trang thai', 'loai giao dich', 'so du kha dung', 'so du', 'hinh thuc', 'kenh giao dich', 'kenh']],
];
const SHORT = new Set(['den', 'toi', 'tu', 'phi', 'ngay', 'sdt', 'stk', 'kenh', 'mo ta', 'so the']);
const LABEL_LIST = LABELS.flatMap(([field, ls]) => ls.map((l) => ({ field, l }))).sort((a, b) => b.l.length - a.l.length);

function matchLabel(line) {
  const n = norm(line).replace(/^([^:\d]*?)\s*:\s*/, '$1: ');
  for (const { field, l } of LABEL_LIST) {
    if (n === l || n === l + ':') return { field, value: '' };
    if (n.startsWith(l + ':') || (!SHORT.has(l) && n.startsWith(l + ' '))) {
      const words = l.split(' ').length;
      const orig = line.trim().replace(/^([^:\d]*?)\s*:\s*/, '$1: ').split(/\s+/);
      const value = orig.slice(words).join(' ').replace(/^[:\-\s]+/, '').trim();
      return { field, value };
    }
  }
  return null;
}

const MONEY_IN_LINE = /([+\-−]?)\s*(\d{1,3}(?:[.,]\d{3})+|\d{4,})\s*(vnđ|vnd|đ|₫|d\b)?/i;
function moneyOfLine(line) {
  const m = line.match(MONEY_IN_LINE);
  if (!m) return null;
  const grouped = GROUPED.test(m[2]);
  if (!grouped && !m[3]) return null;
  const value = digitsOnly(m[2]);
  if (value < 1000 || value > 5e10) return null;
  return { value, sign: m[1].replace('−', '-'), currency: !!m[3] };
}

const DATE_FULL = /(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})/;
const TIME_RE = /(?:^|[^\d])(\d{1,2})[:h](\d{2})(?::(\d{2}))?(?!\d)/;

function isPersonName(s) {
  const n = norm(s);
  if (!n || /\d/.test(n)) return false;
  if (/(cong ty|cty|tnhh|\bcp\b|shop|cua hang|sieu thi|store|mart|ngan hang|bank|vi |momo)/.test(n)) return false;
  const w = n.split(' ');
  return w.length >= 2 && w.length <= 6;
}

export function parseReceipt(text, opts = {}) {
  const now = opts.now ? new Date(opts.now) : new Date();
  const lines = String(text || '').split(/\r?\n/).map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const nlines = lines.map(norm);
  const all = nlines.join('\n');
  const fields = {};
  const fieldLine = {};
  const queue = [];
  const assign = (field, value, i) => {
    if (fields[field] === undefined) { fields[field] = value; fieldLine[field] = i; }
  };

  lines.forEach((line, i) => {
    const lab = matchLabel(line);
    if (lab) {
      if (lab.value) assign(lab.field, lab.value, i);
      else queue.push(lab.field);
      return;
    }
    if (queue.length) assign(queue.shift(), line, i);
  });

  // Số tiền
  let amount = null;
  if (fields.amount) {
    const m = moneyOfLine(fields.amount) || (fields.amount.match(/\d/) ? { value: digitsOnly(fields.amount.replace(/[^\d.,]/g, '')), sign: /^[\-−]/.test(fields.amount) ? '-' : '' } : null);
    if (m && m.value >= 1000) amount = { ...m, score: 100 };
  }
  if (!amount) {
    const skip = new Set(['fee', 'account', 'ref', 'time', 'ignore'].map((f) => fieldLine[f]).filter((x) => x !== undefined));
    let best = null;
    lines.forEach((line, i) => {
      if (skip.has(i)) return;
      const n = nlines[i];
      if (/(phi|so du|ma giao dich|tham chieu|tai khoan|stk|dien thoai|sdt)/.test(n) || DATE_FULL.test(line)) return;
      const m = moneyOfLine(line);
      if (!m) return;
      const score = (m.currency ? 3 : 0) + (m.sign ? 3 : 0) + (1 - i / lines.length);
      if (!best || score > best.score) best = { ...m, score };
    });
    amount = best;
  }

  // Thu hay chi
  let type = 'expense';
  if (amount && amount.sign === '+') type = 'income';
  else if (amount && amount.sign === '-') type = 'expense';
  else if (/(nhan tien thanh cong|ban da nhan|ban vua nhan|da nhan duoc|tien vao|nhan tu)/.test(all)) type = 'income';

  // Ngày giờ
  let date = null;
  const timeCandidates = [];
  if (fields.time) timeCandidates.push(fields.time);
  lines.forEach((l, i) => { if (DATE_FULL.test(l)) { timeCandidates.push(l); if (lines[i - 1]) timeCandidates.push(lines[i - 1] + ' ' + l); if (lines[i + 1]) timeCandidates.push(l + ' ' + lines[i + 1]); } });
  for (const c of timeCandidates) {
    const d = c.match(DATE_FULL), t = c.match(TIME_RE);
    if (d) {
      const dt = new Date(+d[3], +d[2] - 1, +d[1], t ? +t[1] : 12, t ? +t[2] : 0);
      if (!isNaN(dt)) { date = dt; if (t) break; }
    }
  }
  if (!date) date = now;

  // Ví nguồn
  const bankLine = fieldLine.bank;
  const others = nlines.filter((_, i) => i !== bankLine).join('\n');
  let wallet = null;
  if (/momo/.test(others)) wallet = 'momo';
  else if (/agri ?bank|agribank/.test(others)) wallet = 'agribank';
  else if (/momo/.test(all)) wallet = 'momo';
  else if (/agribank/.test(all)) wallet = 'agribank';

  // Người nhận / gửi
  let party = fields.party || '';
  if (!party) {
    const cand = lines.find((l, i) => {
      if (matchLabel(l)) return false;
      const n = nlines[i];
      if (/(thanh cong|that bai|giao dich|chuyen tien|vnd|agribank|momo|bien lai|chi tiet|chia se|luu anh|trang chu|dong|xong)/.test(n)) return false;
      return l === l.toUpperCase() && /[A-ZĐÀ-Ỹ]/.test(l) && !/\d/.test(l) && l.split(' ').length >= 2 && l.split(' ').length <= 8;
    });
    if (cand) party = cand;
  }
  party = party.replace(/\s+/g, ' ').trim();

  const content = (fields.content || '').trim();
  const service = (fields.service || '').trim();
  const fee = fields.fee ? (moneyOfLine(fields.fee)?.value || 0) : 0;

  let categoryId = null;
  const rules = opts.rules || {};
  if (party) categoryId = matchRule(party, rules, type, opts.categories || DEFAULT_CATEGORIES);
  if (!categoryId) {
    const guess = guessCategory(`${party} ${service} ${content}`, type, opts);
    if (guess) categoryId = guess;
  }

  return {
    ok: !!amount,
    amount: amount ? amount.value : 0,
    type,
    date: toLocalISO(date),
    wallet,
    party,
    partyAccount: (fields.account || '').trim(),
    partyBank: (fields.bank || '').trim(),
    content: content || service,
    txRef: (fields.ref || '').replace(/\s+/g, ''),
    fee,
    categoryId,
    isPerson: isPersonName(party),
  };
}

// ---------- SMS biến động số dư Agribank (chưa bật, dùng khi đăng ký SMS) ----------
// VD: "Agribank: 16/12/2026 14:25 Tai khoan 5300205123456: -500,000VND. SD: 1,234,567VND. ND: chuyen tien"
export function parseAgribankSms(text, opts = {}) {
  const t = String(text || '');
  if (!/agribank/i.test(t) || !/(\bSD\b|so du|số dư)/i.test(t) || t.split(/\n/).filter((l) => l.trim()).length > 4) return null;
  const m = t.match(/([+\-−])\s*(\d{1,3}(?:[.,]\d{3})+|\d+)\s*VND/i);
  if (!m) return null;
  const d = t.match(DATE_FULL), tm = t.match(TIME_RE);
  const date = d ? new Date(+d[3], +d[2] - 1, +d[1], tm ? +tm[1] : 12, tm ? +tm[2] : 0) : (opts.now ? new Date(opts.now) : new Date());
  const nd = (t.match(/ND:\s*(.+)$/i) || [])[1] || '';
  const type = m[1] === '+' ? 'income' : 'expense';
  return {
    ok: true, amount: digitsOnly(m[2]), type, date: toLocalISO(date), wallet: 'agribank',
    party: '', partyAccount: '', partyBank: '', content: nd.trim(), txRef: '', fee: 0,
    categoryId: nd ? guessCategory(nd, type, opts) : null, isPerson: false,
  };
}

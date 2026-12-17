// Phần tính toán thuần cho bản 2.1 (chạy được trong node để kiểm thử):
// nút ghi một chạm, tóm tắt tuần, nhận ra khoản trùng khi quét nhiều ảnh.
import { stripVN, pad } from './parse.js';

const normNote = (s) => stripVN(s || '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
const dayKeyOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseISO = (s) => { const [d, t = '12:00'] = String(s).split('T'); const [y, m, dd] = d.split('-').map(Number); const [h, mi] = t.split(':').map(Number); return new Date(y, m - 1, dd, h || 0, mi || 0); };
// Khoản app tự tạo (lãi, định kỳ) không tính là thói quen của người dùng.
const isAuto = (t) => /^(lai|dk)-/.test(t.id || '');

/**
 * Các khoản hay lặp (cùng số tiền, danh mục, ví, ghi chú) trong `days` ngày gần nhất, ít nhất `min` lần.
 * Khoản thường ghi quanh giờ hiện tại (±2 giờ) đứng trước. Khoản vừa ghi trong 3 giờ qua thì ẩn.
 */
export function quickPicks(txs, now = new Date(), { days = 60, min = 3, limit = 4 } = {}) {
  const from = new Date(now.getTime() - days * 864e5);
  const groups = new Map();
  for (const t of txs) {
    if (t.type !== 'expense' || !t.amount || !t.categoryId || isAuto(t)) continue;
    const d = parseISO(t.date);
    if (d < from || d > now) continue;
    const note = normNote(t.note);
    const key = `${t.amount}|${t.categoryId}|${t.walletId}|${note}`;
    let g = groups.get(key);
    if (!g) { g = { key, amount: t.amount, categoryId: t.categoryId, walletId: t.walletId, note: (t.note || '').trim(), count: 0, near: 0, last: 0 }; groups.set(key, g); }
    g.count++;
    const diff = Math.abs(d.getHours() + d.getMinutes() / 60 - (now.getHours() + now.getMinutes() / 60));
    if (Math.min(diff, 24 - diff) <= 2) g.near++;
    if (d.getTime() > g.last) { g.last = d.getTime(); if (t.note) g.note = t.note.trim(); }
  }
  return [...groups.values()]
    .filter((g) => g.count >= min && now.getTime() - g.last > 3 * 3600e3)
    .sort((a, b) => (b.count + 3 * b.near) - (a.count + 3 * a.near) || b.last - a.last)
    .slice(0, limit);
}

/**
 * Tóm tắt tuần. Thứ 7, Chủ nhật: tuần này (thứ 2 tới giờ). Thứ 2: tuần trước (trọn tuần).
 * Ngày khác trả về null. So với cùng khoảng ngày của tuần liền trước.
 */
export function weekSummary(txs, now = new Date()) {
  const wd = now.getDay();
  if (![0, 1, 6].includes(wd)) return null;
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((wd + 6) % 7));
  let start, end, label;
  if (wd === 1) { start = new Date(monday.getTime() - 7 * 864e5); end = monday; label = 'Tuần trước'; }
  else { start = monday; end = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1); label = 'Tuần này'; }
  const span = Math.round((end - start) / 864e5);
  const pStart = new Date(start.getFullYear(), start.getMonth(), start.getDate() - 7);
  const pEnd = new Date(pStart.getFullYear(), pStart.getMonth(), pStart.getDate() + span);
  const inRange = (t, a, b) => { const k = t.date.slice(0, 10); return k >= dayKeyOf(a) && k < dayKeyOf(b); };
  const byCat = {};
  let total = 0, prevTotal = 0;
  for (const t of txs) {
    if (t.type !== 'expense') continue;
    if (inRange(t, start, end)) { total += t.amount; byCat[t.categoryId || ''] = (byCat[t.categoryId || ''] || 0) + t.amount; }
    else if (inRange(t, pStart, pEnd)) prevTotal += t.amount;
  }
  const top = Object.entries(byCat).sort((a, b) => b[1] - a[1])[0] || null;
  return {
    label, weekKey: dayKeyOf(start), start: dayKeyOf(start), end: dayKeyOf(end),
    total, prevTotal, top: top ? { categoryId: top[0] || null, amount: top[1] } : null,
  };
}

/** Khoản `d` có trùng một khoản trong `list` không: cùng mã giao dịch, hoặc cùng loại, số tiền và lệch ≤ 3 phút. */
export function findDup(d, list) {
  const ref = String(d.txRef || '').trim();
  const at = parseISO(d.date).getTime();
  return list.find((t) => {
    if (t === d) return false;
    if (ref && String(t.txRef || '').trim() === ref) return true;
    return t.type === d.type && t.amount === d.amount && !!d.amount && Math.abs(parseISO(t.date).getTime() - at) <= 3 * 60e3;
  }) || null;
}

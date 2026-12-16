// Đổi số đọc bằng chữ tiếng Việt thành chữ số, để câu nói qua micro/Siri đọc được số tiền.
// "năm mươi nghìn ăn trưa" → "50000 ăn trưa", "một triệu hai tiền nhà" → "1200000 tiền nhà",
// "hai trăm rưỡi" → "250" (ghi nhanh hiểu 250 = 250.000đ). Số đứng một mình ("hai ly") để nguyên.
const DIGIT = { 'không': 0, 'một': 1, 'mốt': 1, 'hai': 2, 'ba': 3, 'bốn': 4, 'tư': 4, 'năm': 5, 'lăm': 5, 'nhăm': 5, 'sáu': 6, 'bảy': 7, 'bẩy': 7, 'tám': 8, 'chín': 9 };
const BIG = { 'nghìn': 1e3, 'ngàn': 1e3, 'triệu': 1e6, 'củ': 1e6, 'tỷ': 1e9, 'tỉ': 1e9 };
const MULT = new Set(['mươi', 'mười', 'trăm', 'chục', 'rưỡi', ...Object.keys(BIG)]);
const SKIP = new Set(['linh', 'lẻ']);

function isNumTok(w) { return w in DIGIT || MULT.has(w) || SKIP.has(w) || /^\d{1,3}$/.test(w); }

function evalRun(toks) {
  let total = 0, group = 0, pending = null, lastScale = 1, lastBig = 0;
  for (const w of toks) {
    if (/^\d+$/.test(w)) { if (pending !== null && lastScale === 1) return null; pending = +w; continue; }
    if (w in DIGIT) {
      if (pending !== null && lastScale === 1) return null; // "hai ba" không phải một số
      pending = DIGIT[w]; continue;
    }
    if (SKIP.has(w)) continue;
    if (w === 'mười') { group += 10; lastScale = 10; continue; }
    if (w === 'mươi' || w === 'chục') { group += (pending ?? 1) * 10; pending = null; lastScale = 10; continue; }
    if (w === 'trăm') { group += (pending ?? 1) * 100; pending = null; lastScale = 100; continue; }
    if (w in BIG) {
      const n = group + (pending ?? 0);
      total += (n || 1) * BIG[w]; group = 0; pending = null; lastScale = BIG[w]; lastBig = BIG[w];
      continue;
    }
    if (w === 'rưỡi') {
      if (lastScale >= 1000) total += lastScale / 2; else group += lastScale / 2;
      continue;
    }
  }
  if (lastBig) {
    // "một triệu hai" = 1.200.000, "một triệu hai trăm" = 1.200.000, "năm nghìn tư" = 5.400
    if (group) total += group * (lastBig / 1000);
    if (pending !== null) total += pending * (lastBig / 10);
  } else {
    total += group + (pending ?? 0);
  }
  return total;
}

export function viNumberWords(text) {
  const parts = String(text || '').split(/(\s+)/);
  const out = [];
  let i = 0;
  while (i < parts.length) {
    const w = parts[i].toLowerCase();
    if (w.trim() && isNumTok(w)) {
      // gom một chuỗi từ chỉ số liền nhau
      let j = i, toks = [];
      while (j < parts.length && (parts[j].trim() === '' || isNumTok(parts[j].toLowerCase()))) {
        if (parts[j].trim()) toks.push(parts[j].toLowerCase());
        j++;
      }
      while (toks.length && !(toks[toks.length - 1] in DIGIT || MULT.has(toks[toks.length - 1]) || /^\d+$/.test(toks[toks.length - 1]))) toks.pop();
      const hasMult = toks.some((t) => MULT.has(t));
      const hasWord = toks.some((t) => !/^\d+$/.test(t));
      const first = toks[0] || '';
      const startsWithNum = first in DIGIT || first === 'mười' || /^\d+$/.test(first);
      const prev = out.join('').trimEnd();
      const afterNumber = /[\d.,]$/.test(prev);
      const v = hasMult && hasWord && startsWithNum && !afterNumber ? evalRun(toks) : null;
      if (v) {
        // bỏ phần khoảng trắng cuối đã gom
        let end = j; while (end > i && parts[end - 1].trim() === '') end--;
        out.push(String(Math.round(v)));
        i = end;
        continue;
      }
    }
    out.push(parts[i]);
    i++;
  }
  return out.join('');
}

// Đọc chữ trong ảnh chụp màn hình ngay trên điện thoại (Tesseract, không gửi ảnh đi đâu).
const BASE = new URL('../vendor/tesseract/', import.meta.url).href;
let workerP = null;

function loadScript(src) {
  return new Promise((res, rej) => {
    if (window.Tesseract) return res();
    const s = document.createElement('script');
    s.src = src; s.onload = res; s.onerror = () => rej(new Error('Không tải được bộ đọc chữ'));
    document.head.appendChild(s);
  });
}

async function getWorker(onProgress) {
  if (!workerP) {
    workerP = (async () => {
      await loadScript(BASE + 'tesseract.min.js');
      return window.Tesseract.createWorker('vie', 1, {
        workerPath: BASE + 'worker.min.js',
        corePath: BASE + 'core',
        langPath: BASE + 'lang',
        gzip: true,
        cacheMethod: 'write',
        logger: (m) => onProgress && onProgress(m),
      });
    })().catch((e) => { workerP = null; throw e; });
  }
  return workerP;
}

// Chuyển ảnh sang xám, đảo màu nếu nền tối (ảnh chế độ tối), phóng to vừa đủ để đọc.
async function prepare(file) {
  const bmp = await createImageBitmap(file);
  // Chữ trong ảnh chụp iPhone rất to; thu nhỏ để chữ số tiền cỡ lớn cũng đọc được
  const targetW = Math.min(bmp.width, 820);
  const scale = targetW / bmp.width;
  const w = Math.round(bmp.width * scale), h = Math.round(bmp.height * scale);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bmp, 0, 0, w, h);
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  let sum = 0;
  for (let i = 0; i < d.length; i += 4) {
    const g = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    d[i] = d[i + 1] = d[i + 2] = g; sum += g;
  }
  if (sum / (d.length / 4) < 110) {
    for (let i = 0; i < d.length; i += 4) d[i] = d[i + 1] = d[i + 2] = 255 - d[i];
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

export async function ocrImage(file, onProgress) {
  const worker = await getWorker(onProgress);
  const canvas = await prepare(file);
  await worker.setParameters({ tessedit_pageseg_mode: '3' });
  const { data } = await worker.recognize(canvas);
  return data.text || '';
}

// Lượt đọc thứ hai: cắt ảnh thành từng dải ngang. Tesseract hay bỏ sót dòng số tiền cỡ chữ rất to
// khi đọc cả trang, nhưng đọc từng dải thì thấy.
export async function ocrImageStrips(file, onProgress) {
  const worker = await getWorker(onProgress);
  const full = await prepare(file);
  const stripH = Math.round(full.width * 0.5), overlap = Math.round(stripH * 0.25);
  const lines = [];
  await worker.setParameters({ tessedit_pageseg_mode: '6' });
  for (let y = 0; y < full.height; y += stripH - overlap) {
    const h = Math.min(stripH, full.height - y);
    if (h < 40) break;
    const c = document.createElement('canvas'); c.width = full.width; c.height = h;
    c.getContext('2d').drawImage(full, 0, y, full.width, h, 0, 0, full.width, h);
    const { data } = await worker.recognize(c);
    for (const l of (data.text || '').split('\n').map((x) => x.trim()).filter(Boolean)) {
      if (!lines.slice(-6).includes(l)) lines.push(l);
    }
    if (y + h >= full.height) break;
  }
  await worker.setParameters({ tessedit_pageseg_mode: '3' });
  return lines.join('\n');
}

export function preloadOcr() { return getWorker().catch(() => {}); }

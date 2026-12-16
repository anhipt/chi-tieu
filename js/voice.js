// Thu âm trong app rồi gửi lên hộp thư Cloudflare để chuyển thành chữ.
// Lý do: trên iPhone, app cài ở màn hình chính không dùng được bộ nhận giọng nói của Safari
// (bấm micro không nghe thấy gì). Thu âm bằng MediaRecorder thì chạy được.

export function canRecord() {
  return !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.MediaRecorder);
}

/**
 * Bắt đầu thu. Tự dừng khi im lặng ~1,6 giây sau khi đã nói, hoặc sau 15 giây.
 * Trả về { done: Promise<Blob>, stop() }.
 */
export async function startRecording({ onLevel } = {}) {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  const types = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm'];
  const mimeType = types.find((t) => window.MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(t)) || '';
  const rec = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
  const chunks = [];
  rec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };

  const AC = window.AudioContext || window.webkitAudioContext;
  const ac = new AC();
  const src = ac.createMediaStreamSource(stream);
  const an = ac.createAnalyser();
  an.fftSize = 1024;
  src.connect(an);
  const buf = new Float32Array(an.fftSize);
  const t0 = performance.now();
  let spoke = false, lastLoud = t0, raf = 0, stopped = false;

  const stop = () => {
    if (stopped) return;
    stopped = true;
    cancelAnimationFrame(raf);
    try { rec.state !== 'inactive' && rec.stop(); } catch (e) { /* bỏ qua */ }
  };
  const tick = () => {
    an.getFloatTimeDomainData(buf);
    let sum = 0;
    for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
    const rms = Math.sqrt(sum / buf.length);
    const now = performance.now();
    if (rms > 0.02) { spoke = true; lastLoud = now; }
    onLevel && onLevel(Math.min(1, rms * 12));
    if ((spoke && now - lastLoud > 1600) || now - t0 > 15000 || (!spoke && now - t0 > 7000)) return stop();
    raf = requestAnimationFrame(tick);
  };

  const done = new Promise((resolve, reject) => {
    rec.onstop = () => {
      stream.getTracks().forEach((t) => t.stop());
      ac.close().catch(() => {});
      if (!spoke) return reject(Object.assign(new Error('Không nghe thấy tiếng'), { code: 'silent' }));
      resolve(new Blob(chunks, { type: rec.mimeType || mimeType || 'audio/mp4' }));
    };
    rec.onerror = (e) => reject(e.error || new Error('Thu âm lỗi'));
  });
  rec.start(250);
  raf = requestAnimationFrame(tick);
  return { done, stop };
}

/** Đổi bản thu sang WAV 16 kHz một kênh, base64 — định dạng Whisper đọc chắc chắn được. */
export async function toWavBase64(blob) {
  const AC = window.AudioContext || window.webkitAudioContext;
  const ac = new AC();
  const decoded = await new Promise((res, rej) => {
    blob.arrayBuffer().then((ab) => {
      const p = ac.decodeAudioData(ab, res, rej);
      if (p && p.then) p.then(res, rej);
    }, rej);
  });
  ac.close().catch(() => {});
  const rate = 16000;
  const len = Math.max(1, Math.ceil(decoded.duration * rate));
  const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  const off = new OAC(1, len, rate);
  const s = off.createBufferSource();
  s.buffer = decoded;
  s.connect(off.destination);
  s.start();
  const out = await off.startRendering();
  const pcm = out.getChannelData(0);
  const bytes = new ArrayBuffer(44 + pcm.length * 2);
  const v = new DataView(bytes);
  const w = (o, str) => { for (let i = 0; i < str.length; i++) v.setUint8(o + i, str.charCodeAt(i)); };
  w(0, 'RIFF'); v.setUint32(4, 36 + pcm.length * 2, true); w(8, 'WAVE'); w(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  w(36, 'data'); v.setUint32(40, pcm.length * 2, true);
  for (let i = 0; i < pcm.length; i++) {
    const x = Math.max(-1, Math.min(1, pcm[i]));
    v.setInt16(44 + i * 2, x < 0 ? x * 0x8000 : x * 0x7fff, true);
  }
  const u8 = new Uint8Array(bytes);
  let bin = '';
  for (let i = 0; i < u8.length; i += 0x8000) bin += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  return btoa(bin);
}

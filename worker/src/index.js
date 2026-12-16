// Hộp thư cho app Chi Tiêu: Siri / phím tắt gửi câu vào đây, app kéo về khi mở.
// Chạy trên Cloudflare Workers gói Free, dữ liệu trong 1 Durable Object (SQLite).
import { DurableObject } from 'cloudflare:workers';
// parse.js và categories.js là bản chép từ js/ của app (test kiểm tra 2 bản giống nhau)
import { parseQuick, formatVND } from './parse.js';

export class Inbox extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS items (id TEXT PRIMARY KEY, text TEXT NOT NULL, source TEXT, created INTEGER NOT NULL)`);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT)`);
  }
  getKey() { const r = this.sql.exec(`SELECT v FROM meta WHERE k = 'key'`).toArray(); return r.length ? r[0].v : null; }
  setKey(key) { this.sql.exec(`INSERT OR REPLACE INTO meta (k, v) VALUES ('key', ?)`, key); }
  add(text, source) {
    const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    const created = Date.now();
    this.sql.exec(`INSERT INTO items (id, text, source, created) VALUES (?, ?, ?, ?)`, id, text, source || 'siri', created);
    return { id, created };
  }
  list() { return this.sql.exec(`SELECT id, text, source, created FROM items ORDER BY created LIMIT 500`).toArray(); }
  ack(ids) { for (const id of ids) this.sql.exec(`DELETE FROM items WHERE id = ?`, String(id)); return ids.length; }
}

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type',
  'Access-Control-Max-Age': '86400',
};
const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', ...CORS } });
const text = (s, status = 200) => new Response(s, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8', ...CORS } });

function same(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

async function readBody(req) {
  const ct = req.headers.get('Content-Type') || '';
  if (ct.includes('application/json')) { try { return await req.json(); } catch { return {}; } }
  if (ct.includes('form')) { const f = await req.formData(); return Object.fromEntries(f.entries()); }
  const t = await req.text();
  return { text: t };
}

function sayFor(t) {
  // Câu Siri đọc lại cho người dùng
  const vnNow = new Date(Date.now() + 7 * 3600e3);
  const p = parseQuick(t, { now: vnNow.toISOString().slice(0, 16) });
  if (!p || !p.amount) return 'Đã lưu, nhưng chưa nghe thấy số tiền. Mở app Chi Tiêu để sửa.';
  const kind = p.type === 'income' ? 'thu' : 'chi';
  const money = formatVND(p.amount).replace('đ', ' đồng');
  return `Đã ghi ${kind} ${money}${p.note ? ', ' + p.note : ''}.`;
}

export default {
  async fetch(req, env) {
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    const url = new URL(req.url);
    const box = env.INBOX.get(env.INBOX.idFromName('main'));
    const stored = await box.getKey();
    const auth = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '') || url.searchParams.get('k') || '';
    const path = url.pathname.replace(/\/+$/, '') || '/';

    if (path === '/' && req.method === 'GET') return json({ ok: true, app: 'chitieu-inbox', claimed: !!stored });

    if (path === '/setup' && req.method === 'POST') {
      const body = await readBody(req);
      const key = String(body.key || '');
      if (!/^[A-Za-z0-9_-]{20,64}$/.test(key)) return json({ ok: false, error: 'bad_key' }, 400);
      if (stored && !same(stored, key)) return json({ ok: false, error: 'claimed' }, 403);
      if (!stored) await box.setKey(key);
      return json({ ok: true });
    }

    if (!stored || !same(stored, auth)) return json({ ok: false, error: 'unauthorized' }, 401);

    if ((path === '/add' || path === '/siri' || path === '/sms') && (req.method === 'POST' || req.method === 'GET')) {
      const body = req.method === 'POST' ? await readBody(req) : { text: url.searchParams.get('t') || '' };
      const t = String(body.text || '').trim().slice(0, 2000);
      if (!t) return path === '/siri' ? text('Chưa nghe thấy gì, bạn nói lại nhé.', 400) : json({ ok: false, error: 'empty' }, 400);
      const source = path === '/sms' ? 'sms' : String(body.source || 'siri').slice(0, 20);
      const r = await box.add(t, source);
      const say = source === 'sms' ? 'ok' : sayFor(t);
      return path === '/siri' ? text(say) : json({ ok: true, ...r, say });
    }
    if (path === '/stt' && req.method === 'POST') {
      // Nút micro trong app: nhận âm thanh WAV (base64), trả về chữ tiếng Việt bằng Whisper của Workers AI
      if (!env.AI) return json({ ok: false, error: 'no_ai' }, 501);
      const body = await readBody(req);
      const audio = typeof body.audio === 'string' ? body.audio : '';
      if (!audio || audio.length > 4_000_000) return json({ ok: false, error: 'bad_audio' }, 400);
      try {
        const r = await env.AI.run('@cf/openai/whisper-large-v3-turbo', {
          audio,
          language: 'vi',
          vad_filter: true,
          condition_on_previous_text: false,
          initial_prompt: 'Ghi chi tiêu: 50k ăn trưa, 120 nghìn đi chợ, 1 triệu 2 tiền nhà, cộng 15 triệu lương, 35k trà sữa momo.',
        });
        return json({ ok: true, text: String((r && r.text) || '').trim() });
      } catch (e) {
        return json({ ok: false, error: 'stt_failed', detail: String(e && e.message || e).slice(0, 200) }, 502);
      }
    }
    if (path === '/items' && req.method === 'GET') return json({ ok: true, items: await box.list() });
    if (path === '/ack' && req.method === 'POST') {
      const body = await readBody(req);
      const ids = Array.isArray(body.ids) ? body.ids.slice(0, 500) : [];
      return json({ ok: true, removed: await box.ack(ids) });
    }
    return json({ ok: false, error: 'not_found' }, 404);
  },
};

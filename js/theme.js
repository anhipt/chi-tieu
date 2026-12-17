// Giao diện: nền và màu chủ đạo do người dùng chọn. Lưu trong localStorage để áp ngay khi mở app.
export const BACKGROUNDS = {
  den: { name: 'Đen', dark: true, vars: { bg: '#000000', surface: '#17181c', 'surface-2': '#24252b', 'surface-3': '#303139', line: '#2c2d33', text: '#f5f5f7', 'text-2': '#9a9aa3', 'text-3': '#6b6b74', sheet: '#1b1c21', 'tabbar-bg': 'rgba(36,37,43,.82)', toast: '#2b2c33' } },
  than: { name: 'Than chì', dark: true, vars: { bg: '#121317', surface: '#1d1f25', 'surface-2': '#282a32', 'surface-3': '#353844', line: '#30333c', text: '#f3f4f7', 'text-2': '#a1a4ae', 'text-3': '#70737e', sheet: '#20222a', 'tabbar-bg': 'rgba(44,46,55,.85)', toast: '#30323b' } },
  xanhdem: { name: 'Xanh đêm', dark: true, vars: { bg: '#0b0f1a', surface: '#151b2b', 'surface-2': '#1f2740', 'surface-3': '#2a3452', line: '#26304a', text: '#f4f6fb', 'text-2': '#8a93ab', 'text-3': '#5d6782', sheet: '#121829', 'tabbar-bg': 'rgba(21,27,43,.92)', toast: '#232c46' } },
  rung: { name: 'Xanh rêu', dark: true, vars: { bg: '#0b120e', surface: '#141e18', 'surface-2': '#1d2a22', 'surface-3': '#29392f', line: '#24332a', text: '#eef5f0', 'text-2': '#9bb0a2', 'text-3': '#6a7f71', sheet: '#17221c', 'tabbar-bg': 'rgba(29,42,34,.85)', toast: '#22302a' } },
  sang: { name: 'Sáng', dark: false, vars: { bg: '#f2f2f7', surface: '#ffffff', 'surface-2': '#ececf1', 'surface-3': '#dedee5', line: '#e3e3e9', text: '#111114', 'text-2': '#62626b', 'text-3': '#9a9aa3', sheet: '#f7f7fa', 'tabbar-bg': 'rgba(255,255,255,.86)', toast: '#ffffff' } },
};
export const ACCENTS = [
  ['#7c6cff', 'Tím xanh'], ['#3b8cff', 'Xanh dương'], ['#8e6bf5', 'Tím'], ['#30d158', 'Xanh lá'], ['#2bb3a3', 'Ngọc'],
  ['#ff9f0a', 'Cam'], ['#ff5a8a', 'Hồng'], ['#ff453a', 'Đỏ'],
];
export const DEFAULT_THEME = { bg: 'xanhdem', accent: '#7c6cff' };
// Bản 2.0 đổi giao diện mặc định. Máy chưa từng chọn màu (vẫn là mặc định cũ) thì chuyển sang mặc định mới.
try {
  if (!localStorage.getItem('themeV2')) {
    const old = JSON.parse(localStorage.getItem('theme') || 'null');
    if (!old || (old.bg === 'den' && String(old.accent).toLowerCase() === '#3b8cff')) localStorage.removeItem('theme');
    localStorage.setItem('themeV2', '1');
  }
} catch (e) { /* bỏ qua */ }

// Màu thứ hai cho dải chuyển màu: xoay sắc độ 30° về phía xanh dương
function shiftHue(hex, deg) {
  const n = parseInt(hex.replace('#', ''), 16);
  let r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
  let h = 0, s = 0;
  if (d) {
    s = d / (1 - Math.abs(2 * l - 1));
    h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h *= 60;
  }
  h = (h + deg + 360) % 360;
  const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = l - c / 2;
  [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return '#' + [r, g, b].map((v) => Math.round((v + m) * 255).toString(16).padStart(2, '0')).join('');
}

function rgba(hex, a) {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}

export function loadTheme() {
  try { return { ...DEFAULT_THEME, ...JSON.parse(localStorage.getItem('theme') || '{}') }; } catch (e) { return { ...DEFAULT_THEME }; }
}

export function applyTheme(t = loadTheme()) {
  const bg = BACKGROUNDS[t.bg] || BACKGROUNDS.xanhdem;
  const accent = /^#[0-9a-f]{6}$/i.test(t.accent) ? t.accent : DEFAULT_THEME.accent;
  const root = document.documentElement.style;
  for (const [k, v] of Object.entries(bg.vars)) root.setProperty('--' + k, v);
  root.setProperty('--accent', accent);
  root.setProperty('--accent-2', shiftHue(accent, -30));
  root.setProperty('--accent-soft', rgba(accent, bg.dark ? 0.16 : 0.12));
  root.setProperty('--accent-line', rgba(accent, 0.45));
  root.setProperty('--accent-faint', rgba(accent, 0.06));
  root.setProperty('--composer-fade', bg.vars.bg);
  root.setProperty('--sel-ring', bg.vars.text);
  root.setProperty('--tab-on', bg.dark ? 'rgba(0,0,0,.35)' : 'rgba(0,0,0,.06)');
  document.documentElement.style.colorScheme = bg.dark ? 'dark' : 'light';
  const m = document.querySelector('meta[name="theme-color"]');
  if (m) m.setAttribute('content', bg.vars.bg);
  const sb = document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]');
  if (sb) sb.setAttribute('content', bg.dark ? 'black-translucent' : 'default');
}

export function saveTheme(t) {
  localStorage.setItem('theme', JSON.stringify(t));
  applyTheme(t);
}

applyTheme();

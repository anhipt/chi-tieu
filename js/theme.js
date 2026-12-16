// Giao diện: nền và màu chủ đạo do người dùng chọn. Lưu trong localStorage để áp ngay khi mở app.
export const BACKGROUNDS = {
  den: { name: 'Đen', dark: true, vars: { bg: '#000000', surface: '#17181c', 'surface-2': '#24252b', 'surface-3': '#303139', line: '#2c2d33', text: '#f5f5f7', 'text-2': '#9a9aa3', 'text-3': '#6b6b74', sheet: '#1b1c21', 'tabbar-bg': 'rgba(36,37,43,.82)', toast: '#2b2c33' } },
  than: { name: 'Than chì', dark: true, vars: { bg: '#121317', surface: '#1d1f25', 'surface-2': '#282a32', 'surface-3': '#353844', line: '#30333c', text: '#f3f4f7', 'text-2': '#a1a4ae', 'text-3': '#70737e', sheet: '#20222a', 'tabbar-bg': 'rgba(44,46,55,.85)', toast: '#30323b' } },
  xanhdem: { name: 'Xanh đêm', dark: true, vars: { bg: '#0a0f1e', surface: '#131a2e', 'surface-2': '#1c2540', 'surface-3': '#283252', line: '#243055', text: '#eef2ff', 'text-2': '#98a3c4', 'text-3': '#66729a', sheet: '#161e35', 'tabbar-bg': 'rgba(28,37,64,.85)', toast: '#222c4a' } },
  rung: { name: 'Xanh rêu', dark: true, vars: { bg: '#0b120e', surface: '#141e18', 'surface-2': '#1d2a22', 'surface-3': '#29392f', line: '#24332a', text: '#eef5f0', 'text-2': '#9bb0a2', 'text-3': '#6a7f71', sheet: '#17221c', 'tabbar-bg': 'rgba(29,42,34,.85)', toast: '#22302a' } },
  sang: { name: 'Sáng', dark: false, vars: { bg: '#f2f2f7', surface: '#ffffff', 'surface-2': '#ececf1', 'surface-3': '#dedee5', line: '#e3e3e9', text: '#111114', 'text-2': '#62626b', 'text-3': '#9a9aa3', sheet: '#f7f7fa', 'tabbar-bg': 'rgba(255,255,255,.86)', toast: '#ffffff' } },
};
export const ACCENTS = [
  ['#3b8cff', 'Xanh dương'], ['#8e6bf5', 'Tím'], ['#30d158', 'Xanh lá'], ['#2bb3a3', 'Ngọc'],
  ['#ff9f0a', 'Cam'], ['#ff5a8a', 'Hồng'], ['#ff453a', 'Đỏ'], ['#e0b400', 'Vàng'],
];
export const DEFAULT_THEME = { bg: 'den', accent: '#3b8cff' };

function rgba(hex, a) {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}

export function loadTheme() {
  try { return { ...DEFAULT_THEME, ...JSON.parse(localStorage.getItem('theme') || '{}') }; } catch (e) { return { ...DEFAULT_THEME }; }
}

export function applyTheme(t = loadTheme()) {
  const bg = BACKGROUNDS[t.bg] || BACKGROUNDS.den;
  const accent = /^#[0-9a-f]{6}$/i.test(t.accent) ? t.accent : DEFAULT_THEME.accent;
  const root = document.documentElement.style;
  for (const [k, v] of Object.entries(bg.vars)) root.setProperty('--' + k, v);
  root.setProperty('--accent', accent);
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

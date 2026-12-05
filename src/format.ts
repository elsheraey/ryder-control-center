export const level = (pct: number) => (pct >= 85 ? ' high' : pct >= 60 ? ' mid' : '');

export const tilde = (p: string | null | undefined, home: string) =>
  p && p.startsWith(home) ? '~' + p.slice(home.length) : p || '';

export const base = (p: string | null | undefined) => (p || '').split('/').filter(Boolean).pop() || '/';

// "claude-fable-5-2[1m]" -> "Fable 5.2"
export const modelName = (m: string) =>
  /^claude-/.test(m)
    ? m.slice(7).replace(/\[.*$/, '').replace(/-(\d)/, ' $1').replace(/-(\d)/g, '.$1').replace(/^./, (c) => c.toUpperCase())
    : m;

export const tok = (n: number) => (n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1000 ? Math.round(n / 1000) + 'k' : String(n));

export function ago(ms: number) {
  const s = Math.max(0, (Date.now() - ms) / 1000);
  return s < 60 ? 'now' : s < 3600 ? Math.floor(s / 60) + 'm' : s < 86400 ? Math.floor(s / 3600) + 'h' : Math.floor(s / 86400) + 'd';
}
export const agoLong = (ms: number) => ago(ms) + (ago(ms) === 'now' ? '' : ' ago');

export function until(sec: number) {
  const s = Math.max(0, sec - Date.now() / 1000);
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
  return d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : `${m}m`;
}

// Cliente da API + helpers de formatação.
const KEY = 'fluxo_token';
export const getToken = () => localStorage.getItem(KEY) || '';
export const setToken = (t) => localStorage.setItem(KEY, t);
export const clearToken = () => localStorage.removeItem(KEY);

export async function api(path, { method = 'GET', body, raw, headers } = {}) {
  const res = await fetch('/api/v1' + path, {
    method,
    headers: {
      Authorization: `Bearer ${getToken()}`,
      'X-Fluxo-Source': 'app',
      ...(body !== undefined && !raw ? { 'Content-Type': 'application/json' } : {}),
      ...headers,
    },
    body: body === undefined ? undefined : raw ? body : JSON.stringify(body),
  });
  if (res.status === 401) {
    window.dispatchEvent(new Event('fluxo-auth'));
    throw new Error('Sessão inválida. Entre novamente.');
  }
  const ct = res.headers.get('content-type') || '';
  const data = ct.includes('json') ? await res.json() : await res.text();
  if (!res.ok) throw new Error(data?.error || `Erro ${res.status}`);
  return data;
}

export async function download(path, filename) {
  const res = await fetch('/api/v1' + path, { headers: { Authorization: `Bearer ${getToken()}` } });
  if (!res.ok) throw new Error('Falha ao exportar.');
  const url = URL.createObjectURL(await res.blob());
  const a = Object.assign(document.createElement('a'), { href: url, download: filename });
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export const qs = (o) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== null && v !== '') p.set(k, v);
  const s = p.toString();
  return s ? `?${s}` : '';
};

// ---------- formatação ----------
const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
export const money = (n) => brl.format(n || 0);
export const moneyShort = (n) => {
  const a = Math.abs(n);
  if (a >= 1e6) return `${(n / 1e6).toFixed(1).replace('.', ',')} mi`;
  if (a >= 1e4) return `${(n / 1e3).toFixed(0)} mil`;
  if (a >= 1e3) return `${(n / 1e3).toFixed(1).replace('.', ',')} mil`;
  return Math.round(n).toString();
};

export const pad = (n) => String(n).padStart(2, '0');
export const todayStr = () => {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
export const thisMonth = () => todayStr().slice(0, 7);
export const shiftMonth = (m, n) => {
  const [y, mo] = m.split('-').map(Number);
  const t = y * 12 + (mo - 1) + n;
  return `${Math.floor(t / 12)}-${pad((t % 12) + 1)}`;
};
const utc = (y, m, d) => new Date(Date.UTC(y, m - 1, d, 12));
export const monthLabel = (m) => {
  const [y, mo] = m.split('-').map(Number);
  const s = new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(utc(y, mo, 15));
  return s.charAt(0).toUpperCase() + s.slice(1);
};
export const monthShort = (m) => {
  const [y, mo] = m.split('-').map(Number);
  return new Intl.DateTimeFormat('pt-BR', { month: 'short', timeZone: 'UTC' }).format(utc(y, mo, 15)).replace('.', '');
};
export const dayLabel = (d) => {
  const [y, m, dd] = d.split('-').map(Number);
  const s = new Intl.DateTimeFormat('pt-BR', { weekday: 'short', day: '2-digit', month: 'short', timeZone: 'UTC' }).format(utc(y, m, dd));
  const t = todayStr();
  const prefix = d === t ? 'Hoje · ' : d === shiftDay(t, -1) ? 'Ontem · ' : '';
  return prefix + s.replace(/\./g, '');
};
export const shiftDay = (d, n) => {
  const [y, m, dd] = d.split('-').map(Number);
  const x = new Date(Date.UTC(y, m - 1, dd + n));
  return `${x.getUTCFullYear()}-${pad(x.getUTCMonth() + 1)}-${pad(x.getUTCDate())}`;
};
export const weekday = (d) => {
  const [y, m, dd] = d.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, dd)).getUTCDay();
};

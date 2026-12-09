// Utilitários: erros HTTP, dinheiro, datas e normalização de texto.

export class HttpError extends Error {
  constructor(status, message, extra) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}
export const bad = (message, extra) => new HttpError(400, message, extra);
export const notFound = (message) => new HttpError(404, message);
export const forbidden = (message) => new HttpError(403, message);

/** minúsculas, sem acentos, sem espaços nas pontas. */
export function norm(s) {
  return String(s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim();
}

/** Converte "12,50", "1.234,56", "R$ 9.90" ou número em centavos (inteiro). */
export function parseAmountToCents(v) {
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) throw bad('Valor inválido.');
    return Math.round(v * 100);
  }
  let s = String(v ?? '').replace(/[^\d,.\-]/g, '');
  if (!s || s === '-' ) throw bad(`Valor inválido: "${v}".`);
  const lastComma = s.lastIndexOf(',');
  const lastDot = s.lastIndexOf('.');
  if (lastComma >= 0 && lastDot >= 0) {
    const dec = lastComma > lastDot ? ',' : '.';
    const thou = dec === ',' ? '.' : ',';
    s = s.split(thou).join('').replace(dec, '.');
  } else if (lastComma >= 0) {
    s = s.replace(',', '.');
  }
  const n = Number(s);
  if (!Number.isFinite(n)) throw bad(`Valor inválido: "${v}".`);
  return Math.round(n * 100);
}

/** Lê o valor de um corpo de requisição: `amount` (decimal) ou `amount_cents`. */
export function amountFromInput(input, { required = true } = {}) {
  if (input.amount_cents != null) {
    const c = Number(input.amount_cents);
    if (!Number.isInteger(c)) throw bad('amount_cents deve ser inteiro.');
    return c;
  }
  if (input.amount != null && input.amount !== '') return parseAmountToCents(input.amount);
  if (required) throw bad('Informe o valor (amount).');
  return null;
}

// ---------- datas ----------
export const TZ = process.env.FLUXO_TZ || 'America/Manaus';
const fmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: TZ,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

export function nowLocal() {
  const o = {};
  for (const p of fmt.formatToParts(new Date())) o[p.type] = p.value;
  return `${o.year}-${o.month}-${o.day}T${o.hour}:${o.minute}`;
}
export const todayLocal = () => nowLocal().slice(0, 10);
export const currentMonth = () => todayLocal().slice(0, 7);

const pad = (n) => String(n).padStart(2, '0');
function validDate(y, m, d) {
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function addDays(dateStr, n) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + n));
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
}

/** Soma meses mantendo o dia âncora (ajusta para o último dia do mês quando preciso). */
export function addMonths(dateStr, n, anchorDay) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const day = anchorDay ?? d;
  const total = y * 12 + (m - 1) + n;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  const last = new Date(Date.UTC(ny, nm, 0)).getUTCDate();
  return `${ny}-${pad(nm)}-${pad(Math.min(day, last))}`;
}

/** Aceita "YYYY-MM-DD", "YYYY-MM-DDTHH:mm", "hoje", "ontem", "today", "yesterday". */
export function normalizeWhen(input) {
  if (input == null || input === '') return nowLocal();
  let s = String(input).trim();
  const low = norm(s);
  if (low === 'hoje' || low === 'today' || low === 'agora' || low === 'now') return nowLocal();
  if (low === 'ontem' || low === 'yesterday') s = addDays(todayLocal(), -1);
  if (low === 'anteontem') s = addDays(todayLocal(), -2);
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/.exec(s);
  if (!m) throw bad(`Data inválida: "${input}". Use AAAA-MM-DD (ex.: 2026-12-08).`);
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (!validDate(y, mo, d)) throw bad(`Data inexistente: "${input}".`);
  const date = `${m[1]}-${m[2]}-${m[3]}`;
  const time = m[4] ? `${m[4]}:${m[5]}` : date === todayLocal() ? nowLocal().slice(11) : '12:00';
  return `${date}T${time}`;
}

export function normalizeDate(input) {
  return normalizeWhen(input).slice(0, 10);
}

export function monthRange(month) {
  if (!/^\d{4}-\d{2}$/.test(month || '')) throw bad(`Mês inválido: "${month}". Use AAAA-MM.`);
  const [y, m] = month.split('-').map(Number);
  if (m < 1 || m > 12) throw bad(`Mês inválido: "${month}".`);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from: `${month}-01`, to: `${month}-${pad(last)}` };
}

/** Resolve intervalo a partir de {month} ou {from,to}; padrão = mês atual. */
export function resolveRange({ month, from, to } = {}) {
  if (from || to) {
    return {
      from: from ? normalizeDate(from) : '0000-01-01',
      to: to ? normalizeDate(to) : '9999-12-31',
    };
  }
  return monthRange(month || currentMonth());
}

export function intOrNull(v) {
  if (v == null || v === '') return null;
  const n = Number(v);
  return Number.isInteger(n) ? n : null;
}

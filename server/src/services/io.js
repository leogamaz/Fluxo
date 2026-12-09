// Exportar/importar: JSON (backup completo) e CSV (lançamentos).
import { DATA_TABLES, tx } from '../db.js';
import { bad, norm, parseAmountToCents, normalizeWhen } from '../util.js';
import { resolveLedger, resolveAccount, resolveCategory, createAccount } from './core.js';

// ---------- JSON ----------
export function exportJson(db) {
  const tables = {};
  for (const t of DATA_TABLES) tables[t] = db.prepare(`SELECT * FROM ${t}`).all().map((r) => ({ ...r }));
  return { app: 'fluxo', version: 1, exported_at: new Date().toISOString(), tables };
}

/** mode "replace" apaga os dados atuais (menos tokens) e restaura o backup, preservando ids. */
export function importJson(db, payload, { mode = 'replace' } = {}) {
  if (payload?.app !== 'fluxo' || !payload.tables) throw bad('Arquivo de backup inválido (esperado export do Fluxo).');
  if (mode !== 'replace') throw bad('Somente mode="replace" é suportado.');
  tx(db, () => {
    db.exec('PRAGMA defer_foreign_keys = ON');
    for (const t of [...DATA_TABLES].reverse()) db.exec(`DELETE FROM ${t}`);
    for (const t of DATA_TABLES) {
      const rows = payload.tables[t] || [];
      if (!rows.length) continue;
      const cols = db.prepare(`PRAGMA table_info(${t})`).all().map((c) => c.name);
      const stmt = db.prepare(`INSERT INTO ${t} (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`);
      for (const r of rows) stmt.run(...cols.map((c) => r[c] ?? null));
    }
  });
  return { imported: Object.fromEntries(DATA_TABLES.map((t) => [t, (payload.tables[t] || []).length])) };
}

// ---------- CSV ----------
const CSV_HEAD = ['Data', 'Hora', 'Tipo', 'Categoria', 'Conta', 'Valor', 'Reembolsado', 'Nota', 'Livro'];
const esc = (v) => {
  const s = String(v ?? '');
  return /[",;\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const dec = (c) => (c / 100).toFixed(2);

export function exportCsv(db, { ledger } = {}) {
  const l = ledger ? resolveLedger(db, ledger) : null;
  const rows = db
    .prepare(
      `SELECT t.*, a.name AS account_name, c.name AS category_name, l.name AS ledger_name,
        COALESCE((SELECT SUM(amount_cents) FROM reimbursements r WHERE r.transaction_id=t.id),0) AS reimb
       FROM transactions t JOIN accounts a ON a.id=t.account_id LEFT JOIN categories c ON c.id=t.category_id JOIN ledgers l ON l.id=t.ledger_id
       ${l ? 'WHERE t.ledger_id = ?' : ''} ORDER BY t.occurred_at, t.id`,
    )
    .all(...(l ? [l.id] : []));
  const lines = [CSV_HEAD.join(',')];
  for (const r of rows) {
    lines.push(
      [r.occurred_at.slice(0, 10), r.occurred_at.slice(11, 16), r.type === 'expense' ? 'Despesa' : 'Receita', r.category_name ?? '', r.account_name, dec(r.amount_cents), dec(r.reimb), r.note, r.ledger_name]
        .map(esc)
        .join(','),
    );
  }
  return '﻿' + lines.join('\r\n') + '\r\n';
}

function parseCsv(text) {
  const t = text.replace(/^﻿/, '');
  const first = t.split(/\r?\n/, 1)[0] || '';
  const delim = (first.match(/;/g) || []).length > (first.match(/,/g) || []).length ? ';' : first.includes('\t') ? '\t' : ',';
  const rows = [];
  let row = [];
  let cur = '';
  let q = false;
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (q) {
      if (ch === '"') {
        if (t[i + 1] === '"') { cur += '"'; i++; } else q = false;
      } else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === delim) { row.push(cur); cur = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && t[i + 1] === '\n') i++;
      row.push(cur); cur = '';
      if (row.some((c) => c.trim() !== '')) rows.push(row);
      row = [];
    } else cur += ch;
  }
  row.push(cur);
  if (row.some((c) => c.trim() !== '')) rows.push(row);
  return rows;
}

const ALIASES = {
  date: ['data', 'date', 'dia', 'day'],
  time: ['hora', 'time'],
  type: ['tipo', 'type', 'natureza'],
  category: ['categoria', 'category', 'cat'],
  account: ['conta', 'account', 'asset', 'ativo', 'carteira'],
  amount: ['valor', 'amount', 'quantia', 'montante', 'value'],
  note: ['nota', 'note', 'notas', 'obs', 'observacao', 'descricao', 'description', 'memo', 'remark'],
};

function parseDate(s) {
  const v = String(s).trim();
  let m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})/.exec(v);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  m = /^(\d{4})[/.-](\d{1,2})[/.-](\d{1,2})/.exec(v);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  throw bad(`Data não reconhecida: "${s}".`);
}

/** Importa CSV genérico (inclui o CSV exportado pelo próprio Fluxo e planilhas parecidas). */
export function importCsv(db, text, { ledger, createMissing = true, dryRun = false } = {}) {
  const rows = parseCsv(String(text || ''));
  if (rows.length < 2) throw bad('CSV vazio ou sem cabeçalho.');
  const head = rows[0].map(norm);
  const idx = {};
  for (const [k, names] of Object.entries(ALIASES)) idx[k] = head.findIndex((h) => names.includes(h));
  if (idx.date < 0 || idx.amount < 0) throw bad('O CSV precisa ter colunas de data e valor.', { header: rows[0] });
  const led = resolveLedger(db, ledger);
  const out = { total: rows.length - 1, imported: 0, skipped: 0, errors: [] };
  const run = () => {
    rows.slice(1).forEach((r, i) => {
      try {
        const raw = idx.amount >= 0 ? String(r[idx.amount] ?? '').trim() : '';
        let cents = parseAmountToCents(raw);
        let type = null;
        if (idx.type >= 0) {
          const t = norm(r[idx.type]);
          if (/^(despesa|gasto|saida|expense|debito|saque)/.test(t)) type = 'expense';
          else if (/^(receita|entrada|income|credito|renda)/.test(t)) type = 'income';
          else if (/transfer/.test(t)) { out.skipped++; return; }
        }
        if (!type) type = cents < 0 ? 'expense' : 'income';
        cents = Math.abs(cents);
        if (cents === 0) { out.skipped++; return; }
        const date = parseDate(r[idx.date]);
        const time = idx.time >= 0 && /^\d{1,2}:\d{2}/.test(String(r[idx.time] ?? '').trim()) ? String(r[idx.time]).trim().padStart(5, '0').slice(0, 5) : '12:00';
        const accName = idx.account >= 0 ? String(r[idx.account] ?? '').trim() : '';
        let acc;
        try { acc = resolveAccount(db, accName || null); } catch (e) {
          if (!createMissing || !accName) throw e;
          acc = createAccount(db, { name: accName });
        }
        const catName = idx.category >= 0 ? String(r[idx.category] ?? '').trim() : '';
        const cat = catName ? resolveCategory(db, catName, type, { create: createMissing }) : null;
        db.prepare(
          `INSERT INTO transactions (ledger_id, account_id, category_id, type, amount_cents, note, occurred_at, source) VALUES (?,?,?,?,?,?,?,'import')`,
        ).run(led.id, acc.id, cat?.id ?? null, type, cents, idx.note >= 0 ? String(r[idx.note] ?? '').trim() : '', normalizeWhen(`${date}T${time}`));
        out.imported++;
      } catch (e) {
        out.errors.push({ line: i + 2, error: e.message });
      }
    });
    if (dryRun) throw Object.assign(new Error('dry-run'), { dry: true });
  };
  try {
    tx(db, run);
  } catch (e) {
    if (!e.dry) throw e;
  }
  out.errors = out.errors.slice(0, 50);
  out.dry_run = dryRun;
  return out;
}

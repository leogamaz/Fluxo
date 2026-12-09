// Estatísticas: resumo, por categoria, séries diárias/mensais, calendário e visão geral de contas.
import { bad, resolveRange, addDays, addMonths } from '../util.js';
import { resolveLedger, listAccounts } from './core.js';

// Despesa líquida = valor − reembolsos; receita = valor.
const NET = `CASE WHEN t.type = 'expense'
  THEN t.amount_cents - COALESCE((SELECT SUM(r.amount_cents) FROM reimbursements r WHERE r.transaction_id = t.id), 0)
  ELSE t.amount_cents END`;

function base(db, f) {
  const ledger = resolveLedger(db, f.ledger);
  const { from, to } = resolveRange(f);
  return { ledger, from, to };
}

export function summary(db, f = {}) {
  const { ledger, from, to } = base(db, f);
  const rows = db
    .prepare(
      `SELECT t.type, SUM(${NET}) AS total, COUNT(*) AS n FROM transactions t
       WHERE t.ledger_id = ? AND substr(t.occurred_at,1,10) BETWEEN ? AND ? GROUP BY t.type`,
    )
    .all(ledger.id, from, to);
  const get = (type) => rows.find((r) => r.type === type) || { total: 0, n: 0 };
  const income = get('income').total;
  const expense = get('expense').total;
  return {
    ledger: ledger.name,
    currency: ledger.currency,
    from,
    to,
    income_cents: income,
    expense_cents: expense,
    balance_cents: income - expense,
    income: income / 100,
    expense: expense / 100,
    balance: (income - expense) / 100,
    count: get('income').n + get('expense').n,
  };
}

export function byCategory(db, f = {}) {
  const { ledger, from, to } = base(db, f);
  const type = f.type === 'income' ? 'income' : 'expense';
  const rows = db
    .prepare(
      `SELECT c.id AS category_id, COALESCE(c.name, 'Sem categoria') AS name, COALESCE(c.icon,'❔') AS icon,
              COALESCE(c.color,'#94a3b8') AS color, SUM(${NET}) AS total_cents, COUNT(*) AS count
       FROM transactions t LEFT JOIN categories c ON c.id = t.category_id
       WHERE t.ledger_id = ? AND t.type = ? AND substr(t.occurred_at,1,10) BETWEEN ? AND ?
       GROUP BY c.id ORDER BY total_cents DESC`,
    )
    .all(ledger.id, type, from, to)
    .filter((r) => r.total_cents > 0);
  const sum = rows.reduce((s, r) => s + r.total_cents, 0);
  return {
    type,
    from,
    to,
    total_cents: sum,
    total: sum / 100,
    items: rows.map((r) => ({ ...r, total: r.total_cents / 100, pct: sum ? Math.round((r.total_cents / sum) * 1000) / 10 : 0 })),
  };
}

/** Série por dia ou mês, preenchendo períodos vazios com zero. */
export function series(db, f = {}) {
  const { ledger, from, to } = base(db, f);
  const gran = f.granularity === 'month' ? 'month' : 'day';
  const len = gran === 'month' ? 7 : 10;
  const rows = db
    .prepare(
      `SELECT substr(t.occurred_at,1,${len}) AS period,
              SUM(CASE WHEN t.type='income' THEN ${NET} ELSE 0 END) AS income_cents,
              SUM(CASE WHEN t.type='expense' THEN ${NET} ELSE 0 END) AS expense_cents
       FROM transactions t WHERE t.ledger_id = ? AND substr(t.occurred_at,1,10) BETWEEN ? AND ? GROUP BY period`,
    )
    .all(ledger.id, from, to);
  const map = new Map(rows.map((r) => [r.period, r]));
  const out = [];
  if (gran === 'day') {
    if (from === '0000-01-01' || to === '9999-12-31') throw bad('Para série diária informe month ou from/to.');
    for (let d = from, g = 0; d <= to && g < 800; d = addDays(d, 1), g++) out.push(row(map.get(d), d));
  } else if (rows.length) {
    const periods = rows.map((r) => r.period).sort();
    const first = from === '0000-01-01' ? periods[0] : from.slice(0, 7);
    const last = to === '9999-12-31' ? periods[periods.length - 1] : to.slice(0, 7);
    for (let m = first, g = 0; m <= last && g < 240; m = addMonths(m + '-01', 1).slice(0, 7), g++) out.push(row(map.get(m), m));
  }
  return { granularity: gran, from, to, items: out };

  function row(r, period) {
    const i = r?.income_cents ?? 0;
    const e = r?.expense_cents ?? 0;
    return { period, income_cents: i, expense_cents: e, income: i / 100, expense: e / 100, balance: (i - e) / 100 };
  }
}

export function calendar(db, f = {}) {
  return series(db, { ...f, granularity: 'day' });
}

export function overview(db) {
  const accounts = listAccounts(db);
  const counted = accounts.filter((a) => a.include_in_total);
  const assets = counted.filter((a) => a.balance_cents > 0).reduce((s, a) => s + a.balance_cents, 0);
  const debts = counted.filter((a) => a.balance_cents < 0).reduce((s, a) => s + a.balance_cents, 0);
  return {
    accounts,
    assets_cents: assets,
    debts_cents: debts,
    net_worth_cents: assets + debts,
    assets: assets / 100,
    debts: debts / 100,
    net_worth: (assets + debts) / 100,
  };
}

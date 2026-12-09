// Orçamentos mensais (total e por categoria) e lançamentos recorrentes.
import { tx } from '../db.js';
import {
  bad, notFound, amountFromInput, normalizeDate, monthRange, currentMonth, todayLocal, addDays, addMonths,
} from '../util.js';
import { resolveLedger, resolveAccount, resolveCategory } from './core.js';
import { createTransaction } from './transactions.js';

// ---------- orçamentos ----------
export function budgetStatus(db, f = {}) {
  const ledger = resolveLedger(db, f.ledger);
  const month = f.month || currentMonth();
  const { from, to } = monthRange(month);
  const spentRows = db
    .prepare(
      `SELECT t.category_id, SUM(t.amount_cents - COALESCE((SELECT SUM(r.amount_cents) FROM reimbursements r WHERE r.transaction_id = t.id),0)) AS spent
       FROM transactions t WHERE t.ledger_id = ? AND t.type = 'expense' AND substr(t.occurred_at,1,10) BETWEEN ? AND ? GROUP BY t.category_id`,
    )
    .all(ledger.id, from, to);
  const spentBy = new Map(spentRows.map((r) => [r.category_id, r.spent]));
  const totalSpent = spentRows.reduce((s, r) => s + r.spent, 0);
  const budgets = db.prepare('SELECT * FROM budgets WHERE ledger_id = ?').all(ledger.id);
  const mk = (budget, spent) => ({
    budget_cents: budget,
    spent_cents: spent,
    remaining_cents: budget - spent,
    budget: budget / 100,
    spent: spent / 100,
    remaining: (budget - spent) / 100,
    pct: budget > 0 ? Math.round((spent / budget) * 1000) / 10 : null,
    over: budget > 0 && spent > budget,
  });
  const totalRow = budgets.find((b) => b.category_id == null);
  const cats = budgets
    .filter((b) => b.category_id != null)
    .map((b) => {
      const c = db.prepare('SELECT * FROM categories WHERE id = ?').get(b.category_id);
      return { id: b.id, category_id: b.category_id, name: c?.name, icon: c?.icon, color: c?.color, ...mk(b.amount_cents, spentBy.get(b.category_id) ?? 0) };
    })
    .sort((a, b) => (b.pct ?? 0) - (a.pct ?? 0));
  const budgetedIds = new Set(cats.map((c) => c.category_id));
  const unbudgetedSpent = [...spentBy.entries()].filter(([id]) => !budgetedIds.has(id)).reduce((s, [, v]) => s + v, 0);
  return {
    month,
    total: totalRow ? { id: totalRow.id, ...mk(totalRow.amount_cents, totalSpent) } : { id: null, ...mk(0, totalSpent), pct: null },
    categories: cats,
    unbudgeted_spent_cents: unbudgetedSpent,
    unbudgeted_spent: unbudgetedSpent / 100,
  };
}

/** category vazio/null = orçamento total do mês. amount 0 remove. */
export function setBudget(db, input) {
  const ledger = resolveLedger(db, input.ledger);
  const cents = amountFromInput(input);
  if (cents < 0) throw bad('O orçamento não pode ser negativo.');
  const cat = input.category != null && input.category !== '' ? resolveCategory(db, input.category, 'expense') : null;
  const catId = cat?.id ?? null;
  const existing = db.prepare('SELECT id FROM budgets WHERE ledger_id = ? AND IFNULL(category_id,0) = ?').get(ledger.id, catId ?? 0);
  if (cents === 0) {
    if (existing) db.prepare('DELETE FROM budgets WHERE id = ?').run(existing.id);
    return { removed: true };
  }
  if (existing) db.prepare('UPDATE budgets SET amount_cents = ? WHERE id = ?').run(cents, existing.id);
  else db.prepare('INSERT INTO budgets (ledger_id, category_id, amount_cents) VALUES (?,?,?)').run(ledger.id, catId, cents);
  return budgetStatus(db, { ledger: ledger.id });
}

// ---------- recorrências ----------
const FREQ = ['daily', 'weekly', 'monthly', 'yearly'];
const SELECT_REC = `SELECT r.*, a.name AS account_name, c.name AS category_name, c.icon AS category_icon, l.name AS ledger_name
  FROM recurrences r JOIN accounts a ON a.id = r.account_id LEFT JOIN categories c ON c.id = r.category_id JOIN ledgers l ON l.id = r.ledger_id`;
const shapeRec = (r) => ({ ...r, amount: r.amount_cents / 100 });

function occurrence(rec, n) {
  const step = rec.every * n;
  switch (rec.frequency) {
    case 'daily': return addDays(rec.start_date, step);
    case 'weekly': return addDays(rec.start_date, step * 7);
    case 'monthly': return addMonths(rec.start_date, step, Number(rec.start_date.slice(8, 10)));
    default: return addMonths(rec.start_date, step * 12, Number(rec.start_date.slice(8, 10)));
  }
}

export function listRecurrences(db) {
  return db.prepare(`${SELECT_REC} ORDER BY r.active DESC, r.next_date`).all().map(shapeRec);
}

export function createRecurrence(db, input) {
  if (!['expense', 'income'].includes(input.type)) throw bad('type deve ser expense ou income.');
  if (!FREQ.includes(input.frequency)) throw bad(`frequency deve ser: ${FREQ.join(', ')}.`);
  const cents = amountFromInput(input);
  if (cents <= 0) throw bad('O valor deve ser maior que zero.');
  const every = Math.max(1, Number(input.every) || 1);
  const ledger = resolveLedger(db, input.ledger);
  const account = resolveAccount(db, input.account ?? input.account_id);
  const cat = resolveCategory(db, input.category ?? input.category_id, input.type, { create: input.create_category_if_missing === true });
  const start = normalizeDate(input.start_date ?? input.date ?? todayLocal());
  const end = input.end_date ? normalizeDate(input.end_date) : null;
  const r = db
    .prepare(
      `INSERT INTO recurrences (ledger_id, account_id, category_id, type, amount_cents, note, frequency, every, start_date, end_date, next_date)
       VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
    )
    .run(ledger.id, account.id, cat?.id ?? null, input.type, cents, String(input.note ?? '').trim(), input.frequency, every, start, end, start);
  runDueRecurrences(db);
  return shapeRec(db.prepare(`${SELECT_REC} WHERE r.id = ?`).get(r.lastInsertRowid));
}

export function updateRecurrence(db, id, patch) {
  const cur = db.prepare('SELECT * FROM recurrences WHERE id = ?').get(id);
  if (!cur) throw notFound('Recorrência não encontrada.');
  const cents = amountFromInput(patch, { required: false }) ?? cur.amount_cents;
  const account = patch.account != null ? resolveAccount(db, patch.account) : { id: cur.account_id };
  const type = patch.type ?? cur.type;
  const catId = 'category' in patch ? resolveCategory(db, patch.category, type)?.id ?? null : cur.category_id;
  db.prepare('UPDATE recurrences SET account_id=?, category_id=?, type=?, amount_cents=?, note=?, end_date=?, active=? WHERE id=?').run(
    account.id, catId, type, cents,
    patch.note != null ? String(patch.note).trim() : cur.note,
    'end_date' in patch ? (patch.end_date ? normalizeDate(patch.end_date) : null) : cur.end_date,
    patch.active == null ? cur.active : patch.active ? 1 : 0,
    id,
  );
  return shapeRec(db.prepare(`${SELECT_REC} WHERE r.id = ?`).get(id));
}

export function deleteRecurrence(db, id) {
  if (!db.prepare('SELECT 1 FROM recurrences WHERE id = ?').get(id)) throw notFound('Recorrência não encontrada.');
  db.prepare('DELETE FROM recurrences WHERE id = ?').run(id);
  return { deleted: true };
}

/** Gera os lançamentos vencidos (até hoje). Seguro para chamar várias vezes. */
export function runDueRecurrences(db) {
  const today = todayLocal();
  let created = 0;
  tx(db, () => {
    const due = db.prepare('SELECT * FROM recurrences WHERE active = 1 AND next_date <= ?').all(today);
    for (const rec of due) {
      let guard = 0;
      let cur = { ...rec };
      while (cur.next_date <= today && (!cur.end_date || cur.next_date <= cur.end_date) && guard++ < 400) {
        db.prepare(
          `INSERT INTO transactions (ledger_id, account_id, category_id, type, amount_cents, note, occurred_at, source, recurrence_id)
           VALUES (?,?,?,?,?,?,?,'recurring',?)`,
        ).run(cur.ledger_id, cur.account_id, cur.category_id, cur.type, cur.amount_cents, cur.note, `${cur.next_date}T08:00`, cur.id);
        created++;
        cur.generated += 1;
        cur.next_date = occurrence(cur, cur.generated);
      }
      const finished = cur.end_date && cur.next_date > cur.end_date;
      db.prepare('UPDATE recurrences SET generated = ?, next_date = ?, active = ? WHERE id = ?').run(
        cur.generated, cur.next_date, finished ? 0 : 1, rec.id,
      );
    }
  });
  return { created };
}

export { createTransaction };

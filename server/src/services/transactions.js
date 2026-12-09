// Lançamentos, reembolsos, transferências e ajustes de saldo.
import { tx } from '../db.js';
import { bad, notFound, amountFromInput, normalizeWhen, normalizeDate, resolveRange, intOrNull } from '../util.js';
import { resolveLedger, resolveAccount, resolveCategory, getAccount } from './core.js';

const SELECT_TX = `
  SELECT t.*, a.name AS account_name, a.icon AS account_icon,
         c.name AS category_name, c.icon AS category_icon, c.color AS category_color,
         l.name AS ledger_name,
         COALESCE((SELECT SUM(amount_cents) FROM reimbursements r WHERE r.transaction_id = t.id), 0) AS reimbursed_cents
  FROM transactions t
  LEFT JOIN accounts a ON a.id = t.account_id
  LEFT JOIN categories c ON c.id = t.category_id
  LEFT JOIN ledgers l ON l.id = t.ledger_id`;

const shapeTx = (r) => ({
  ...r,
  amount: r.amount_cents / 100,
  reimbursed: r.reimbursed_cents / 100,
  date: r.occurred_at.slice(0, 10),
  time: r.occurred_at.slice(11, 16),
});

export function getTransaction(db, id) {
  const r = db.prepare(`${SELECT_TX} WHERE t.id = ?`).get(id);
  if (!r) throw notFound(`Lançamento ${id} não encontrado.`);
  const t = shapeTx(r);
  t.reimbursements = db.prepare('SELECT * FROM reimbursements WHERE transaction_id = ? ORDER BY occurred_at').all(id);
  return t;
}

/** Filtros: ledger, from, to, month, account, category, type, q, min, max, limit, offset. */
export function listTransactions(db, f = {}) {
  const where = [];
  const params = [];
  const ledger = f.ledger === 'all' ? null : resolveLedger(db, f.ledger);
  if (ledger) {
    where.push('t.ledger_id = ?');
    params.push(ledger.id);
  }
  if (f.month || f.from || f.to) {
    const { from, to } = resolveRange(f);
    where.push('substr(t.occurred_at,1,10) BETWEEN ? AND ?');
    params.push(from, to);
  }
  if (f.account) {
    where.push('t.account_id = ?');
    params.push(resolveAccount(db, f.account).id);
  }
  if (f.category) {
    if (f.category === 'none') where.push('t.category_id IS NULL');
    else {
      const id = intOrNull(f.category);
      if (id != null) {
        where.push('t.category_id = ?');
        params.push(id);
      } else {
        where.push('t.category_id = ?');
        params.push(resolveCategoryAnyKind(db, f.category).id);
      }
    }
  }
  if (f.type) {
    if (!['expense', 'income'].includes(f.type)) throw bad('type deve ser expense ou income.');
    where.push('t.type = ?');
    params.push(f.type);
  }
  if (f.q) {
    where.push('(t.note LIKE ? OR c.name LIKE ? OR a.name LIKE ?)');
    const like = `%${f.q}%`;
    params.push(like, like, like);
  }
  if (f.min != null && f.min !== '') {
    where.push('t.amount_cents >= ?');
    params.push(Math.round(Number(f.min) * 100));
  }
  if (f.max != null && f.max !== '') {
    where.push('t.amount_cents <= ?');
    params.push(Math.round(Number(f.max) * 100));
  }
  const W = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const limit = Math.min(Math.max(intOrNull(f.limit) ?? 200, 1), 1000);
  const offset = Math.max(intOrNull(f.offset) ?? 0, 0);
  const total = db
    .prepare(`SELECT COUNT(*) AS n FROM transactions t LEFT JOIN categories c ON c.id=t.category_id LEFT JOIN accounts a ON a.id=t.account_id ${W}`)
    .get(...params).n;
  const items = db
    .prepare(`${SELECT_TX} ${W} ORDER BY t.occurred_at DESC, t.id DESC LIMIT ? OFFSET ?`)
    .all(...params, limit, offset)
    .map(shapeTx);
  return { items, total, limit, offset };
}

function resolveCategoryAnyKind(db, ref) {
  for (const kind of ['expense', 'income']) {
    try {
      return resolveCategory(db, ref, kind);
    } catch {
      /* tenta o outro tipo */
    }
  }
  throw bad(`Categoria "${ref}" não encontrada.`, { options: db.prepare('SELECT name FROM categories WHERE archived=0').all().map((r) => r.name) });
}

function validateType(type) {
  if (!['expense', 'income'].includes(type)) throw bad('type deve ser "expense" (despesa) ou "income" (receita).');
}

export function createTransaction(db, input, { source = 'app' } = {}) {
  validateType(input.type);
  const cents = amountFromInput(input);
  if (cents <= 0) throw bad('O valor deve ser maior que zero.');
  const ledger = resolveLedger(db, input.ledger ?? input.ledger_id);
  const account = resolveAccount(db, input.account ?? input.account_id);
  const category = resolveCategory(db, input.category ?? input.category_id, input.type, {
    create: input.create_category_if_missing === true,
  });
  const when = normalizeWhen(input.occurred_at ?? input.date);
  const r = db
    .prepare(
      `INSERT INTO transactions (ledger_id, account_id, category_id, type, amount_cents, note, occurred_at, source, recurrence_id)
       VALUES (?,?,?,?,?,?,?,?,?)`,
    )
    .run(ledger.id, account.id, category?.id ?? null, input.type, cents, String(input.note ?? '').trim(), when, source, input.recurrence_id ?? null);
  return getTransaction(db, r.lastInsertRowid);
}

export function createTransactions(db, items, opts) {
  if (!Array.isArray(items) || !items.length) throw bad('Envie uma lista de lançamentos.');
  if (items.length > 500) throw bad('No máximo 500 lançamentos por vez.');
  return tx(db, () => items.map((it, i) => {
    try {
      return createTransaction(db, it, opts);
    } catch (e) {
      e.message = `Item ${i + 1}: ${e.message}`;
      throw e;
    }
  }));
}

export function updateTransaction(db, id, patch) {
  const cur = getTransaction(db, id);
  const type = patch.type ?? cur.type;
  validateType(type);
  const cents = amountFromInput(patch, { required: false }) ?? cur.amount_cents;
  if (cents <= 0) throw bad('O valor deve ser maior que zero.');
  if (cents < cur.reimbursed_cents) throw bad('O valor não pode ficar menor que o total já reembolsado.');
  const ledger = patch.ledger != null || patch.ledger_id != null ? resolveLedger(db, patch.ledger ?? patch.ledger_id) : { id: cur.ledger_id };
  const account = patch.account != null || patch.account_id != null ? resolveAccount(db, patch.account ?? patch.account_id) : { id: cur.account_id };
  let categoryId = cur.category_id;
  if ('category' in patch || 'category_id' in patch || patch.type) {
    const ref = 'category' in patch ? patch.category : 'category_id' in patch ? patch.category_id : cur.category_id;
    categoryId = resolveCategory(db, ref, type, { create: patch.create_category_if_missing === true })?.id ?? null;
  }
  const when = patch.occurred_at || patch.date ? normalizeWhen(patch.occurred_at ?? patch.date) : cur.occurred_at;
  db.prepare(
    `UPDATE transactions SET ledger_id=?, account_id=?, category_id=?, type=?, amount_cents=?, note=?, occurred_at=?, updated_at=datetime('now') WHERE id=?`,
  ).run(ledger.id, account.id, categoryId, type, cents, patch.note != null ? String(patch.note).trim() : cur.note, when, id);
  return getTransaction(db, id);
}

export function deleteTransaction(db, id) {
  const cur = getTransaction(db, id);
  db.prepare('DELETE FROM transactions WHERE id = ?').run(cur.id);
  return { deleted: true, id: cur.id };
}

// ---------- reembolsos ----------
export function createReimbursement(db, transactionId, input) {
  const t = getTransaction(db, transactionId);
  if (t.type !== 'expense') throw bad('Só despesas podem ser reembolsadas.');
  const cents = amountFromInput(input);
  if (cents <= 0) throw bad('O valor deve ser maior que zero.');
  if (t.reimbursed_cents + cents > t.amount_cents) {
    throw bad(`Reembolso excede a despesa. Restante possível: ${(t.amount_cents - t.reimbursed_cents) / 100}.`);
  }
  const account = input.account != null || input.account_id != null ? resolveAccount(db, input.account ?? input.account_id) : { id: t.account_id };
  const r = db
    .prepare('INSERT INTO reimbursements (transaction_id, account_id, amount_cents, occurred_at, note) VALUES (?,?,?,?,?)')
    .run(t.id, account.id, cents, normalizeWhen(input.occurred_at ?? input.date), String(input.note ?? '').trim());
  return { id: Number(r.lastInsertRowid), transaction: getTransaction(db, t.id) };
}

export function deleteReimbursement(db, id) {
  const r = db.prepare('SELECT * FROM reimbursements WHERE id = ?').get(id);
  if (!r) throw notFound('Reembolso não encontrado.');
  db.prepare('DELETE FROM reimbursements WHERE id = ?').run(id);
  return { deleted: true };
}

// ---------- transferências ----------
const shapeTransfer = (r) => ({ ...r, amount: r.amount_cents / 100, fee: r.fee_cents / 100, date: r.occurred_at.slice(0, 10) });
const SELECT_TRANSFER = `SELECT t.*, f.name AS from_name, f.icon AS from_icon, d.name AS to_name, d.icon AS to_icon
  FROM transfers t JOIN accounts f ON f.id = t.from_account_id JOIN accounts d ON d.id = t.to_account_id`;

export function listTransfers(db, f = {}) {
  const where = [];
  const params = [];
  if (f.month || f.from || f.to) {
    const { from, to } = resolveRange(f);
    where.push('substr(t.occurred_at,1,10) BETWEEN ? AND ?');
    params.push(from, to);
  }
  if (f.account) {
    const a = resolveAccount(db, f.account);
    where.push('(t.from_account_id = ? OR t.to_account_id = ?)');
    params.push(a.id, a.id);
  }
  const W = where.length ? 'WHERE ' + where.join(' AND ') : '';
  return db.prepare(`${SELECT_TRANSFER} ${W} ORDER BY t.occurred_at DESC, t.id DESC LIMIT 500`).all(...params).map(shapeTransfer);
}

export function createTransfer(db, input, { source = 'app' } = {}) {
  const from = resolveAccount(db, input.from ?? input.from_account ?? input.from_account_id);
  const to = resolveAccount(db, input.to ?? input.to_account ?? input.to_account_id);
  if (from.id === to.id) throw bad('Origem e destino precisam ser contas diferentes.');
  const cents = amountFromInput(input);
  if (cents <= 0) throw bad('O valor deve ser maior que zero.');
  const fee = input.fee_cents ?? (input.fee ? Math.round(Number(input.fee) * 100) : 0);
  if (fee < 0) throw bad('A taxa não pode ser negativa.');
  const r = db
    .prepare('INSERT INTO transfers (from_account_id, to_account_id, amount_cents, fee_cents, occurred_at, note, source) VALUES (?,?,?,?,?,?,?)')
    .run(from.id, to.id, cents, fee, normalizeWhen(input.occurred_at ?? input.date), String(input.note ?? '').trim(), source);
  return shapeTransfer(db.prepare(`${SELECT_TRANSFER} WHERE t.id = ?`).get(r.lastInsertRowid));
}

export function deleteTransfer(db, id) {
  if (!db.prepare('SELECT 1 FROM transfers WHERE id = ?').get(id)) throw notFound('Transferência não encontrada.');
  db.prepare('DELETE FROM transfers WHERE id = ?').run(id);
  return { deleted: true };
}

// ---------- ajustes de saldo ----------
export function listAdjustments(db, { account } = {}) {
  const rows = account
    ? db.prepare('SELECT j.*, a.name AS account_name FROM adjustments j JOIN accounts a ON a.id=j.account_id WHERE j.account_id = ? ORDER BY j.occurred_at DESC').all(resolveAccount(db, account).id)
    : db.prepare('SELECT j.*, a.name AS account_name FROM adjustments j JOIN accounts a ON a.id=j.account_id ORDER BY j.occurred_at DESC LIMIT 500').all();
  return rows.map((r) => ({ ...r, delta: r.delta_cents / 100, date: r.occurred_at.slice(0, 10) }));
}

/** Informe `balance` (saldo desejado) ou `delta` (diferença). */
export function createAdjustment(db, input) {
  const acc = resolveAccount(db, input.account ?? input.account_id);
  const current = getAccount(db, acc.id).balance_cents;
  let delta;
  if (input.balance != null || input.balance_cents != null) {
    const target = input.balance_cents ?? Math.round(Number(input.balance) * 100);
    delta = target - current;
  } else if (input.delta != null || input.delta_cents != null) {
    delta = input.delta_cents ?? Math.round(Number(input.delta) * 100);
  } else throw bad('Informe balance (saldo desejado) ou delta.');
  if (!Number.isInteger(delta)) throw bad('Valor inválido.');
  if (delta === 0) return { unchanged: true, account: getAccount(db, acc.id) };
  const r = db
    .prepare('INSERT INTO adjustments (account_id, delta_cents, occurred_at, note) VALUES (?,?,?,?)')
    .run(acc.id, delta, normalizeWhen(input.occurred_at ?? input.date), String(input.note ?? '').trim());
  return { id: Number(r.lastInsertRowid), delta: delta / 100, account: getAccount(db, acc.id) };
}

export function deleteAdjustment(db, id) {
  if (!db.prepare('SELECT 1 FROM adjustments WHERE id = ?').get(id)) throw notFound('Ajuste não encontrado.');
  db.prepare('DELETE FROM adjustments WHERE id = ?').run(id);
  return { deleted: true };
}

export { normalizeDate };

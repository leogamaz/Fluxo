// Livros, contas, categorias e resolução de referências (id ou nome).
import { bad, notFound, norm } from '../util.js';

const ACCOUNT_KINDS = ['cash', 'bank', 'card', 'invest', 'other'];

/** Acha um registro por id ou por nome (sem acento/maiúsculas; aceita nome parcial único). */
function findByRef(rows, ref, label) {
  if (ref != null && /^\d+$/.test(String(ref))) {
    const hit = rows.find((r) => r.id === Number(ref));
    if (hit) return hit;
  }
  const n = norm(ref);
  const exact = rows.find((r) => norm(r.name) === n);
  if (exact) return exact;
  const partial = rows.filter((r) => n && (norm(r.name).includes(n) || n.includes(norm(r.name))));
  if (partial.length === 1) return partial[0];
  throw bad(`${label} "${ref}" não encontrado(a).`, { options: rows.map((r) => r.name) });
}

// ---------- livros ----------
export const listLedgers = (db) => db.prepare('SELECT * FROM ledgers ORDER BY id').all();

export function resolveLedger(db, ref) {
  const rows = listLedgers(db);
  if (!rows.length) throw bad('Nenhum livro cadastrado.');
  if (ref == null || ref === '') return rows[0];
  return findByRef(rows, ref, 'Livro');
}

export function createLedger(db, { name, currency }) {
  if (!name?.trim()) throw bad('Informe o nome do livro.');
  const r = db.prepare('INSERT INTO ledgers (name, currency) VALUES (?,?)').run(name.trim(), currency || 'BRL');
  return db.prepare('SELECT * FROM ledgers WHERE id = ?').get(r.lastInsertRowid);
}

export function updateLedger(db, id, patch) {
  const cur = resolveLedger(db, id);
  db.prepare('UPDATE ledgers SET name = ?, currency = ? WHERE id = ?').run(
    patch.name?.trim() || cur.name,
    patch.currency || cur.currency,
    cur.id,
  );
  return resolveLedger(db, cur.id);
}

export function deleteLedger(db, id) {
  const cur = resolveLedger(db, id);
  if (listLedgers(db).length <= 1) throw bad('Não é possível apagar o único livro.');
  db.prepare('DELETE FROM ledgers WHERE id = ?').run(cur.id);
  return { deleted: true };
}

// ---------- contas ----------
const BALANCE_SQL = `
  a.initial_cents
  + COALESCE((SELECT SUM(CASE type WHEN 'income' THEN amount_cents ELSE -amount_cents END) FROM transactions WHERE account_id = a.id), 0)
  + COALESCE((SELECT SUM(amount_cents) FROM reimbursements WHERE account_id = a.id), 0)
  + COALESCE((SELECT SUM(amount_cents) FROM transfers WHERE to_account_id = a.id), 0)
  - COALESCE((SELECT SUM(amount_cents + fee_cents) FROM transfers WHERE from_account_id = a.id), 0)
  + COALESCE((SELECT SUM(delta_cents) FROM adjustments WHERE account_id = a.id), 0)`;

const shapeAccount = (r) => ({ ...r, balance: r.balance_cents / 100, initial: r.initial_cents / 100 });

export function listAccounts(db, { includeArchived = false } = {}) {
  const rows = db
    .prepare(
      `SELECT a.*, (${BALANCE_SQL}) AS balance_cents FROM accounts a
       ${includeArchived ? '' : 'WHERE a.archived = 0'} ORDER BY a.archived, a.sort, a.id`,
    )
    .all();
  return rows.map(shapeAccount);
}

export function getAccount(db, id) {
  const r = db.prepare(`SELECT a.*, (${BALANCE_SQL}) AS balance_cents FROM accounts a WHERE a.id = ?`).get(id);
  if (!r) throw notFound('Conta não encontrada.');
  return shapeAccount(r);
}

export function resolveAccount(db, ref) {
  const rows = db.prepare('SELECT * FROM accounts WHERE archived = 0 ORDER BY sort, id').all();
  if (ref == null || ref === '') {
    const def = db.prepare("SELECT value FROM settings WHERE key = 'default_account'").get();
    const hit = def && rows.find((r) => r.id === Number(def.value));
    if (hit) return hit;
    if (rows[0]) return rows[0];
    const id = db.prepare("INSERT INTO accounts (name, kind, icon) VALUES ('Carteira','cash','👛')").run().lastInsertRowid;
    return db.prepare('SELECT * FROM accounts WHERE id = ?').get(id);
  }
  return findByRef(rows, ref, 'Conta');
}

export function createAccount(db, input) {
  if (!input.name?.trim()) throw bad('Informe o nome da conta.');
  const kind = ACCOUNT_KINDS.includes(input.kind) ? input.kind : 'other';
  const initial = input.initial_cents ?? Math.round(Number(input.initial ?? input.balance ?? 0) * 100);
  const sort = db.prepare('SELECT COALESCE(MAX(sort),0)+1 AS n FROM accounts').get().n;
  const r = db
    .prepare('INSERT INTO accounts (name, kind, icon, color, initial_cents, include_in_total, sort) VALUES (?,?,?,?,?,?,?)')
    .run(
      input.name.trim(),
      kind,
      input.icon || '👛',
      input.color || '#14b8a6',
      initial,
      input.include_in_total === false || input.include_in_total === 0 ? 0 : 1,
      sort,
    );
  return getAccount(db, r.lastInsertRowid);
}

export function updateAccount(db, id, patch) {
  const cur = getAccount(db, id);
  const initial =
    patch.initial_cents ?? (patch.initial != null ? Math.round(Number(patch.initial) * 100) : cur.initial_cents);
  db.prepare(
    'UPDATE accounts SET name=?, kind=?, icon=?, color=?, initial_cents=?, include_in_total=?, archived=?, sort=? WHERE id=?',
  ).run(
    patch.name?.trim() || cur.name,
    ACCOUNT_KINDS.includes(patch.kind) ? patch.kind : cur.kind,
    patch.icon ?? cur.icon,
    patch.color ?? cur.color,
    initial,
    patch.include_in_total == null ? cur.include_in_total : patch.include_in_total ? 1 : 0,
    patch.archived == null ? cur.archived : patch.archived ? 1 : 0,
    patch.sort ?? cur.sort,
    cur.id,
  );
  return getAccount(db, cur.id);
}

export function deleteAccount(db, id) {
  const cur = getAccount(db, id);
  const used =
    db.prepare('SELECT 1 FROM transactions WHERE account_id = ? LIMIT 1').get(cur.id) ||
    db.prepare('SELECT 1 FROM transfers WHERE from_account_id = ? OR to_account_id = ? LIMIT 1').get(cur.id, cur.id) ||
    db.prepare('SELECT 1 FROM recurrences WHERE account_id = ? LIMIT 1').get(cur.id) ||
    db.prepare('SELECT 1 FROM reimbursements WHERE account_id = ? LIMIT 1').get(cur.id);
  if (used) {
    db.prepare('UPDATE accounts SET archived = 1 WHERE id = ?').run(cur.id);
    return { deleted: false, archived: true };
  }
  db.prepare('DELETE FROM accounts WHERE id = ?').run(cur.id);
  return { deleted: true };
}

// ---------- categorias ----------
export function listCategories(db, { kind, includeArchived = false } = {}) {
  const where = [];
  const params = [];
  if (!includeArchived) where.push('archived = 0');
  if (kind) {
    where.push('kind = ?');
    params.push(kind);
  }
  return db
    .prepare(`SELECT * FROM categories ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY kind, sort, id`)
    .all(...params);
}

/** `kind` obrigatório. Com `create`, cria a categoria se não existir. Sem ref → null. */
export function resolveCategory(db, ref, kind, { create = false } = {}) {
  if (ref == null || ref === '') return null;
  const rows = listCategories(db, { kind });
  try {
    return findByRef(rows, ref, 'Categoria');
  } catch (e) {
    if (create && !/^\d+$/.test(String(ref))) return createCategory(db, { name: String(ref), kind });
    throw e;
  }
}

export function createCategory(db, input) {
  if (!input.name?.trim()) throw bad('Informe o nome da categoria.');
  if (!['expense', 'income'].includes(input.kind)) throw bad('kind deve ser "expense" ou "income".');
  const sort = db.prepare('SELECT COALESCE(MAX(sort),0)+1 AS n FROM categories WHERE kind = ?').get(input.kind).n;
  const r = db
    .prepare('INSERT INTO categories (name, kind, icon, color, sort) VALUES (?,?,?,?,?)')
    .run(input.name.trim(), input.kind, input.icon || '📦', input.color || '#64748b', sort);
  return db.prepare('SELECT * FROM categories WHERE id = ?').get(r.lastInsertRowid);
}

export function updateCategory(db, id, patch) {
  const cur = db.prepare('SELECT * FROM categories WHERE id = ?').get(id);
  if (!cur) throw notFound('Categoria não encontrada.');
  db.prepare('UPDATE categories SET name=?, icon=?, color=?, archived=?, sort=? WHERE id=?').run(
    patch.name?.trim() || cur.name,
    patch.icon ?? cur.icon,
    patch.color ?? cur.color,
    patch.archived == null ? cur.archived : patch.archived ? 1 : 0,
    patch.sort ?? cur.sort,
    cur.id,
  );
  return db.prepare('SELECT * FROM categories WHERE id = ?').get(cur.id);
}

export function deleteCategory(db, id) {
  const cur = db.prepare('SELECT * FROM categories WHERE id = ?').get(id);
  if (!cur) throw notFound('Categoria não encontrada.');
  const used =
    db.prepare('SELECT 1 FROM transactions WHERE category_id = ? LIMIT 1').get(id) ||
    db.prepare('SELECT 1 FROM recurrences WHERE category_id = ? LIMIT 1').get(id);
  if (used) {
    db.prepare('UPDATE categories SET archived = 1 WHERE id = ?').run(id);
    return { deleted: false, archived: true };
  }
  db.prepare('DELETE FROM categories WHERE id = ?').run(id);
  return { deleted: true };
}

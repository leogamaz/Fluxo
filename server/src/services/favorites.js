// Favoritos: modelos de lançamento para repetir com um toque (ex.: "Café da manhã", "Ônibus").
import { bad, notFound, amountFromInput } from '../util.js';
import { resolveAccount, resolveCategory } from './core.js';
import { createTransaction } from './transactions.js';

const SELECT = `SELECT f.*, c.name AS category_name, c.icon AS category_icon, c.color AS category_color, a.name AS account_name
  FROM favorites f LEFT JOIN categories c ON c.id = f.category_id LEFT JOIN accounts a ON a.id = f.account_id`;
const shape = (r) => ({ ...r, amount: r.amount_cents == null ? null : r.amount_cents / 100 });

export const listFavorites = (db) => db.prepare(`${SELECT} ORDER BY f.sort, f.id`).all().map(shape);

export function getFavorite(db, id) {
  const r = db.prepare(`${SELECT} WHERE f.id = ?`).get(id);
  if (!r) throw notFound('Favorito não encontrado.');
  return shape(r);
}

export function createFavorite(db, input) {
  if (!input.name?.trim()) throw bad('Informe o nome do favorito.');
  if (!['expense', 'income'].includes(input.type)) throw bad('type deve ser expense ou income.');
  const cents = amountFromInput(input, { required: false });
  if (cents != null && cents <= 0) throw bad('O valor deve ser maior que zero.');
  const cat = resolveCategory(db, input.category ?? input.category_id, input.type, { create: input.create_category_if_missing === true });
  const acc = input.account != null && input.account !== '' ? resolveAccount(db, input.account) : input.account_id ? resolveAccount(db, input.account_id) : null;
  const sort = db.prepare('SELECT COALESCE(MAX(sort),0)+1 AS n FROM favorites').get().n;
  const r = db
    .prepare('INSERT INTO favorites (name, type, amount_cents, category_id, account_id, note, sort) VALUES (?,?,?,?,?,?,?)')
    .run(input.name.trim(), input.type, cents ?? null, cat?.id ?? null, acc?.id ?? null, String(input.note ?? '').trim(), sort);
  return getFavorite(db, r.lastInsertRowid);
}

export function updateFavorite(db, id, patch) {
  const cur = getFavorite(db, id);
  const type = patch.type ?? cur.type;
  const cents = 'amount' in patch || 'amount_cents' in patch ? (patch.amount == null && patch.amount_cents == null ? null : amountFromInput(patch)) : cur.amount_cents;
  const catId = 'category' in patch || 'category_id' in patch || patch.type
    ? resolveCategory(db, 'category' in patch ? patch.category : 'category_id' in patch ? patch.category_id : cur.category_id, type)?.id ?? null
    : cur.category_id;
  const accId = 'account' in patch || 'account_id' in patch
    ? ((patch.account ?? patch.account_id) ? resolveAccount(db, patch.account ?? patch.account_id).id : null)
    : cur.account_id;
  db.prepare('UPDATE favorites SET name=?, type=?, amount_cents=?, category_id=?, account_id=?, note=? WHERE id=?').run(
    patch.name?.trim() || cur.name, type, cents, catId, accId, patch.note != null ? String(patch.note).trim() : cur.note, id,
  );
  return getFavorite(db, id);
}

export function deleteFavorite(db, id) {
  getFavorite(db, id);
  db.prepare('DELETE FROM favorites WHERE id = ?').run(id);
  return { deleted: true };
}

/** Lança o favorito agora (ou na `date` informada). Se o favorito não tem valor fixo, `amount` é obrigatório. */
export function useFavorite(db, id, input = {}, { source = 'app' } = {}) {
  const fav = getFavorite(db, id);
  const cents = amountFromInput(input, { required: false }) ?? fav.amount_cents;
  if (cents == null) throw bad('Este favorito não tem valor fixo: informe o valor (amount).');
  return createTransaction(
    db,
    {
      type: fav.type,
      amount_cents: cents,
      category: fav.category_id,
      account: input.account ?? fav.account_id ?? undefined,
      note: input.note ?? fav.note,
      date: input.date,
      ledger: input.ledger,
    },
    { source },
  );
}

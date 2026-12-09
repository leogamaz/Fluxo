// Banco SQLite (node:sqlite embutido no Node 22+) + esquema + dados iniciais.
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS ledgers (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  currency TEXT NOT NULL DEFAULT 'BRL',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS accounts (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'other',
  icon TEXT NOT NULL DEFAULT '👛',
  color TEXT NOT NULL DEFAULT '#14b8a6',
  initial_cents INTEGER NOT NULL DEFAULT 0,
  include_in_total INTEGER NOT NULL DEFAULT 1,
  archived INTEGER NOT NULL DEFAULT 0,
  sort INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS categories (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('expense','income')),
  icon TEXT NOT NULL DEFAULT '📦',
  color TEXT NOT NULL DEFAULT '#64748b',
  archived INTEGER NOT NULL DEFAULT 0,
  sort INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS favorites (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('expense','income')),
  amount_cents INTEGER CHECK (amount_cents IS NULL OR amount_cents > 0),
  category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
  account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
  note TEXT NOT NULL DEFAULT '',
  sort INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS recurrences (
  id INTEGER PRIMARY KEY,
  ledger_id INTEGER NOT NULL REFERENCES ledgers(id) ON DELETE CASCADE,
  account_id INTEGER NOT NULL REFERENCES accounts(id),
  category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
  type TEXT NOT NULL CHECK (type IN ('expense','income')),
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  note TEXT NOT NULL DEFAULT '',
  frequency TEXT NOT NULL CHECK (frequency IN ('daily','weekly','monthly','yearly')),
  every INTEGER NOT NULL DEFAULT 1,
  start_date TEXT NOT NULL,
  end_date TEXT,
  generated INTEGER NOT NULL DEFAULT 0,
  next_date TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS transactions (
  id INTEGER PRIMARY KEY,
  ledger_id INTEGER NOT NULL REFERENCES ledgers(id) ON DELETE CASCADE,
  account_id INTEGER NOT NULL REFERENCES accounts(id),
  category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
  type TEXT NOT NULL CHECK (type IN ('expense','income')),
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  note TEXT NOT NULL DEFAULT '',
  occurred_at TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'app',
  recurrence_id INTEGER REFERENCES recurrences(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_tx_ledger_date ON transactions(ledger_id, occurred_at);
CREATE INDEX IF NOT EXISTS idx_tx_account ON transactions(account_id);
CREATE INDEX IF NOT EXISTS idx_tx_category ON transactions(category_id);
CREATE TABLE IF NOT EXISTS reimbursements (
  id INTEGER PRIMARY KEY,
  transaction_id INTEGER NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
  account_id INTEGER NOT NULL REFERENCES accounts(id),
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  occurred_at TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS transfers (
  id INTEGER PRIMARY KEY,
  from_account_id INTEGER NOT NULL REFERENCES accounts(id),
  to_account_id INTEGER NOT NULL REFERENCES accounts(id),
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  fee_cents INTEGER NOT NULL DEFAULT 0,
  occurred_at TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL DEFAULT 'app'
);
CREATE TABLE IF NOT EXISTS adjustments (
  id INTEGER PRIMARY KEY,
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  delta_cents INTEGER NOT NULL,
  occurred_at TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS budgets (
  id INTEGER PRIMARY KEY,
  ledger_id INTEGER NOT NULL REFERENCES ledgers(id) ON DELETE CASCADE,
  category_id INTEGER REFERENCES categories(id) ON DELETE CASCADE,
  amount_cents INTEGER NOT NULL CHECK (amount_cents >= 0)
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_budget_unique ON budgets(ledger_id, IFNULL(category_id, 0));
CREATE TABLE IF NOT EXISTS tokens (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  hash TEXT NOT NULL UNIQUE,
  prefix TEXT NOT NULL,
  scope TEXT NOT NULL CHECK (scope IN ('read','write','admin')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_used_at TEXT
);
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT
);
`;

/** Tabelas de dados (ordem respeita chaves estrangeiras) — usadas em exportar/importar. */
export const DATA_TABLES = [
  'ledgers',
  'accounts',
  'categories',
  'favorites',
  'recurrences',
  'transactions',
  'reimbursements',
  'transfers',
  'adjustments',
  'budgets',
  'settings',
];

export function openDb(file = process.env.FLUXO_DB || './data/fluxo.db') {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  db.exec(SCHEMA);
  seed(db);
  return db;
}

/** Executa `fn` numa transação (aninhável via savepoint). */
export function tx(db, fn) {
  const depth = (db.__depth ??= 0);
  const sp = `sp_${depth}`;
  db.exec(depth === 0 ? 'BEGIN' : `SAVEPOINT ${sp}`);
  db.__depth = depth + 1;
  try {
    const result = fn();
    db.__depth = depth;
    db.exec(depth === 0 ? 'COMMIT' : `RELEASE ${sp}`);
    return result;
  } catch (e) {
    db.__depth = depth;
    db.exec(depth === 0 ? 'ROLLBACK' : `ROLLBACK TO ${sp}; RELEASE ${sp}`);
    throw e;
  }
}

const DEFAULT_EXPENSE = [
  ['Alimentação', '🍽️', '#f97316'],
  ['Mercado', '🛒', '#22c55e'],
  ['Transporte', '🚌', '#3b82f6'],
  ['Moradia', '🏠', '#8b5cf6'],
  ['Contas e serviços', '💡', '#eab308'],
  ['Saúde', '💊', '#ef4444'],
  ['Lazer', '🎬', '#ec4899'],
  ['Compras', '🛍️', '#06b6d4'],
  ['Educação', '📚', '#6366f1'],
  ['Assinaturas', '🔁', '#a855f7'],
  ['Pets', '🐾', '#84cc16'],
  ['Presentes', '🎁', '#f43f5e'],
  ['Outros', '📦', '#64748b'],
];
const DEFAULT_INCOME = [
  ['Salário', '💼', '#10b981'],
  ['Freelance', '💻', '#14b8a6'],
  ['Investimentos', '📈', '#0ea5e9'],
  ['Presentes', '🎁', '#f472b6'],
  ['Outros', '💰', '#64748b'],
];

function seed(db) {
  const done = db.prepare("SELECT value FROM settings WHERE key = 'seeded'").get();
  if (done) return;
  tx(db, () => {
    if (!db.prepare('SELECT 1 FROM ledgers LIMIT 1').get()) {
      db.prepare('INSERT INTO ledgers (name) VALUES (?)').run('Pessoal');
    }
    if (!db.prepare('SELECT 1 FROM accounts LIMIT 1').get()) {
      const ins = db.prepare('INSERT INTO accounts (name, kind, icon, color, sort) VALUES (?,?,?,?,?)');
      ins.run('Carteira', 'cash', '👛', '#f59e0b', 0);
      ins.run('Banco', 'bank', '🏦', '#3b82f6', 1);
    }
    if (!db.prepare('SELECT 1 FROM categories LIMIT 1').get()) {
      const ins = db.prepare('INSERT INTO categories (name, kind, icon, color, sort) VALUES (?,?,?,?,?)');
      DEFAULT_EXPENSE.forEach(([n, i, c], k) => ins.run(n, 'expense', i, c, k));
      DEFAULT_INCOME.forEach(([n, i, c], k) => ins.run(n, 'income', i, c, k));
    }
    db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('seeded', '1')").run();
  });
}

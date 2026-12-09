// Tokens de acesso (guardados apenas como hash SHA-256).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { bad, notFound, forbidden, HttpError } from '../util.js';

const hash = (t) => crypto.createHash('sha256').update(t).digest('hex');
const RANK = { read: 1, write: 2, admin: 3 };

export function createToken(db, { name, scope = 'write' }) {
  if (!RANK[scope]) throw bad('scope deve ser read, write ou admin.');
  if (!name?.trim()) throw bad('Informe um nome para o token.');
  const plain = 'flx_' + crypto.randomBytes(24).toString('base64url');
  const r = db
    .prepare('INSERT INTO tokens (name, hash, prefix, scope) VALUES (?,?,?,?)')
    .run(name.trim(), hash(plain), plain.slice(0, 8), scope);
  return { id: Number(r.lastInsertRowid), name: name.trim(), scope, token: plain };
}

export const listTokens = (db) =>
  db.prepare('SELECT id, name, prefix, scope, created_at, last_used_at FROM tokens ORDER BY id').all();

export function revokeToken(db, id, currentId) {
  const t = db.prepare('SELECT * FROM tokens WHERE id = ?').get(id);
  if (!t) throw notFound('Token não encontrado.');
  if (t.id === currentId) throw bad('Você não pode revogar o token que está usando.');
  db.prepare('DELETE FROM tokens WHERE id = ?').run(id);
  return { revoked: true };
}

export function verifyToken(db, plain) {
  if (!plain) return null;
  const row = db.prepare('SELECT id, name, scope FROM tokens WHERE hash = ?').get(hash(plain));
  if (row) db.prepare("UPDATE tokens SET last_used_at = datetime('now') WHERE id = ?").run(row.id);
  return row ? { ...row } : null;
}

export function requireScope(auth, scope) {
  if (!auth) throw new HttpError(401, 'Token ausente ou inválido.');
  if (RANK[auth.scope] < RANK[scope]) throw forbidden(`Este token (${auth.scope}) não tem permissão "${scope}".`);
}

/** Garante um token admin. Retorna o texto do token só quando acabou de ser criado. */
export function bootstrapAdminToken(db, dataDir = './data') {
  const envToken = process.env.FLUXO_TOKEN;
  if (envToken) {
    if (envToken.length < 16) throw new Error('FLUXO_TOKEN precisa ter pelo menos 16 caracteres.');
    const h = hash(envToken);
    if (!db.prepare('SELECT 1 FROM tokens WHERE hash = ?').get(h)) {
      db.prepare("INSERT INTO tokens (name, hash, prefix, scope) VALUES ('admin (env)', ?, ?, 'admin')").run(h, envToken.slice(0, 8));
    }
    return null;
  }
  if (db.prepare("SELECT 1 FROM tokens WHERE scope = 'admin' LIMIT 1").get()) return null;
  const t = createToken(db, { name: 'admin', scope: 'admin' });
  try {
    fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(path.join(dataDir, 'admin-token.txt'), t.token + '\n', { mode: 0o600 });
  } catch { /* o token também é impresso no console */ }
  return t.token;
}

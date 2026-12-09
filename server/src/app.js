// Aplicação Express: API REST /api/v1, endpoint MCP /mcp e arquivos do frontend.
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { HttpError, bad } from './util.js';
import * as core from './services/core.js';
import * as txs from './services/transactions.js';
import * as stats from './services/stats.js';
import * as bud from './services/budgets.js';
import * as io from './services/io.js';
import * as auth from './services/auth.js';
import * as fav from './services/favorites.js';
import { mountMcp } from './mcp.js';

const here = path.dirname(fileURLToPath(import.meta.url));

export function bearer(req) {
  const h = req.headers.authorization || '';
  const m = /^Bearer\s+(.+)$/i.exec(h);
  return m ? m[1].trim() : null;
}

export function createApp(db) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '15mb' }));
  app.use(express.text({ type: ['text/csv', 'text/plain'], limit: '15mb' }));

  app.get('/healthz', (_req, res) => res.json({ ok: true }));

  mountMcp(app, db);

  const api = express.Router();
  app.use('/api/v1', api);

  // ---- autenticação ----
  api.use((req, _res, next) => {
    req.auth = auth.verifyToken(db, bearer(req));
    next();
  });
  const need = (scope) => (req, _res, next) => {
    auth.requireScope(req.auth, scope);
    next();
  };
  const read = need('read');
  const write = need('write');
  const admin = need('admin');
  const id = (req) => Number(req.params.id);
  // O app web (token admin) se identifica com X-Fluxo-Source: app; qualquer outro cliente conta como "api".
  const src = (req) => (req.auth?.scope === 'admin' && req.get('x-fluxo-source') === 'app' ? 'app' : 'api');

  api.get('/', (_req, res) =>
    res.json({
      name: 'Fluxo API',
      version: 1,
      auth: 'Authorization: Bearer <token>',
      endpoints: [
        'GET /me', 'GET|POST|PATCH|DELETE /ledgers', 'GET|POST|PATCH|DELETE /accounts', 'GET|POST|PATCH|DELETE /categories',
        'GET|POST /transactions', 'POST /transactions/bulk', 'GET|PATCH|DELETE /transactions/:id', 'POST /transactions/:id/reimbursements',
        'DELETE /reimbursements/:id', 'GET|POST /transfers', 'DELETE /transfers/:id', 'GET|POST /adjustments', 'DELETE /adjustments/:id',
        'GET /budgets', 'PUT /budgets', 'GET|POST|PATCH|DELETE /favorites', 'POST /favorites/:id/use', 'GET|POST|PATCH|DELETE /recurrences', 'POST /recurrences/run',
        'GET /stats/summary|categories|series|calendar|overview|networth', 'GET /export/json|csv', 'POST /import/json|csv',
        'GET|POST|DELETE /tokens', 'GET|PUT /settings', 'MCP: POST /mcp',
      ],
    }),
  );
  api.get('/me', read, (req, res) => res.json(req.auth));

  // ---- livros ----
  api.get('/ledgers', read, (_q, res) => res.json(core.listLedgers(db)));
  api.post('/ledgers', write, (q, res) => res.status(201).json(core.createLedger(db, q.body)));
  api.patch('/ledgers/:id', write, (q, res) => res.json(core.updateLedger(db, id(q), q.body)));
  api.delete('/ledgers/:id', admin, (q, res) => res.json(core.deleteLedger(db, id(q))));

  // ---- contas ----
  api.get('/accounts', read, (q, res) => res.json(core.listAccounts(db, { includeArchived: q.query.archived === '1' })));
  api.post('/accounts', write, (q, res) => res.status(201).json(core.createAccount(db, q.body)));
  api.patch('/accounts/:id', write, (q, res) => res.json(core.updateAccount(db, id(q), q.body)));
  api.delete('/accounts/:id', write, (q, res) => res.json(core.deleteAccount(db, id(q))));

  // ---- categorias ----
  api.get('/categories', read, (q, res) => res.json(core.listCategories(db, { kind: q.query.kind, includeArchived: q.query.archived === '1' })));
  api.post('/categories', write, (q, res) => res.status(201).json(core.createCategory(db, q.body)));
  api.patch('/categories/:id', write, (q, res) => res.json(core.updateCategory(db, id(q), q.body)));
  api.delete('/categories/:id', write, (q, res) => res.json(core.deleteCategory(db, id(q))));

  // ---- lançamentos ----
  api.get('/transactions', read, (q, res) => res.json(txs.listTransactions(db, q.query)));
  api.post('/transactions', write, (q, res) => res.status(201).json(txs.createTransaction(db, q.body, { source: src(q) })));
  api.post('/transactions/bulk', write, (q, res) => {
    const items = Array.isArray(q.body) ? q.body : q.body?.items;
    res.status(201).json({ items: txs.createTransactions(db, items, { source: src(q) }) });
  });
  api.get('/transactions/:id', read, (q, res) => res.json(txs.getTransaction(db, id(q))));
  api.patch('/transactions/:id', write, (q, res) => res.json(txs.updateTransaction(db, id(q), q.body)));
  api.delete('/transactions/:id', write, (q, res) => res.json(txs.deleteTransaction(db, id(q))));
  api.post('/transactions/:id/reimbursements', write, (q, res) => res.status(201).json(txs.createReimbursement(db, id(q), q.body)));
  api.delete('/reimbursements/:id', write, (q, res) => res.json(txs.deleteReimbursement(db, id(q))));

  // ---- transferências e ajustes ----
  api.get('/transfers', read, (q, res) => res.json(txs.listTransfers(db, q.query)));
  api.post('/transfers', write, (q, res) => res.status(201).json(txs.createTransfer(db, q.body, { source: src(q) })));
  api.delete('/transfers/:id', write, (q, res) => res.json(txs.deleteTransfer(db, id(q))));
  api.get('/adjustments', read, (q, res) => res.json(txs.listAdjustments(db, q.query)));
  api.post('/adjustments', write, (q, res) => res.status(201).json(txs.createAdjustment(db, q.body)));
  api.delete('/adjustments/:id', write, (q, res) => res.json(txs.deleteAdjustment(db, id(q))));

  // ---- orçamentos ----
  api.get('/budgets', read, (q, res) => res.json(bud.budgetStatus(db, q.query)));
  api.put('/budgets', write, (q, res) => res.json(bud.setBudget(db, q.body)));

  // ---- favoritos ----
  api.get('/favorites', read, (_q, res) => res.json(fav.listFavorites(db)));
  api.post('/favorites', write, (q, res) => res.status(201).json(fav.createFavorite(db, q.body)));
  api.patch('/favorites/:id', write, (q, res) => res.json(fav.updateFavorite(db, id(q), q.body)));
  api.delete('/favorites/:id', write, (q, res) => res.json(fav.deleteFavorite(db, id(q))));
  api.post('/favorites/:id/use', write, (q, res) => res.status(201).json(fav.useFavorite(db, id(q), q.body || {}, { source: src(q) })));

  // ---- recorrências ----
  api.get('/recurrences', read, (_q, res) => res.json(bud.listRecurrences(db)));
  api.post('/recurrences', write, (q, res) => res.status(201).json(bud.createRecurrence(db, q.body)));
  api.post('/recurrences/run', write, (_q, res) => res.json(bud.runDueRecurrences(db)));
  api.patch('/recurrences/:id', write, (q, res) => res.json(bud.updateRecurrence(db, id(q), q.body)));
  api.delete('/recurrences/:id', write, (q, res) => res.json(bud.deleteRecurrence(db, id(q))));

  // ---- estatísticas ----
  api.get('/stats/summary', read, (q, res) => res.json(stats.summary(db, q.query)));
  api.get('/stats/categories', read, (q, res) => res.json(stats.byCategory(db, q.query)));
  api.get('/stats/series', read, (q, res) => res.json(stats.series(db, q.query)));
  api.get('/stats/calendar', read, (q, res) => res.json(stats.calendar(db, q.query)));
  api.get('/stats/overview', read, (_q, res) => res.json(stats.overview(db)));
  api.get('/stats/networth', read, (q, res) => res.json(stats.networth(db, q.query)));

  // ---- exportar / importar ----
  api.get('/export/json', read, (_q, res) => {
    res.setHeader('Content-Disposition', 'attachment; filename="fluxo-backup.json"');
    res.json(io.exportJson(db));
  });
  api.get('/export/csv', read, (q, res) => {
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="fluxo-lancamentos.csv"');
    res.send(io.exportCsv(db, { ledger: q.query.ledger }));
  });
  api.post('/import/json', admin, (q, res) => res.json(io.importJson(db, q.body)));
  api.post('/import/csv', write, (q, res) => {
    const text = typeof q.body === 'string' ? q.body : q.body?.csv;
    if (!text) throw bad('Envie o CSV como corpo text/csv ou JSON {"csv": "..."}.');
    res.json(io.importCsv(db, text, { ledger: q.query.ledger ?? q.body?.ledger, dryRun: q.query.dry_run === '1' || q.body?.dry_run === true }));
  });

  // ---- tokens e configurações ----
  api.get('/tokens', admin, (_q, res) => res.json(auth.listTokens(db)));
  api.post('/tokens', admin, (q, res) => res.status(201).json(auth.createToken(db, q.body || {})));
  api.delete('/tokens/:id', admin, (q, res) => res.json(auth.revokeToken(db, id(q), q.auth.id)));
  api.get('/settings', read, (_q, res) =>
    res.json(Object.fromEntries(db.prepare("SELECT key, value FROM settings WHERE key <> 'seeded'").all().map((r) => [r.key, r.value]))),
  );
  api.put('/settings', write, (q, res) => {
    for (const k of ['default_account']) {
      if (q.body?.[k] != null) {
        const acc = k === 'default_account' ? core.resolveAccount(db, q.body[k]) : null;
        db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run(k, String(acc.id));
      }
    }
    res.json({ ok: true });
  });

  api.use((_q, _r, next) => next(new HttpError(404, 'Rota não encontrada.')));

  // ---- frontend (build do Vite) ----
  const webDir = process.env.FLUXO_WEB_DIR || path.resolve(here, '../../web/dist');
  if (fs.existsSync(path.join(webDir, 'index.html'))) {
    app.use(express.static(webDir, { maxAge: '1h', index: false }));
    app.get(/^\/(?!api\/|mcp).*/, (_q, res) => res.sendFile(path.join(webDir, 'index.html')));
  }

  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message, ...(err.extra || {}) });
    if (err?.type === 'entity.parse.failed') return res.status(400).json({ error: 'JSON inválido.' });
    if (/SQLITE|constraint/i.test(err?.message || '')) return res.status(400).json({ error: `Dados inválidos: ${err.message}` });
    console.error(err);
    res.status(500).json({ error: 'Erro interno.' });
  });
  return app;
}

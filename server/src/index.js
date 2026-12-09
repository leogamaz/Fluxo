import { openDb } from './db.js';
import { createApp } from './app.js';
import { bootstrapAdminToken } from './services/auth.js';
import { runDueRecurrences } from './services/budgets.js';
import path from 'node:path';

const db = openDb();
const created = bootstrapAdminToken(db, path.dirname(process.env.FLUXO_DB || './data/fluxo.db'));
runDueRecurrences(db);
setInterval(() => {
  try { runDueRecurrences(db); } catch (e) { console.error('recorrências:', e.message); }
}, 60 * 60 * 1000).unref();

const port = Number(process.env.PORT) || 3000;
const host = process.env.HOST || '127.0.0.1';
createApp(db).listen(port, host, () => {
  console.log(`Fluxo rodando em http://${host}:${port}`);
  console.log(`  API:  http://${host}:${port}/api/v1`);
  console.log(`  MCP:  http://${host}:${port}/mcp`);
  if (created) {
    console.log('\n  Token de administrador (guarde — só aparece agora):');
    console.log(`  ${created}\n`);
  }
});

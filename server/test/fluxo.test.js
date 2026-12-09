import test from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.js';
import { createApp } from '../src/app.js';
import { createToken } from '../src/services/auth.js';
import { parseAmountToCents, addMonths } from '../src/util.js';

const db = openDb(':memory:');
const admin = createToken(db, { name: 't', scope: 'admin' }).token;
const reader = createToken(db, { name: 'r', scope: 'read' }).token;
const writer = createToken(db, { name: 'w', scope: 'write' }).token;
const server = createApp(db).listen(0, '127.0.0.1');
await new Promise((r) => server.once('listening', r));
const base = `http://127.0.0.1:${server.address().port}`;
test.after(() => server.close());

async function call(method, path, body, token = admin, headers = {}) {
  const res = await fetch(base + path, {
    method,
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  const ct = res.headers.get('content-type') || '';
  return { status: res.status, body: ct.includes('json') ? await res.json() : await res.text() };
}

test('util: valores e datas', () => {
  assert.equal(parseAmountToCents('12,50'), 1250);
  assert.equal(parseAmountToCents('R$ 1.234,56'), 123456);
  assert.equal(parseAmountToCents('1,234.56'), 123456);
  assert.equal(parseAmountToCents(25.9), 2590);
  assert.equal(parseAmountToCents('-7'), -700);
  assert.equal(addMonths('2026-01-31', 1, 31), '2026-02-28');
  assert.equal(addMonths('2026-11-30', 3, 30), '2027-02-28');
});

test('autenticação e escopos', async () => {
  assert.equal((await call('GET', '/api/v1/accounts', null, null)).status, 401);
  assert.equal((await call('GET', '/api/v1/accounts', null, 'flx_errado')).status, 401);
  assert.equal((await call('GET', '/api/v1/accounts', null, reader)).status, 200);
  assert.equal((await call('POST', '/api/v1/transactions', { type: 'expense', amount: 1 }, reader)).status, 403);
  assert.equal((await call('GET', '/api/v1/tokens', null, writer)).status, 403);
  assert.equal((await call('GET', '/api/v1/tokens', null, admin)).status, 200);
});

test('lançamentos: criar, saldo, editar, apagar', async () => {
  const before = (await call('GET', '/api/v1/accounts')).body.find((a) => a.name === 'Carteira');
  const r = await call('POST', '/api/v1/transactions', { type: 'expense', amount: '25,90', category: 'mercado', account: 'carteira', date: '2026-12-01', note: 'Feira' });
  assert.equal(r.status, 201);
  assert.equal(r.body.amount_cents, 2590);
  assert.equal(r.body.category_name, 'Mercado');
  assert.equal(r.body.source, 'api');
  let acc = (await call('GET', '/api/v1/accounts')).body.find((a) => a.name === 'Carteira');
  assert.equal(acc.balance_cents, before.balance_cents - 2590);

  const up = await call('PATCH', `/api/v1/transactions/${r.body.id}`, { amount: 30, note: 'Feira grande' });
  assert.equal(up.body.amount_cents, 3000);
  acc = (await call('GET', '/api/v1/accounts')).body.find((a) => a.name === 'Carteira');
  assert.equal(acc.balance_cents, before.balance_cents - 3000);

  assert.equal((await call('DELETE', `/api/v1/transactions/${r.body.id}`)).status, 200);
  assert.equal((await call('GET', `/api/v1/transactions/${r.body.id}`)).status, 404);
});

test('validações com mensagens úteis', async () => {
  const noCat = await call('POST', '/api/v1/transactions', { type: 'expense', amount: 5, category: 'xyz-inexistente' });
  assert.equal(noCat.status, 400);
  assert.ok(Array.isArray(noCat.body.options) && noCat.body.options.includes('Mercado'));
  assert.equal((await call('POST', '/api/v1/transactions', { type: 'expense', amount: -5 })).status, 400);
  assert.equal((await call('POST', '/api/v1/transactions', { type: 'foo', amount: 5 })).status, 400);
  assert.equal((await call('POST', '/api/v1/transactions', { type: 'expense', amount: 5, date: '2026-02-31' })).status, 400);
  const auto = await call('POST', '/api/v1/transactions', { type: 'expense', amount: 5, category: 'Café', create_category_if_missing: true });
  assert.equal(auto.status, 201);
  assert.equal(auto.body.category_name, 'Café');
});

test('bulk é atômico', async () => {
  const total = (await call('GET', '/api/v1/transactions?limit=1')).body.total;
  const bad = await call('POST', '/api/v1/transactions/bulk', { items: [{ type: 'expense', amount: 1 }, { type: 'expense', amount: 'abc' }] });
  assert.equal(bad.status, 400);
  assert.match(bad.body.error, /Item 2/);
  assert.equal((await call('GET', '/api/v1/transactions?limit=1')).body.total, total);
});

test('transferência, taxa, ajuste e reembolso afetam saldos corretamente', async () => {
  const bal = async (n) => (await call('GET', '/api/v1/accounts')).body.find((a) => a.name === n).balance_cents;
  const w0 = await bal('Carteira');
  const b0 = await bal('Banco');
  const t = await call('POST', '/api/v1/transfers', { from: 'Banco', to: 'Carteira', amount: 100, fee: 1.5 });
  assert.equal(t.status, 201);
  assert.equal(await bal('Carteira'), w0 + 10000);
  assert.equal(await bal('Banco'), b0 - 10150);
  assert.equal((await call('POST', '/api/v1/transfers', { from: 'Banco', to: 'Banco', amount: 1 })).status, 400);

  const adj = await call('POST', '/api/v1/adjustments', { account: 'Banco', balance: 1000 });
  assert.equal(adj.status, 201);
  assert.equal(await bal('Banco'), 100000);

  const e = await call('POST', '/api/v1/transactions', { type: 'expense', amount: 200, account: 'Banco', category: 'Lazer', date: '2026-11-10' });
  const rb0 = await bal('Banco');
  const re = await call('POST', `/api/v1/transactions/${e.body.id}/reimbursements`, { amount: 50 });
  assert.equal(re.status, 201);
  assert.equal(await bal('Banco'), rb0 + 5000);
  assert.equal((await call('POST', `/api/v1/transactions/${e.body.id}/reimbursements`, { amount: 151 })).status, 400);
  const sum = (await call('GET', '/api/v1/stats/summary?month=2026-11')).body;
  assert.equal(sum.expense_cents, 15000); // 200 − 50 reembolsados
});

test('estatísticas, calendário e orçamento', async () => {
  await call('POST', '/api/v1/transactions', { type: 'income', amount: 3000, category: 'Salário', date: '2026-10-05' });
  await call('POST', '/api/v1/transactions', { type: 'expense', amount: 400, category: 'Mercado', date: '2026-10-06' });
  await call('POST', '/api/v1/transactions', { type: 'expense', amount: 100, category: 'Transporte', date: '2026-10-07' });
  const s = (await call('GET', '/api/v1/stats/summary?month=2026-10')).body;
  assert.equal(s.income, 3000);
  assert.equal(s.expense, 500);
  assert.equal(s.balance, 2500);
  const c = (await call('GET', '/api/v1/stats/categories?month=2026-10&type=expense')).body;
  assert.equal(c.items[0].name, 'Mercado');
  assert.equal(c.items[0].pct, 80);
  const cal = (await call('GET', '/api/v1/stats/calendar?month=2026-10')).body;
  assert.equal(cal.items.length, 31);
  assert.equal(cal.items[5].expense, 400);
  const ser = (await call('GET', '/api/v1/stats/series?granularity=month&from=2026-10-01&to=2026-12-31')).body;
  assert.deepEqual(ser.items.map((i) => i.period), ['2026-10', '2026-11', '2026-12']);

  await call('PUT', '/api/v1/budgets', { amount: 1000 });
  await call('PUT', '/api/v1/budgets', { category: 'Mercado', amount: 300 });
  const b = (await call('GET', '/api/v1/budgets?month=2026-10')).body;
  assert.equal(b.total.spent, 500);
  assert.equal(b.total.remaining, 500);
  assert.equal(b.categories[0].name, 'Mercado');
  assert.equal(b.categories[0].over, true);
  await call('PUT', '/api/v1/budgets', { category: 'Mercado', amount: 0 });
  assert.equal((await call('GET', '/api/v1/budgets?month=2026-10')).body.categories.length, 0);
});

test('recorrência gera lançamentos vencidos sem duplicar', async () => {
  const r = await call('POST', '/api/v1/recurrences', { type: 'expense', amount: 39.9, category: 'Assinaturas', frequency: 'monthly', start_date: '2026-01-31' });
  assert.equal(r.status, 201);
  const list = (await call('GET', '/api/v1/transactions?category=Assinaturas&limit=100')).body;
  const dates = list.items.filter((t) => t.recurrence_id === r.body.id).map((t) => t.date);
  assert.ok(dates.includes('2026-01-31') && dates.includes('2026-02-28') && dates.includes('2026-03-31'), dates.join());
  const again = await call('POST', '/api/v1/recurrences/run');
  assert.equal(again.body.created, 0);
});

test('CSV: exporta e reimporta (com dry-run)', async () => {
  const csv = (await call('GET', '/api/v1/export/csv')).body;
  assert.match(csv, /Data,Hora,Tipo,Categoria,Conta,Valor/);
  const dry = await fetch(`${base}/api/v1/import/csv?dry_run=1`, { method: 'POST', headers: { Authorization: `Bearer ${admin}`, 'Content-Type': 'text/csv' }, body: csv });
  const d = await dry.json();
  assert.equal(d.errors.length, 0);
  assert.ok(d.imported > 5 && d.dry_run);
  const before = (await call('GET', '/api/v1/transactions?limit=1')).body.total;
  const other = 'Date;Type;Category;Asset;Amount;Note\n08/12/2026;Expense;Pizza;Carteira;42,50;Sexta\n09/12/2026;Income;Venda;Banco;100,00;OLX\n';
  const imp = await fetch(`${base}/api/v1/import/csv`, { method: 'POST', headers: { Authorization: `Bearer ${admin}`, 'Content-Type': 'text/csv' }, body: other });
  const ij = await imp.json();
  assert.equal(ij.imported, 2);
  assert.equal((await call('GET', '/api/v1/transactions?limit=1')).body.total, before + 2);
});

test('backup JSON: restaura exatamente', async () => {
  const backup = (await call('GET', '/api/v1/export/json')).body;
  const total = (await call('GET', '/api/v1/transactions?limit=1')).body.total;
  const w0 = (await call('GET', '/api/v1/accounts')).body.map((a) => a.balance_cents);
  await call('DELETE', `/api/v1/transactions/${(await call('GET', '/api/v1/transactions?limit=1')).body.items[0].id}`);
  assert.equal((await call('POST', '/api/v1/import/json', backup, writer)).status, 403);
  assert.equal((await call('POST', '/api/v1/import/json', backup)).status, 200);
  assert.equal((await call('GET', '/api/v1/transactions?limit=1')).body.total, total);
  assert.deepEqual((await call('GET', '/api/v1/accounts')).body.map((a) => a.balance_cents), w0);
  assert.equal((await call('POST', '/api/v1/import/json', { foo: 1 })).status, 400);
});

test('apagar conta/categoria em uso arquiva em vez de apagar', async () => {
  const cat = (await call('GET', '/api/v1/categories?kind=expense')).body.find((c) => c.name === 'Mercado');
  const r = await call('DELETE', `/api/v1/categories/${cat.id}`);
  assert.equal(r.body.archived, true);
  assert.ok(!(await call('GET', '/api/v1/categories?kind=expense')).body.some((c) => c.id === cat.id));
});

test('favoritos: criar, lançar com e sem valor fixo, editar e apagar', async () => {
  const f1 = await call('POST', '/api/v1/favorites', { name: 'Café', type: 'expense', amount: 6.5, category: 'Alimentação', account: 'Carteira', note: 'Padaria' });
  assert.equal(f1.status, 201);
  assert.equal(f1.body.amount_cents, 650);
  const f2 = await call('POST', '/api/v1/favorites', { name: 'Uber', type: 'expense', category: 'Transporte' });
  assert.equal(f2.body.amount, null);
  assert.equal((await call('POST', '/api/v1/favorites', { name: '', type: 'expense' })).status, 400);

  const used = await call('POST', `/api/v1/favorites/${f1.body.id}/use`, {});
  assert.equal(used.status, 201);
  assert.equal(used.body.amount_cents, 650);
  assert.equal(used.body.category_name, 'Alimentação');
  assert.equal(used.body.account_name, 'Carteira');
  assert.equal(used.body.note, 'Padaria');

  assert.equal((await call('POST', `/api/v1/favorites/${f2.body.id}/use`, {})).status, 400);
  const u2 = await call('POST', `/api/v1/favorites/${f2.body.id}/use`, { amount: 18.4, date: '2026-12-01' });
  assert.equal(u2.body.amount_cents, 1840);
  assert.equal(u2.body.date, '2026-12-01');

  const up = await call('PATCH', `/api/v1/favorites/${f2.body.id}`, { amount: 20, name: 'Corrida' });
  assert.equal(up.body.amount_cents, 2000);
  assert.equal(up.body.name, 'Corrida');
  const cleared = await call('PATCH', `/api/v1/favorites/${f2.body.id}`, { amount: null });
  assert.equal(cleared.body.amount, null);
  assert.equal((await call('GET', '/api/v1/favorites')).body.length, 2);
  assert.equal((await call('DELETE', `/api/v1/favorites/${f1.body.id}`)).status, 200);
  assert.equal((await call('DELETE', `/api/v1/favorites/${f1.body.id}`)).status, 404);
});

test('patrimônio: série bate com o saldo atual e separa ativos de passivos', async () => {
  await call('POST', '/api/v1/accounts', { name: 'Cartão X', kind: 'card', initial: -300 });
  await call('POST', '/api/v1/accounts', { name: 'Poupança', kind: 'invest', initial: 1000 });
  const ov = (await call('GET', '/api/v1/stats/overview')).body;
  for (const q of ['granularity=day&days=30', 'granularity=month&months=12']) {
    const nw = (await call('GET', `/api/v1/stats/networth?${q}`)).body;
    const last = nw.items.at(-1);
    assert.equal(last.net_cents, ov.net_worth_cents, q);
    assert.equal(last.assets_cents, ov.assets_cents, q);
    assert.equal(last.debts_cents, ov.debts_cents, q);
    assert.ok(last.debts_cents <= -30000);
  }
  assert.equal((await call('GET', '/api/v1/stats/networth?days=30')).body.items.length, 30);
  assert.equal((await call('GET', '/api/v1/stats/networth?granularity=month&months=6')).body.items.length, 6);
  // histórico: um gasto de ontem não pode aparecer no ponto de anteontem
  const t0 = (await call('GET', '/api/v1/stats/networth?days=7')).body.items;
  const before = t0.at(-3).net_cents;
  const d = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  await call('POST', '/api/v1/transactions', { type: 'income', amount: 50, date: d, account: 'Poupança' });
  const t1 = (await call('GET', '/api/v1/stats/networth?days=7')).body.items;
  assert.equal(t1.at(-3).net_cents, before);
  assert.equal(t1.at(-1).net_cents, t0.at(-1).net_cents + 5000);
});

test('série mensal: ano mostra os 12 meses; "tudo" recorta aos dados', async () => {
  const year = (await call('GET', '/api/v1/stats/series?granularity=month&from=2026-01-01&to=2026-12-31')).body;
  assert.equal(year.items.length, 12);
  const all = (await call('GET', '/api/v1/stats/series?granularity=month&from=1970-01-01&to=2100-12-31')).body;
  assert.ok(all.items.length >= 1 && all.items.length < 40, String(all.items.length));
  assert.ok(all.items[0].period >= '2026-01');
});

test('backup JSON inclui favoritos', async () => {
  const b = (await call('GET', '/api/v1/export/json')).body;
  assert.ok(Array.isArray(b.tables.favorites) && b.tables.favorites.length >= 1);
});

// ---------- MCP ----------
async function mcp(method, params, token = writer, id = 1) {
  const res = await fetch(`${base}/mcp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
  });
  const raw = await res.text();
  if (res.status === 401) return { status: 401 };
  const line = raw.split('\n').find((l) => l.startsWith('data:'));
  return { status: res.status, ...JSON.parse(line ? line.slice(5) : raw) };
}
const tool = async (name, args, token) => {
  const r = await mcp('tools/call', { name, arguments: args }, token);
  return { isError: r.result?.isError, text: r.result?.content?.[0]?.text, rpcError: r.error };
};

test('MCP: exige token e lista ferramentas conforme o escopo', async () => {
  assert.equal((await mcp('tools/list', {}, null)).status, 401);
  const w = (await mcp('tools/list', {}, writer)).result.tools.map((t) => t.name);
  const r = (await mcp('tools/list', {}, reader)).result.tools.map((t) => t.name);
  assert.ok(w.includes('add_transaction') && w.includes('search_transactions'));
  assert.ok(r.includes('search_transactions') && !r.includes('add_transaction') && !r.includes('delete_transaction'));
});

test('MCP: a IA lança, consulta, corrige e apaga', async () => {
  const add = await tool('add_transaction', { type: 'expense', amount: 18.5, category: 'alimentacao', account: 'Carteira', date: 'hoje', note: 'Almoço' });
  assert.ok(!add.isError, add.text);
  const created = JSON.parse(add.text);
  assert.equal(created.category, 'Alimentação');
  assert.equal(created.source, 'mcp');

  const found = JSON.parse((await tool('search_transactions', { query: 'Almoço' })).text);
  assert.ok(found.items.some((i) => i.id === created.id));

  const upd = JSON.parse((await tool('update_transaction', { id: created.id, amount: 20 })).text);
  assert.equal(upd.amount, 20);

  const err = await tool('add_transaction', { type: 'expense', amount: 5, category: 'nao-existe' });
  assert.equal(err.isError, true);
  assert.match(err.text, /Opções válidas/);

  const ov = JSON.parse((await tool('get_overview', {})).text);
  assert.ok(ov.accounts.length >= 2 && ov.summary && ov.today);

  assert.ok(!(await tool('delete_transaction', { id: created.id })).isError);
  assert.equal((await tool('delete_transaction', { id: created.id })).isError, true);
});

test('MCP: favoritos e patrimônio', async () => {
  const list = JSON.parse((await tool('list_favorites', {})).text);
  assert.ok(list.length >= 1);
  const fav = list.find((f) => f.amount != null) || list[0];
  const r = await tool('use_favorite', { id: fav.id, amount: 12.34 });
  assert.ok(!r.isError, r.text);
  assert.equal(JSON.parse(r.text).source, 'mcp');
  const nw = JSON.parse((await tool('get_networth_history', { granularity: 'month', months: 3 })).text);
  assert.equal(nw.length, 3);
  const created = await tool('create_favorite', { name: 'Pão', type: 'expense', amount: 4, category: 'Alimentação' });
  assert.ok(!created.isError, created.text);
  const ro = (await mcp('tools/list', {}, reader)).result.tools.map((t) => t.name);
  assert.ok(ro.includes('list_favorites') && ro.includes('get_networth_history') && !ro.includes('use_favorite') && !ro.includes('create_favorite'));
});

test('MCP: token somente leitura não consegue escrever', async () => {
  const r = await tool('add_transaction', { type: 'expense', amount: 1 }, reader);
  assert.ok(r.isError || r.rpcError);
});

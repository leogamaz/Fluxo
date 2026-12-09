// Servidor MCP: dá à IA acesso de leitura e escrita ao Fluxo (mesma camada de serviços da API).
import * as z from 'zod/v4';
import { McpServer } from '@modelcontextprotocol/server';
import { NodeStreamableHTTPServerTransport } from '@modelcontextprotocol/node';
import { HttpError, TZ, todayLocal, currentMonth } from './util.js';
import * as core from './services/core.js';
import * as txs from './services/transactions.js';
import * as stats from './services/stats.js';
import * as bud from './services/budgets.js';
import { verifyToken } from './services/auth.js';
import * as fav from './services/favorites.js';

const text = (obj) => ({ content: [{ type: 'text', text: typeof obj === 'string' ? obj : JSON.stringify(obj, null, 2) }] });
const fail = (e) => {
  const extra = e instanceof HttpError && e.extra?.options ? `\nOpções válidas: ${e.extra.options.join(', ')}` : '';
  return { isError: true, content: [{ type: 'text', text: `${e.message}${extra}` }] };
};
const safe = (fn) => async (args) => {
  try {
    return text(await fn(args ?? {}));
  } catch (e) {
    if (!(e instanceof HttpError)) console.error('[mcp]', e);
    return fail(e instanceof HttpError ? e : new Error('Erro interno ao executar a ferramenta.'));
  }
};

// Resumo compacto de um lançamento para a IA (evita despejar campos internos).
const brief = (t) => ({
  id: t.id,
  date: t.date,
  time: t.time,
  type: t.type,
  amount: t.amount,
  reimbursed: t.reimbursed || undefined,
  category: t.category_name,
  account: t.account_name,
  ledger: t.ledger_name,
  note: t.note || undefined,
  source: t.source,
});

const amount = z.number().positive().describe('Valor em reais, decimal positivo (ex.: 25.9).');
const when = z.string().optional().describe('Data AAAA-MM-DD (ou AAAA-MM-DDTHH:mm). Também aceita "hoje" e "ontem". Padrão: agora.');
const ledgerArg = z.string().optional().describe('Nome ou id do livro. Padrão: primeiro livro.');
const accountArg = z.string().optional().describe('Nome ou id da conta (ex.: "Carteira", "Banco"). Padrão: conta padrão.');
const monthArg = z.string().optional().describe('Mês AAAA-MM. Padrão: mês atual.');

const txFields = {
  type: z.enum(['expense', 'income']).describe('"expense" = despesa/gasto, "income" = receita/entrada.'),
  amount,
  category: z.string().optional().describe('Nome ou id da categoria do mesmo tipo (veja list_categories).'),
  account: accountArg,
  date: when,
  note: z.string().optional().describe('Descrição curta (ex.: "Almoço com a equipe").'),
  ledger: ledgerArg,
  create_category_if_missing: z.boolean().optional().describe('Se true, cria a categoria quando não existir. Use só se o usuário pediu.'),
};

export function buildMcpServer(db, auth) {
  const canWrite = auth.scope !== 'read';
  const server = new McpServer(
    { name: 'fluxo', version: '1.0.0' },
    {
      instructions:
        `Fluxo é o app de finanças pessoais do usuário. Hoje é ${todayLocal()} (fuso ${TZ}); mês atual ${currentMonth()}. ` +
        `Valores são em reais (decimal). Antes de lançar, confira categorias/contas com list_categories/list_accounts quando houver dúvida. ` +
        `Peça confirmação antes de apagar dados. ` +
        (canWrite ? 'Este token pode ler e escrever.' : 'Este token é somente leitura.'),
    },
  );
  const RO = { readOnlyHint: true };

  // ---------- leitura ----------
  server.registerTool('get_overview', {
    title: 'Visão geral',
    description: 'Visão geral: saldos das contas, patrimônio, resumo do mês e situação do orçamento.',
    inputSchema: z.object({ ledger: ledgerArg, month: monthArg }),
    annotations: RO,
  }, safe((a) => {
    const ov = stats.overview(db);
    const month = a.month || currentMonth();
    return {
      today: todayLocal(),
      net_worth: ov.net_worth,
      accounts: ov.accounts.map((x) => ({ id: x.id, name: x.name, kind: x.kind, balance: x.balance })),
      month,
      summary: stats.summary(db, { ledger: a.ledger, month }),
      budget: bud.budgetStatus(db, { ledger: a.ledger, month }).total,
      top_expense_categories: stats.byCategory(db, { ledger: a.ledger, month, type: 'expense' }).items.slice(0, 5).map((c) => ({ name: c.name, total: c.total, pct: c.pct })),
    };
  }));

  server.registerTool('list_ledgers', { title: 'Listar livros', description: 'Lista os livros (carteiras lógicas) do usuário.', inputSchema: z.object({}), annotations: RO },
    safe(() => core.listLedgers(db)));

  server.registerTool('list_accounts', { title: 'Listar contas', description: 'Lista contas/ativos com saldo atual.', inputSchema: z.object({}), annotations: RO },
    safe(() => core.listAccounts(db).map((a) => ({ id: a.id, name: a.name, kind: a.kind, balance: a.balance, in_total: !!a.include_in_total }))));

  server.registerTool('list_categories', {
    title: 'Listar categorias',
    description: 'Lista categorias de despesa e/ou receita.',
    inputSchema: z.object({ kind: z.enum(['expense', 'income']).optional() }),
    annotations: RO,
  }, safe((a) => core.listCategories(db, { kind: a.kind }).map((c) => ({ id: c.id, name: c.name, kind: c.kind, icon: c.icon }))));

  server.registerTool('search_transactions', {
    title: 'Buscar lançamentos',
    description: 'Busca lançamentos com filtros. Retorna os mais recentes primeiro.',
    inputSchema: z.object({
      ledger: ledgerArg,
      month: monthArg,
      from: z.string().optional().describe('Data inicial AAAA-MM-DD'),
      to: z.string().optional().describe('Data final AAAA-MM-DD'),
      account: z.string().optional(),
      category: z.string().optional().describe('Nome/id da categoria, ou "none" para sem categoria'),
      type: z.enum(['expense', 'income']).optional(),
      query: z.string().optional().describe('Texto na nota, categoria ou conta'),
      min_amount: z.number().optional(),
      max_amount: z.number().optional(),
      limit: z.number().int().min(1).max(200).optional().describe('Padrão 50'),
    }),
    annotations: RO,
  }, safe((a) => {
    const r = txs.listTransactions(db, {
      ledger: a.ledger, month: a.from || a.to ? undefined : a.month, from: a.from, to: a.to, account: a.account, category: a.category,
      type: a.type, q: a.query, min: a.min_amount, max: a.max_amount, limit: a.limit ?? 50,
    });
    return { total_matching: r.total, returned: r.items.length, items: r.items.map(brief) };
  }));

  server.registerTool('get_summary', {
    title: 'Resumo do período',
    description: 'Receitas, despesas (líquidas de reembolsos), saldo do período e ranking por categoria.',
    inputSchema: z.object({ ledger: ledgerArg, month: monthArg, from: z.string().optional(), to: z.string().optional(), type: z.enum(['expense', 'income']).optional().describe('Tipo do ranking por categoria. Padrão: expense') }),
    annotations: RO,
  }, safe((a) => ({
    summary: stats.summary(db, a),
    by_category: stats.byCategory(db, a).items.map((c) => ({ name: c.name, total: c.total, pct: c.pct, count: c.count })),
  })));

  server.registerTool('get_budget_status', {
    title: 'Situação do orçamento',
    description: 'Orçamento total e por categoria no mês: gasto, restante e % usado.',
    inputSchema: z.object({ ledger: ledgerArg, month: monthArg }),
    annotations: RO,
  }, safe((a) => bud.budgetStatus(db, a)));

  server.registerTool('list_recurring', { title: 'Listar recorrências', description: 'Lista lançamentos recorrentes (assinaturas, salário, aluguel...).', inputSchema: z.object({}), annotations: RO },
    safe(() => bud.listRecurrences(db).map((r) => ({ id: r.id, type: r.type, amount: r.amount, category: r.category_name, account: r.account_name, frequency: r.frequency, every: r.every, next_date: r.next_date, end_date: r.end_date, active: !!r.active, note: r.note }))));

  server.registerTool('list_favorites', { title: 'Listar favoritos', description: 'Lista os favoritos: modelos de lançamento que o usuário repete (ex.: "Café", "Ônibus"), com valor fixo ou não.', inputSchema: z.object({}), annotations: RO },
    safe(() => fav.listFavorites(db).map((f) => ({ id: f.id, name: f.name, type: f.type, amount: f.amount, category: f.category_name, account: f.account_name, note: f.note || undefined }))));

  server.registerTool('get_networth_history', {
    title: 'Evolução do patrimônio',
    description: 'Patrimônio (ativos, passivos e total) ao longo do tempo: por dia (últimos N dias) ou por mês (últimos N meses).',
    inputSchema: z.object({ granularity: z.enum(['day', 'month']).optional(), days: z.number().int().min(7).max(366).optional(), months: z.number().int().min(2).max(60).optional() }),
    annotations: RO,
  }, safe((a) => stats.networth(db, a).items.map((i) => ({ date: i.date, assets: i.assets, debts: i.debts, net: i.net }))));

  if (!canWrite) return server;

  // ---------- escrita ----------
  server.registerTool('add_transaction', {
    title: 'Lançar despesa/receita',
    description: 'Cria um lançamento (despesa ou receita). Retorna o lançamento criado, com id.',
    inputSchema: z.object(txFields),
  }, safe((a) => brief(txs.createTransaction(db, a, { source: 'mcp' }))));

  server.registerTool('add_transactions', {
    title: 'Lançar vários',
    description: 'Cria vários lançamentos de uma vez (tudo ou nada: se um falhar, nenhum é criado).',
    inputSchema: z.object({ items: z.array(z.object(txFields)).min(1).max(100) }),
  }, safe((a) => ({ created: txs.createTransactions(db, a.items, { source: 'mcp' }).map(brief) })));

  server.registerTool('update_transaction', {
    title: 'Editar lançamento',
    description: 'Altera campos de um lançamento existente (informe só o que muda).',
    inputSchema: z.object({
      id: z.number().int(),
      type: z.enum(['expense', 'income']).optional(),
      amount: amount.optional(),
      category: z.string().optional(),
      account: z.string().optional(),
      date: when,
      note: z.string().optional(),
    }),
  }, safe(({ id, ...patch }) => brief(txs.updateTransaction(db, id, patch))));

  server.registerTool('delete_transaction', {
    title: 'Apagar lançamento',
    description: 'Apaga um lançamento pelo id. Confirme com o usuário antes.',
    inputSchema: z.object({ id: z.number().int() }),
    annotations: { destructiveHint: true },
  }, safe(({ id }) => txs.deleteTransaction(db, id)));

  server.registerTool('transfer_between_accounts', {
    title: 'Transferir entre contas',
    description: 'Move dinheiro de uma conta para outra (não conta como receita nem despesa).',
    inputSchema: z.object({ from: z.string().describe('Conta de origem'), to: z.string().describe('Conta de destino'), amount, fee: z.number().min(0).optional().describe('Taxa cobrada na origem'), date: when, note: z.string().optional() }),
  }, safe((a) => txs.createTransfer(db, a, { source: 'mcp' })));

  server.registerTool('add_reimbursement', {
    title: 'Registrar reembolso',
    description: 'Registra reembolso (parcial ou total) de uma despesa; reduz o gasto líquido e devolve o dinheiro à conta.',
    inputSchema: z.object({ transaction_id: z.number().int(), amount, account: z.string().optional().describe('Conta que recebeu. Padrão: conta da despesa'), date: when, note: z.string().optional() }),
  }, safe(({ transaction_id, ...rest }) => brief(txs.createReimbursement(db, transaction_id, rest).transaction)));

  server.registerTool('adjust_balance', {
    title: 'Ajustar saldo da conta',
    description: 'Corrige o saldo de uma conta. Informe `balance` (saldo correto desejado) OU `delta` (diferença, pode ser negativa).',
    inputSchema: z.object({ account: z.string(), balance: z.number().optional(), delta: z.number().optional(), date: when, note: z.string().optional() }),
  }, safe((a) => txs.createAdjustment(db, a)));

  server.registerTool('set_budget', {
    title: 'Definir orçamento',
    description: 'Define o orçamento mensal total (sem category) ou de uma categoria de despesa. amount=0 remove.',
    inputSchema: z.object({ amount: z.number().min(0), category: z.string().optional(), ledger: ledgerArg }),
  }, safe((a) => bud.setBudget(db, a)));

  server.registerTool('create_category', {
    title: 'Criar categoria',
    description: 'Cria uma categoria nova.',
    inputSchema: z.object({ name: z.string(), kind: z.enum(['expense', 'income']), icon: z.string().optional().describe('Um emoji'), color: z.string().optional().describe('Cor hex, ex.: #22c55e') }),
  }, safe((a) => core.createCategory(db, a)));

  server.registerTool('create_account', {
    title: 'Criar conta',
    description: 'Cria uma conta/ativo (carteira, banco, cartão...).',
    inputSchema: z.object({ name: z.string(), kind: z.enum(['cash', 'bank', 'card', 'invest', 'other']).optional(), initial_balance: z.number().optional().describe('Saldo inicial em reais'), icon: z.string().optional() }),
  }, safe((a) => {
    const acc = core.createAccount(db, { ...a, initial: a.initial_balance });
    return { id: acc.id, name: acc.name, balance: acc.balance };
  }));

  server.registerTool('use_favorite', {
    title: 'Lançar um favorito',
    description: 'Lança um favorito agora (ou na data informada). Se o favorito não tem valor fixo, informe amount.',
    inputSchema: z.object({ id: z.number().int().describe('id do favorito (veja list_favorites)'), amount: amount.optional(), date: when, account: accountArg, note: z.string().optional() }),
  }, safe(({ id, ...rest }) => brief(fav.useFavorite(db, id, rest, { source: 'mcp' }))));

  server.registerTool('create_favorite', {
    title: 'Criar favorito',
    description: 'Cria um favorito (modelo de lançamento). O valor é opcional.',
    inputSchema: z.object({ name: z.string(), type: z.enum(['expense', 'income']), amount: amount.optional(), category: z.string().optional(), account: z.string().optional(), note: z.string().optional() }),
  }, safe((a) => fav.createFavorite(db, a)));

  server.registerTool('add_recurring', {
    title: 'Criar recorrência',
    description: 'Cria um lançamento recorrente (ex.: assinatura mensal). Ocorrências vencidas até hoje são geradas na hora.',
    inputSchema: z.object({
      ...txFields,
      frequency: z.enum(['daily', 'weekly', 'monthly', 'yearly']),
      every: z.number().int().min(1).optional().describe('A cada N períodos. Padrão 1'),
      start_date: z.string().optional().describe('Primeira ocorrência AAAA-MM-DD. Padrão: hoje'),
      end_date: z.string().optional(),
    }),
  }, safe((a) => bud.createRecurrence(db, a)));

  server.registerTool('delete_recurring', {
    title: 'Apagar recorrência',
    description: 'Apaga uma recorrência (lançamentos já gerados permanecem).',
    inputSchema: z.object({ id: z.number().int() }),
    annotations: { destructiveHint: true },
  }, safe(({ id }) => bud.deleteRecurrence(db, id)));

  return server;
}

const bearerOf = (req) => /^Bearer\s+(.+)$/i.exec(req.headers.authorization || '')?.[1]?.trim() || null;

/** Endpoint MCP "stateless": um servidor + transporte por requisição, autenticado por Bearer token. */
export function mountMcp(app, db) {
  app.all('/mcp', async (req, res) => {
    const auth = verifyToken(db, bearerOf(req));
    if (!auth) {
      res.set('WWW-Authenticate', 'Bearer realm="fluxo"');
      return res.status(401).json({ jsonrpc: '2.0', error: { code: -32001, message: 'Token ausente ou inválido.' }, id: null });
    }
    const server = buildMcpServer(db, auth);
    const transport = new NodeStreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    res.on('close', () => {
      transport.close();
      server.close();
    });
    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch (e) {
      console.error('[mcp]', e);
      if (!res.headersSent) res.status(500).json({ jsonrpc: '2.0', error: { code: -32603, message: 'Erro interno.' }, id: null });
    }
  });
}

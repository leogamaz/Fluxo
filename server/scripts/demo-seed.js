// Popula uma instância do Fluxo com dados fictícios para testar/demonstrar.
// Uso: FLUXO_URL=http://127.0.0.1:3000 FLUXO_TOKEN=... node scripts/demo-seed.js
const url = process.env.FLUXO_URL || 'http://127.0.0.1:3000';
const token = process.env.FLUXO_TOKEN;
if (!token) throw new Error('Defina FLUXO_TOKEN.');

const call = async (method, path, body) => {
  const r = await fetch(`${url}/api/v1${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const j = await r.json();
  if (!r.ok) throw new Error(`${method} ${path}: ${j.error}`);
  return j;
};

const now = new Date();
const ym = (back) => {
  const d = new Date(now.getFullYear(), now.getMonth() - back, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};
const day = (back, d) => `${ym(back)}-${String(d).padStart(2, '0')}`;
const maxDay = now.getDate();

const items = [];
for (let back = 0; back < 4; back++) {
  const top = back === 0 ? maxDay : 28;
  const at = (d) => day(back, Math.min(d, top));
  items.push({ type: 'income', amount: 4850, category: 'Salário', account: 'Banco', date: at(5), note: 'Salário' });
  if (back % 2 === 0) items.push({ type: 'income', amount: 620 + back * 40, category: 'Freelance', account: 'Banco', date: at(12), note: 'Projeto site' });
  items.push({ type: 'expense', amount: 1450, category: 'Moradia', account: 'Banco', date: at(6), note: 'Aluguel' });
  items.push({ type: 'expense', amount: 189.9 - back * 3, category: 'Contas e serviços', account: 'Banco', date: at(8), note: 'Luz' });
  items.push({ type: 'expense', amount: 99.9, category: 'Contas e serviços', account: 'Banco', date: at(9), note: 'Internet' });
  items.push({ type: 'expense', amount: 342.5 + back * 17, category: 'Mercado', account: 'Banco', date: at(3), note: 'Compras do mês' });
  items.push({ type: 'expense', amount: 128.4, category: 'Mercado', account: 'Carteira', date: at(15), note: 'Feira e padaria' });
  items.push({ type: 'expense', amount: 46.8, category: 'Alimentação', account: 'Carteira', date: at(4), note: 'Almoço' });
  items.push({ type: 'expense', amount: 38.9, category: 'Alimentação', account: 'Carteira', date: at(7), note: 'Pizza' });
  items.push({ type: 'expense', amount: 72, category: 'Transporte', account: 'Carteira', date: at(10), note: 'Aplicativo de corrida' });
  items.push({ type: 'expense', amount: 150 + back * 10, category: 'Saúde', account: 'Banco', date: at(11), note: 'Farmácia' });
  items.push({ type: 'expense', amount: 85, category: 'Lazer', account: 'Carteira', date: at(14), note: 'Cinema' });
  items.push({ type: 'expense', amount: 219.9, category: 'Compras', account: 'Banco', date: at(18), note: 'Tênis' });
}
// só lançamentos que já aconteceram
const today = now.toISOString().slice(0, 10);
const valid = items.filter((i) => i.date <= today);

const accs = await call('GET', '/accounts');
for (const [name, initial] of [['Carteira', 1200], ['Banco', 4300]]) {
  await call('PATCH', `/accounts/${accs.find((a) => a.name === name).id}`, { initial });
}
await call('POST', '/transactions/bulk', { items: valid });
await call('POST', '/recurrences', { type: 'expense', amount: 39.9, category: 'Assinaturas', account: 'Banco', frequency: 'monthly', start_date: day(2, 10), note: 'Streaming' });
await call('POST', '/transfers', { from: 'Banco', to: 'Carteira', amount: 300, date: day(0, 1), note: 'Saque' });
await call('PUT', '/budgets', { amount: 3500 });
await call('PUT', '/budgets', { category: 'Mercado', amount: 600 });
await call('PUT', '/budgets', { category: 'Alimentação', amount: 150 });
await call('PUT', '/budgets', { category: 'Lazer', amount: 200 });
await call('POST', '/accounts', { name: 'Cartão Roxo', kind: 'card', icon: '💳', color: '#8b5cf6', initial: -420 });
await call('POST', '/accounts', { name: 'Reserva', kind: 'invest', icon: '🐷', color: '#14b8a6', initial: 8200 });

const all = await call('GET', '/transactions?limit=1');
console.log(`Demo criada: ${all.total} lançamentos.`);

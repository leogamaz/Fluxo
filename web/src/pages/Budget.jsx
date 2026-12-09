import { useState } from 'react';
import { api, money, qs } from '../api.js';
import { useApp, useFetch, MonthNav, Bubble, Loading, Sheet, useAction } from '../ui.jsx';

const barClass = (b) => (b.over ? ' over' : b.pct >= 80 ? ' warn' : '');
const pctText = (p) => (p == null ? '' : `${String(p).replace('.', ',')}%`);

export default function Budget() {
  const { ledger, month, setMonth, categories } = useApp();
  const { data, loading } = useFetch(`/budgets${qs({ ledger, month })}`);
  const [edit, setEdit] = useState(null); // { category?: {id,name,icon}, amount }

  if (loading && !data) return <Loading />;
  const total = data.total;
  const used = new Set(data.categories.map((c) => c.category_id));
  const free = categories.filter((c) => c.kind === 'expense' && !c.archived && !used.has(c.id));

  return (
    <>
      <header className="hero">
        <div className="hero-top"><MonthNav month={month} onChange={setMonth} /></div>
        <div style={{ marginTop: 18 }}>
          <div style={{ opacity: 0.85, fontSize: 13 }}>{total.budget > 0 ? (total.remaining >= 0 ? 'Restante do orçamento' : 'Estourou o orçamento em') : 'Gasto no mês'}</div>
          <div className="num" style={{ fontSize: 34, fontWeight: 750 }}>{money(total.budget > 0 ? Math.abs(total.remaining) : total.spent)}</div>
          {total.budget > 0 && (
            <>
              <div className={'bar' + barClass(total)} style={{ marginTop: 10, background: 'rgba(255,255,255,.25)' }}><i style={{ width: `${Math.min(100, total.pct)}%`, background: total.over ? '#ffb4b4' : '#fff' }} /></div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, marginTop: 6, opacity: 0.9 }}>
                <span>Gasto {money(total.spent)} ({pctText(total.pct)})</span><span>Orçamento {money(total.budget)}</span>
              </div>
            </>
          )}
        </div>
        <button className="btn small" style={{ marginTop: 14, background: 'rgba(255,255,255,.18)', color: '#fff' }} onClick={() => setEdit({ amount: total.budget || '' })}>
          {total.budget > 0 ? 'Alterar orçamento total' : 'Definir orçamento total'}
        </button>
      </header>

      <h3 className="section-title">Por categoria</h3>
      {data.categories.length === 0 && <p className="muted" style={{ margin: '0 16px' }}>Nenhum orçamento por categoria ainda.</p>}
      <div className="stack pad">
        {data.categories.map((c) => (
          <button key={c.id} className="card pad-card" style={{ display: 'block', width: '100%', textAlign: 'left' }} onClick={() => setEdit({ category: c, amount: c.budget })}>
            <div className="row">
              <Bubble icon={c.icon} color={c.color} size={38} />
              <div className="grow"><b>{c.name}</b><div className="muted" style={{ fontSize: 13 }}>{money(c.spent)} de {money(c.budget)}</div></div>
              <b className={'num ' + (c.over ? 'expense' : '')}>{c.over ? `−${money(-c.remaining)}` : money(c.remaining)}</b>
            </div>
            <div className={'bar' + barClass(c)} style={{ marginTop: 10 }}><i style={{ width: `${Math.min(100, c.pct)}%` }} /></div>
          </button>
        ))}
      </div>
      {data.unbudgeted_spent > 0 && data.categories.length > 0 && (
        <p className="muted" style={{ margin: '12px 16px 0', fontSize: 13 }}>Fora dos orçamentos por categoria: {money(data.unbudgeted_spent)}</p>
      )}
      {free.length > 0 && (
        <div className="pad" style={{ marginTop: 16 }}>
          <button className="btn block" onClick={() => setEdit({ pick: true, amount: '' })}>+ Orçamento por categoria</button>
        </div>
      )}
      {edit && <BudgetSheet edit={edit} free={free} onClose={() => setEdit(null)} />}
    </>
  );
}

function BudgetSheet({ edit, free, onClose }) {
  const { ledger, reload } = useApp();
  const [amount, setAmount] = useState(edit.amount ? String(edit.amount).replace('.', ',') : '');
  const [cat, setCat] = useState(edit.category?.id ?? null);
  const [busy, run] = useAction();
  const isTotal = !edit.category && !edit.pick;
  const save = (value) =>
    run(async () => {
      if (!isTotal && !cat) throw new Error('Escolha uma categoria.');
      await api('/budgets', { method: 'PUT', body: { ledger, category: isTotal ? null : cat, amount: value } });
      reload();
      onClose();
    }, value === 0 ? 'Orçamento removido' : 'Orçamento salvo');
  const num = Number(amount.replace(',', '.')) || 0;
  return (
    <Sheet
      title={isTotal ? 'Orçamento mensal total' : edit.category ? `Orçamento: ${edit.category.name}` : 'Novo orçamento por categoria'}
      onClose={onClose}
      footer={
        <>
          {edit.amount > 0 && <button className="btn danger" onClick={() => save(0)} disabled={busy}>Remover</button>}
          <button className="btn primary grow" onClick={() => save(num)} disabled={busy || num <= 0}>Salvar</button>
        </>
      }
    >
      <div className="stack">
        {edit.pick && (
          <div>
            <label className="f">Categoria</label>
            <div className="cats">
              {free.map((c) => (
                <button key={c.id} className={'cat' + (cat === c.id ? ' on' : '')} onClick={() => setCat(c.id)}><span className="e">{c.icon}</span><span>{c.name}</span></button>
              ))}
            </div>
          </div>
        )}
        <div>
          <label className="f">Valor mensal (R$)</label>
          <input className="input" inputMode="decimal" placeholder="0,00" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d,.]/g, ''))} autoFocus />
        </div>
        <p className="muted" style={{ fontSize: 13 }}>O mesmo valor vale para todos os meses.</p>
      </div>
    </Sheet>
  );
}

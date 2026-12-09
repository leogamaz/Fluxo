import { useState } from 'react';
import { api, money } from '../api.js';
import { useApp, useFetch, Bubble, Loading, Sheet, ColorPicker, useAction } from '../ui.jsx';

const KINDS = [['cash', 'Dinheiro'], ['bank', 'Conta bancária'], ['card', 'Cartão'], ['invest', 'Investimento'], ['other', 'Outro']];

export default function Accounts() {
  const { openTx } = useApp();
  const { data, loading } = useFetch('/stats/overview');
  const [edit, setEdit] = useState(null);
  if (loading && !data) return <Loading />;
  return (
    <>
      <header className="hero">
        <div style={{ opacity: 0.85, fontSize: 13 }}>Patrimônio líquido</div>
        <div className="num" style={{ fontSize: 34, fontWeight: 750 }}>{money(data.net_worth)}</div>
        <div className="sum-grid" style={{ gridTemplateColumns: '1fr 1fr' }}>
          <div className="sum-item"><small>Ativos</small><b className="num">{money(data.assets)}</b></div>
          <div className="sum-item"><small>Dívidas</small><b className="num">{money(data.debts)}</b></div>
        </div>
      </header>
      <div className="row pad" style={{ marginTop: 16 }}>
        <button className="btn grow" onClick={() => openTx({ type: 'transfer' })}>🔄 Transferir</button>
        <button className="btn grow" onClick={() => setEdit({})}>＋ Nova conta</button>
      </div>
      <div className="list" style={{ margin: 16 }}>
        {data.accounts.map((a) => (
          <button key={a.id} className="item" onClick={() => setEdit(a)}>
            <Bubble icon={a.icon} color={a.color} />
            <div className="grow">
              <div className="title">{a.name}</div>
              <div className="sub">{KINDS.find((k) => k[0] === a.kind)?.[1]}{a.include_in_total ? '' : ' · fora do total'}</div>
            </div>
            <b className={'num ' + (a.balance < 0 ? 'expense' : '')}>{money(a.balance)}</b>
          </button>
        ))}
      </div>
      {edit && <AccountSheet acc={edit} onClose={() => setEdit(null)} />}
    </>
  );
}

function AccountSheet({ acc, onClose }) {
  const { reload } = useApp();
  const isNew = !acc.id;
  const [f, setF] = useState({
    name: acc.name || '', kind: acc.kind || 'bank', icon: acc.icon || '🏦', color: acc.color || '#3b82f6',
    initial: acc.initial != null ? String(acc.initial).replace('.', ',') : '', include_in_total: acc.include_in_total ?? 1,
  });
  const [target, setTarget] = useState('');
  const [busy, run] = useAction();
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const num = (s) => Number(String(s).replace(',', '.')) || 0;

  const save = () =>
    run(async () => {
      if (!f.name.trim()) throw new Error('Dê um nome para a conta.');
      const body = { name: f.name, kind: f.kind, icon: f.icon || '👛', color: f.color, initial: num(f.initial), include_in_total: !!f.include_in_total };
      if (isNew) await api('/accounts', { method: 'POST', body });
      else await api(`/accounts/${acc.id}`, { method: 'PATCH', body });
      reload();
      onClose();
    }, 'Conta salva');

  const adjust = () =>
    run(async () => {
      if (target === '') throw new Error('Informe o saldo correto.');
      await api('/adjustments', { method: 'POST', body: { account: acc.id, balance: num(target), note: 'Ajuste de saldo' } });
      reload();
      onClose();
    }, 'Saldo ajustado');

  const del = () =>
    window.confirm('Excluir esta conta? Se ela tiver histórico, será apenas arquivada.') &&
    run(async () => {
      const r = await api(`/accounts/${acc.id}`, { method: 'DELETE' });
      reload();
      onClose();
      return r;
    }, 'Conta removida');

  return (
    <Sheet
      title={isNew ? 'Nova conta' : acc.name}
      onClose={onClose}
      footer={
        <>
          {!isNew && <button className="btn danger" onClick={del} disabled={busy}>Excluir</button>}
          <button className="btn primary grow" onClick={save} disabled={busy}>Salvar</button>
        </>
      }
    >
      <div className="stack">
        <div className="two">
          <div><label className="f">Nome</label><input className="input" value={f.name} onChange={(e) => set('name', e.target.value)} placeholder="Ex.: Nubank" /></div>
          <div><label className="f">Ícone (emoji)</label><input className="input" value={f.icon} onChange={(e) => set('icon', e.target.value)} maxLength={4} /></div>
        </div>
        <div className="two">
          <div>
            <label className="f">Tipo</label>
            <select className="input" value={f.kind} onChange={(e) => set('kind', e.target.value)}>{KINDS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
          </div>
          <div><label className="f">Saldo inicial</label><input className="input" inputMode="decimal" value={f.initial} onChange={(e) => set('initial', e.target.value)} placeholder="0,00" /></div>
        </div>
        <div><label className="f">Cor</label><ColorPicker value={f.color} onChange={(c) => set('color', c)} /></div>
        <label className="row" style={{ gap: 8 }}>
          <input type="checkbox" checked={!!f.include_in_total} onChange={(e) => set('include_in_total', e.target.checked ? 1 : 0)} /> Somar no patrimônio
        </label>
        {!isNew && (
          <div className="card pad-card stack">
            <b>Ajustar saldo</b>
            <p className="muted" style={{ fontSize: 13 }}>Saldo atual: {money(acc.balance)}. Informe o valor correto e criamos um ajuste.</p>
            <div className="row">
              <input className="input grow" inputMode="decimal" placeholder="Saldo correto" value={target} onChange={(e) => setTarget(e.target.value.replace(/[^\d,.-]/g, ''))} />
              <button className="btn small" onClick={adjust} disabled={busy}>Ajustar</button>
            </div>
          </div>
        )}
      </div>
    </Sheet>
  );
}

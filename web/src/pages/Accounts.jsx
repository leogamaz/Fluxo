import { useState } from 'react';
import { api, money } from '../api.js';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { moneyShort, monthShort } from '../api.js';
import { useApp, useFetch, Bubble, Loading, Sheet, ColorPicker, useAction } from '../ui.jsx';
import { I } from '../icons.jsx';

const KINDS = [['cash', 'Dinheiro'], ['bank', 'Conta bancária'], ['card', 'Cartão'], ['invest', 'Investimento'], ['other', 'Outro']];

export default function Accounts() {
  const { openTx } = useApp();
  const { data, loading } = useFetch('/stats/overview');
  const [edit, setEdit] = useState(null);
  const [tab, setTab] = useState('total');
  const [gran, setGran] = useState('day');
  const nw = useFetch(`/stats/networth${gran === 'day' ? '?granularity=day&days=30' : '?granularity=month&months=12'}`);
  if (loading && !data) return <Loading />;
  const accs = data.accounts.filter((a) => (tab === 'assets' ? a.balance >= 0 : tab === 'debts' ? a.balance < 0 : true));
  const big = tab === 'assets' ? data.assets : tab === 'debts' ? data.debts : data.net_worth;
  const label = tab === 'assets' ? 'Ativos' : tab === 'debts' ? 'Passivos' : 'Patrimônio líquido';
  const key = tab === 'assets' ? 'assets' : tab === 'debts' ? 'debts' : 'net';
  const pts = (nw.data?.items || []).map((i) => ({ label: gran === 'day' ? i.date.slice(8) + '/' + i.date.slice(5, 7) : monthShort(i.date.slice(0, 7)), value: i[key] }));
  const color = key === 'debts' ? 'var(--expense)' : 'var(--primary)';
  return (
    <>
      <header className="hero">
        <div className="hero-label">{label}</div>
        <div className="hero-big num">{money(big)}</div>
        <div className="seg hero-seg">
          {[['total', 'Total'], ['assets', 'Ativos'], ['debts', 'Passivos']].map(([k, l]) => (
            <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>
          ))}
        </div>
      </header>

      <div className="card" style={{ margin: 16, padding: '14px 8px 8px 0' }}>
        <div className="row" style={{ padding: '0 8px 8px 16px' }}>
          <b className="grow">Evolução</b>
          <div className="seg" style={{ width: 160 }}>
            <button className={gran === 'day' ? 'on' : ''} onClick={() => setGran('day')}>30 dias</button>
            <button className={gran === 'month' ? 'on' : ''} onClick={() => setGran('month')}>12 meses</button>
          </div>
        </div>
        <ResponsiveContainer width="100%" height={180}>
          <AreaChart data={pts} margin={{ left: 0, right: 12, top: 6 }}>
            <defs><linearGradient id="nwg" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={color} stopOpacity={0.35} /><stop offset="100%" stopColor={color} stopOpacity={0} /></linearGradient></defs>
            <CartesianGrid vertical={false} stroke="var(--line)" />
            <XAxis dataKey="label" tickLine={false} axisLine={false} fontSize={11} stroke="var(--muted)" interval="preserveStartEnd" minTickGap={24} />
            <YAxis tickLine={false} axisLine={false} fontSize={11} width={46} tickFormatter={moneyShort} stroke="var(--muted)" domain={["auto", "auto"]} />
            <Tooltip formatter={(v) => money(v)} />
            <Area type="monotone" dataKey="value" name={label} stroke={color} strokeWidth={2.5} fill="url(#nwg)" isAnimationActive={false} />
          </AreaChart>
        </ResponsiveContainer>
      </div>

      <div className="row pad">
        <button className="btn grow row" style={{ justifyContent: 'center' }} onClick={() => openTx({ type: 'transfer' })}><I.swap width={18} height={18} /> Transferir</button>
        <button className="btn grow row" style={{ justifyContent: 'center' }} onClick={() => setEdit({})}><I.plus width={18} height={18} /> Nova conta</button>
      </div>
      <div className="list" style={{ margin: 16 }}>
        {accs.length === 0 && <div className="sub" style={{ padding: 16, textAlign: 'center' }}>Nada por aqui.</div>}
        {accs.map((a) => (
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

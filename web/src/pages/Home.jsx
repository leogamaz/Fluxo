import { useMemo, useState } from 'react';
import { api, money, moneyShort, qs, dayLabel, weekday, todayStr } from '../api.js';
import { useApp, useFetch, MonthNav, Bubble, Loading, Empty, Sheet, useAction } from '../ui.jsx';
import { I } from '../icons.jsx';

export default function Home() {
  const { ledgers, ledger, setLedger, month, setMonth, openTx } = useApp();
  const [view, setView] = useState('list');
  const [day, setDay] = useState(null);
  const [q, setQ] = useState('');
  const [searching, setSearching] = useState(false);
  const [transfer, setTransfer] = useState(null);

  const summary = useFetch(`/stats/summary${qs({ ledger, month })}`);
  const txs = useFetch(`/transactions${qs({ ledger, month, q: q || undefined, limit: 1000 })}`);
  const trf = useFetch(`/transfers${qs({ month })}`);
  const favs = useFetch('/favorites');
  const [fav, setFav] = useState(null);
  const cal = useFetch(view === 'calendar' ? `/stats/calendar${qs({ ledger, month })}` : null);

  const groups = useMemo(() => {
    const map = new Map();
    const add = (d, it) => map.set(d, [...(map.get(d) || []), it]);
    (txs.data?.items || []).forEach((t) => add(t.date, { kind: 'tx', t, at: t.occurred_at }));
    if (!q) (trf.data || []).forEach((t) => add(t.date, { kind: 'transfer', t, at: t.occurred_at }));
    return [...map.entries()]
      .filter(([d]) => !day || d === day)
      .sort((a, b) => (a[0] < b[0] ? 1 : -1))
      .map(([d, items]) => [d, items.sort((a, b) => (a.at === b.at ? b.t.id - a.t.id : a.at < b.at ? 1 : -1))]);
  }, [txs.data, trf.data, day, q]);

  const s = summary.data;
  return (
    <>
      <header className="hero">
        <div className="hero-top">
          <MonthNav month={month} onChange={(m) => { setMonth(m); setDay(null); }} />
          <div className="row" style={{ gap: 6 }}>
            {ledgers.length > 1 && (
              <select aria-label="Livro" value={ledger} onChange={(e) => setLedger(Number(e.target.value))}>
                {ledgers.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
              </select>
            )}
            <button className="icon-btn" aria-label="Buscar" onClick={() => { setSearching(!searching); setQ(''); }}><I.search width={20} height={20} /></button>
          </div>
        </div>
        <div className="sum-grid">
          <div className="sum-item"><small>Receitas</small><b className="num">{money(s?.income)}</b></div>
          <div className="sum-item"><small>Despesas</small><b className="num">{money(s?.expense)}</b></div>
          <div className="sum-item"><small>Saldo</small><b className="num">{money(s?.balance)}</b></div>
        </div>
        <div className="seg hero-seg">
          <button className={view === 'list' ? 'on' : ''} onClick={() => setView('list')}>Lista</button>
          <button className={view === 'calendar' ? 'on' : ''} onClick={() => setView('calendar')}>Calendário</button>
        </div>
        {searching && (
          <input className="input" style={{ marginTop: 12 }} autoFocus placeholder="Buscar por nota, categoria ou conta…" value={q} onChange={(e) => setQ(e.target.value)} />
        )}
      </header>

      {(favs.data || []).length > 0 && (
        <>
          <h3 className="section-title" style={{ marginBottom: 6 }}>Favoritos</h3>
          <div className="scroll-x">
            {favs.data.map((f) => (
              <button key={f.id} className="fav" onClick={() => setFav(f)}>
                <span className="st"><I.star width={15} height={15} fill="currentColor" /></span>
                <span><b className="ellipsis" style={{ maxWidth: 120 }}>{f.name}</b><small className="num">{f.amount != null ? money(f.amount) : 'valor livre'}</small></span>
              </button>
            ))}
          </div>
        </>
      )}
      {fav && <FavSheet fav={fav} onClose={() => setFav(null)} />}

      {view === 'calendar' && <Calendar month={month} data={cal.data} day={day} onPick={(d) => setDay(day === d ? null : d)} onAdd={(d) => openTx({ date: d })} />}

      {txs.loading && !txs.data ? <Loading /> : null}
      {txs.error && <Empty mood="wow">{txs.error.message}</Empty>}
      {!txs.loading && !txs.error && groups.length === 0 && (
        <Empty>
          {q ? 'Nada encontrado para essa busca.' : day ? 'Sem lançamentos neste dia.' : 'Nenhum lançamento neste mês.'}
          {!q && <div style={{ marginTop: 12 }}><button className="btn primary" onClick={() => openTx(day ? { date: day } : {})}>Adicionar lançamento</button></div>}
        </Empty>
      )}

      {groups.map(([d, items]) => {
        const inc = items.filter((i) => i.kind === 'tx' && i.t.type === 'income').reduce((a, i) => a + i.t.amount, 0);
        const exp = items.filter((i) => i.kind === 'tx' && i.t.type === 'expense').reduce((a, i) => a + i.t.amount - i.t.reimbursed, 0);
        return (
          <section className="day" key={d}>
            <div className="day-head">
              <span>{dayLabel(d)}</span>
              <span className="num">{inc > 0 && <span className="income">+{money(inc)} </span>}{exp > 0 && <span className="expense">−{money(exp)}</span>}</span>
            </div>
            <div className="list">
              {items.map((it) =>
                it.kind === 'tx' ? <TxRow key={'t' + it.t.id} t={it.t} onClick={() => api(`/transactions/${it.t.id}`).then((full) => openTx({ tx: full }))} /> : <TransferRow key={'f' + it.t.id} t={it.t} onClick={() => setTransfer(it.t)} />,
              )}
            </div>
          </section>
        );
      })}
      {transfer && <TransferSheet t={transfer} onClose={() => setTransfer(null)} />}
    </>
  );
}

function TxRow({ t, onClick }) {
  const net = t.type === 'expense' ? t.amount - t.reimbursed : t.amount;
  return (
    <button className="item" onClick={onClick}>
      <Bubble icon={t.category_icon || '❔'} color={t.category_color} />
      <div className="grow">
        <div className="title ellipsis">
          {t.category_name || 'Sem categoria'}
          {t.source === 'mcp' && <span className="badge">IA</span>}
          {t.source === 'recurring' && <span className="badge">Recorrente</span>}
        </div>
        <div className="sub ellipsis">{t.account_name}{t.note ? ` · ${t.note}` : ''}</div>
      </div>
      <div className="amt num">
        <span className={t.type === 'income' ? 'income' : 'expense'}>{t.type === 'income' ? '+' : '−'}{money(net)}</span>
        {t.reimbursed > 0 && <div className="sub" style={{ textAlign: 'right' }}>de {money(t.amount)}</div>}
      </div>
    </button>
  );
}

function TransferRow({ t, onClick }) {
  return (
    <button className="item" onClick={onClick}>
      <Bubble icon="🔄" color="#14866f" />
      <div className="grow">
        <div className="title">Transferência</div>
        <div className="sub ellipsis">{t.from_name} → {t.to_name}{t.note ? ` · ${t.note}` : ''}</div>
      </div>
      <div className="amt num">{money(t.amount)}{t.fee > 0 && <div className="sub" style={{ textAlign: 'right' }}>taxa {money(t.fee)}</div>}</div>
    </button>
  );
}

function TransferSheet({ t, onClose }) {
  const { reload } = useApp();
  const [busy, run] = useAction();
  const del = () => window.confirm('Excluir esta transferência?') && run(async () => { await api(`/transfers/${t.id}`, { method: 'DELETE' }); reload(); onClose(); }, 'Transferência excluída');
  return (
    <Sheet title="Transferência" onClose={onClose} footer={<button className="btn danger block" onClick={del} disabled={busy}>Excluir transferência</button>}>
      <div className="card pad-card">
        <div className="kv"><span className="muted">Valor</span><b>{money(t.amount)}</b></div>
        <div className="kv"><span className="muted">De</span><b>{t.from_icon} {t.from_name}</b></div>
        <div className="kv"><span className="muted">Para</span><b>{t.to_icon} {t.to_name}</b></div>
        {t.fee > 0 && <div className="kv"><span className="muted">Taxa</span><b>{money(t.fee)}</b></div>}
        <div className="kv"><span className="muted">Data</span><b>{t.date}</b></div>
        {t.note && <div className="kv"><span className="muted">Nota</span><b>{t.note}</b></div>}
      </div>
    </Sheet>
  );
}

function Calendar({ month, data, day, onPick, onAdd }) {
  const first = `${month}-01`;
  const lead = weekday(first);
  const map = new Map((data?.items || []).map((i) => [i.period, i]));
  const days = data?.items?.length || 0;
  const today = todayStr();
  return (
    <div className="card cal">
      <div className="cal-head">{['D', 'S', 'T', 'Q', 'Q', 'S', 'S'].map((d, i) => <span key={i}>{d}</span>)}</div>
      <div className="cal-grid">
        {Array.from({ length: lead }).map((_, i) => <div key={'b' + i} />)}
        {Array.from({ length: days }).map((_, i) => {
          const d = `${month}-${String(i + 1).padStart(2, '0')}`;
          const v = map.get(d);
          return (
            <button key={d} className={'cal-cell' + (day === d ? ' sel' : '') + (d === today ? ' today' : '')} onClick={() => onPick(d)} onDoubleClick={() => onAdd(d)} aria-label={`Dia ${i + 1}`}>
              <span className="d">{i + 1}</span>
              {v?.income > 0 && <small className="income num">{moneyShort(v.income)}</small>}
              {v?.expense > 0 && <small className="expense num">{moneyShort(v.expense)}</small>}
            </button>
          );
        })}
      </div>
      <p className="muted" style={{ fontSize: 12, marginTop: 8, textAlign: 'center' }}>Toque num dia para filtrar · toque duplo para lançar nele</p>
    </div>
  );
}

/** Lança um favorito com um toque; se não tem valor fixo, pede o valor. */
function FavSheet({ fav, onClose }) {
  const { reload } = useApp();
  const [busy, run] = useAction();
  const [amount, setAmount] = useState(fav.amount != null ? String(fav.amount).replace('.', ',') : '');
  const go = () =>
    run(async () => {
      const v = Number(amount.replace(',', '.'));
      if (!(v > 0)) throw new Error('Informe o valor.');
      await api(`/favorites/${fav.id}/use`, { method: 'POST', body: { amount: v } });
      reload();
      onClose();
    }, `${fav.name} lançado`);
  return (
    <Sheet title={fav.name} onClose={onClose} footer={<button className="btn primary block" onClick={go} disabled={busy}>Lançar agora</button>}>
      <div className="amount-box">
        <input inputMode="decimal" placeholder="0,00" autoFocus value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d,]/g, ''))} className={fav.type === 'expense' ? 'expense' : 'income'} />
        <small>{fav.category_name || 'Sem categoria'}{fav.account_name ? ` · ${fav.account_name}` : ''}</small>
      </div>
    </Sheet>
  );
}

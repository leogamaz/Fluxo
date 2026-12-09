import { useState } from 'react';
import { api, money, todayStr } from './api.js';
import { Sheet, useApp, useAction } from './ui.jsx';
import { I } from './icons.jsx';

const SOURCES = { mcp: 'IA (MCP)', api: 'API', recurring: 'Recorrência', import: 'Importação' };
const cleanAmount = (s) => {
  let v = s.replace('.', ',').replace(/[^\d,]/g, '');
  const i = v.indexOf(',');
  if (i >= 0) v = v.slice(0, i + 1) + v.slice(i + 1).replace(/,/g, '').slice(0, 2);
  return v.replace(/^0+(?=\d)/, '');
};
const toNum = (s) => Number(String(s || '0').replace(',', '.')) || 0;
const fromNum = (n) => String(Number(n.toFixed(2))).replace('.', ',');

/** Sheet de novo lançamento / edição. `init` = { tx? , type?, date? } */
export default function TxSheet({ init, onClose }) {
  const { categories, accounts, ledgers, ledger, reload, toast } = useApp();
  const tx = init.tx;
  const [type, setType] = useState(tx?.type || init.type || 'expense');
  const [amount, setAmount] = useState(tx ? fromNum(tx.amount) : '');
  const [categoryId, setCategoryId] = useState(tx?.category_id ?? null);
  const [accountId, setAccountId] = useState(tx?.account_id ?? accounts[0]?.id);
  const [toId, setToId] = useState(accounts.find((a) => a.id !== (tx?.account_id ?? accounts[0]?.id))?.id);
  const [fee, setFee] = useState('');
  const [date, setDate] = useState(tx?.date || init.date || todayStr());
  const [note, setNote] = useState(tx?.note || '');
  const [ledgerId, setLedgerId] = useState(tx?.ledger_id ?? ledger);
  const [reimb, setReimb] = useState('');
  const [saveFav, setSaveFav] = useState(false);
  const [busy, run] = useAction();

  const isTransfer = type === 'transfer';
  const cats = categories.filter((c) => c.kind === type && !c.archived);

  const save = () =>
    run(async () => {
      const value = toNum(amount);
      if (!(value > 0)) throw new Error('Informe um valor maior que zero.');
      if (isTransfer) {
        if (accountId === toId) throw new Error('Escolha contas diferentes.');
        await api('/transfers', { method: 'POST', body: { from: accountId, to: toId, amount: value, fee: toNum(fee) || undefined, date, note } });
      } else {
        const body = { type, amount: value, category: categoryId, account: accountId, ledger: ledgerId, note, date: tx && date === tx.date ? `${date}T${tx.time}` : date };
        if (tx) await api(`/transactions/${tx.id}`, { method: 'PATCH', body });
        else await api('/transactions', { method: 'POST', body });
        if (saveFav && !tx) await api('/favorites', { method: 'POST', body: { name: note.trim() || cats.find((c) => c.id === categoryId)?.name || 'Favorito', type, amount: value, category: categoryId, account: accountId, note } });
      }
      reload();
      onClose();
    }, tx ? 'Lançamento atualizado' : 'Lançamento salvo');

  const remove = () => {
    if (!window.confirm('Excluir este lançamento?')) return;
    run(async () => {
      await api(`/transactions/${tx.id}`, { method: 'DELETE' });
      reload();
      onClose();
    }, 'Lançamento excluído');
  };

  const addReimb = () =>
    run(async () => {
      const v = toNum(reimb);
      if (!(v > 0)) throw new Error('Informe o valor do reembolso.');
      await api(`/transactions/${tx.id}/reimbursements`, { method: 'POST', body: { amount: v } });
      reload();
      onClose();
    }, 'Reembolso registrado');

  const delReimb = (id) =>
    run(async () => {
      await api(`/reimbursements/${id}`, { method: 'DELETE' });
      reload();
      onClose();
    }, 'Reembolso removido');

  return (
    <Sheet
      title={tx ? 'Editar lançamento' : 'Novo lançamento'}
      onClose={onClose}
      footer={
        <>
          {tx && <button className="btn danger" onClick={remove} disabled={busy}>Excluir</button>}
          <button className="btn primary grow" onClick={save} disabled={busy}>{busy ? 'Salvando…' : 'Salvar'}</button>
        </>
      }
    >
      {!tx && (
        <div className="seg" style={{ marginBottom: 8 }}>
          {[['expense', 'Despesa'], ['income', 'Receita'], ['transfer', 'Transferência']].map(([k, l]) => (
            <button key={k} className={type === k ? 'on' : ''} onClick={() => setType(k)}>{l}</button>
          ))}
        </div>
      )}
      {tx && (
        <div className="seg" style={{ marginBottom: 8 }}>
          {[['expense', 'Despesa'], ['income', 'Receita']].map(([k, l]) => (
            <button key={k} className={type === k ? 'on' : ''} onClick={() => { setType(k); setCategoryId(null); }}>{l}</button>
          ))}
        </div>
      )}

      <div className="amount-box">
        <input
          inputMode="decimal"
          placeholder="0,00"
          aria-label="Valor"
          autoFocus={!tx}
          value={amount}
          onChange={(e) => setAmount(cleanAmount(e.target.value))}
          className={type === 'expense' ? 'expense' : type === 'income' ? 'income' : ''}
        />
        <small>{SOURCES[tx?.source] ? `Lançado por: ${SOURCES[tx.source]}` : 'Valor em reais'}</small>
      </div>

      {!isTransfer && (
        <div className="stack">
          <div>
            <label className="f">Categoria</label>
            <div className="cats">
              {cats.map((c) => (
                <button key={c.id} className={'cat' + (categoryId === c.id ? ' on' : '')} onClick={() => setCategoryId(categoryId === c.id ? null : c.id)}>
                  <span className="e">{c.icon}</span>
                  <span>{c.name}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      <div className="stack" style={{ marginTop: 14 }}>
        <div>
          <label className="f">{isTransfer ? 'De' : 'Conta'}</label>
          <div className="chips">
            {accounts.map((a) => (
              <button key={a.id} className={'chip' + (accountId === a.id ? ' on' : '')} onClick={() => setAccountId(a.id)}>{a.icon} {a.name}</button>
            ))}
          </div>
        </div>
        {isTransfer && (
          <>
            <div>
              <label className="f">Para</label>
              <div className="chips">
                {accounts.map((a) => (
                  <button key={a.id} className={'chip' + (toId === a.id ? ' on' : '')} onClick={() => setToId(a.id)}>{a.icon} {a.name}</button>
                ))}
              </div>
            </div>
            <div>
              <label className="f">Taxa (opcional)</label>
              <input className="input" inputMode="decimal" placeholder="0,00" value={fee} onChange={(e) => setFee(cleanAmount(e.target.value))} />
            </div>
          </>
        )}
        <div className="two">
          <div>
            <label className="f">Data</label>
            <input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </div>
          {!isTransfer && ledgers.length > 1 ? (
            <div>
              <label className="f">Livro</label>
              <select className="input" value={ledgerId} onChange={(e) => setLedgerId(Number(e.target.value))}>
                {ledgers.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
              </select>
            </div>
          ) : <div />}
        </div>
        <div>
          <label className="f">Nota</label>
          <input className="input" placeholder="Ex.: almoço com a equipe" value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} />
        </div>
        {!tx && !isTransfer && (
          <label className="row" style={{ gap: 8, fontWeight: 700 }}>
            <input type="checkbox" checked={saveFav} onChange={(e) => setSaveFav(e.target.checked)} />
            <I.star width={16} height={16} /> Salvar como favorito
          </label>
        )}

        {tx && tx.type === 'expense' && (
          <div className="card pad-card stack">
            <b>Reembolsos</b>
            {tx.reimbursements?.map((r) => (
              <div key={r.id} className="row">
                <span className="grow">{money(r.amount_cents / 100)} <span className="muted">· {r.occurred_at.slice(0, 10)}</span></span>
                <button className="btn small danger" onClick={() => delReimb(r.id)}>Remover</button>
              </div>
            ))}
            <div className="row">
              <input className="input grow" inputMode="decimal" placeholder={`Até ${money(tx.amount - tx.reimbursed)}`} value={reimb} onChange={(e) => setReimb(cleanAmount(e.target.value))} />
              <button className="btn small" onClick={addReimb} disabled={busy}>Registrar</button>
            </div>
          </div>
        )}
      </div>
    </Sheet>
  );
}

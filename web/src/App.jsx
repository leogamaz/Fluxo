import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, getToken, setToken, clearToken, thisMonth } from './api.js';
import { AppCtx, Loading } from './ui.jsx';
import { I, Mascot } from './icons.jsx';
import TxSheet from './TxSheet.jsx';
import Home from './pages/Home.jsx';
import Stats from './pages/Stats.jsx';
import Budget from './pages/Budget.jsx';
import Accounts from './pages/Accounts.jsx';
import Settings from './pages/Settings.jsx';

const TABS = [
  ['home', I.list, 'Lançamentos'],
  ['stats', I.chart, 'Estatísticas'],
  ['budget', I.target, 'Orçamento'],
  ['accounts', I.wallet, 'Contas'],
  ['settings', I.sliders, 'Ajustes'],
];

export default function App() {
  const [authed, setAuthed] = useState(!!getToken());
  useEffect(() => {
    const h = () => setAuthed(false);
    window.addEventListener('fluxo-auth', h);
    return () => window.removeEventListener('fluxo-auth', h);
  }, []);
  return authed ? <Main onLogout={() => { clearToken(); setAuthed(false); }} /> : <Login onDone={() => setAuthed(true)} />;
}

function Login({ onDone }) {
  const [token, setTok] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setErr('');
    setToken(token.trim());
    try {
      await api('/me');
      onDone();
    } catch {
      clearToken();
      setErr('Token inválido. Confira o texto e tente de novo.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="login">
      <form className="card stack" onSubmit={submit}>
        <div className="mascot"><Mascot mood="happy" size={96} /></div>
        <h1>Fluxo</h1>
        <p className="muted">Cole o token de acesso. Na primeira execução ele aparece no terminal do servidor e no arquivo <code>data/admin-token.txt</code>.</p>
        <input className="input" type="password" autoComplete="off" placeholder="flx_…" value={token} onChange={(e) => setTok(e.target.value)} autoFocus />
        {err && <p className="expense">{err}</p>}
        <button className="btn primary block" disabled={!token.trim() || busy}>{busy ? 'Entrando…' : 'Entrar'}</button>
      </form>
    </div>
  );
}

function Main({ onLogout }) {
  const [tab, setTab] = useState('home');
  const [version, setVersion] = useState(0);
  const [boot, setBoot] = useState(null);
  const [ledger, setLedger] = useState(() => Number(localStorage.getItem('fluxo_ledger')) || null);
  const [month, setMonth] = useState(thisMonth());
  const [txInit, setTxInit] = useState(null);
  const [toastMsg, setToastMsg] = useState(null);
  const [theme, setThemeState] = useState(() => localStorage.getItem('fluxo_theme') || 'auto');

  const reload = useCallback(() => setVersion((v) => v + 1), []);
  const toast = useCallback((msg, err = false) => {
    setToastMsg({ msg, err });
    setTimeout(() => setToastMsg(null), 2600);
  }, []);

  useEffect(() => {
    let alive = true;
    Promise.all([api('/ledgers'), api('/accounts'), api('/categories?archived=1')])
      .then(([ledgers, accounts, categories]) => alive && setBoot({ ledgers, accounts, categories }))
      .catch((e) => alive && toast(e.message, true));
    return () => { alive = false; };
  }, [version, toast]);

  // tema
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const dark = theme === 'dark' || (theme === 'auto' && mq.matches);
      document.documentElement.dataset.theme = dark ? 'dark' : 'light';
      document.querySelector('meta[name=theme-color]')?.setAttribute('content', dark ? '#181b25' : '#5b5bd6');
    };
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [theme]);
  const setTheme = (t) => { localStorage.setItem('fluxo_theme', t); setThemeState(t); };

  const ledgerId = boot?.ledgers.find((l) => l.id === ledger)?.id ?? boot?.ledgers[0]?.id;
  const pickLedger = (id) => { localStorage.setItem('fluxo_ledger', String(id)); setLedger(id); };

  const ctx = useMemo(
    () =>
      boot && {
        ledgers: boot.ledgers,
        accounts: boot.accounts,
        categories: boot.categories,
        ledger: ledgerId,
        setLedger: pickLedger,
        month, setMonth, version, reload, toast, theme, setTheme,
        openTx: (init = {}) => setTxInit(init),
        logout: onLogout,
      },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [boot, ledgerId, month, version, theme],
  );

  if (!ctx) return <div className="app"><Loading /></div>;
  const Page = { home: Home, stats: Stats, budget: Budget, accounts: Accounts, settings: Settings }[tab];

  return (
    <AppCtx.Provider value={ctx}>
      <div className="app">
        <main className="page"><Page /></main>
        {tab !== 'settings' && <button className="fab" aria-label="Novo lançamento" onClick={() => setTxInit({})}><I.plus width={28} height={28} /></button>}
        <nav className="nav">
          <div className="nav-inner">
            {TABS.map(([k, Ic, label]) => (
              <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>
                <span className="ic"><Ic width={22} height={22} /></span>{label}
              </button>
            ))}
          </div>
        </nav>
        {txInit && <TxSheet init={txInit} onClose={() => setTxInit(null)} />}
        {toastMsg && <div className={'toast' + (toastMsg.err ? ' err' : '')} role="status">{toastMsg.msg}</div>}
      </div>
    </AppCtx.Provider>
  );
}

import { useState } from 'react';
import { api, download, money } from '../api.js';
import { useApp, useFetch, Bubble, Sheet, ColorPicker, useAction } from '../ui.jsx';

const FREQ = { daily: 'Diária', weekly: 'Semanal', monthly: 'Mensal', yearly: 'Anual' };

export default function Settings() {
  const { theme, setTheme, logout } = useApp();
  return (
    <>
      <header className="hero"><h1 style={{ fontSize: 24, fontWeight: 900 }}>Ajustes</h1><p className="muted">Livros, favoritos, categorias, recorrências, dados e acesso para IA.</p></header>
      <Section title="Aparência">
        <div className="seg">
          {[['auto', 'Automático'], ['light', 'Claro'], ['dark', 'Escuro']].map(([k, l]) => (
            <button key={k} className={theme === k ? 'on' : ''} onClick={() => setTheme(k)}>{l}</button>
          ))}
        </div>
      </Section>
      <Ledgers />
      <Favorites />
      <Categories />
      <Recurrences />
      <Data />
      <AiAccess />
      <div className="pad" style={{ marginTop: 24 }}><button className="btn danger block" onClick={logout}>Sair deste dispositivo</button></div>
    </>
  );
}

const Section = ({ title, action, children }) => (
  <>
    <div className="row" style={{ margin: '22px 16px 8px' }}>
      <h3 className="grow" style={{ fontSize: 12, letterSpacing: '.08em', textTransform: 'uppercase', color: 'var(--muted)' }}>{title}</h3>
      {action}
    </div>
    <div className="pad">{children}</div>
  </>
);

// ---------- livros ----------
function Ledgers() {
  const { ledgers, reload, toast } = useApp();
  const [name, setName] = useState('');
  const [busy, run] = useAction();
  const add = () => run(async () => { await api('/ledgers', { method: 'POST', body: { name } }); setName(''); reload(); }, 'Livro criado');
  const rename = (l) => {
    const n = window.prompt('Novo nome do livro:', l.name);
    if (n && n.trim()) run(async () => { await api(`/ledgers/${l.id}`, { method: 'PATCH', body: { name: n } }); reload(); }, 'Livro renomeado');
  };
  const del = (l) => window.confirm(`Apagar o livro "${l.name}" e TODOS os lançamentos dele?`) && run(async () => { await api(`/ledgers/${l.id}`, { method: 'DELETE' }); reload(); }, 'Livro apagado');
  return (
    <Section title="Livros">
      <div className="list">
        {ledgers.map((l) => (
          <div key={l.id} className="item">
            <span style={{ fontSize: 20 }}>📒</span>
            <span className="grow title">{l.name}</span>
            <button className="btn small" onClick={() => rename(l)}>Renomear</button>
            {ledgers.length > 1 && <button className="btn small danger" onClick={() => del(l)}>Apagar</button>}
          </div>
        ))}
      </div>
      <div className="row" style={{ marginTop: 10 }}>
        <input className="input grow" placeholder="Novo livro (ex.: Viagem)" value={name} onChange={(e) => setName(e.target.value)} />
        <button className="btn" onClick={add} disabled={busy || !name.trim()}>Criar</button>
      </div>
    </Section>
  );
}

// ---------- categorias ----------
function Categories() {
  const { categories } = useApp();
  const [kind, setKind] = useState('expense');
  const [edit, setEdit] = useState(null);
  const list = categories.filter((c) => c.kind === kind && !c.archived);
  return (
    <Section title="Categorias" action={<button className="btn small" onClick={() => setEdit({ kind })}>＋ Nova</button>}>
      <div className="seg" style={{ marginBottom: 10 }}>
        <button className={kind === 'expense' ? 'on' : ''} onClick={() => setKind('expense')}>Despesas</button>
        <button className={kind === 'income' ? 'on' : ''} onClick={() => setKind('income')}>Receitas</button>
      </div>
      <div className="list">
        {list.map((c) => (
          <button key={c.id} className="item" onClick={() => setEdit(c)}>
            <Bubble icon={c.icon} color={c.color} size={36} /><span className="grow title">{c.name}</span><span className="muted">Editar</span>
          </button>
        ))}
      </div>
      {edit && <CategorySheet cat={edit} onClose={() => setEdit(null)} />}
    </Section>
  );
}

function CategorySheet({ cat, onClose }) {
  const { reload } = useApp();
  const isNew = !cat.id;
  const [f, setF] = useState({ name: cat.name || '', icon: cat.icon || '📦', color: cat.color || '#64748b' });
  const [busy, run] = useAction();
  const save = () => run(async () => {
    if (!f.name.trim()) throw new Error('Informe o nome.');
    if (isNew) await api('/categories', { method: 'POST', body: { ...f, kind: cat.kind } });
    else await api(`/categories/${cat.id}`, { method: 'PATCH', body: f });
    reload(); onClose();
  }, 'Categoria salva');
  const del = () => window.confirm('Excluir categoria? Se já tiver lançamentos ela será apenas arquivada.') && run(async () => { await api(`/categories/${cat.id}`, { method: 'DELETE' }); reload(); onClose(); }, 'Categoria removida');
  return (
    <Sheet title={isNew ? 'Nova categoria' : 'Editar categoria'} onClose={onClose} footer={<>{!isNew && <button className="btn danger" onClick={del} disabled={busy}>Excluir</button>}<button className="btn primary grow" onClick={save} disabled={busy}>Salvar</button></>}>
      <div className="stack">
        <div className="two">
          <div><label className="f">Nome</label><input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></div>
          <div><label className="f">Ícone (emoji)</label><input className="input" value={f.icon} maxLength={4} onChange={(e) => setF({ ...f, icon: e.target.value })} /></div>
        </div>
        <div><label className="f">Cor</label><ColorPicker value={f.color} onChange={(c) => setF({ ...f, color: c })} /></div>
      </div>
    </Sheet>
  );
}

// ---------- recorrências ----------
function Recurrences() {
  const { reload } = useApp();
  const { data } = useFetch('/recurrences');
  const [edit, setEdit] = useState(false);
  const [busy, run] = useAction();
  const toggle = (r) => run(async () => { await api(`/recurrences/${r.id}`, { method: 'PATCH', body: { active: !r.active } }); reload(); });
  const del = (r) => window.confirm('Apagar recorrência? Os lançamentos já gerados permanecem.') && run(async () => { await api(`/recurrences/${r.id}`, { method: 'DELETE' }); reload(); }, 'Recorrência apagada');
  return (
    <Section title="Recorrências" action={<button className="btn small" onClick={() => setEdit(true)}>＋ Nova</button>}>
      {!data?.length ? <p className="muted">Assinaturas, salário, aluguel… cadastre uma vez e o Fluxo lança sozinho.</p> : (
        <div className="list">
          {data.map((r) => (
            <div key={r.id} className="item" style={{ opacity: r.active ? 1 : 0.55 }}>
              <Bubble icon={r.category_icon || '🔁'} color="#6366f1" size={38} />
              <div className="grow">
                <div className="title ellipsis">{r.note || r.category_name || 'Recorrência'}</div>
                <div className="sub">{FREQ[r.frequency]}{r.every > 1 ? ` (a cada ${r.every})` : ''} · próxima {r.next_date}</div>
              </div>
              <b className={'num ' + (r.type === 'income' ? 'income' : 'expense')}>{money(r.amount)}</b>
              <button className="btn small" onClick={() => toggle(r)} disabled={busy}>{r.active ? 'Pausar' : 'Ativar'}</button>
              <button className="btn small danger" onClick={() => del(r)} aria-label="Apagar">🗑</button>
            </div>
          ))}
        </div>
      )}
      {edit && <RecurrenceSheet onClose={() => setEdit(false)} />}
    </Section>
  );
}

function RecurrenceSheet({ onClose }) {
  const { categories, accounts, ledger, reload } = useApp();
  const [f, setF] = useState({ type: 'expense', amount: '', category: null, account: accounts[0]?.id, frequency: 'monthly', every: 1, start_date: new Date().toISOString().slice(0, 10), note: '' });
  const [busy, run] = useAction();
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const cats = categories.filter((c) => c.kind === f.type && !c.archived);
  const save = () => run(async () => {
    const amount = Number(String(f.amount).replace(',', '.'));
    if (!(amount > 0)) throw new Error('Informe o valor.');
    await api('/recurrences', { method: 'POST', body: { ...f, amount, ledger, every: Number(f.every) || 1 } });
    reload(); onClose();
  }, 'Recorrência criada');
  return (
    <Sheet title="Nova recorrência" onClose={onClose} footer={<button className="btn primary block" onClick={save} disabled={busy}>Criar</button>}>
      <div className="stack">
        <div className="seg">
          <button className={f.type === 'expense' ? 'on' : ''} onClick={() => setF({ ...f, type: 'expense', category: null })}>Despesa</button>
          <button className={f.type === 'income' ? 'on' : ''} onClick={() => setF({ ...f, type: 'income', category: null })}>Receita</button>
        </div>
        <div className="two">
          <div><label className="f">Valor (R$)</label><input className="input" inputMode="decimal" value={f.amount} onChange={(e) => set('amount', e.target.value.replace(/[^\d,.]/g, ''))} placeholder="0,00" /></div>
          <div><label className="f">Descrição</label><input className="input" value={f.note} onChange={(e) => set('note', e.target.value)} placeholder="Ex.: Streaming" /></div>
        </div>
        <div>
          <label className="f">Categoria</label>
          <div className="cats">{cats.map((c) => <button key={c.id} className={'cat' + (f.category === c.id ? ' on' : '')} onClick={() => set('category', f.category === c.id ? null : c.id)}><span className="e">{c.icon}</span><span>{c.name}</span></button>)}</div>
        </div>
        <div><label className="f">Conta</label><div className="chips">{accounts.map((a) => <button key={a.id} className={'chip' + (f.account === a.id ? ' on' : '')} onClick={() => set('account', a.id)}>{a.icon} {a.name}</button>)}</div></div>
        <div className="two">
          <div><label className="f">Frequência</label><select className="input" value={f.frequency} onChange={(e) => set('frequency', e.target.value)}>{Object.entries(FREQ).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
          <div><label className="f">A cada</label><input className="input" type="number" min="1" value={f.every} onChange={(e) => set('every', e.target.value)} /></div>
        </div>
        <div><label className="f">Primeira ocorrência</label><input className="input" type="date" value={f.start_date} onChange={(e) => set('start_date', e.target.value)} /></div>
      </div>
    </Sheet>
  );
}

// ---------- dados ----------
function Data() {
  const { reload, toast } = useApp();
  const [busy, run] = useAction();
  const importCsv = async (file) => {
    if (!file) return;
    const text = await file.text();
    run(async () => {
      const post = (q) => api(`/import/csv${q}`, { method: 'POST', body: text, raw: true, headers: { 'Content-Type': 'text/csv' } });
      const dry = await post('?dry_run=1');
      if (dry.imported === 0) throw new Error(`Nenhuma linha válida. ${dry.errors[0]?.error || ''}`);
      if (!window.confirm(`Importar ${dry.imported} lançamentos (${dry.errors.length} com erro, ${dry.skipped} ignorados)?`)) return;
      await post('');
      reload();
      toast(`${dry.imported} lançamentos importados`);
    });
  };
  const restore = async (file) => {
    if (!file) return;
    let json;
    try { json = JSON.parse(await file.text()); } catch { return toast('Arquivo inválido.', true); }
    if (!window.confirm('Restaurar o backup APAGA todos os dados atuais e os substitui pelos do arquivo. Continuar?')) return;
    run(async () => { await api('/import/json', { method: 'POST', body: json }); reload(); }, 'Backup restaurado');
  };
  return (
    <Section title="Dados">
      <div className="stack">
        <div className="two">
          <button className="btn" disabled={busy} onClick={() => run(() => download('/export/csv', 'fluxo-lancamentos.csv'))}>⬇ Exportar CSV</button>
          <button className="btn" disabled={busy} onClick={() => run(() => download('/export/json', 'fluxo-backup.json'))}>⬇ Backup JSON</button>
        </div>
        <div className="two">
          <label className="btn" style={{ textAlign: 'center' }}>⬆ Importar CSV<input type="file" accept=".csv,text/csv" hidden onChange={(e) => { importCsv(e.target.files[0]); e.target.value = ''; }} /></label>
          <label className="btn" style={{ textAlign: 'center' }}>♻ Restaurar backup<input type="file" accept=".json,application/json" hidden onChange={(e) => { restore(e.target.files[0]); e.target.value = ''; }} /></label>
        </div>
        <p className="muted" style={{ fontSize: 13 }}>
          O CSV aceita colunas de data, tipo, categoria, conta, valor e nota (em português ou inglês, separador vírgula ou ponto e vírgula). Categorias e contas que não existirem são criadas. Serve para trazer os dados exportados do Meow.
        </p>
      </div>
    </Section>
  );
}

// ---------- acesso para IA ----------
function AiAccess() {
  const { reload, toast } = useApp();
  const tokens = useFetch('/tokens');
  const [name, setName] = useState('');
  const [scope, setScope] = useState('write');
  const [fresh, setFresh] = useState(null);
  const [busy, run] = useAction();
  const url = `${location.origin}/mcp`;
  const copy = (t) => navigator.clipboard?.writeText(t).then(() => toast('Copiado'), () => toast('Não foi possível copiar', true));
  const create = () => run(async () => { setFresh(await api('/tokens', { method: 'POST', body: { name, scope } })); setName(''); reload(); });
  const revoke = (t) => window.confirm(`Revogar o token "${t.name}"? Quem usa ele perde o acesso.`) && run(async () => { await api(`/tokens/${t.id}`, { method: 'DELETE' }); reload(); }, 'Token revogado');
  const tk = fresh?.token || 'SEU_TOKEN';
  const cc = `claude mcp add --transport http fluxo ${url} --header "Authorization: Bearer ${tk}"`;
  const json = JSON.stringify({ mcpServers: { fluxo: { command: 'npx', args: ['-y', 'mcp-remote', url, '--header', `Authorization: Bearer ${tk}`] } } }, null, 2);
  return (
    <Section title="Acesso para IA (MCP e API)">
      <div className="card pad-card stack">
        <p>Crie um token para cada IA ou automação. <b>Leitura</b> só consulta; <b>escrita</b> também lança, edita e apaga.</p>
        <div className="row"><div className="code grow">{url}</div><button className="btn small" onClick={() => copy(url)}>Copiar</button></div>
        <div className="row">
          <input className="input grow" placeholder="Nome (ex.: Claude)" value={name} onChange={(e) => setName(e.target.value)} />
          <select className="input" style={{ width: 'auto' }} value={scope} onChange={(e) => setScope(e.target.value)}>
            <option value="write">Escrita</option><option value="read">Leitura</option>
          </select>
          <button className="btn primary" onClick={create} disabled={busy || !name.trim()}>Criar</button>
        </div>
        {fresh && (
          <div className="stack">
            <p><b>Token criado.</b> Copie agora: ele não será mostrado de novo.</p>
            <div className="row"><div className="code grow">{fresh.token}</div><button className="btn small" onClick={() => copy(fresh.token)}>Copiar</button></div>
            <label className="f">Claude Code</label>
            <div className="row"><div className="code grow">{cc}</div><button className="btn small" onClick={() => copy(cc)}>Copiar</button></div>
            <label className="f">Outros clientes (JSON)</label>
            <div className="row" style={{ alignItems: 'flex-start' }}><div className="code grow">{json}</div><button className="btn small" onClick={() => copy(json)}>Copiar</button></div>
          </div>
        )}
      </div>
      <div className="list" style={{ marginTop: 12 }}>
        {tokens.data?.map((t) => (
          <div key={t.id} className="item">
            <span style={{ fontSize: 20 }}>{t.scope === 'admin' ? '👑' : t.scope === 'write' ? '✍️' : '👁'}</span>
            <div className="grow"><div className="title">{t.name}</div><div className="sub">{t.prefix}… · {t.scope} · {t.last_used_at ? `usado ${t.last_used_at.slice(0, 16)}` : 'nunca usado'}</div></div>
            <button className="btn small danger" onClick={() => revoke(t)}>Revogar</button>
          </div>
        ))}
      </div>
    </Section>
  );
}

// ---------- favoritos ----------
function Favorites() {
  const { reload, categories, accounts } = useApp();
  const { data } = useFetch('/favorites');
  const [edit, setEdit] = useState(null);
  return (
    <Section title="Favoritos" action={<button className="btn small" onClick={() => setEdit({})}>+ Novo</button>}>
      <div className="list">
        {(data || []).length === 0 && <div className="sub" style={{ padding: 16, textAlign: 'center' }}>Crie atalhos para lançar com um toque (ex.: Café, Ônibus).</div>}
        {(data || []).map((f) => (
          <button key={f.id} className="item" onClick={() => setEdit(f)}>
            <Bubble icon={f.category_icon || '⭐'} color={f.category_color} />
            <div className="grow">
              <div className="title">{f.name}</div>
              <div className="sub">{f.category_name || 'Sem categoria'}{f.account_name ? ` · ${f.account_name}` : ''}</div>
            </div>
            <b className={'num ' + (f.type === 'income' ? 'income' : 'expense')}>{f.amount != null ? money(f.amount) : 'livre'}</b>
          </button>
        ))}
      </div>
      {edit && <FavoriteSheet fav={edit} categories={categories} accounts={accounts} onClose={() => setEdit(null)} onDone={reload} />}
    </Section>
  );
}

function FavoriteSheet({ fav, categories, accounts, onClose, onDone }) {
  const isNew = !fav.id;
  const [f, setF] = useState({ name: fav.name || '', type: fav.type || 'expense', amount: fav.amount != null ? String(fav.amount).replace('.', ',') : '', category: fav.category_id ?? '', account: fav.account_id ?? '' });
  const [busy, run] = useAction();
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const cats = categories.filter((c) => c.kind === f.type && !c.archived);
  const save = () =>
    run(async () => {
      if (!f.name.trim()) throw new Error('Dê um nome ao favorito.');
      const body = { name: f.name, type: f.type, amount: f.amount === '' ? null : Number(f.amount.replace(',', '.')), category: f.category === '' ? null : Number(f.category), account: f.account === '' ? null : Number(f.account) };
      if (isNew) await api('/favorites', { method: 'POST', body });
      else await api(`/favorites/${fav.id}`, { method: 'PATCH', body });
      onDone();
      onClose();
    }, 'Favorito salvo');
  const del = () => window.confirm('Excluir este favorito?') && run(async () => { await api(`/favorites/${fav.id}`, { method: 'DELETE' }); onDone(); onClose(); }, 'Favorito excluído');
  return (
    <Sheet title={isNew ? 'Novo favorito' : fav.name} onClose={onClose} footer={<>{!isNew && <button className="btn danger" onClick={del} disabled={busy}>Excluir</button>}<button className="btn primary grow" onClick={save} disabled={busy}>Salvar</button></>}>
      <div className="stack">
        <div className="seg">{[['expense', 'Despesa'], ['income', 'Receita']].map(([k, l]) => <button key={k} className={f.type === k ? 'on' : ''} onClick={() => { set('type', k); set('category', ''); }}>{l}</button>)}</div>
        <div><label className="f">Nome</label><input className="input" value={f.name} onChange={(e) => set('name', e.target.value)} placeholder="Ex.: Café da manhã" /></div>
        <div><label className="f">Valor fixo (vazio = perguntar na hora)</label><input className="input" inputMode="decimal" value={f.amount} onChange={(e) => set('amount', e.target.value.replace(/[^\d,]/g, ''))} placeholder="0,00" /></div>
        <div className="two">
          <div><label className="f">Categoria</label><select className="input" value={f.category} onChange={(e) => set('category', e.target.value)}><option value="">Sem categoria</option>{cats.map((c) => <option key={c.id} value={c.id}>{c.icon} {c.name}</option>)}</select></div>
          <div><label className="f">Conta</label><select className="input" value={f.account} onChange={(e) => set('account', e.target.value)}><option value="">Padrão</option>{accounts.map((a) => <option key={a.id} value={a.id}>{a.icon} {a.name}</option>)}</select></div>
        </div>
      </div>
    </Sheet>
  );
}

import { useState } from 'react';
import { Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { money, moneyShort, monthShort, qs, shiftMonth, shiftDay, todayStr, weekday, dayLabel } from '../api.js';
import { I } from '../icons.jsx';
import { useApp, useFetch, MonthNav, Bubble, Loading, Empty } from '../ui.jsx';

export default function Stats() {
  const { ledger, month, setMonth } = useApp();
  const [type, setType] = useState('expense');
  const [period, setPeriod] = useState('month');
  const [anchor, setAnchor] = useState(todayStr());
  const [custom, setCustom] = useState({ from: `${month}-01`, to: todayStr() });
  const year = month.slice(0, 4);
  const weekStart = shiftDay(anchor, -weekday(anchor));
  const range =
    period === 'month' ? { month }
    : period === 'year' ? { from: `${year}-01-01`, to: `${year}-12-31` }
    : period === 'week' ? { from: weekStart, to: shiftDay(weekStart, 6) }
    : period === 'custom' ? custom
    : { from: '2000-01-01', to: '2099-12-31' };
  const span = period === 'week' ? 7 : period === 'month' ? 31 : period === 'custom' ? Math.round((new Date(custom.to) - new Date(custom.from)) / 864e5) + 1 : 400;
  const gran = span <= 62 ? 'day' : 'month';

  const cats = useFetch(`/stats/categories${qs({ ledger, type, ...range })}`);
  const series = useFetch(`/stats/series${qs({ ledger, granularity: gran, ...range })}`);
  const sum = useFetch(`/stats/summary${qs({ ledger, ...range })}`);

  const items = cats.data?.items || [];
  const bars = (series.data?.items || []).map((i) => ({
    label: gran === 'day' ? i.period.slice(8) : monthShort(i.period) + (period === 'all' ? '/' + i.period.slice(2, 4) : ''),
    value: type === 'expense' ? i.expense : i.income,
  }));
  const color = type === 'expense' ? 'var(--expense)' : 'var(--income)';

  return (
    <>
      <header className="hero">
        <div className="hero-top">
          {period === 'month' && <MonthNav month={month} onChange={setMonth} />}
          {period === 'year' && (
            <div className="month-nav">
              <button onClick={() => setMonth(shiftMonth(month, -12))} aria-label="Ano anterior"><I.left /></button>
              <span className="label">{year}</span>
              <button onClick={() => setMonth(shiftMonth(month, 12))} aria-label="Próximo ano"><I.right /></button>
            </div>
          )}
          {period === 'week' && (
            <div className="month-nav">
              <button onClick={() => setAnchor(shiftDay(anchor, -7))} aria-label="Semana anterior"><I.left /></button>
              <span className="label" style={{ fontSize: 15 }}>{dayLabel(weekStart).replace(/^(Hoje|Ontem) · /, '').split(',')[0]} – {dayLabel(shiftDay(weekStart, 6)).replace(/^(Hoje|Ontem) · /, '')}</span>
              <button onClick={() => setAnchor(shiftDay(anchor, 7))} aria-label="Próxima semana"><I.right /></button>
            </div>
          )}
          {period === 'all' && <div className="label" style={{ fontWeight: 800, fontSize: 17 }}>Todo o período</div>}
          {period === 'custom' && <div className="label" style={{ fontWeight: 800, fontSize: 17 }}>Período livre</div>}
        </div>
        <div className="sum-grid">
          <div className="sum-item"><small>Receitas</small><b className="num">{money(sum.data?.income)}</b></div>
          <div className="sum-item"><small>Despesas</small><b className="num">{money(sum.data?.expense)}</b></div>
          <div className="sum-item"><small>Saldo</small><b className="num">{money(sum.data?.balance)}</b></div>
        </div>
        <div className="scroll-x" style={{ padding: '14px 0 0', margin: '0 -16px', paddingLeft: 16 }}>
          {[['week', 'Semana'], ['month', 'Mês'], ['year', 'Ano'], ['all', 'Tudo'], ['custom', 'Período']].map(([k, l]) => (
            <button key={k} className={'pchip' + (period === k ? ' on' : '')} onClick={() => setPeriod(k)}>{l}</button>
          ))}
        </div>
        {period === 'custom' && (
          <div className="range-row">
            <input className="input" type="date" value={custom.from} max={custom.to} onChange={(e) => e.target.value && setCustom({ ...custom, from: e.target.value })} />
            <span className="muted">até</span>
            <input className="input" type="date" value={custom.to} min={custom.from} onChange={(e) => e.target.value && setCustom({ ...custom, to: e.target.value })} />
          </div>
        )}
      </header>

      <div className="pad" style={{ marginTop: 16 }}>
        <div className="seg">
          <button className={type === 'expense' ? 'on' : ''} onClick={() => setType('expense')}>Despesas</button>
          <button className={type === 'income' ? 'on' : ''} onClick={() => setType('income')}>Receitas</button>
        </div>
      </div>

      {cats.loading && !cats.data ? <Loading /> : items.length === 0 ? (
        <Empty>Sem {type === 'expense' ? 'despesas' : 'receitas'} neste período.</Empty>
      ) : (
        <>
          <div className="card" style={{ margin: 16, padding: 8, position: 'relative' }}>
            <ResponsiveContainer width="100%" height={230}>
              <PieChart>
                <Pie data={items} dataKey="total" nameKey="name" innerRadius={62} outerRadius={96} paddingAngle={2} stroke="none" isAnimationActive={false}>
                  {items.map((c) => <Cell key={c.category_id ?? 'none'} fill={c.color} />)}
                </Pie>
                <Tooltip formatter={(v) => money(v)} />
              </PieChart>
            </ResponsiveContainer>
            <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', pointerEvents: 'none' }}>
              <div style={{ textAlign: 'center' }}>
                <div className="muted" style={{ fontSize: 12 }}>{type === 'expense' ? 'Despesas' : 'Receitas'}</div>
                <b style={{ fontSize: 18 }} className="num">{money(cats.data.total)}</b>
              </div>
            </div>
          </div>

          <div className="list" style={{ margin: '0 16px' }}>
            {items.map((c) => (
              <div className="legend-row" key={c.category_id ?? 'none'}>
                <Bubble icon={c.icon} color={c.color} size={36} />
                <div className="grow">
                  <div className="title">{c.name}</div>
                  <div className="bar" style={{ marginTop: 6, height: 6 }}><i style={{ width: `${c.pct}%`, background: c.color }} /></div>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <b className="num">{money(c.total)}</b>
                  <div className="sub muted" style={{ fontSize: 12 }}>{String(c.pct).replace('.', ',')}% · {c.count}×</div>
                </div>
              </div>
            ))}
          </div>
        </>
      )}

      {bars.length > 0 && (
        <>
          <h3 className="section-title">{type === 'expense' ? 'Despesas' : 'Receitas'} por {gran === 'day' ? 'dia' : 'mês'}</h3>
          <div className="card" style={{ margin: '0 16px', padding: '16px 8px 8px 0' }}>
            <ResponsiveContainer width="100%" height={200}>
              <BarChart data={bars}>
                <CartesianGrid vertical={false} stroke="var(--line)" />
                <XAxis dataKey="label" tickLine={false} axisLine={false} fontSize={11} interval={gran === 'day' && bars.length > 10 ? 2 : 0} stroke="var(--muted)" />
                <YAxis tickLine={false} axisLine={false} fontSize={11} width={44} tickFormatter={moneyShort} stroke="var(--muted)" />
                <Tooltip formatter={(v) => money(v)} labelFormatter={(l) => (gran === 'day' ? `Dia ${l}` : l)} cursor={{ fill: 'var(--card-2)' }} />
                <Bar dataKey="value" name={type === 'expense' ? 'Despesas' : 'Receitas'} fill={color} radius={[5, 5, 0, 0]} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </>
      )}
    </>
  );
}

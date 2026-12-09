// Componentes compartilhados: contexto do app, Sheet, MonthNav, etc.
import { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { api, monthLabel, shiftMonth } from './api.js';
import { I, Mascot } from './icons.jsx';

export const AppCtx = createContext(null);
export const useApp = () => useContext(AppCtx);

/** GET com recarga automática quando o app chama reload(). `path` nulo = não busca. */
export function useFetch(path) {
  const { version } = useApp();
  const [st, setSt] = useState({ data: null, loading: !!path, error: null });
  useEffect(() => {
    if (!path) return;
    let alive = true;
    setSt((s) => ({ ...s, loading: true }));
    api(path)
      .then((data) => alive && setSt({ data, loading: false, error: null }))
      .catch((error) => alive && setSt({ data: null, loading: false, error }));
    return () => {
      alive = false;
    };
  }, [path, version]);
  return st;
}

export function Sheet({ title, onClose, children, footer }) {
  useEffect(() => {
    const h = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onClose]);
  return (
    <>
      <div className="backdrop" onClick={onClose} />
      <div className="sheet" role="dialog" aria-modal="true" aria-label={title}>
        <div className="sheet-head">
          <h2>{title}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Fechar"><I.close width={18} height={18} /></button>
        </div>
        <div className="sheet-body">{children}</div>
        {footer && <div className="sheet-foot">{footer}</div>}
      </div>
    </>
  );
}

export function MonthNav({ month, onChange }) {
  return (
    <div className="month-nav">
      <button onClick={() => onChange(shiftMonth(month, -1))} aria-label="Mês anterior"><I.left /></button>
      <span className="label">{monthLabel(month)}</span>
      <button onClick={() => onChange(shiftMonth(month, 1))} aria-label="Próximo mês"><I.right /></button>
    </div>
  );
}

export function Bubble({ icon, color, size }) {
  return (
    <div className="bubble" style={{ background: (color || '#64748b') + '26', ...(size ? { width: size, height: size } : {}) }}>
      {icon || '📦'}
    </div>
  );
}

export function Loading() {
  return <div className="spinner">Carregando…</div>;
}

export function Empty({ mood = 'sleepy', children }) {
  return (
    <div className="empty">
      <div className="mascot"><Mascot mood={mood} size={104} /></div>
      <div>{children}</div>
    </div>
  );
}

export const COLORS = ['#ef4444', '#f97316', '#eab308', '#22c55e', '#14b8a6', '#06b6d4', '#3b82f6', '#6366f1', '#8b5cf6', '#ec4899', '#64748b'];

export function ColorPicker({ value, onChange }) {
  return (
    <div className="swatches">
      {COLORS.map((c) => (
        <button key={c} type="button" className={'swatch' + (value === c ? ' on' : '')} style={{ background: c }} onClick={() => onChange(c)} aria-label={c} />
      ))}
    </div>
  );
}

/** Botão assíncrono: bloqueia durante a chamada e reporta erro via toast. */
export function useAction() {
  const { toast } = useApp();
  const [busy, setBusy] = useState(false);
  const run = useCallback(
    async (fn, okMsg) => {
      setBusy(true);
      try {
        const r = await fn();
        if (okMsg) toast(okMsg);
        return r;
      } catch (e) {
        toast(e.message, true);
        return undefined;
      } finally {
        setBusy(false);
      }
    },
    [toast],
  );
  return [busy, run];
}

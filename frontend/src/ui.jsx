import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { X, Inbox, AlertTriangle } from 'lucide-react';

// ---------- formatting ----------
import { api } from './api.js';
export const money = (n) => '₹' + Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 });
export const money2 = (n) => '₹' + Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const fdate = (s) => (s ? new Date(String(s).slice(0, 10) + 'T00:00:00').toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');
export const fdt = (s) => (s ? new Date(String(s).includes('T') ? s : String(s).replace(' ', 'T') + 'Z').toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—');
export const ago = (s) => {
  const t = new Date(String(s).replace(' ', 'T') + 'Z'); const m = Math.round((Date.now() - t) / 60000);
  if (m < 1) return 'just now'; if (m < 60) return `${m}m ago`; if (m < 1440) return `${Math.round(m / 60)}h ago`; return `${Math.round(m / 1440)}d ago`;
};
export const todayStr = () => new Date().toLocaleDateString('en-CA');
export const label = (s) => String(s ?? '').replace(/_/g, ' ');
export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const COLORS = ['#2563EB', '#7C3AED', '#06B6D4', '#10B981', '#F59E0B', '#EC4899', '#8B5CF6', '#14B8A6', '#EF4444', '#0EA5E9'];
export const colorOf = (s = '') => COLORS[[...String(s)].reduce((a, c) => a + c.charCodeAt(0), 0) % COLORS.length];
export const initials = (n = '') => n.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?';

export function Avatar({ name, size = '' }) {
  return <div className={`avatar ${size}`} style={{ background: colorOf(name) }} aria-hidden="true">{initials(name)}</div>;
}

const BADGE = {
  active: 'green', present: 'green', approved: 'green', paid: 'green', completed: 'green', done: 'green', hired: 'green', open: 'green', available: 'green', reimbursed: 'green', new: 'green', excellent: 'green',
  pending: 'amber', draft: 'amber', half_day: 'amber', self_submitted: 'amber', review: 'amber', paused: 'amber', maintenance: 'amber', fair: 'amber', interview: 'purple', offer: 'cyan', screening: 'blue',
  rejected: 'red', absent: 'red', terminated: 'red', cancelled: 'red', closed: 'red', critical: 'red', high: 'red', urgent: 'red', poor: 'red', inactive: 'red',
  on_leave: 'blue', assigned: 'blue', in_progress: 'blue', applied: 'blue', medium: 'amber', low: 'blue', good: 'blue',
};
export const Badge = ({ children, tone }) => <span className={`badge ${tone || BADGE[String(children).toLowerCase().replace(/ /g, '_')] || ''}`}>{label(children)}</span>;

// ---------- data hook ----------
export function useFetch(fn, deps = []) {
  const [state, set] = useState({ data: null, loading: true, error: null });
  const alive = useRef(true);
  const run = useCallback(async () => {
    set((s) => ({ ...s, loading: true, error: null }));
    try { const data = await fn(); if (alive.current) set({ data, loading: false, error: null }); }
    catch (e) { if (alive.current) set({ data: null, loading: false, error: e.message }); }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useEffect(() => { alive.current = true; run(); return () => { alive.current = false; }; }, [run]);
  return { ...state, reload: run, setData: (d) => set((s) => ({ ...s, data: typeof d === 'function' ? d(s.data) : d })) };
}

// ---------- toast ----------
const ToastCtx = createContext(null);
export const useToast = () => useContext(ToastCtx);
export function ToastProvider({ children }) {
  const [items, setItems] = useState([]);
  const push = useCallback((msg, kind = 'ok') => {
    const id = Math.random();
    setItems((l) => [...l, { id, msg, kind }]);
    setTimeout(() => setItems((l) => l.filter((x) => x.id !== id)), kind === 'err' ? 6000 : 3500);
  }, []);
  const api = { ok: (m) => push(m, 'ok'), err: (m) => push(m, 'err'), info: (m) => push(m, 'info') };
  return (
    <ToastCtx.Provider value={api}>
      {children}
      <div className="toasts" role="status" aria-live="polite">{items.map((t) => <div key={t.id} className={`toast ${t.kind}`}>{t.msg}</div>)}</div>
    </ToastCtx.Provider>
  );
}

// run an async action with toast feedback + busy flag
export function useAction() {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const run = useCallback(async (fn, okMsg) => {
    setBusy(true);
    try { const r = await fn(); if (okMsg) toast.ok(okMsg); return r; }
    catch (e) { toast.err(e.message || 'Something went wrong'); return undefined; }
    finally { setBusy(false); }
  }, [toast]);
  return [run, busy];
}

// ---------- modal / confirm ----------
export function Modal({ title, onClose, children, footer, wide }) {
  useEffect(() => {
    const k = (e) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', k); document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', k); document.body.style.overflow = ''; };
  }, [onClose]);
  return (
    <div className="modal-bg" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal ${wide ? 'wide' : ''}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-h"><h3>{title}</h3><button className="icon-btn" onClick={onClose} aria-label="Close"><X size={17} /></button></div>
        <div className="modal-b">{children}</div>
        {footer && <div className="modal-f">{footer}</div>}
      </div>
    </div>
  );
}

export function Confirm({ title = 'Are you sure?', message, confirmText = 'Confirm', danger, onConfirm, onClose }) {
  const [run, busy] = useAction();
  return (
    <Modal title={title} onClose={onClose} footer={<>
      <button className="btn" onClick={onClose}>Cancel</button>
      <button className={`btn ${danger ? 'danger' : 'primary'}`} disabled={busy} onClick={async () => { const r = await run(async () => { await onConfirm(); return true; }); if (r) onClose(); }}>{busy ? 'Working…' : confirmText}</button>
    </>}>
      <div className="row" style={{ alignItems: 'flex-start' }}><AlertTriangle color={danger ? '#ef4444' : '#f59e0b'} /><p>{message}</p></div>
    </Modal>
  );
}

// ---------- form bits ----------
export function Field({ label: l, error, children, full, hint }) {
  return (
    <div className={`field ${full ? 'full' : ''}`}>
      {l && <label>{l}</label>}
      {children}
      {hint && <span className="tiny muted">{hint}</span>}
      {error && <span className="err">{error}</span>}
    </div>
  );
}
export const Input = ({ label: l, error, full, hint, ...p }) => <Field label={l} error={error} full={full} hint={hint}><input className="input" {...p} /></Field>;
export const Select = ({ label: l, error, full, options = [], placeholder, children, ...p }) => (
  <Field label={l} error={error} full={full}>
    <select className="select" {...p}>
      {placeholder !== undefined && <option value="">{placeholder}</option>}
      {options.map((o) => (typeof o === 'object' ? <option key={o.value} value={o.value}>{o.label}</option> : <option key={o} value={o}>{label(o)}</option>))}
      {children}
    </select>
  </Field>
);
export const Textarea = ({ label: l, error, full, ...p }) => <Field label={l} error={error} full={full}><textarea className="textarea" {...p} /></Field>;

// small form state helper
export function useForm(initial) {
  const [v, setV] = useState(initial);
  const bind = (k) => ({ value: v[k] ?? '', onChange: (e) => setV((s) => ({ ...s, [k]: e.target.value })) });
  return { v, setV, bind, set: (k, val) => setV((s) => ({ ...s, [k]: val })) };
}

// ---------- layout bits ----------
export const PageHead = ({ title, sub, children }) => (
  <div className="page-head"><div><h1>{title}</h1>{sub && <p>{sub}</p>}</div><div className="row wrap">{children}</div></div>
);
export const Kpi = ({ label: l, value, icon: Icon, color, sub }) => (
  <div className="card kpi" style={{ '--c': color }}>
    <div className="l">{l}</div><div className="v">{value}</div>{sub && <div className="tiny muted">{sub}</div>}
    {Icon && <Icon className="ic" size={34} />}
  </div>
);
export const Empty = ({ icon: Icon = Inbox, text = 'Nothing here yet' }) => <div className="empty"><Icon size={40} /><div>{text}</div></div>;
export const Loading = () => <div className="center-screen"><span className="spinner" /></div>;
export const ErrorBox = ({ error, retry }) => <div className="alert err row between"><span>{error}</span>{retry && <button className="btn sm" onClick={retry}>Retry</button>}</div>;
export const Tabs = ({ value, onChange, items }) => (
  <div className="tabs" role="tablist">{items.map((i) => { const [k, l] = Array.isArray(i) ? i : [i, label(i)]; return <button key={k} role="tab" aria-selected={value === k} className={value === k ? 'active' : ''} onClick={() => onChange(k)}>{l}</button>; })}</div>
);
export const Progress = ({ value, color }) => <div className="progress" style={{ '--c': color }}><i style={{ width: `${Math.max(0, Math.min(100, value || 0))}%` }} /></div>;

// Fetch + render states in one place
export function Async({ state, children, empty }) {
  if (state.loading && !state.data) return <Loading />;
  if (state.error) return <ErrorBox error={state.error} retry={state.reload} />;
  if (empty && Array.isArray(state.data) && !state.data.length) return empty;
  return children(state.data);
}

export const fileUpload = async (file) => {
  const fd = new FormData(); fd.append('file', file);
  return api.post('/upload', fd);
};

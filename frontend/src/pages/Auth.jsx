import { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { ShieldCheck, Zap, BarChart3, Users, Eye, EyeOff } from 'lucide-react';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { Input, useForm, useAction, useToast } from '../ui.jsx';

function Shell({ title, sub, children }) {
  return (
    <div className="auth">
      <div className="auth-hero">
        <div className="row"><div className="logo">N</div><b style={{ fontSize: 19 }}>Nexus HRM</b></div>
        <div>
          <h1 style={{ fontSize: 40, marginBottom: 14 }}>People operations,<br /><span className="grad">finally effortless.</span></h1>
          <p style={{ color: '#94a3b8', maxWidth: 440, marginBottom: 26 }}>Attendance, leave, payroll, hiring and performance in one secure workspace.</p>
          <div className="hero-feat">
            <div><Users size={18} color="#60a5fa" /> Employee records, org chart & documents</div>
            <div><Zap size={18} color="#a78bfa" /> One-click payroll with PDF payslips</div>
            <div><BarChart3 size={18} color="#22d3ee" /> Live analytics and smart insights</div>
            <div><ShieldCheck size={18} color="#34d399" /> Role-based access, audit trail, session control</div>
          </div>
        </div>
        <div className="tiny" style={{ color: '#64748b' }}>© {new Date().getFullYear()} Nexus HRM</div>
      </div>
      <div className="auth-form">
        <div className="auth-card">
          <div className="row mb hide-lg" style={{ display: 'none' }} />
          <h2 style={{ fontSize: 26 }}>{title}</h2>
          <p className="muted mb">{sub}</p>
          {children}
        </div>
      </div>
    </div>
  );
}

const DEMO = [
  ['admin@nexus.com', 'Super Admin'], ['hr@nexus.com', 'HR Manager'], ['finance@nexus.com', 'Finance'],
  ['recruiter@nexus.com', 'Recruiter'], ['lead@nexus.com', 'Team Lead'], ['employee@nexus.com', 'Employee'],
];

export function Login() {
  const { user, login } = useAuth();
  const nav = useNavigate();
  const f = useForm({ email: '', password: '' });
  const [err, setErr] = useState('');
  const [show, setShow] = useState(false);
  const [run, busy] = useAction();
  const [demo, setDemo] = useState(null);
  useEffect(() => { fetch('/api/v1/health').then((r) => r.json()).then((d) => d.demo && setDemo(d.demoPassword)).catch(() => {}); }, []);
  if (user) return <Navigate to="/" replace />;

  const submit = async (e) => {
    e.preventDefault(); setErr('');
    if (!f.v.email || !f.v.password) return setErr('Enter your email and password');
    try { await login(f.v.email.trim(), f.v.password); nav('/'); } catch (x) { setErr(x.message); }
  };
  return (
    <Shell title="Welcome back" sub="Sign in to your workspace">
      <form onSubmit={submit} className="col" noValidate>
        {err && <div className="alert err" role="alert">{err}</div>}
        <Input label="Work email" type="email" autoComplete="username" placeholder="you@company.com" {...f.bind('email')} />
        <div className="field"><label>Password</label>
          <div style={{ position: 'relative' }}>
            <input className="input" type={show ? 'text' : 'password'} autoComplete="current-password" placeholder="••••••••" {...f.bind('password')} style={{ paddingRight: 42 }} />
            <button type="button" className="icon-btn" style={{ position: 'absolute', right: 3, top: 1, border: 0, background: 'none' }} onClick={() => setShow(!show)} aria-label="Show password">{show ? <EyeOff size={16} /> : <Eye size={16} />}</button>
          </div>
        </div>
        <div className="row between"><span /><Link to="/forgot" className="small" style={{ color: '#60a5fa' }}>Forgot password?</Link></div>
        <button className="btn primary block" disabled={busy}>Sign in</button>
        <p className="center small muted">New here? <Link to="/signup" style={{ color: '#60a5fa', fontWeight: 600 }}>Create an account</Link> · <Link to="/careers" style={{ color: '#60a5fa' }}>Careers</Link></p>
      </form>
      {demo && (
        <div className="mt">
          <div className="tiny muted mb">Demo accounts — click to fill (password <b>{demo}</b>)</div>
          <div className="demo-grid">
            {DEMO.map(([e, l]) => <button type="button" key={e} onClick={() => f.setV({ email: e, password: demo })}><b className="small">{l}</b><div className="tiny muted">{e}</div></button>)}
          </div>
        </div>
      )}
    </Shell>
  );
}

export function Signup() {
  const { user, signup } = useAuth();
  const nav = useNavigate();
  const f = useForm({ name: '', email: '', password: '', confirm: '' });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  if (user) return <Navigate to="/" replace />;
  const submit = async (e) => {
    e.preventDefault(); setErr('');
    const { name, email, password, confirm } = f.v;
    if (name.trim().length < 2) return setErr('Enter your full name');
    if (password.length < 8 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) return setErr('Password needs 8+ characters with letters and numbers');
    if (password !== confirm) return setErr('Passwords do not match');
    setBusy(true);
    try { await signup({ name: name.trim(), email: email.trim(), password }); nav('/'); } catch (x) { setErr(x.message); } finally { setBusy(false); }
  };
  return (
    <Shell title="Create your account" sub="Takes less than a minute">
      <form onSubmit={submit} className="col" noValidate>
        {err && <div className="alert err" role="alert">{err}</div>}
        <Input label="Full name" autoComplete="name" {...f.bind('name')} />
        <Input label="Work email" type="email" autoComplete="email" {...f.bind('email')} />
        <Input label="Password" type="password" autoComplete="new-password" hint="At least 8 characters, with letters and numbers" {...f.bind('password')} />
        <Input label="Confirm password" type="password" autoComplete="new-password" {...f.bind('confirm')} />
        <button className="btn primary block" disabled={busy}>{busy ? 'Creating…' : 'Create account'}</button>
        <p className="center small muted">Already registered? <Link to="/login" style={{ color: '#60a5fa', fontWeight: 600 }}>Sign in</Link></p>
      </form>
    </Shell>
  );
}

export function Forgot() {
  const [email, setEmail] = useState('');
  const [out, setOut] = useState(null);
  const [run, busy] = useAction();
  const submit = async (e) => { e.preventDefault(); const r = await run(() => api.post('/auth/forgot-password', { email })); if (r) setOut(r); };
  return (
    <Shell title="Reset your password" sub="We'll generate a secure reset link">
      <form onSubmit={submit} className="col">
        <Input label="Email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
        <button className="btn primary block" disabled={busy}>Send reset link</button>
        {out && (
          <div className="alert ok">
            {out.message}
            {out.resetToken && <div className="mt small" style={{ color: 'var(--text)' }}>Email delivery isn't configured on this server, so here is your link: <br /><Link to={`/reset?token=${out.resetToken}`} style={{ color: '#60a5fa', wordBreak: 'break-all' }}>Open reset page →</Link></div>}
          </div>
        )}
        <p className="center small"><Link to="/login" style={{ color: '#60a5fa' }}>Back to sign in</Link></p>
      </form>
    </Shell>
  );
}

export function Reset() {
  const [sp] = useSearchParams();
  const nav = useNavigate();
  const toast = useToast();
  const f = useForm({ password: '', confirm: '' });
  const [err, setErr] = useState('');
  const [run, busy] = useAction();
  const submit = async (e) => {
    e.preventDefault(); setErr('');
    if (f.v.password.length < 8) return setErr('Password must be at least 8 characters');
    if (f.v.password !== f.v.confirm) return setErr('Passwords do not match');
    try { await api.post('/auth/reset-password', { token: sp.get('token'), password: f.v.password }); toast.ok('Password updated. Please sign in.'); nav('/login'); } catch (x) { setErr(x.message); }
  };
  return (
    <Shell title="Choose a new password" sub="Use at least 8 characters">
      <form onSubmit={submit} className="col">
        {err && <div className="alert err">{err}</div>}
        <Input label="New password" type="password" {...f.bind('password')} />
        <Input label="Confirm password" type="password" {...f.bind('confirm')} />
        <button className="btn primary block" disabled={busy}>Update password</button>
      </form>
    </Shell>
  );
}

import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Users, Clock, Wallet, Briefcase, Target, ShieldCheck, Check, MapPin } from 'lucide-react';
import { api } from '../api.js';
import { Modal, Input, Select, Textarea, useFetch, useForm, useAction, useToast, Async, Empty, Badge } from '../ui.jsx';

const FEATURES = [
  [Users, 'Employee management', 'Profiles, documents, org chart, salary structure and full audit history.'],
  [Clock, 'Attendance & leave', 'Clock in/out, late marks, overtime, approvals and live leave balances.'],
  [Wallet, 'Payroll', 'PF, ESI, TDS and LOP computed automatically, with PDF payslips.'],
  [Briefcase, 'Recruitment ATS', 'Careers portal, candidate scoring, pipeline, interviews, offer letters.'],
  [Target, 'Performance', 'Review cycles, self-assessment, manager ratings, goals and OKRs.'],
  [ShieldCheck, 'Secure by design', 'JWT with refresh rotation, RBAC, rate limiting and account lockout.'],
];
const PLANS = [
  ['Starter', '₹0', 'Up to 25 employees', ['Core HR', 'Attendance & leave', 'Email support']],
  ['Growth', '₹149', 'per employee / month', ['Everything in Starter', 'Payroll & expenses', 'Recruitment ATS', 'Analytics'], true],
  ['Enterprise', 'Custom', 'Unlimited scale', ['Everything in Growth', 'SSO & audit exports', 'Dedicated support', 'Custom integrations']],
];
const FAQ = [
  ['Is my data secure?', 'Passwords are hashed with bcrypt, sessions use short-lived JWTs with refresh-token rotation, and every sensitive action is written to an audit log.'],
  ['Can employees use it on mobile?', 'Yes. The interface is fully responsive with a bottom navigation bar on phones.'],
  ['How is payroll calculated?', 'From each employee’s salary structure, attendance and approved unpaid leave: PF, ESI, professional tax, TDS estimate and loss-of-pay are applied automatically.'],
  ['Can I export reports?', 'Employees, attendance, leave, payroll, recruitment and expense reports export to CSV or PDF.'],
];

export function Landing() {
  const toast = useToast();
  const f = useForm({ name: '', email: '', message: '' });
  const send = (e) => { e.preventDefault(); toast.ok('Thanks! We will get back to you shortly.'); f.setV({ name: '', email: '', message: '' }); };
  return (
    <div className="land">
      <nav>
        <div className="row"><div className="logo">N</div><b style={{ fontSize: 18 }}>Nexus HRM</b></div>
        <div className="row"><Link to="/careers" className="btn ghost hide-sm">Careers</Link><Link to="/login" className="btn">Sign in</Link><Link to="/signup" className="btn primary">Get started</Link></div>
      </nav>
      <section className="hero">
        <span className="badge blue">Modern HR platform</span>
        <h1 style={{ margin: '18px 0' }}>Run your people<br />operations on <span className="grad">autopilot</span></h1>
        <p style={{ color: '#94a3b8', fontSize: 18, maxWidth: 640, margin: '0 auto 28px' }}>Hire, onboard, track time, pay and grow your team — all in one beautiful, secure workspace.</p>
        <div className="row wrap" style={{ justifyContent: 'center' }}><Link to="/signup" className="btn primary" style={{ padding: '13px 24px' }}>Start free</Link><Link to="/login" className="btn" style={{ padding: '13px 24px' }}>Try the demo</Link></div>
      </section>
      <section>
        <h2 className="center" style={{ fontSize: 34, marginBottom: 30 }}>Everything HR needs</h2>
        <div className="grid g3">{FEATURES.map(([I, t, d]) => <div className="feat-card" key={t}><I color="#60a5fa" /><h3 style={{ margin: '12px 0 6px' }}>{t}</h3><p style={{ color: '#94a3b8' }}>{d}</p></div>)}</div>
      </section>
      <section>
        <h2 className="center" style={{ fontSize: 34, marginBottom: 30 }}>Simple pricing</h2>
        <div className="grid g3">{PLANS.map(([n, p, s, items, pop]) => (
          <div key={n} className={`feat-card price-card ${pop ? 'pop' : ''}`}>
            {pop && <span className="badge blue">Most popular</span>}<h3 style={{ marginTop: 8 }}>{n}</h3>
            <div style={{ fontSize: 36, fontWeight: 800, margin: '8px 0 2px' }}>{p}</div><div className="small" style={{ color: '#94a3b8' }}>{s}</div>
            <ul style={{ listStyle: 'none', margin: '16px 0 20px' }}>{items.map((i) => <li key={i} className="row" style={{ marginBottom: 7 }}><Check size={15} color="#34d399" />{i}</li>)}</ul>
            <Link to="/signup" className={`btn block ${pop ? 'primary' : ''}`}>Choose {n}</Link>
          </div>
        ))}</div>
      </section>
      <section style={{ maxWidth: 800 }}>
        <h2 className="center" style={{ fontSize: 34, marginBottom: 24 }}>FAQ</h2>
        {FAQ.map(([q, a]) => <details key={q}><summary>{q}</summary><p style={{ color: '#94a3b8', marginTop: 8 }}>{a}</p></details>)}
      </section>
      <section style={{ maxWidth: 620 }}>
        <h2 className="center" style={{ fontSize: 30, marginBottom: 20 }}>Contact us</h2>
        <form className="col feat-card" onSubmit={send}>
          <Input label="Name" required {...f.bind('name')} /><Input label="Email" type="email" required {...f.bind('email')} /><Textarea label="Message" required {...f.bind('message')} />
          <button className="btn primary">Send message</button>
        </form>
      </section>
      <footer className="center small" style={{ color: '#64748b', padding: 30 }}>© {new Date().getFullYear()} Nexus HRM · <Link to="/careers">Careers</Link> · <Link to="/login">Sign in</Link></footer>
    </div>
  );
}

// ---------- public careers portal ----------
export function Careers() {
  const jobs = useFetch(() => api.get('/careers/jobs'));
  const [apply, setApply] = useState(null);
  return (
    <div className="land">
      <nav><Link to="/" className="row"><div className="logo">N</div><b style={{ fontSize: 18 }}>Nexus Careers</b></Link><Link to="/login" className="btn">Employee sign in</Link></nav>
      <section style={{ maxWidth: 900 }}>
        <h1 style={{ fontSize: 40 }}>Join our team</h1>
        <p style={{ color: '#94a3b8', margin: '8px 0 28px' }}>Open positions — apply in two minutes.</p>
        <Async state={jobs} empty={<Empty text="No open positions right now. Check back soon!" />}>
          {(list) => <div className="col">{list.map((j) => (
            <div key={j.id} className="feat-card">
              <div className="row between wrap"><div><h3>{j.title}</h3><div className="row wrap small" style={{ color: '#94a3b8', marginTop: 4 }}><span>{j.department}</span><span><MapPin size={13} style={{ verticalAlign: -2 }} /> {j.location}</span><Badge>{j.job_type}</Badge><span>{j.exp_min}-{j.exp_max} yrs</span></div></div><button className="btn primary" onClick={() => setApply(j)}>Apply now</button></div>
              <p style={{ color: '#94a3b8', margin: '12px 0 6px' }}>{j.description}</p>
              {j.skills && <div className="row wrap">{j.skills.split(',').map((s) => <Badge key={s} tone="blue">{s.trim()}</Badge>)}</div>}
            </div>))}</div>}
        </Async>
      </section>
      {apply && <ApplyModal job={apply} onClose={() => setApply(null)} />}
    </div>
  );
}

function ApplyModal({ job, onClose }) {
  const f = useForm({ name: '', email: '', phone: '', experience: '', skills: '', current_company: '', expected_salary: '', cover_letter: '' });
  const [file, setFile] = useState(null);
  const [done, setDone] = useState(false);
  const [run, busy] = useAction();
  const submit = async () => {
    if (file && file.size > 5 * 1024 * 1024) throw new Error('Resume must be under 5 MB');
    const fd = new FormData(); fd.append('job_id', job.id);
    Object.entries(f.v).forEach(([k, v]) => v !== '' && fd.append(k, v));
    if (file) fd.append('resume', file);
    await api.post('/careers/apply', fd); setDone(true);
  };
  return (
    <Modal title={`Apply — ${job.title}`} onClose={onClose} wide footer={!done && <><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy} onClick={() => run(submit)}>{busy ? 'Submitting…' : 'Submit application'}</button></>}>
      {done ? <div className="alert ok">🎉 Application submitted! Our team will review it and get in touch.</div> : (
        <div className="form-grid">
          <Input label="Full name *" {...f.bind('name')} /><Input label="Email *" type="email" {...f.bind('email')} />
          <Input label="Phone" {...f.bind('phone')} /><Input label="Experience (years)" type="number" min="0" step="0.5" {...f.bind('experience')} />
          <Input label="Current company" {...f.bind('current_company')} /><Input label="Expected salary (₹/yr)" type="number" min="0" {...f.bind('expected_salary')} />
          <Input full label="Key skills (comma separated)" placeholder="Node.js, Docker…" {...f.bind('skills')} />
          <Textarea full label="Cover letter" {...f.bind('cover_letter')} />
          <Input full label="Resume (PDF / DOC, max 5 MB)" type="file" accept=".pdf,.doc,.docx" onChange={(e) => setFile(e.target.files[0] || null)} />
        </div>
      )}
    </Modal>
  );
}

import { useState } from 'react';
import { Plus, Star, Trash2 } from 'lucide-react';
import { api } from '../api.js';
import { useAuth, HR, LEAD } from '../auth.jsx';
import { PageHead, useFetch, Async, Badge, Modal, Input, Select, Textarea, Tabs, useAction, useToast, Empty, fdate, useForm, Progress, Kpi, todayStr, Avatar, Confirm } from '../ui.jsx';
import { useEmployeeOptions } from './Employees.jsx';

const stars = (n) => (n == null ? '—' : <span title={`${n}/5`} style={{ color: '#F59E0B' }}>{'★'.repeat(Math.round(n))}<span style={{ opacity: 0.25 }}>{'★'.repeat(5 - Math.round(n))}</span> <span className="muted tiny">{n}</span></span>);

export default function Performance() {
  const { can } = useAuth();
  const [tab, setTab] = useState('reviews');
  return (
    <>
      <PageHead title="Performance" sub="Reviews, goals and OKRs" />
      <Tabs value={tab} onChange={setTab} items={[['reviews', 'Reviews'], ['goals', 'Goals & OKRs'], ...(can(HR) ? [['cycles', 'Review cycles']] : [])]} />
      {tab === 'reviews' && <Reviews />}{tab === 'goals' && <Goals />}{tab === 'cycles' && <Cycles />}
    </>
  );
}

function Reviews() {
  const { employee, can } = useAuth();
  const cycles = useFetch(() => api.get('/review-cycles'));
  const [cycle, setCycle] = useState('');
  const cid = cycle || cycles.data?.[0]?.id || '';
  const d = useFetch(() => (cid ? api.get(`/reviews?cycle_id=${cid}`) : Promise.resolve([])), [cid]);
  const [form, setForm] = useState(null);
  const rows = d.data || [];
  const done = rows.filter((r) => r.status === 'completed');
  const avg = done.length ? (done.reduce((s, r) => s + r.manager_rating, 0) / done.length).toFixed(1) : '—';
  return (
    <>
      <div className="row wrap"><select className="select" style={{ width: 260 }} value={cid} onChange={(e) => setCycle(e.target.value)} aria-label="Review cycle">{(cycles.data || []).map((c) => <option key={c.id} value={c.id}>{c.name}{c.status === 'closed' ? ' (closed)' : ''}</option>)}</select></div>
      <div className="grid g4"><Kpi label="Reviews" value={rows.length} color="#2563EB" /><Kpi label="Completed" value={done.length} color="#10B981" /><Kpi label="Average rating" value={avg} color="#F59E0B" /><Kpi label="Promotions recommended" value={rows.filter((r) => r.promotion_recommended).length} color="#7C3AED" /></div>
      <div className="card"><Async state={d} empty={<Empty text={cid ? 'No reviews in this cycle' : 'No review cycle exists yet'} />}>{(list) => (
        <div className="table-wrap"><table><thead><tr><th>Employee</th><th>Reviewer</th><th>Self rating</th><th>Manager rating</th><th>Status</th><th /></tr></thead>
          <tbody>{list.map((r) => {
            const mine = r.employee_id === employee?.id; const canMgr = r.employee_id !== employee?.id && (r.reviewer_id === employee?.id || can(HR));
            return <tr key={r.id}><td><div className="row"><Avatar name={r.employee_name} /><div><b>{r.employee_name}</b><div className="tiny muted">{r.designation}</div></div></div></td><td>{r.reviewer_name || '—'}</td><td>{stars(r.self_rating)}</td><td>{stars(r.manager_rating)} {r.promotion_recommended ? <Badge tone="purple">promote</Badge> : null}</td><td><Badge>{r.status}</Badge></td>
              <td className="right nowrap">
                {mine && r.status === 'pending' && <button className="btn sm primary" onClick={() => setForm({ r, mode: 'self' })}>Self-assess</button>}
                {canMgr && r.status === 'self_submitted' && <button className="btn sm primary" onClick={() => setForm({ r, mode: 'manager' })}>Review</button>}
                {(r.status === 'completed' || (mine && r.status === 'self_submitted')) && <button className="btn sm" onClick={() => setForm({ r, mode: 'view' })}>View</button>}</td></tr>; })}</tbody></table></div>)}</Async></div>
      {form && <ReviewModal {...form} onClose={() => setForm(null)} onSaved={() => { setForm(null); d.reload(); }} />}
    </>
  );
}

function ReviewModal({ r, mode, onClose, onSaved }) {
  const f = useForm({ rating: 4, comments: '', promo: false });
  const [run, busy] = useAction();
  if (mode === 'view') return (
    <Modal title={`Review — ${r.employee_name}`} onClose={onClose}>
      <div className="col"><div><b>Self-assessment</b> {stars(r.self_rating)}<p className="small muted">{r.self_comments}</p></div>
        {r.manager_rating != null && <div><b>Manager review</b> {stars(r.manager_rating)}<p className="small muted">{r.manager_comments}</p></div>}{r.promotion_recommended ? <Badge tone="purple">Promotion recommended</Badge> : null}</div>
    </Modal>);
  const save = () => (mode === 'self'
    ? api.put(`/reviews/${r.id}/self`, { self_rating: +f.v.rating, self_comments: f.v.comments })
    : api.put(`/reviews/${r.id}/manager`, { manager_rating: +f.v.rating, manager_comments: f.v.comments, promotion_recommended: f.v.promo }));
  return (
    <Modal title={mode === 'self' ? 'Self-assessment' : `Manager review — ${r.employee_name}`} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy} onClick={async () => { if (f.v.comments.trim().length < 5) return run(async () => { throw new Error('Please write at least a short comment'); }); if (await run(save, 'Review submitted')) onSaved(); }}>Submit</button></>}>
      {mode === 'manager' && <div className="card card-b small mb"><b>Employee's self-assessment</b> {stars(r.self_rating)}<p className="muted">{r.self_comments}</p></div>}
      <div className="form-grid"><Select label="Rating" options={[1, 2, 3, 4, 5].map((n) => ({ value: n, label: `${n} — ${['Needs improvement', 'Below expectations', 'Meets expectations', 'Exceeds expectations', 'Outstanding'][n - 1]}` }))} {...f.bind('rating')} />
        <Textarea full label="Comments" {...f.bind('comments')} />{mode === 'manager' && <label className="row full"><input type="checkbox" checked={f.v.promo} onChange={(e) => f.set('promo', e.target.checked)} /> Recommend for promotion</label>}</div>
    </Modal>
  );
}

function Goals() {
  const { can } = useAuth();
  const toast = useToast();
  const [all, setAll] = useState(false);
  const d = useFetch(() => api.get(`/goals${all ? '?all=1' : ''}`), [all]);
  const [add, setAdd] = useState(false);
  const [del, setDel] = useState(null);
  const save = async (g, progress) => { try { await api.put(`/goals/${g.id}`, { progress }); d.reload(); } catch (e) { toast.err(e.message); } };
  return (
    <>
      <div className="row between wrap">{can(HR) ? <label className="row"><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /> Show everyone's goals</label> : <div />}<button className="btn primary" onClick={() => setAdd(true)}><Plus size={16} /> New goal</button></div>
      <Async state={d} empty={<div className="card"><Empty icon={Star} text="No goals yet — set your first one" /></div>}>{(list) => (
        <div className="grid g3">{list.map((g) => (
          <div key={g.id} className="card card-b"><div className="row between"><Badge tone={g.kind === 'okr' ? 'purple' : g.kind === 'kpi' ? 'cyan' : 'blue'}>{g.kind}</Badge><div className="row"><Badge>{g.status}</Badge><button className="btn sm ghost" onClick={() => setDel(g)} aria-label="Delete goal"><Trash2 size={13} /></button></div></div>
            <h3 style={{ margin: '10px 0 4px', fontSize: 15 }}>{g.title}</h3>{all && <div className="tiny muted">{g.employee_name}</div>}<div className="small muted">{g.description}</div>
            <div className="row between small mt"><span>Progress</span><b>{g.progress}%</b></div><Progress value={g.progress} color={g.progress >= 100 ? '#10B981' : '#2563EB'} />
            <input type="range" min="0" max="100" step="5" defaultValue={g.progress} style={{ width: '100%', marginTop: 10 }} onMouseUp={(e) => +e.target.value !== g.progress && save(g, +e.target.value)} onTouchEnd={(e) => +e.target.value !== g.progress && save(g, +e.target.value)} onKeyUp={(e) => +e.target.value !== g.progress && save(g, +e.target.value)} aria-label="Update progress" />
            {g.target_date && <div className="tiny muted">Target {fdate(g.target_date)}</div>}</div>))}</div>)}</Async>
      {add && <GoalModal onClose={() => setAdd(false)} onSaved={() => { setAdd(false); d.reload(); }} />}
      {del && <Confirm danger title="Delete goal" message={`Delete "${del.title}"?`} confirmText="Delete" onClose={() => setDel(null)} onConfirm={async () => { await api.del(`/goals/${del.id}`); d.reload(); }} />}
    </>
  );
}

function GoalModal({ onClose, onSaved }) {
  const { can } = useAuth();
  const emps = useEmployeeOptions();
  const f = useForm({ title: '', description: '', kind: 'goal', target_date: '', employee_id: '' });
  const [run, busy] = useAction();
  return (
    <Modal title="New goal" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy} onClick={async () => { if (!f.v.title.trim()) return; const b = { ...f.v }; Object.keys(b).forEach((k) => b[k] === '' && delete b[k]); if (await run(() => api.post('/goals', b), 'Goal created')) onSaved(); }}>Create</button></>}>
      <div className="form-grid"><Input full label="Title" {...f.bind('title')} /><Select label="Type" options={['goal', 'okr', 'kpi']} {...f.bind('kind')} /><Input label="Target date" type="date" min={todayStr()} {...f.bind('target_date')} />
        {can(LEAD) && <Select full label="Assign to" placeholder="Myself" options={emps.data || []} {...f.bind('employee_id')} />}<Textarea full label="Description" {...f.bind('description')} /></div>
    </Modal>
  );
}

function Cycles() {
  const d = useFetch(() => api.get('/review-cycles'));
  const [add, setAdd] = useState(false);
  const [run] = useAction();
  return (
    <>
      <div className="row between"><div /><button className="btn primary" onClick={() => setAdd(true)}><Plus size={16} /> Launch cycle</button></div>
      <div className="card"><Async state={d} empty={<Empty text="No cycles yet" />}>{(rows) => (
        <div className="table-wrap"><table><thead><tr><th>Cycle</th><th>Period</th><th>Completion</th><th>Status</th><th /></tr></thead>
          <tbody>{rows.map((c) => <tr key={c.id}><td><b>{c.name}</b></td><td>{fdate(c.start_date)} → {fdate(c.end_date)}</td><td style={{ minWidth: 160 }}>{c.completed}/{c.total}<Progress value={c.total ? (c.completed / c.total) * 100 : 0} color="#10B981" /></td><td><Badge>{c.status}</Badge></td>
            <td className="right">{c.status === 'active' && <button className="btn sm" onClick={async () => { await run(() => api.put(`/review-cycles/${c.id}/close`), 'Cycle closed'); d.reload(); }}>Close</button>}</td></tr>)}</tbody></table></div>)}</Async></div>
      {add && <CycleModal onClose={() => setAdd(false)} onSaved={() => { setAdd(false); d.reload(); }} />}
    </>
  );
}

function CycleModal({ onClose, onSaved }) {
  const f = useForm({ name: '', start_date: todayStr(), end_date: '' });
  const [run, busy] = useAction();
  return (
    <Modal title="Launch review cycle" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy} onClick={async () => { if (await run(() => api.post('/review-cycles', f.v), 'Cycle launched — employees notified')) onSaved(); }}>Launch</button></>}>
      <div className="form-grid"><Input full label="Name" placeholder="H2 2026 Review" {...f.bind('name')} /><Input label="Start" type="date" {...f.bind('start_date')} /><Input label="End" type="date" {...f.bind('end_date')} /></div>
      <div className="alert info small mt">A review is created for every active employee, with their manager as the reviewer.</div>
    </Modal>
  );
}

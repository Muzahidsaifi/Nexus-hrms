import { useState } from 'react';
import { Plus, FileText, CalendarPlus, UserPlus, Trash2, Link2 } from 'lucide-react';
import { api } from '../api.js';
import { useAuth, HR } from '../auth.jsx';
import { PageHead, useFetch, Async, Badge, Modal, Input, Select, Textarea, Tabs, useAction, useToast, Empty, fdate, fdt, useForm, Confirm, money, todayStr, label, Progress } from '../ui.jsx';
import { useDepartments, useEmployeeOptions } from './Employees.jsx';

const STAGES = ['applied', 'screening', 'interview', 'offer', 'hired', 'rejected'];
const STAGE_COLOR = { applied: '#64748B', screening: '#2563EB', interview: '#7C3AED', offer: '#06B6D4', hired: '#10B981', rejected: '#EF4444' };
const scoreColor = (s) => (s >= 80 ? '#10B981' : s >= 60 ? '#2563EB' : '#F59E0B');

export default function Recruitment() {
  const [tab, setTab] = useState('pipeline');
  const [jobId, setJobId] = useState('');
  const jobs = useFetch(() => api.get('/jobs'));
  return (
    <>
      <PageHead title="Recruitment" sub="Applicant tracking from application to offer">
        <a className="btn" href="/careers" target="_blank" rel="noreferrer"><Link2 size={15} /> Careers page</a>
      </PageHead>
      <Tabs value={tab} onChange={setTab} items={[['pipeline', 'Pipeline'], ['jobs', 'Jobs'], ['interviews', 'Interviews']]} />
      {tab === 'pipeline' && <Pipeline jobs={jobs.data || []} jobId={jobId} setJobId={setJobId} />}
      {tab === 'jobs' && <Jobs jobs={jobs} />}
      {tab === 'interviews' && <Interviews />}
    </>
  );
}

function Pipeline({ jobs, jobId, setJobId }) {
  const [q, setQ] = useState('');
  const d = useFetch(() => api.get(`/candidates?${jobId ? `job_id=${jobId}&` : ''}q=${encodeURIComponent(q)}`), [jobId, q]);
  const [open, setOpen] = useState(null);
  const [adding, setAdding] = useState(false);
  const [over, setOver] = useState(null);
  const toast = useToast();

  const move = async (id, stage) => {
    const prev = d.data;
    d.setData((l) => l.map((c) => (c.id === id ? { ...c, stage } : c)));
    try { await api.put(`/candidates/${id}/stage`, { stage }); } catch (e) { d.setData(prev); toast.err(e.message); }
  };
  return (
    <>
      <div className="card card-b row wrap">
        <select className="select" style={{ width: 240 }} value={jobId} onChange={(e) => setJobId(e.target.value)} aria-label="Job"><option value="">All jobs</option>{jobs.map((j) => <option key={j.id} value={j.id}>{j.title}</option>)}</select>
        <input className="input grow" style={{ minWidth: 160 }} placeholder="Search candidate…" value={q} onChange={(e) => setQ(e.target.value)} />
        <button className="btn primary" onClick={() => setAdding(true)}><Plus size={16} /> Add candidate</button>
      </div>
      <Async state={d}>{(rows) => (
        <div className="kanban">
          {STAGES.map((s) => { const col = rows.filter((c) => c.stage === s); return (
            <div key={s} className={`k-col ${over === s ? 'over' : ''}`} onDragOver={(e) => { e.preventDefault(); setOver(s); }} onDragLeave={() => setOver(null)} onDrop={(e) => { e.preventDefault(); setOver(null); const id = +e.dataTransfer.getData('text'); const c = rows.find((x) => x.id === id); if (c && c.stage !== s) move(id, s); }}>
              <div className="row between"><b className="small" style={{ textTransform: 'capitalize' }}><i style={{ display: 'inline-block', width: 9, height: 9, borderRadius: 3, background: STAGE_COLOR[s], marginRight: 6 }} />{s}</b><Badge>{col.length}</Badge></div>
              {col.map((c) => (
                <div key={c.id} className="k-card" draggable onDragStart={(e) => e.dataTransfer.setData('text', String(c.id))} onClick={() => setOpen(c.id)}>
                  <div className="row between"><b className="small">{c.name}</b><b style={{ color: scoreColor(c.score), fontSize: 12 }} title="Match score">{c.score}</b></div>
                  <div className="tiny muted ellipsis">{c.job_title}</div><div className="tiny muted">{c.experience} yrs · {c.source}</div>
                  <select className="select" style={{ minHeight: 28, padding: '2px 6px', marginTop: 6, fontSize: 12 }} value={c.stage} onClick={(e) => e.stopPropagation()} onChange={(e) => move(c.id, e.target.value)} aria-label="Move to stage">{STAGES.map((x) => <option key={x} value={x}>{x}</option>)}</select>
                </div>))}
              {!col.length && <div className="tiny muted center" style={{ padding: 18 }}>Drop here</div>}
            </div>); })}
        </div>)}</Async>
      {adding && <CandidateForm jobs={jobs} onClose={() => setAdding(false)} onSaved={() => { setAdding(false); d.reload(); }} />}
      {open && <CandidateDetail id={open} onClose={() => setOpen(null)} onChanged={d.reload} />}
    </>
  );
}

function CandidateForm({ jobs, onClose, onSaved }) {
  const f = useForm({ job_id: '', name: '', email: '', phone: '', experience: '', skills: '', source: 'linkedin' });
  const [file, setFile] = useState(null);
  const [run, busy] = useAction();
  const save = async () => {
    if (!f.v.job_id) throw new Error('Select a job'); if (!f.v.name.trim()) throw new Error('Enter a name');
    const fd = new FormData(); Object.entries(f.v).forEach(([k, v]) => v !== '' && fd.append(k, v)); if (file) fd.append('resume', file);
    await api.post('/candidates', fd);
  };
  return (
    <Modal title="Add candidate" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy} onClick={async () => { if (await run(async () => { await save(); return true; }, 'Candidate added')) onSaved(); }}>Save</button></>}>
      <div className="form-grid"><Select full label="Job" placeholder="Select job" options={jobs.map((j) => ({ value: j.id, label: j.title }))} {...f.bind('job_id')} />
        <Input label="Name" {...f.bind('name')} /><Input label="Email" type="email" {...f.bind('email')} /><Input label="Phone" {...f.bind('phone')} /><Input label="Experience (yrs)" type="number" min="0" step="0.5" {...f.bind('experience')} />
        <Input full label="Skills" placeholder="Node.js, Docker…" {...f.bind('skills')} /><Select label="Source" options={['linkedin', 'referral', 'naukri', 'careers', 'agency', 'other']} {...f.bind('source')} />
        <Input label="Resume" type="file" accept=".pdf,.doc,.docx" onChange={(e) => setFile(e.target.files[0] || null)} /></div>
    </Modal>
  );
}

function CandidateDetail({ id, onClose, onChanged }) {
  const { can } = useAuth();
  const toast = useToast();
  const d = useFetch(() => api.get(`/candidates/${id}`), [id]);
  const [run] = useAction();
  const [sched, setSched] = useState(false);
  const [conv, setConv] = useState(false);
  const [del, setDel] = useState(false);
  const [notes, setNotes] = useState(null);
  const c = d.data;
  const setStage = async (stage) => { await run(() => api.put(`/candidates/${id}/stage`, { stage }), `Moved to ${stage}`); d.reload(); onChanged(); };
  return (
    <>
      <Modal title="Candidate" wide onClose={onClose} footer={c && <>
        <button className="btn danger" onClick={() => setDel(true)}><Trash2 size={15} /></button>
        <button className="btn" onClick={() => api.download(`/candidates/${id}/offer-letter?ctc=${c.expected_salary || 0}`, `offer-${c.name}.pdf`).catch((e) => toast.err(e.message))}><FileText size={15} /> Offer letter</button>
        <button className="btn" onClick={() => setSched(true)}><CalendarPlus size={15} /> Schedule interview</button>
        {c.stage === 'hired' && can(HR) && <button className="btn primary" onClick={() => setConv(true)}><UserPlus size={15} /> Convert to employee</button>}</>}>
        <Async state={d}>{() => (
          <>
            <div className="row between wrap mb"><div><h2>{c.name}</h2><div className="muted small">{c.email} · {c.phone || '—'}</div><div className="small">Applied for <b>{c.job_title}</b> on {fdate(c.created_at)}</div></div>
              <div style={{ minWidth: 150 }}><div className="tiny muted">Match score</div><b style={{ fontSize: 26, color: scoreColor(c.score) }}>{c.score}</b><span className="muted">/100</span><Progress value={c.score} color={scoreColor(c.score)} /></div></div>
            <div className="grid g3 small mb"><div><span className="muted">Experience</span><br /><b>{c.experience} yrs</b></div><div><span className="muted">Current company</span><br /><b>{c.current_company || '—'}</b></div><div><span className="muted">Expected salary</span><br /><b>{c.expected_salary ? money(c.expected_salary) : '—'}</b></div></div>
            {c.skills && <div className="row wrap mb">{c.skills.split(',').map((s) => <Badge key={s} tone="blue">{s.trim()}</Badge>)}</div>}
            {c.cover_letter && <div className="card card-b small mb">{c.cover_letter}</div>}
            <div className="row wrap mb"><Select label="Stage" options={STAGES} value={c.stage} onChange={(e) => setStage(e.target.value)} />{c.resume && <button className="btn" style={{ marginTop: 20 }} onClick={() => api.openFile(c.resume).catch((e) => toast.err(e.message))}><FileText size={15} /> View resume</button>}</div>
            <Textarea label="Recruiter notes" value={notes ?? c.notes ?? ''} onChange={(e) => setNotes(e.target.value)} onBlur={async () => { if (notes !== null && notes !== (c.notes || '')) { await run(() => api.put(`/candidates/${id}`, { notes }), 'Notes saved'); d.reload(); } }} />
            <h3 className="mt mb">Interviews</h3>
            {!c.interviews.length ? <div className="muted small">No interviews scheduled</div> : c.interviews.map((i) => <div key={i.id} className="row between card card-b mb small"><div><b>Round {i.round}</b> · {fdt(i.scheduled_at)} · {label(i.mode)}<div className="tiny muted">Interviewer: {i.interviewer || '—'}{i.feedback && ` · “${i.feedback}”`}</div></div><div><Badge>{i.status}</Badge>{i.rating ? ` ${'★'.repeat(i.rating)}` : ''}</div></div>)}
          </>)}</Async>
      </Modal>
      {sched && <ScheduleModal candidate={c} onClose={() => setSched(false)} onSaved={() => { setSched(false); d.reload(); onChanged(); }} />}
      {conv && <ConvertModal candidate={c} onClose={() => setConv(false)} />}
      {del && <Confirm danger title="Delete candidate" message={`Delete ${c.name} and all interview records?`} confirmText="Delete" onClose={() => setDel(false)} onConfirm={async () => { await api.del(`/candidates/${id}`); onChanged(); onClose(); }} />}
    </>
  );
}

function ScheduleModal({ candidate, onClose, onSaved }) {
  const emps = useEmployeeOptions();
  const f = useForm({ interviewer_id: '', scheduled_at: '', round: (candidate.interviews?.length || 0) + 1, mode: 'video' });
  const [run, busy] = useAction();
  return (
    <Modal title={`Schedule interview — ${candidate.name}`} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy} onClick={async () => { if (!f.v.scheduled_at) return; const b = { ...f.v, candidate_id: candidate.id }; if (!b.interviewer_id) delete b.interviewer_id; if (await run(() => api.post('/interviews', b), 'Interview scheduled')) onSaved(); }}>Schedule</button></>}>
      <div className="form-grid"><Input label="Date & time" type="datetime-local" {...f.bind('scheduled_at')} /><Select label="Mode" options={['video', 'in_person', 'phone']} {...f.bind('mode')} /><Select label="Interviewer" placeholder="Unassigned" options={emps.data || []} {...f.bind('interviewer_id')} /><Input label="Round" type="number" min="1" {...f.bind('round')} /></div>
    </Modal>
  );
}

function ConvertModal({ candidate, onClose }) {
  const toast = useToast();
  const f = useForm({ joining_date: todayStr(), basic: '', designation: '' });
  const [run, busy] = useAction();
  return (
    <Modal title="Convert to employee" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy} onClick={async () => { const r = await run(() => api.post(`/candidates/${candidate.id}/convert`, { ...f.v, basic: +f.v.basic || undefined }), 'Employee record created'); if (r) { toast.info('Open Employees to complete their profile and create a login.'); onClose(); } }}>Create employee</button></>}>
      <div className="form-grid"><Input label="Joining date" type="date" {...f.bind('joining_date')} /><Input label="Monthly basic (₹)" type="number" min="0" {...f.bind('basic')} /><Input full label="Designation" placeholder={candidate.job_title} {...f.bind('designation')} /></div>
    </Modal>
  );
}

// ---------- jobs ----------
function Jobs({ jobs }) {
  const depts = useDepartments();
  const [edit, setEdit] = useState(null);
  const [del, setDel] = useState(null);
  const toast = useToast();
  const setStatus = async (j, status) => { try { await api.put(`/jobs/${j.id}`, { status }); jobs.reload(); } catch (e) { toast.err(e.message); } };
  return (
    <>
      <div className="row between"><div /><button className="btn primary" onClick={() => setEdit({})}><Plus size={16} /> Post job</button></div>
      <div className="card"><Async state={jobs} empty={<Empty text="No jobs posted" />}>{(rows) => (
        <div className="table-wrap"><table><thead><tr><th>Job</th><th>Department</th><th>Applicants</th><th>Openings</th><th>Status</th><th /></tr></thead>
          <tbody>{rows.map((j) => <tr key={j.id}><td><b>{j.title}</b><div className="tiny muted">{j.location} · {j.exp_min}-{j.exp_max} yrs</div></td><td>{j.department || '—'}</td><td>{j.applicants} <span className="tiny muted">({j.hired} hired)</span></td><td>{j.openings}</td>
            <td><select className="select" style={{ width: 120, minHeight: 32, padding: '3px 8px' }} value={j.status} onChange={(e) => setStatus(j, e.target.value)}>{['open', 'paused', 'closed', 'draft'].map((s) => <option key={s}>{s}</option>)}</select></td>
            <td className="right nowrap"><button className="btn sm" onClick={() => setEdit(j)}>Edit</button> <button className="btn sm danger" onClick={() => setDel(j)}><Trash2 size={13} /></button></td></tr>)}</tbody></table></div>)}</Async></div>
      {edit && <JobForm job={edit} depts={depts.data || []} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); jobs.reload(); }} />}
      {del && <Confirm danger title="Delete job" message={`Delete "${del.title}" and all ${del.applicants} applications?`} confirmText="Delete" onClose={() => setDel(null)} onConfirm={async () => { await api.del(`/jobs/${del.id}`); jobs.reload(); }} />}
    </>
  );
}

function JobForm({ job, depts, onClose, onSaved }) {
  const f = useForm({ title: '', department_id: '', location: '', job_type: 'full_time', exp_min: 0, exp_max: 5, salary_min: '', salary_max: '', skills: '', openings: 1, status: 'open', description: '', ...job });
  const [run, busy] = useAction();
  const save = async () => {
    if (!f.v.title.trim()) throw new Error('Job title is required');
    if (+f.v.exp_min > +f.v.exp_max) throw new Error('Minimum experience cannot exceed maximum');
    const b = { ...f.v }; delete b.applicants; delete b.hired; delete b.department; delete b.created_at; delete b.id;
    ['department_id', 'salary_min', 'salary_max'].forEach((k) => { if (b[k] === '' || b[k] == null) delete b[k]; });
    await (job.id ? api.put(`/jobs/${job.id}`, b) : api.post('/jobs', b));
  };
  return (
    <Modal title={job.id ? 'Edit job' : 'Post a job'} wide onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy} onClick={async () => { if (await run(async () => { await save(); return true; }, 'Job saved')) onSaved(); }}>Save</button></>}>
      <div className="form-grid"><Input full label="Title" {...f.bind('title')} /><Select label="Department" placeholder="Select" options={depts.map((d) => ({ value: d.id, label: d.name }))} {...f.bind('department_id')} /><Input label="Location" {...f.bind('location')} />
        <Select label="Type" options={['full_time', 'part_time', 'contract', 'intern']} {...f.bind('job_type')} /><Input label="Openings" type="number" min="1" {...f.bind('openings')} />
        <Input label="Min experience (yrs)" type="number" min="0" {...f.bind('exp_min')} /><Input label="Max experience (yrs)" type="number" min="0" {...f.bind('exp_max')} />
        <Input label="Salary min (₹/yr)" type="number" min="0" {...f.bind('salary_min')} /><Input label="Salary max (₹/yr)" type="number" min="0" {...f.bind('salary_max')} />
        <Input full label="Required skills (comma separated)" hint="Used to score and rank applicants automatically" {...f.bind('skills')} /><Textarea full label="Description" {...f.bind('description')} /></div>
    </Modal>
  );
}

// ---------- interviews ----------
function Interviews() {
  const d = useFetch(() => api.get('/interviews'));
  const [fb, setFb] = useState(null);
  return (
    <div className="card"><Async state={d} empty={<Empty text="No interviews scheduled" />}>{(rows) => (
      <div className="table-wrap"><table><thead><tr><th>Candidate</th><th>When</th><th>Round</th><th>Interviewer</th><th>Status</th><th /></tr></thead>
        <tbody>{rows.map((i) => <tr key={i.id}><td><b>{i.candidate_name}</b><div className="tiny muted">{i.job_title}</div></td><td>{fdt(i.scheduled_at)}</td><td>{i.round}</td><td>{i.interviewer || '—'}</td><td><Badge>{i.status}</Badge>{i.rating ? <span> {'★'.repeat(i.rating)}</span> : null}</td><td className="right"><button className="btn sm" onClick={() => setFb(i)}>{i.feedback ? 'Edit feedback' : 'Feedback'}</button></td></tr>)}</tbody></table></div>)}</Async>
      {fb && <FeedbackModal i={fb} onClose={() => setFb(null)} onSaved={() => { setFb(null); d.reload(); }} />}</div>
  );
}

function FeedbackModal({ i, onClose, onSaved }) {
  const f = useForm({ status: i.status === 'scheduled' ? 'completed' : i.status, rating: i.rating || 3, feedback: i.feedback || '' });
  const [run, busy] = useAction();
  return (
    <Modal title={`Feedback — ${i.candidate_name}`} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy} onClick={async () => { if (await run(() => api.put(`/interviews/${i.id}`, { ...f.v, rating: +f.v.rating }), 'Feedback saved')) onSaved(); }}>Save</button></>}>
      <div className="form-grid"><Select label="Outcome" options={['completed', 'cancelled', 'no_show', 'scheduled']} {...f.bind('status')} /><Select label="Rating" options={[1, 2, 3, 4, 5].map((n) => ({ value: n, label: '★'.repeat(n) }))} {...f.bind('rating')} /><Textarea full label="Feedback" {...f.bind('feedback')} /></div>
    </Modal>
  );
}

import { useState } from 'react';
import { Plus, MessageSquare, Clock, Trash2 } from 'lucide-react';
import { api } from '../api.js';
import { useAuth, LEAD, HR } from '../auth.jsx';
import { PageHead, useFetch, Async, Badge, Modal, Input, Select, Textarea, Tabs, useAction, useToast, Empty, fdate, useForm, Progress, Avatar, Confirm, label, ago } from '../ui.jsx';
import { useEmployeeOptions } from './Employees.jsx';

const COLS = ['backlog', 'todo', 'in_progress', 'review', 'done'];
const PRIO = { low: 'blue', medium: 'amber', high: 'red', critical: 'red' };

export default function Projects() {
  const { can } = useAuth();
  const [tab, setTab] = useState('board');
  const projects = useFetch(() => api.get('/projects'));
  const [pid, setPid] = useState('');
  const [pform, setPform] = useState(null);
  const sel = pid || projects.data?.[0]?.id || '';
  return (
    <>
      <PageHead title="Projects & tasks" sub="Plan work and track delivery">{can(LEAD) && <button className="btn primary" onClick={() => setPform({})}><Plus size={16} /> New project</button>}</PageHead>
      <Tabs value={tab} onChange={setTab} items={[['board', 'Board'], ['projects', 'Projects'], ['mine', 'My tasks'], ...(can(LEAD) ? [['workload', 'Workload']] : [])]} />
      {tab === 'board' && <Board projects={projects.data || []} pid={sel} setPid={setPid} />}
      {tab === 'projects' && <ProjectList projects={projects} onEdit={setPform} onOpen={(id) => { setPid(id); setTab('board'); }} />}
      {tab === 'mine' && <MyTasks />}
      {tab === 'workload' && <Workload />}
      {pform && <ProjectForm project={pform} onClose={() => setPform(null)} onSaved={() => { setPform(null); projects.reload(); }} />}
    </>
  );
}

function Board({ projects, pid, setPid }) {
  const { can, employee } = useAuth();
  const toast = useToast();
  const d = useFetch(() => (pid ? api.get(`/tasks?project_id=${pid}`) : Promise.resolve([])), [pid]);
  const [open, setOpen] = useState(null);
  const [add, setAdd] = useState(false);
  const [over, setOver] = useState(null);
  const move = async (t, status) => {
    const prev = d.data; d.setData((l) => l.map((x) => (x.id === t.id ? { ...x, status } : x)));
    try { await api.put(`/tasks/${t.id}`, { status }); } catch (e) { d.setData(prev); toast.err(e.message); }
  };
  if (!projects.length) return <div className="card"><Empty text="No projects yet" /></div>;
  return (
    <>
      <div className="row wrap"><select className="select" style={{ width: 260 }} value={pid} onChange={(e) => setPid(e.target.value)} aria-label="Project">{projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select><button className="btn primary" onClick={() => setAdd(true)}><Plus size={16} /> Add task</button></div>
      <Async state={d}>{(tasks) => (
        <div className="kanban">{COLS.map((c) => { const col = tasks.filter((t) => t.status === c); return (
          <div key={c} className={`k-col ${over === c ? 'over' : ''}`} onDragOver={(e) => { e.preventDefault(); setOver(c); }} onDragLeave={() => setOver(null)} onDrop={(e) => { e.preventDefault(); setOver(null); const t = tasks.find((x) => x.id === +e.dataTransfer.getData('text')); if (t && t.status !== c) move(t, c); }}>
            <div className="row between"><b className="small" style={{ textTransform: 'capitalize' }}>{label(c)}</b><Badge>{col.length}</Badge></div>
            {col.map((t) => (
              <div key={t.id} className="k-card" draggable onDragStart={(e) => e.dataTransfer.setData('text', String(t.id))} onClick={() => setOpen(t)}>
                <b className="small">{t.title}</b>
                <div className="row between" style={{ marginTop: 8 }}><Badge tone={PRIO[t.priority]}>{t.priority}</Badge>{t.assignee_name && <span className="row tiny muted"><Avatar name={t.assignee_name} size="sm" /></span>}</div>
                <div className="row tiny muted" style={{ marginTop: 6 }}>{t.due_date && <span>Due {fdate(t.due_date)}</span>}{t.comments > 0 && <span><MessageSquare size={11} /> {t.comments}</span>}{t.logged_hours > 0 && <span><Clock size={11} /> {t.logged_hours}h</span>}</div>
              </div>))}
            {!col.length && <div className="tiny muted center" style={{ padding: 16 }}>No tasks</div>}
          </div>); })}</div>)}</Async>
      {add && <TaskForm projectId={pid} onClose={() => setAdd(false)} onSaved={() => { setAdd(false); d.reload(); }} />}
      {open && <TaskDetail task={open} onClose={() => setOpen(null)} onChanged={d.reload} />}
    </>
  );
}

function TaskForm({ projectId, task, onClose, onSaved }) {
  const { can } = useAuth();
  const emps = useEmployeeOptions();
  const f = useForm({ title: '', description: '', priority: 'medium', status: 'todo', due_date: '', estimated_hours: '', assignee_id: '', ...task });
  const [run, busy] = useAction();
  const save = async () => {
    if (!f.v.title.trim()) throw new Error('Task title is required');
    const b = { title: f.v.title, description: f.v.description, priority: f.v.priority, status: f.v.status, due_date: f.v.due_date, estimated_hours: f.v.estimated_hours, assignee_id: f.v.assignee_id };
    Object.keys(b).forEach((k) => (b[k] === '' || b[k] == null) && delete b[k]);
    if (task?.id) await api.put(`/tasks/${task.id}`, b); else await api.post('/tasks', { ...b, project_id: +projectId });
  };
  return (
    <Modal title={task?.id ? 'Edit task' : 'New task'} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy} onClick={async () => { if (await run(async () => { await save(); return true; }, 'Task saved')) onSaved(); }}>Save</button></>}>
      <div className="form-grid"><Input full label="Title" {...f.bind('title')} /><Select label="Priority" options={['low', 'medium', 'high', 'critical']} {...f.bind('priority')} /><Select label="Status" options={COLS} {...f.bind('status')} />
        <Select label="Assignee" placeholder="Unassigned" options={emps.data || []} {...f.bind('assignee_id')} /><Input label="Due date" type="date" {...f.bind('due_date')} /><Input label="Estimate (hours)" type="number" min="0" {...f.bind('estimated_hours')} /><Textarea full label="Description" {...f.bind('description')} /></div>
    </Modal>
  );
}

function TaskDetail({ task, onClose, onChanged }) {
  const { can, employee } = useAuth();
  const comments = useFetch(() => api.get(`/tasks/${task.id}/comments`), [task.id]);
  const [text, setText] = useState(''); const [hrs, setHrs] = useState('');
  const [edit, setEdit] = useState(false); const [del, setDel] = useState(false);
  const [t, setT] = useState(task);
  const [run, busy] = useAction();
  const lead = can(LEAD); const mine = t.assignee_id === employee?.id;
  const post = async () => { if (!text.trim()) return; if (await run(() => api.post(`/tasks/${task.id}/comments`, { body: text }))) { setText(''); comments.reload(); onChanged(); } };
  const log = async () => { const r = await run(() => api.post(`/tasks/${task.id}/log-time`, { hours: +hrs }), 'Time logged'); if (r) { setT(r); setHrs(''); onChanged(); } };
  const status = async (s) => { const r = await run(() => api.put(`/tasks/${task.id}`, { status: s })); if (r) { setT(r); onChanged(); } };
  return (
    <>
      <Modal title="Task" wide onClose={onClose} footer={lead && <><button className="btn danger" onClick={() => setDel(true)}><Trash2 size={15} /></button><button className="btn" onClick={() => setEdit(true)}>Edit</button></>}>
        <div className="grid g-main">
          <div><h2>{t.title}</h2><p className="muted mt">{t.description || 'No description'}</p>
            <h3 className="mt mb">Comments</h3>
            <Async state={comments}>{(l) => !l.length ? <div className="muted small">No comments yet</div> : <div className="col">{l.map((c) => <div key={c.id} className="card card-b small"><b>{c.user_name}</b> <span className="tiny muted">{ago(c.created_at)}</span><div>{c.body}</div></div>)}</div>}</Async>
            <div className="row mt"><input className="input" placeholder="Write a comment…" value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && post()} /><button className="btn primary" disabled={busy} onClick={post}>Post</button></div></div>
          <div className="col small">
            <div><span className="muted">Project</span><br /><b>{t.project_name}</b></div>
            <div><span className="muted">Status</span><br />{(lead || mine) ? <select className="select" value={t.status} onChange={(e) => status(e.target.value)}>{COLS.map((c) => <option key={c} value={c}>{label(c)}</option>)}</select> : <Badge>{t.status}</Badge>}</div>
            <div><span className="muted">Assignee</span><br /><b>{t.assignee_name || 'Unassigned'}</b></div><div><span className="muted">Priority</span><br /><Badge tone={PRIO[t.priority]}>{t.priority}</Badge></div><div><span className="muted">Due</span><br /><b>{fdate(t.due_date)}</b></div>
            <div><span className="muted">Time</span><br /><b>{t.logged_hours}h</b> logged of {t.estimated_hours || 0}h</div>
            <div className="row"><input className="input" type="number" min="0.1" step="0.5" placeholder="Hours" value={hrs} onChange={(e) => setHrs(e.target.value)} /><button className="btn" disabled={busy || !(+hrs > 0)} onClick={log}>Log</button></div></div>
        </div>
      </Modal>
      {edit && <TaskForm task={t} onClose={() => setEdit(false)} onSaved={() => { setEdit(false); onChanged(); onClose(); }} />}
      {del && <Confirm danger title="Delete task" message="Delete this task permanently?" confirmText="Delete" onClose={() => setDel(false)} onConfirm={async () => { await api.del(`/tasks/${task.id}`); onChanged(); onClose(); }} />}
    </>
  );
}

function ProjectList({ projects, onEdit, onOpen }) {
  const { can } = useAuth();
  const [del, setDel] = useState(null);
  return (
    <>
      <Async state={projects} empty={<div className="card"><Empty text="No projects" /></div>}>{(rows) => (
        <div className="grid g3">{rows.map((p) => (
          <div key={p.id} className="card card-b"><div className="row between"><Badge>{p.status}</Badge><Badge tone={PRIO[p.priority]}>{p.priority}</Badge></div>
            <h3 style={{ margin: '10px 0 4px' }}>{p.name}</h3><div className="small muted">{p.description}</div><div className="tiny muted mt">Manager: {p.manager_name || '—'} · {fdate(p.start_date)} → {fdate(p.end_date)}</div>
            <div className="row between small mt"><span>{p.tasks_done}/{p.tasks_total} tasks</span><b>{p.tasks_total ? Math.round((p.tasks_done / p.tasks_total) * 100) : 0}%</b></div><Progress value={p.tasks_total ? (p.tasks_done / p.tasks_total) * 100 : 0} color="#10B981" />
            <div className="row mt"><button className="btn sm" onClick={() => onOpen(p.id)}>Open board</button>{can(LEAD) && <button className="btn sm" onClick={() => onEdit(p)}>Edit</button>}{can(HR) && <button className="btn sm danger" onClick={() => setDel(p)}><Trash2 size={13} /></button>}</div></div>))}</div>)}</Async>
      {del && <Confirm danger title="Delete project" message={`Delete "${del.name}" and its ${del.tasks_total} tasks?`} confirmText="Delete" onClose={() => setDel(null)} onConfirm={async () => { await api.del(`/projects/${del.id}`); projects.reload(); }} />}
    </>
  );
}

function ProjectForm({ project, onClose, onSaved }) {
  const f = useForm({ name: '', description: '', status: 'active', priority: 'medium', start_date: '', end_date: '', ...project });
  const [run, busy] = useAction();
  const save = async () => {
    if (!f.v.name.trim()) throw new Error('Project name is required');
    const b = { name: f.v.name, description: f.v.description, status: f.v.status, priority: f.v.priority, start_date: f.v.start_date, end_date: f.v.end_date };
    Object.keys(b).forEach((k) => (b[k] === '' || b[k] == null) && delete b[k]);
    await (project.id ? api.put(`/projects/${project.id}`, b) : api.post('/projects', b));
  };
  return (
    <Modal title={project.id ? 'Edit project' : 'New project'} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy} onClick={async () => { if (await run(async () => { await save(); return true; }, 'Project saved')) onSaved(); }}>Save</button></>}>
      <div className="form-grid"><Input full label="Name" {...f.bind('name')} /><Select label="Status" options={['active', 'on_hold', 'completed', 'cancelled']} {...f.bind('status')} /><Select label="Priority" options={['low', 'medium', 'high', 'critical']} {...f.bind('priority')} /><Input label="Start" type="date" {...f.bind('start_date')} /><Input label="End" type="date" {...f.bind('end_date')} /><Textarea full label="Description" {...f.bind('description')} /></div>
    </Modal>
  );
}

function MyTasks() {
  const d = useFetch(() => api.get('/tasks?mine=1'));
  return <div className="card"><Async state={d} empty={<Empty text="No tasks assigned to you" />}>{(rows) => (
    <div className="table-wrap"><table><thead><tr><th>Task</th><th>Project</th><th>Priority</th><th>Due</th><th>Status</th></tr></thead><tbody>{rows.map((t) => <tr key={t.id}><td><b>{t.title}</b></td><td>{t.project_name}</td><td><Badge tone={PRIO[t.priority]}>{t.priority}</Badge></td><td>{fdate(t.due_date)}</td><td><Badge>{t.status}</Badge></td></tr>)}</tbody></table></div>)}</Async></div>;
}

function Workload() {
  const d = useFetch(() => api.get('/workload'));
  return <div className="card"><Async state={d} empty={<Empty text="No assigned tasks yet" />}>{(rows) => (
    <div className="table-wrap"><table><thead><tr><th>Employee</th><th>Open</th><th>Done</th><th>Logged hrs</th><th>Remaining est.</th></tr></thead><tbody>{rows.map((r) => <tr key={r.id}><td><div className="row"><Avatar name={r.name} /><b>{r.name}</b></div></td><td>{r.open_tasks}</td><td>{r.done_tasks}</td><td>{r.logged_hours}</td><td>{r.remaining_hours}</td></tr>)}</tbody></table></div>)}</Async></div>;
}

import { useState } from 'react';
import { Plus, Award, Trash2, PlayCircle, Users as UsersIcon, Trophy } from 'lucide-react';
import { api } from '../api.js';
import { useAuth, HR } from '../auth.jsx';
import { PageHead, useFetch, Async, Badge, Modal, Input, Select, Textarea, Tabs, useAction, Empty, useForm, Progress, Confirm, Avatar } from '../ui.jsx';
import { useEmployeeOptions } from './Employees.jsx';

export default function Learning() {
  const { can, employee } = useAuth();
  const [tab, setTab] = useState('catalog');
  const [form, setForm] = useState(null);
  const [assign, setAssign] = useState(null);
  const [del, setDel] = useState(null);
  const [prog, setProg] = useState(null);
  const courses = useFetch(() => api.get('/courses'), []);
  const board = useFetch(() => api.get('/learning/leaderboard'), []);
  const [run, busy] = useAction();
  const mine = (courses.data || []).filter((c) => c.enrollment_id);
  const list = tab === 'mine' ? mine : courses.data || [];

  const enroll = (c) => run(() => api.post(`/courses/${c.id}/enroll`), 'Enrolled').then(courses.reload);
  const download = (c) => run(() => api.download(`/enrollments/${c.enrollment_id}/certificate`, `certificate-${c.id}.pdf`));

  return (
    <>
      <PageHead title="Learning" sub="Courses, progress and certificates">{can(HR) && <button className="btn primary" onClick={() => setForm({})}><Plus size={16} /> New course</button>}</PageHead>
      <Tabs value={tab} onChange={setTab} items={[['catalog', 'Catalog'], ['mine', `My learning (${mine.length})`], ['board', 'Leaderboard']]} />
      {tab === 'board' ? (
        <div className="card"><div className="card-h"><h3><Trophy size={16} /> Top learners</h3></div>
          <Async state={board} empty={<Empty text="No learning activity yet" />}>{(rows) => <div className="table-wrap"><table><thead><tr><th>#</th><th>Employee</th><th>Completed</th><th>Enrolled</th><th>Avg progress</th></tr></thead>
            <tbody>{rows.map((r, i) => <tr key={r.id}><td>{i + 1}</td><td><div className="row"><Avatar name={r.name} /><b>{r.name}</b></div></td><td>{r.completed}</td><td>{r.enrolled}</td><td style={{ minWidth: 120 }}><Progress value={r.avg_progress} /></td></tr>)}</tbody></table></div>}</Async></div>
      ) : (
        <Async state={courses} empty={<Empty text="No courses yet" />}>{() => list.length ? (
          <div className="grid g3">{list.map((c) => (
            <div key={c.id} className="card card-b" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div className="row between"><Badge tone="blue">{c.category || 'General'}</Badge><Badge>{c.level}</Badge></div>
              <h3 style={{ margin: 0 }}>{c.title}</h3>
              <div className="small muted">{c.description}</div>
              <div className="tiny muted">{c.instructor || 'Internal'} · {c.duration_hours}h · {c.enrolled} enrolled · {c.completed} completed</div>
              {c.enrollment_id ? <>
                <Progress value={c.my_progress} /><div className="tiny muted">{c.my_progress}% · <Badge>{c.my_status}</Badge></div>
                <div className="row wrap">
                  {c.my_status !== 'completed' && <button className="btn sm primary" onClick={() => setProg(c)}><PlayCircle size={14} /> Update progress</button>}
                  {c.video_url && <a className="btn sm" href={c.video_url} target="_blank" rel="noreferrer">Open lesson</a>}
                  {c.my_status === 'completed' && <button className="btn sm ok" disabled={busy} onClick={() => download(c)}><Award size={14} /> Certificate</button>}
                </div></> : (employee && <button className="btn sm primary" disabled={busy} onClick={() => enroll(c)}>Enroll</button>)}
              {can(HR) && <div className="row wrap" style={{ marginTop: 'auto' }}>
                <button className="btn sm" onClick={() => setAssign(c)}><UsersIcon size={14} /> Assign</button>
                <button className="btn sm ghost" onClick={() => setForm(c)}>Edit</button>
                <button className="btn sm ghost danger" onClick={() => setDel(c)}><Trash2 size={14} /></button></div>}
            </div>))}</div>) : <Empty text="You haven't enrolled in any course" />}</Async>)}
      {form && <CourseForm course={form} onClose={() => setForm(null)} onSaved={() => { setForm(null); courses.reload(); }} />}
      {assign && <AssignModal course={assign} onClose={() => setAssign(null)} onSaved={() => { setAssign(null); courses.reload(); board.reload(); }} />}
      {prog && <ProgressModal course={prog} onClose={() => setProg(null)} onSaved={() => { setProg(null); courses.reload(); board.reload(); }} />}
      {del && <Confirm title="Delete course" message={`Delete "${del.title}" and all enrollments?`} danger confirmText="Delete" onClose={() => setDel(null)} onConfirm={async () => { await api.del(`/courses/${del.id}`); courses.reload(); }} />}
    </>
  );
}

function CourseForm({ course, onClose, onSaved }) {
  const edit = !!course.id;
  const f = useForm({ title: course.title || '', description: course.description || '', category: course.category || '', level: course.level || 'beginner', duration_hours: course.duration_hours || 1, instructor: course.instructor || '', video_url: course.video_url || '' });
  const [run, busy] = useAction();
  const save = async () => {
    const body = { ...f.v, duration_hours: Number(f.v.duration_hours) };
    if (!body.video_url) delete body.video_url;
    if (edit) await api.put(`/courses/${course.id}`, body); else await api.post('/courses', body);
  };
  return (
    <Modal title={edit ? 'Edit course' : 'New course'} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy} onClick={async () => { if (await run(async () => { await save(); return true; }, 'Course saved')) onSaved(); }}>Save</button></>}>
      <div className="form-grid">
        <Input full label="Title" {...f.bind('title')} />
        <Textarea full label="Description" {...f.bind('description')} />
        <Input label="Category" {...f.bind('category')} />
        <Select label="Level" options={['beginner', 'intermediate', 'advanced']} {...f.bind('level')} />
        <Input label="Duration (hours)" type="number" min="0.5" step="0.5" {...f.bind('duration_hours')} />
        <Input label="Instructor" {...f.bind('instructor')} />
        <Input full label="Lesson URL (optional)" placeholder="https://" {...f.bind('video_url')} />
      </div>
    </Modal>
  );
}

function AssignModal({ course, onClose, onSaved }) {
  const emps = useEmployeeOptions();
  const [sel, setSel] = useState([]);
  const [run, busy] = useAction();
  const toggle = (id) => setSel((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  return (
    <Modal title={`Assign: ${course.title}`} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy || !sel.length} onClick={async () => { const r = await run(() => api.post(`/courses/${course.id}/assign`, { employee_ids: sel })); if (r) { onSaved(); } }}>Assign ({sel.length})</button></>}>
      <Async state={emps}>{(opts) => <div style={{ maxHeight: 340, overflow: 'auto' }}>{opts.map((o) => <label key={o.value} className="row" style={{ padding: '6px 0' }}><input type="checkbox" checked={sel.includes(o.value)} onChange={() => toggle(o.value)} /> {o.label}</label>)}</div>}</Async>
    </Modal>
  );
}

function ProgressModal({ course, onClose, onSaved }) {
  const [p, setP] = useState(course.my_progress || 0);
  const [run, busy] = useAction();
  return (
    <Modal title={course.title} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy} onClick={async () => { const r = await run(() => api.put(`/enrollments/${course.enrollment_id}/progress`, { progress: Number(p) }), p >= 100 ? 'Course completed 🎉' : 'Progress saved'); if (r) onSaved(); }}>Save</button></>}>
      <div className="field"><label>Progress: <b>{p}%</b></label><input type="range" min="0" max="100" step="5" value={p} onChange={(e) => setP(e.target.value)} style={{ width: '100%' }} /></div>
      <div className="tiny muted">Set to 100% to complete the course and unlock your certificate.</div>
    </Modal>
  );
}

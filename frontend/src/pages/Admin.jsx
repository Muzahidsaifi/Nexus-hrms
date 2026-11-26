import { useState } from 'react';
import { Plus, Trash2, KeyRound } from 'lucide-react';
import { api } from '../api.js';
import { useAuth, ROLE_LABEL } from '../auth.jsx';
import { PageHead, useFetch, Async, Badge, Modal, Input, Select, Textarea, Tabs, useAction, Empty, useForm, Confirm, Avatar, fdt, fdate, todayStr } from '../ui.jsx';
import { useEmployeeOptions } from './Employees.jsx';

export default function Admin() {
  const [tab, setTab] = useState('users');
  return (
    <>
      <PageHead title="Administration" sub="Users, roles, company settings and audit trail" />
      <Tabs value={tab} onChange={setTab} items={[['users', 'Users & roles'], ['departments', 'Departments'], ['holidays', 'Holidays'], ['settings', 'Company settings'], ['audit', 'Audit log']]} />
      {tab === 'users' && <Users />}{tab === 'departments' && <Departments />}{tab === 'holidays' && <Holidays />}{tab === 'settings' && <Settings />}{tab === 'audit' && <Audit />}
    </>
  );
}

function Users() {
  const { user: me } = useAuth();
  const d = useFetch(() => api.get('/users'), []);
  const [run] = useAction();
  const [tmp, setTmp] = useState(null);
  const patch = (u, body, msg) => run(() => api.put(`/users/${u.id}`, body), msg).then(d.reload);
  const roles = Object.keys(ROLE_LABEL);
  return (
    <div className="card"><Async state={d}>{(rows) => <div className="table-wrap"><table><thead><tr><th>User</th><th>Role</th><th>Status</th><th className="hide-sm">Last login</th><th /></tr></thead><tbody>{rows.map((u) => (
      <tr key={u.id}><td><div className="row"><Avatar name={u.name} /><div><b>{u.name}</b><div className="tiny muted">{u.email}</div></div></div></td>
        <td><select className="select" style={{ minWidth: 150 }} value={u.role} disabled={u.id === me.id} onChange={(e) => patch(u, { role: e.target.value }, 'Role updated')}>{roles.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</select></td>
        <td><Badge tone={u.is_active ? 'green' : 'red'}>{u.is_active ? 'active' : 'disabled'}</Badge></td><td className="hide-sm tiny muted">{u.last_login ? fdt(u.last_login) : 'Never'}</td>
        <td className="right nowrap"><button className="btn sm" onClick={() => run(() => api.post(`/users/${u.id}/reset-password`)).then((r) => r && setTmp({ u, pw: r.tempPassword }))}><KeyRound size={14} /> Reset password</button>{' '}
          {u.id !== me.id && <button className={`btn sm ${u.is_active ? 'danger' : 'ok'}`} onClick={() => patch(u, { is_active: !u.is_active }, u.is_active ? 'User disabled' : 'User enabled')}>{u.is_active ? 'Disable' : 'Enable'}</button>}</td></tr>))}</tbody></table></div>}</Async>
      {tmp && <Modal title="Temporary password" onClose={() => setTmp(null)} footer={<button className="btn primary" onClick={() => setTmp(null)}>Done</button>}><p>Share this with <b>{tmp.u.name}</b> securely. Their other sessions were signed out.</p><div className="alert info" style={{ fontFamily: 'monospace', fontSize: 18 }}>{tmp.pw}</div></Modal>}
    </div>
  );
}

function Departments() {
  const d = useFetch(() => api.get('/departments'), []);
  const [form, setForm] = useState(null); const [del, setDel] = useState(null);
  return (
    <div className="card"><div className="card-h"><h3>Departments</h3><button className="btn sm primary" onClick={() => setForm({})}><Plus size={14} /> Add</button></div>
      <Async state={d} empty={<Empty text="No departments" />}>{(rows) => <div className="table-wrap"><table><thead><tr><th>Name</th><th className="hide-sm">Description</th><th>Head</th><th>Employees</th><th /></tr></thead><tbody>{rows.map((x) => <tr key={x.id}><td><b>{x.name}</b></td><td className="hide-sm">{x.description}</td><td>{x.head_name || '—'}</td><td>{x.employees ?? '—'}</td><td className="right nowrap"><button className="btn sm ghost" onClick={() => setForm(x)}>Edit</button><button className="btn sm ghost danger" onClick={() => setDel(x)}><Trash2 size={14} /></button></td></tr>)}</tbody></table></div>}</Async>
      {form && <DeptForm dept={form} onClose={() => setForm(null)} onSaved={() => { setForm(null); d.reload(); }} />}
      {del && <Confirm title="Delete department" message={`Delete ${del.name}?`} danger confirmText="Delete" onClose={() => setDel(null)} onConfirm={async () => { await api.del(`/departments/${del.id}`); d.reload(); }} />}
    </div>
  );
}
function DeptForm({ dept, onClose, onSaved }) {
  const emps = useEmployeeOptions();
  const f = useForm({ name: dept.name || '', description: dept.description || '', head_id: dept.head_id || '' });
  const [run, busy] = useAction();
  const save = async () => { const b = { name: f.v.name, description: f.v.description, head_id: f.v.head_id ? Number(f.v.head_id) : null }; if (dept.id) await api.put(`/departments/${dept.id}`, b); else await api.post('/departments', b); };
  return (
    <Modal title={dept.id ? 'Edit department' : 'New department'} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy} onClick={async () => { if (await run(async () => { await save(); return true; }, 'Department saved')) onSaved(); }}>Save</button></>}>
      <div className="form-grid"><Input full label="Name" {...f.bind('name')} /><Textarea full label="Description" {...f.bind('description')} /><Select full label="Department head" placeholder="None" options={emps.data || []} {...f.bind('head_id')} /></div>
    </Modal>
  );
}

function Holidays() {
  const d = useFetch(() => api.get('/holidays'), []);
  const f = useForm({ date: todayStr(), name: '' });
  const [run, busy] = useAction();
  const [del, setDel] = useState(null);
  return (
    <div className="grid g2">
      <div className="card card-b"><h3>Add holiday</h3><div className="form-grid"><Input type="date" label="Date" {...f.bind('date')} /><Input label="Name" {...f.bind('name')} /></div>
        <button className="btn primary mt" disabled={busy} onClick={async () => { if (await run(async () => { await api.post('/holidays', f.v); return true; }, 'Holiday added')) { f.set('name', ''); d.reload(); } }}>Add holiday</button></div>
      <div className="card"><Async state={d} empty={<Empty text="No holidays" />}>{(rows) => <div className="table-wrap"><table><tbody>{rows.map((h) => <tr key={h.id}><td className="nowrap">{fdate(h.date)}</td><td>{h.name}</td><td className="right"><button className="btn sm ghost danger" onClick={() => setDel(h)}><Trash2 size={14} /></button></td></tr>)}</tbody></table></div>}</Async></div>
      {del && <Confirm title="Delete holiday" message={`Remove ${del.name}?`} danger confirmText="Delete" onClose={() => setDel(null)} onConfirm={async () => { await api.del(`/holidays/${del.id}`); d.reload(); }} />}
    </div>
  );
}

const SETTING_FIELDS = [['company_name', 'Company name'], ['company_email', 'Company email'], ['company_phone', 'Phone'], ['currency', 'Currency'], ['timezone', 'Timezone'], ['work_start', 'Work start (HH:MM)'], ['late_after', 'Late after (HH:MM)'], ['work_hours', 'Work hours / day']];
function Settings() {
  const d = useFetch(() => api.get('/settings'), []);
  return <div className="card card-b" style={{ maxWidth: 720 }}><Async state={d}>{(s) => <SettingsForm initial={s} />}</Async></div>;
}
function SettingsForm({ initial }) {
  const f = useForm(initial);
  const [run, busy] = useAction();
  return (
    <>
      <div className="form-grid">{SETTING_FIELDS.map(([k, l]) => <Input key={k} label={l} {...f.bind(k)} />)}<Textarea full label="Company address" {...f.bind('company_address')} /></div>
      <button className="btn primary mt" disabled={busy} onClick={() => run(() => api.put('/settings', f.v), 'Settings saved')}>Save settings</button>
    </>
  );
}

function Audit() {
  const [page, setPage] = useState(1);
  const d = useFetch(() => api.get(`/audit-logs?page=${page}&limit=25`), [page]);
  return (
    <div className="card"><Async state={d} empty={null}>{(r) => { const pages = Math.max(1, Math.ceil(r.total / r.limit)); return (<>
      <div className="table-wrap"><table><thead><tr><th>When</th><th>User</th><th>Action</th><th>Resource</th><th className="hide-sm">Details</th><th className="hide-sm">IP</th></tr></thead><tbody>{r.data.map((l) => <tr key={l.id}><td className="nowrap">{fdt(l.created_at)}</td><td>{l.user_name || '—'}</td><td><Badge tone="blue">{l.action}</Badge></td><td>{l.resource}{l.resource_id ? ` #${l.resource_id}` : ''}</td><td className="hide-sm tiny muted ellipsis" style={{ maxWidth: 260 }}>{l.details}</td><td className="hide-sm tiny">{l.ip}</td></tr>)}</tbody></table></div>
      <div className="row between card-b"><span className="tiny muted">{r.total} events</span><div className="row"><button className="btn sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>Prev</button><span className="small">{page} / {pages}</span><button className="btn sm" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</button></div></div></>); }}</Async></div>
  );
}

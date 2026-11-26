import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Plus, Search, Download, Mail, Phone, MapPin, Trash2, Upload, FileText, Laptop } from 'lucide-react';
import { api } from '../api.js';
import { useAuth, HR, ADMIN, FIN, ROLE_LABEL } from '../auth.jsx';
import { PageHead, useFetch, Async, Avatar, Badge, Modal, Input, Select, Textarea, useForm, useAction, useToast, Empty, Confirm, Tabs, money, fdate, Loading, label, todayStr } from '../ui.jsx';

export const useDepartments = () => useFetch(() => api.get('/departments'));
export const useEmployeeOptions = () => useFetch(() => api.get('/employees?limit=200&status=active').then((r) => r.data.map((e) => ({ value: e.id, label: `${e.first_name} ${e.last_name} (${e.emp_code})` }))));

export default function Employees() {
  const { can } = useAuth();
  const toast = useToast();
  const [sp, setSp] = useSearchParams();
  const [q, setQ] = useState(''); const [dept, setDept] = useState(''); const [status, setStatus] = useState(''); const [page, setPage] = useState(1);
  const [dq, setDq] = useState('');
  const [adding, setAdding] = useState(false);
  const [exporting, setExporting] = useState(false);
  const depts = useDepartments();
  useEffect(() => { const t = setTimeout(() => { setDq(q); setPage(1); }, 300); return () => clearTimeout(t); }, [q]);
  const list = useFetch(() => api.get(`/employees?page=${page}&limit=15&q=${encodeURIComponent(dq)}&department_id=${dept}&status=${status}`), [page, dq, dept, status]);
  const openId = sp.get('open');
  const pages = list.data ? Math.max(1, Math.ceil(list.data.total / list.data.limit)) : 1;

  const exportCsv = async () => { setExporting(true); try { await api.download('/reports/export?type=employees', `employees-${todayStr()}.csv`); } catch (e) { toast.err(e.message); } finally { setExporting(false); } };

  return (
    <>
      <PageHead title="Employees" sub={list.data ? `${list.data.total} people` : ' '}>
        {can(HR) && <button className="btn" disabled={exporting} onClick={exportCsv}><Download size={16} /> Export CSV</button>}
        {can(HR) && <button className="btn primary" onClick={() => setAdding(true)}><Plus size={16} /> Add employee</button>}
      </PageHead>
      <div className="card card-b row wrap">
        <div className="grow" style={{ minWidth: 200, position: 'relative' }}><Search size={16} style={{ position: 'absolute', left: 11, top: 12, color: 'var(--text-3)' }} /><input className="input" style={{ paddingLeft: 34 }} placeholder="Search name, email, ID, role…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search employees" /></div>
        <select className="select" style={{ width: 190 }} value={dept} onChange={(e) => { setDept(e.target.value); setPage(1); }} aria-label="Department"><option value="">All departments</option>{depts.data?.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select>
        <select className="select" style={{ width: 150 }} value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} aria-label="Status"><option value="">Any status</option>{['active', 'on_leave', 'inactive', 'terminated'].map((s) => <option key={s} value={s}>{label(s)}</option>)}</select>
      </div>
      <div className="card">
        <Async state={list} empty={null}>
          {(r) => !r.data.length ? <Empty text="No employees match your filters" /> : (
            <>
              <div className="table-wrap"><table>
                <thead><tr><th>Employee</th><th>Department</th><th>Designation</th><th className="hide-sm">Manager</th><th>Status</th><th className="hide-sm">Joined</th></tr></thead>
                <tbody>{r.data.map((e) => (
                  <tr key={e.id} style={{ cursor: 'pointer' }} onClick={() => setSp({ open: e.id })} tabIndex={0} onKeyDown={(k) => k.key === 'Enter' && setSp({ open: e.id })}>
                    <td><div className="row"><Avatar name={`${e.first_name} ${e.last_name}`} /><div><b>{e.first_name} {e.last_name}</b><div className="tiny muted">{e.emp_code} · {e.email}</div></div></div></td>
                    <td>{e.department || '—'}</td><td>{e.designation || '—'}</td><td className="hide-sm">{e.manager_name || '—'}</td><td><Badge>{e.status}</Badge></td><td className="hide-sm">{fdate(e.joining_date)}</td>
                  </tr>))}</tbody>
              </table></div>
              <div className="row between card-b"><span className="small muted">Page {r.page} of {pages}</span><div className="row"><button className="btn sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button><button className="btn sm" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</button></div></div>
            </>
          )}
        </Async>
      </div>
      {adding && <EmployeeForm depts={depts.data || []} onClose={() => setAdding(false)} onSaved={() => { setAdding(false); list.reload(); }} />}
      {openId && <EmployeeDetail id={openId} depts={depts.data || []} onClose={() => setSp({})} onChanged={list.reload} />}
    </>
  );
}

function EmployeeForm({ emp, depts, onClose, onSaved }) {
  const { can } = useAuth();
  const toast = useToast();
  const editing = !!emp;
  const mgrs = useEmployeeOptions();
  const f = useForm(emp ? { ...emp } : { first_name: '', last_name: '', email: '', phone: '', gender: '', dob: '', joining_date: todayStr(), department_id: '', designation: '', manager_id: '', employment_type: 'full_time', work_mode: 'office', basic: '', create_login: false, role: 'employee' });
  const [errs, setErrs] = useState({});
  const [created, setCreated] = useState(null);
  const [run, busy] = useAction();
  const hr = can(HR);

  const save = async () => {
    const e = {};
    if (!f.v.first_name?.trim()) e.first_name = 'Required';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.v.email || '')) e.email = 'Valid email required';
    if (!f.v.joining_date) e.joining_date = 'Required';
    setErrs(e); if (Object.keys(e).length) return;
    const body = { ...f.v };
    ['department_id', 'manager_id'].forEach((k) => { if (body[k] === '') body[k] = null; });
    const r = await run(() => (editing ? api.put(`/employees/${emp.id}`, body) : api.post('/employees', body)), editing ? 'Employee updated' : 'Employee added');
    if (!r) return;
    if (r.tempPassword) setCreated(r.tempPassword); else onSaved();
  };
  if (created) return (
    <Modal title="Employee created" onClose={onSaved} footer={<button className="btn primary" onClick={onSaved}>Done</button>}>
      <div className="alert ok">Login created. Share these credentials securely — the temporary password is shown only once.</div>
      <div className="card card-b mt mono">Email: {f.v.email}<br />Password: <b>{created}</b></div>
    </Modal>
  );
  return (
    <Modal title={editing ? 'Edit employee' : 'Add employee'} onClose={onClose} wide footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save'}</button></>}>
      <div className="form-grid">
        <Input label="First name *" error={errs.first_name} {...f.bind('first_name')} disabled={!hr} /><Input label="Last name" {...f.bind('last_name')} disabled={!hr} />
        <Input label="Email *" type="email" error={errs.email} {...f.bind('email')} disabled={!hr} /><Input label="Phone" {...f.bind('phone')} />
        <Select label="Gender" placeholder="Select" options={['male', 'female', 'other']} {...f.bind('gender')} disabled={!hr} /><Input label="Date of birth" type="date" {...f.bind('dob')} disabled={!hr} />
        {hr && <>
          <Input label="Joining date *" type="date" error={errs.joining_date} {...f.bind('joining_date')} />
          <Select label="Department" placeholder="Select" options={depts.map((d) => ({ value: d.id, label: d.name }))} {...f.bind('department_id')} />
          <Input label="Designation" {...f.bind('designation')} />
          <Select label="Reporting manager" placeholder="None" options={(mgrs.data || []).filter((m) => m.value !== emp?.id)} {...f.bind('manager_id')} />
          <Select label="Employment type" options={['full_time', 'part_time', 'contract', 'intern']} {...f.bind('employment_type')} />
          <Select label="Work mode" options={['office', 'remote', 'hybrid']} {...f.bind('work_mode')} />
          {editing && <Select label="Status" options={['active', 'on_leave', 'inactive', 'terminated']} {...f.bind('status')} />}
        </>}
        <Input full label="Address" {...f.bind('address')} /><Input label="City" {...f.bind('city')} />
        <Input label="Emergency contact" {...f.bind('emergency_name')} /><Input label="Emergency phone" {...f.bind('emergency_phone')} />
        <Input label="Bank name" {...f.bind('bank_name')} /><Input label="Account number" {...f.bind('bank_account')} /><Input label="IFSC" {...f.bind('bank_ifsc')} /><Input label="PAN" {...f.bind('pan')} />
        <Input full label="Skills (comma separated)" {...f.bind('skills')} />
        {!editing && hr && <>
          <Input label="Monthly basic salary (₹)" type="number" min="0" hint="HRA defaults to 40% of basic" {...f.bind('basic')} />
          <div className="field"><label>Login access</label><label className="row"><input type="checkbox" checked={!!f.v.create_login} onChange={(e) => f.set('create_login', e.target.checked)} /> Create a login for this employee</label></div>
          {f.v.create_login && <Select label="Role" options={Object.entries(ROLE_LABEL).map(([value, l]) => ({ value, label: l }))} {...f.bind('role')} />}
        </>}
      </div>
    </Modal>
  );
}

function EmployeeDetail({ id, depts, onClose, onChanged }) {
  const { can, employee: me } = useAuth();
  const toast = useToast();
  const d = useFetch(() => api.get(`/employees/${id}`), [id]);
  const [tab, setTab] = useState('profile');
  const [edit, setEdit] = useState(false);
  const [del, setDel] = useState(false);
  const [salary, setSalary] = useState(false);
  const [run] = useAction();
  const e = d.data;
  const self = e && me?.id === e.id;

  const upload = async (ev) => {
    const file = ev.target.files[0]; if (!file) return;
    const fd = new FormData(); fd.append('file', file); fd.append('kind', 'document');
    await run(() => api.post(`/employees/${id}/docs`, fd), 'Document uploaded'); ev.target.value = ''; d.reload();
  };
  const reset = async () => { const r = await run(() => api.post(`/users/${e.user_id}/reset-password`)); if (r) toast.info(`Temporary password: ${r.tempPassword}`); };

  return (
    <>
      <Modal title="Employee profile" onClose={onClose} wide footer={e && <>
        {can(ADMIN) && <button className="btn danger" onClick={() => setDel(true)}><Trash2 size={15} /> Delete</button>}
        {can(ADMIN) && e.user_id && <button className="btn" onClick={reset}>Reset password</button>}
        {(can(HR) || self) && <button className="btn primary" onClick={() => setEdit(true)}>Edit</button>}
      </>}>
        <Async state={d}>{() => (
          <>
            <div className="row wrap mb"><Avatar name={`${e.first_name} ${e.last_name}`} size="lg" />
              <div className="grow"><h2>{e.first_name} {e.last_name}</h2><div className="muted">{e.designation || '—'} · {e.department || 'No department'}</div>
                <div className="row wrap mt" style={{ marginTop: 6 }}><Badge>{e.status}</Badge><Badge tone="purple">{e.emp_code}</Badge>{e.role && <Badge tone="blue">{ROLE_LABEL[e.role]}</Badge>}<Badge>{e.work_mode}</Badge></div></div></div>
            <Tabs value={tab} onChange={setTab} items={[['profile', 'Profile'], ['docs', `Documents (${e.documents.length})`], ['assets', `Assets (${e.assets.length})`], ...(e.salary !== undefined ? [['salary', 'Salary']] : [])]} />
            <div className="mt">
              {tab === 'profile' && (
                <div className="grid g2 small">
                  <div className="col"><div className="row"><Mail size={15} />{e.email}</div><div className="row"><Phone size={15} />{e.phone || '—'}</div><div className="row"><MapPin size={15} />{[e.address, e.city].filter(Boolean).join(', ') || '—'}</div>
                    <div><span className="muted">Joined:</span> {fdate(e.joining_date)}</div><div><span className="muted">DOB:</span> {fdate(e.dob)}</div><div><span className="muted">Type:</span> {label(e.employment_type)}</div></div>
                  <div className="col"><div><span className="muted">Manager:</span> {e.manager_name || '—'}</div>
                    <div><span className="muted">Direct reports:</span> {e.reports.length ? e.reports.map((r) => r.name).join(', ') : '—'}</div>
                    <div><span className="muted">Emergency:</span> {e.emergency_name ? `${e.emergency_name} (${e.emergency_phone || '—'})` : '—'}</div>
                    {e.skills && <div className="row wrap">{e.skills.split(',').map((s) => <Badge key={s} tone="blue">{s.trim()}</Badge>)}</div>}
                    {e.bank_account !== undefined && <div><span className="muted">Bank:</span> {e.bank_name || '—'} · {e.bank_account || '—'} · {e.bank_ifsc || ''}<br /><span className="muted">PAN:</span> {e.pan || '—'}</div>}</div>
                </div>)}
              {tab === 'docs' && (
                <div className="col">
                  {(can(HR) || self) && <label className="btn" style={{ width: 'fit-content' }}><Upload size={15} /> Upload document<input type="file" hidden onChange={upload} accept=".pdf,.doc,.docx,.png,.jpg,.jpeg,.xlsx,.csv" /></label>}
                  {!e.documents.length && <Empty text="No documents uploaded" />}
                  {e.documents.map((doc) => <div key={doc.id} className="row between card card-b"><div className="row"><FileText size={18} /><div><b className="small">{doc.filename}</b><div className="tiny muted">{fdate(doc.created_at)}</div></div></div>
                    <div className="row"><button className="btn sm" onClick={() => api.openFile(doc.path).catch((x) => toast.err(x.message))}>View</button>{can(HR) && <button className="btn sm danger" onClick={async () => { await run(() => api.del(`/employee-docs/${doc.id}`), 'Removed'); d.reload(); }}>Remove</button>}</div></div>)}
                </div>)}
              {tab === 'assets' && (!e.assets.length ? <Empty icon={Laptop} text="No assets assigned" /> : <div className="col">{e.assets.map((a) => <div key={a.id} className="row between card card-b"><div><b>{a.name}</b><div className="tiny muted">{a.asset_code} · {a.category}</div></div><span className="small muted">since {fdate(a.assigned_on)}</span></div>)}</div>)}
              {tab === 'salary' && (
                <div className="col">
                  {e.salary ? <div className="grid g4"><div><div className="tiny muted">Basic</div><b>{money(e.salary.basic)}</b></div><div><div className="tiny muted">HRA</div><b>{money(e.salary.hra)}</b></div><div><div className="tiny muted">Allowances</div><b>{money(e.salary.allowances)}</b></div><div><div className="tiny muted">Gross / month</div><b>{money(e.salary.basic + e.salary.hra + e.salary.allowances)}</b></div></div> : <Empty text="No salary structure set" />}
                  {e.salary && <div className="tiny muted">Effective from {fdate(e.salary.effective_from)}</div>}
                  {can(FIN) && <button className="btn" style={{ width: 'fit-content' }} onClick={() => setSalary(true)}>Revise salary</button>}
                </div>)}
            </div>
          </>)}</Async>
      </Modal>
      {edit && e && <EmployeeForm emp={e} depts={depts} onClose={() => setEdit(false)} onSaved={() => { setEdit(false); d.reload(); onChanged(); }} />}
      {del && <Confirm danger title="Delete employee" message={`Remove ${e.first_name} ${e.last_name}? Their login is deactivated and the record is archived.`} confirmText="Delete" onClose={() => setDel(false)} onConfirm={async () => { await api.del(`/employees/${id}`); toast.ok('Employee removed'); onChanged(); onClose(); }} />}
      {salary && <SalaryModal emp={e} onClose={() => setSalary(false)} onSaved={() => { setSalary(false); d.reload(); }} />}
    </>
  );
}

function SalaryModal({ emp, onClose, onSaved }) {
  const f = useForm({ basic: emp.salary?.basic || '', hra: emp.salary?.hra || '', allowances: emp.salary?.allowances || 0, effective_from: todayStr() });
  const [run, busy] = useAction();
  return (
    <Modal title={`Revise salary — ${emp.first_name}`} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy} onClick={async () => { if (await run(() => api.put(`/employees/${emp.id}/salary`, f.v), 'Salary revised')) onSaved(); }}>Save</button></>}>
      <div className="form-grid"><Input label="Basic / month (₹)" type="number" min="0" {...f.bind('basic')} /><Input label="HRA / month (₹)" type="number" min="0" hint="Blank = 40% of basic" {...f.bind('hra')} />
        <Input label="Allowances / month (₹)" type="number" min="0" {...f.bind('allowances')} /><Input label="Effective from" type="date" {...f.bind('effective_from')} /></div>
    </Modal>
  );
}

// ---------- organisation chart ----------
export function OrgChart() {
  const d = useFetch(() => api.get('/employees/org-chart'));
  const Node = ({ n }) => (
    <li><div className="node"><Avatar name={n.name} size="sm" /><div><b className="small">{n.name}</b><div className="tiny muted">{n.designation} · {n.department}</div></div></div>
      {n.children.length > 0 && <ul>{n.children.map((c) => <Node key={c.id} n={c} />)}</ul>}</li>
  );
  return (
    <>
      <PageHead title="Organisation chart" sub="Reporting hierarchy" />
      <div className="card card-b org" style={{ overflowX: 'auto' }}><Async state={d} empty={<Empty text="No employees yet" />}>{(roots) => <ul>{roots.map((r) => <Node key={r.id} n={r} />)}</ul>}</Async></div>
    </>
  );
}

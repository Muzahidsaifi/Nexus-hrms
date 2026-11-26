import { useState } from 'react';
import { Plus, Laptop, Undo2, UserPlus, Trash2 } from 'lucide-react';
import { api } from '../api.js';
import { useAuth, HR } from '../auth.jsx';
import { PageHead, useFetch, Async, Badge, Modal, Input, Select, Textarea, useAction, Empty, useForm, Confirm, Kpi, fdate, money, todayStr } from '../ui.jsx';
import { useEmployeeOptions } from './Employees.jsx';

const CATS = ['Laptop', 'Monitor', 'Phone', 'Keyboard/Mouse', 'Furniture', 'ID Card', 'Software License', 'Other'];

export default function Assets() {
  const { can } = useAuth();
  const hr = can(HR);
  const [q, setQ] = useState(''); const [st, setSt] = useState('');
  const [form, setForm] = useState(null); const [assign, setAssign] = useState(null); const [del, setDel] = useState(null); const [req, setReq] = useState(false);
  const d = useFetch(() => api.get('/assets'), []);
  const [run, busy] = useAction();
  const rows = (d.data || []).filter((a) => (!st || a.status === st) && (!q || `${a.name} ${a.asset_code} ${a.serial_no || ''} ${a.assignee_name || ''}`.toLowerCase().includes(q.toLowerCase())));
  const count = (s) => (d.data || []).filter((a) => a.status === s).length;
  const ret = (a) => run(() => api.post(`/assets/${a.id}/return`), 'Asset returned').then(d.reload);
  return (
    <>
      <PageHead title="Assets" sub={hr ? 'Company inventory and assignments' : 'Equipment assigned to you'}>
        {hr ? <button className="btn primary" onClick={() => setForm({})}><Plus size={16} /> Add asset</button> : <button className="btn primary" onClick={() => setReq(true)}>Request equipment</button>}
      </PageHead>
      {hr && <div className="grid g4 mb"><Kpi label="Total" value={(d.data || []).length} icon={Laptop} color="#2563EB" /><Kpi label="Assigned" value={count('assigned')} color="#7C3AED" /><Kpi label="Available" value={count('available')} color="#10B981" /><Kpi label="Maintenance / retired" value={count('maintenance') + count('retired')} color="#F59E0B" /></div>}
      {hr && <div className="row wrap mb"><input className="input" style={{ maxWidth: 260 }} placeholder="Search assets…" value={q} onChange={(e) => setQ(e.target.value)} />
        <select className="select" style={{ maxWidth: 170 }} value={st} onChange={(e) => setSt(e.target.value)}><option value="">All statuses</option>{['available', 'assigned', 'maintenance', 'retired'].map((s) => <option key={s} value={s}>{s}</option>)}</select></div>}
      <div className="card"><Async state={d} empty={<Empty text={hr ? 'No assets yet' : 'No equipment assigned to you'} />}>{() => rows.length ? (
        <div className="table-wrap"><table><thead><tr><th>Asset</th><th className="hide-sm">Category</th><th className="hide-sm">Serial</th><th>Condition</th><th>Status</th><th>Assigned to</th><th className="hide-sm">Value</th><th /></tr></thead>
          <tbody>{rows.map((a) => <tr key={a.id}>
            <td><b>{a.name}</b><div className="tiny muted">{a.asset_code}</div></td><td className="hide-sm">{a.category}</td><td className="hide-sm">{a.serial_no || '—'}</td>
            <td><Badge>{a.condition}</Badge></td><td><Badge>{a.status}</Badge></td>
            <td>{a.assignee_name ? <>{a.assignee_name}<div className="tiny muted">since {fdate(a.assigned_on)}</div></> : '—'}</td><td className="hide-sm">{money(a.value)}</td>
            <td className="right nowrap">
              {hr && a.status === 'available' && <button className="btn sm" onClick={() => setAssign(a)}><UserPlus size={14} /> Assign</button>}
              {a.status === 'assigned' && <button className="btn sm" disabled={busy} onClick={() => ret(a)}><Undo2 size={14} /> Return</button>}
              {hr && <> <button className="btn sm ghost" onClick={() => setForm(a)}>Edit</button><button className="btn sm ghost danger" onClick={() => setDel(a)}><Trash2 size={14} /></button></>}
            </td></tr>)}</tbody></table></div>) : <Empty text="No matching assets" />}</Async></div>
      {form && <AssetForm asset={form} onClose={() => setForm(null)} onSaved={() => { setForm(null); d.reload(); }} />}
      {assign && <AssignAsset asset={assign} onClose={() => setAssign(null)} onSaved={() => { setAssign(null); d.reload(); }} />}
      {req && <RequestAsset onClose={() => setReq(false)} />}
      {del && <Confirm title="Delete asset" message={`Delete ${del.name} (${del.asset_code})?`} danger confirmText="Delete" onClose={() => setDel(null)} onConfirm={async () => { await api.del(`/assets/${del.id}`); d.reload(); }} />}
    </>
  );
}

function AssetForm({ asset, onClose, onSaved }) {
  const edit = !!asset.id;
  const f = useForm({ name: asset.name || '', category: asset.category || 'Laptop', serial_no: asset.serial_no || '', purchase_date: asset.purchase_date || todayStr(), value: asset.value ?? 0, condition: asset.condition || 'new', status: asset.status === 'assigned' ? undefined : asset.status || 'available', notes: asset.notes || '' });
  const [run, busy] = useAction();
  const save = async () => {
    const body = { ...f.v, value: Number(f.v.value) };
    if (!body.serial_no) delete body.serial_no;
    if (edit) { if (asset.status === 'assigned') delete body.status; await api.put(`/assets/${asset.id}`, body); } else { delete body.status; await api.post('/assets', body); }
  };
  return (
    <Modal title={edit ? 'Edit asset' : 'Add asset'} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy} onClick={async () => { if (await run(async () => { await save(); return true; }, 'Asset saved')) onSaved(); }}>Save</button></>}>
      <div className="form-grid">
        <Input full label="Name" {...f.bind('name')} />
        <Select label="Category" options={CATS} {...f.bind('category')} />
        <Input label="Serial no." {...f.bind('serial_no')} />
        <Input label="Purchase date" type="date" {...f.bind('purchase_date')} />
        <Input label="Value (₹)" type="number" min="0" {...f.bind('value')} />
        <Select label="Condition" options={['new', 'excellent', 'good', 'fair', 'poor']} {...f.bind('condition')} />
        {edit && asset.status !== 'assigned' && <Select label="Status" options={['available', 'maintenance', 'retired']} {...f.bind('status')} />}
        <Textarea full label="Notes" {...f.bind('notes')} />
      </div>
    </Modal>
  );
}

function AssignAsset({ asset, onClose, onSaved }) {
  const emps = useEmployeeOptions();
  const f = useForm({ employee_id: '' });
  const [run, busy] = useAction();
  return (
    <Modal title={`Assign ${asset.name}`} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy || !f.v.employee_id} onClick={async () => { if (await run(async () => { await api.post(`/assets/${asset.id}/assign`, { employee_id: Number(f.v.employee_id) }); return true; }, 'Asset assigned')) onSaved(); }}>Assign</button></>}>
      <Select label="Employee" placeholder="Select employee" options={emps.data || []} {...f.bind('employee_id')} />
    </Modal>
  );
}

function RequestAsset({ onClose }) {
  const f = useForm({ category: 'Laptop', reason: '' });
  const [run, busy] = useAction();
  return (
    <Modal title="Request equipment" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy} onClick={async () => { if (await run(async () => { await api.post('/assets/request', f.v); return true; }, 'Request sent to HR')) onClose(); }}>Send request</button></>}>
      <div className="form-grid"><Select full label="Category" options={CATS} {...f.bind('category')} /><Textarea full label="Why do you need it?" {...f.bind('reason')} /></div>
    </Modal>
  );
}

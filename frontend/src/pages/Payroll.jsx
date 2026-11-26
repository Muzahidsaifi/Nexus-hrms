import { useState } from 'react';
import { Plus, Download, FileDown, Play, CheckCircle2, Banknote, Trash2, Check, X, Paperclip } from 'lucide-react';
import { api } from '../api.js';
import { useAuth, FIN } from '../auth.jsx';
import { PageHead, useFetch, Async, Badge, Modal, Input, Select, Textarea, Tabs, useAction, useToast, Empty, fdate, useForm, Confirm, Kpi, money, money2, MONTHS, todayStr, label } from '../ui.jsx';

export default function Payroll() {
  const { can, employee } = useAuth();
  const [tab, setTab] = useState(can(FIN) ? 'runs' : 'mine');
  const tabs = [...(can(FIN) ? [['runs', 'Payroll runs']] : []), ...(employee ? [['mine', 'My payslips']] : [])];
  return (
    <>
      <PageHead title="Payroll" sub={can(FIN) ? 'Generate, review and release salaries' : 'Your payslips'} />
      {tabs.length > 1 && <Tabs value={tab} onChange={setTab} items={tabs} />}
      {tab === 'runs' && can(FIN) ? <Runs /> : <MyPayslips />}
    </>
  );
}

function MyPayslips() {
  const toast = useToast();
  const d = useFetch(() => api.get('/payroll/my-payslips'));
  return (
    <div className="card"><Async state={d} empty={<Empty text="No payslips released yet" />}>{(rows) => (
      <div className="table-wrap"><table><thead><tr><th>Period</th><th>Gross</th><th>Deductions</th><th>Net pay</th><th>Days</th><th>Status</th><th /></tr></thead>
        <tbody>{rows.map((p) => <tr key={p.id}><td><b>{MONTHS[p.month - 1]} {p.year}</b></td><td>{money2(p.gross + p.bonus + p.reimbursements)}</td><td>{money2(p.total_deductions)}</td><td><b style={{ color: '#34d399' }}>{money2(p.net)}</b></td><td>{p.paid_days}/{p.working_days}</td><td><Badge>{p.run_status}</Badge></td>
          <td className="right"><button className="btn sm" onClick={() => api.download(`/payroll/payslips/${p.id}/pdf`, `payslip-${p.year}-${p.month}.pdf`).catch((e) => toast.err(e.message))}><FileDown size={14} /> PDF</button></td></tr>)}</tbody></table></div>)}</Async></div>
  );
}

function Runs() {
  const runs = useFetch(() => api.get('/payroll/runs'));
  const [gen, setGen] = useState(false);
  const [open, setOpen] = useState(null);
  return (
    <>
      <div className="row between"><div /><button className="btn primary" onClick={() => setGen(true)}><Plus size={16} /> Generate payroll</button></div>
      <div className="card"><Async state={runs} empty={<Empty text="No payroll runs yet. Generate your first one." />}>{(rows) => (
        <div className="table-wrap"><table><thead><tr><th>Period</th><th>Employees</th><th>Gross</th><th>Deductions</th><th>Net</th><th>Status</th></tr></thead>
          <tbody>{rows.map((r) => <tr key={r.id} style={{ cursor: 'pointer' }} onClick={() => setOpen(r.id)}><td><b>{MONTHS[r.month - 1]} {r.year}</b></td><td>{r.employees_count}</td><td>{money(r.total_gross)}</td><td>{money(r.total_deductions)}</td><td><b>{money(r.total_net)}</b></td><td><Badge>{r.status}</Badge></td></tr>)}</tbody></table></div>)}</Async></div>
      {gen && <GenerateModal onClose={() => setGen(false)} onDone={(id) => { setGen(false); runs.reload(); setOpen(id); }} />}
      {open && <RunDetail id={open} onClose={() => setOpen(null)} onChanged={runs.reload} />}
    </>
  );
}

function GenerateModal({ onClose, onDone }) {
  const now = new Date();
  const f = useForm({ month: now.getMonth() + 1, year: now.getFullYear() });
  const [run, busy] = useAction();
  return (
    <Modal title="Generate payroll" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy} onClick={async () => { const r = await run(() => api.post('/payroll/runs', { month: +f.v.month, year: +f.v.year }), 'Payroll generated'); if (r) onDone(r.id); }}>{busy ? 'Calculating…' : 'Generate'}</button></>}>
      <div className="form-grid"><Select label="Month" options={MONTHS.map((m, i) => ({ value: i + 1, label: m }))} {...f.bind('month')} /><Input label="Year" type="number" min="2020" max="2100" {...f.bind('year')} /></div>
      <div className="alert info mt small">Computes gross, PF (12% of basic, capped at ₹15,000 wage), ESI, professional tax, TDS estimate and loss-of-pay from attendance and approved unpaid leave. Approved expense claims are added as reimbursements. You can review and add bonuses before approving.</div>
    </Modal>
  );
}

function RunDetail({ id, onClose, onChanged }) {
  const toast = useToast();
  const d = useFetch(() => api.get(`/payroll/runs/${id}`), [id]);
  const [run, busy] = useAction();
  const [confirm, setConfirm] = useState(null);
  const [bonus, setBonus] = useState(null);
  const r = d.data;
  const act = (path, msg) => run(() => api.put(`/payroll/runs/${id}/${path}`), msg).then(() => { d.reload(); onChanged(); });
  return (
    <>
      <Modal title={r ? `Payroll — ${MONTHS[r.month - 1]} ${r.year}` : 'Payroll'} wide onClose={onClose} footer={r && <>
        {r.status === 'draft' && <button className="btn danger" onClick={() => setConfirm('delete')}><Trash2 size={15} /> Delete draft</button>}
        <button className="btn" onClick={() => api.download(`/reports/export?type=payroll&run_id=${id}`, `payroll-${r.year}-${r.month}.csv`).catch((e) => toast.err(e.message))}><Download size={15} /> CSV</button>
        {r.status === 'draft' && <button className="btn primary" disabled={busy} onClick={() => setConfirm('approve')}><CheckCircle2 size={15} /> Approve</button>}
        {r.status === 'approved' && <button className="btn primary" disabled={busy} onClick={() => setConfirm('pay')}><Banknote size={15} /> Mark as paid</button>}</>}>
        <Async state={d}>{() => (
          <>
            <div className="grid g4 mb"><Kpi label="Status" value={<Badge>{r.status}</Badge>} color="#7C3AED" /><Kpi label="Employees" value={r.employees_count} color="#2563EB" /><Kpi label="Gross" value={money(r.total_gross)} color="#06B6D4" /><Kpi label="Net payable" value={money(r.total_net)} color="#10B981" /></div>
            <div className="table-wrap"><table><thead><tr><th>Employee</th><th>Gross</th><th>PF</th><th>ESI</th><th>PT</th><th>TDS</th><th>LOP</th><th>Bonus</th><th>Net</th><th /></tr></thead>
              <tbody>{r.payslips.map((p) => <tr key={p.id}><td><b>{p.name}</b><div className="tiny muted">{p.department} · {p.paid_days}/{p.working_days} days</div></td>
                <td>{money(p.gross)}</td><td>{money(p.pf)}</td><td>{money(p.esi)}</td><td>{money(p.prof_tax)}</td><td>{money(p.tds)}</td><td style={{ color: p.lop_deduction ? '#f87171' : undefined }}>{money(p.lop_deduction)}</td>
                <td>{r.status === 'draft' ? <button className="btn sm ghost" onClick={() => setBonus(p)}>{money(p.bonus)} ✎</button> : money(p.bonus)}</td><td><b>{money(p.net)}</b></td>
                <td><button className="btn sm" title="Download PDF" onClick={() => api.download(`/payroll/payslips/${p.id}/pdf`, `payslip-${p.emp_code}.pdf`).catch((e) => toast.err(e.message))}><FileDown size={14} /></button></td></tr>)}</tbody></table></div>
          </>)}</Async>
      </Modal>
      {confirm === 'approve' && <Confirm title="Approve payroll" message="Approve this payroll? Payslips become visible to employees and the run can no longer be edited." confirmText="Approve" onClose={() => setConfirm(null)} onConfirm={() => act('approve', 'Payroll approved')} />}
      {confirm === 'pay' && <Confirm title="Mark as paid" message="Confirm that salaries have been transferred? Employees will be notified and reimbursements marked as paid." confirmText="Mark paid" onClose={() => setConfirm(null)} onConfirm={() => act('pay', 'Payroll marked as paid')} />}
      {confirm === 'delete' && <Confirm danger title="Delete draft" message="Delete this draft payroll run?" confirmText="Delete" onClose={() => setConfirm(null)} onConfirm={async () => { await api.del(`/payroll/runs/${id}`); onChanged(); onClose(); }} />}
      {bonus && <BonusModal p={bonus} onClose={() => setBonus(null)} onSaved={() => { setBonus(null); d.reload(); onChanged(); }} />}
    </>
  );
}

function BonusModal({ p, onClose, onSaved }) {
  const f = useForm({ bonus: p.bonus, reimbursements: p.reimbursements });
  const [run, busy] = useAction();
  return (
    <Modal title={`Adjust — ${p.name}`} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy} onClick={async () => { if (await run(() => api.put(`/payroll/payslips/${p.id}`, { bonus: +f.v.bonus || 0, reimbursements: +f.v.reimbursements || 0 }), 'Updated')) onSaved(); }}>Save</button></>}>
      <div className="form-grid"><Input label="Bonus / incentive (₹)" type="number" min="0" {...f.bind('bonus')} /><Input label="Reimbursements (₹)" type="number" min="0" {...f.bind('reimbursements')} /></div>
    </Modal>
  );
}

// ---------- expenses ----------
export function Expenses() {
  const { can, employee } = useAuth();
  const [status, setStatus] = useState('');
  const d = useFetch(() => api.get(`/expenses${status ? `?status=${status}` : ''}`), [status]);
  const [add, setAdd] = useState(false);
  const [rej, setRej] = useState(null);
  const [run, busy] = useAction();
  const toast = useToast();
  const decide = (id, act, note) => run(() => api.put(`/expenses/${id}/${act}`, { note }), `Claim ${act === 'approve' ? 'approved' : 'rejected'}`).then(d.reload);
  const total = (d.data || []).filter((x) => x.status === 'pending').reduce((s, x) => s + x.amount, 0);
  return (
    <>
      <PageHead title="Expenses" sub={can(FIN) ? `${money(total)} awaiting approval` : 'Submit and track reimbursement claims'}>{employee && <button className="btn primary" onClick={() => setAdd(true)}><Plus size={16} /> New claim</button>}</PageHead>
      <Tabs value={status} onChange={setStatus} items={[['', 'All'], ['pending', 'Pending'], ['approved', 'Approved'], ['reimbursed', 'Reimbursed'], ['rejected', 'Rejected']]} />
      <div className="card"><Async state={d} empty={<Empty text="No expense claims" />}>{(rows) => (
        <div className="table-wrap"><table><thead><tr>{can(FIN) && <th>Employee</th>}<th>Claim</th><th>Category</th><th>Amount</th><th>Date</th><th>Status</th><th /></tr></thead>
          <tbody>{rows.map((x) => <tr key={x.id}>{can(FIN) && <td>{x.employee_name}</td>}<td><b>{x.title}</b>{x.description && <div className="tiny muted">{x.description}</div>}{x.receipt && <button className="btn sm ghost" onClick={() => api.openFile(x.receipt).catch((e) => toast.err(e.message))}><Paperclip size={12} /> Receipt</button>}</td>
            <td><Badge tone="blue">{x.category}</Badge></td><td><b>{money(x.amount)}</b></td><td>{fdate(x.expense_date)}</td><td><Badge>{x.status}</Badge>{x.decision_note && <div className="tiny muted">{x.decision_note}</div>}</td>
            <td className="right nowrap">
              {can(FIN) && x.status === 'pending' && x.employee_id !== employee?.id && <><button className="btn sm ok" disabled={busy} onClick={() => decide(x.id, 'approve')}><Check size={14} /></button> <button className="btn sm danger" disabled={busy} onClick={() => setRej(x)}><X size={14} /></button></>}
              {x.employee_id === employee?.id && x.status === 'pending' && <button className="btn sm ghost" onClick={async () => { await run(() => api.del(`/expenses/${x.id}`), 'Claim withdrawn'); d.reload(); }}>Withdraw</button>}</td></tr>)}</tbody></table></div>)}</Async></div>
      {add && <ClaimModal onClose={() => setAdd(false)} onSaved={() => { setAdd(false); d.reload(); }} />}
      {rej && <Modal title="Reject claim" onClose={() => setRej(null)} footer={<><button className="btn" onClick={() => setRej(null)}>Back</button><button className="btn danger" onClick={async () => { await decide(rej.id, 'reject', document.getElementById('rn').value); setRej(null); }}>Reject</button></>}><div className="field"><label>Reason</label><textarea id="rn" className="textarea" /></div></Modal>}
    </>
  );
}

function ClaimModal({ onClose, onSaved }) {
  const f = useForm({ title: '', category: 'travel', amount: '', expense_date: todayStr(), description: '' });
  const [file, setFile] = useState(null);
  const [run, busy] = useAction();
  const save = async () => {
    if (!f.v.title.trim()) throw new Error('Give the claim a title');
    if (!(+f.v.amount > 0)) throw new Error('Enter a valid amount');
    let receipt = null;
    if (file) { const fd = new FormData(); fd.append('file', file); receipt = (await api.post('/upload', fd)).filename; }
    await api.post('/expenses', { ...f.v, amount: +f.v.amount, receipt });
  };
  return (
    <Modal title="New expense claim" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy} onClick={async () => { if (await run(async () => { await save(); return true; }, 'Claim submitted')) onSaved(); }}>Submit</button></>}>
      <div className="form-grid"><Input full label="Title" {...f.bind('title')} /><Select label="Category" options={['travel', 'food', 'equipment', 'software', 'training', 'other']} {...f.bind('category')} />
        <Input label="Amount (₹)" type="number" min="1" {...f.bind('amount')} /><Input label="Expense date" type="date" max={todayStr()} {...f.bind('expense_date')} />
        <Input label="Receipt (PDF / image)" type="file" accept=".pdf,.png,.jpg,.jpeg" onChange={(e) => setFile(e.target.files[0] || null)} /><Textarea full label="Description" {...f.bind('description')} /></div>
    </Modal>
  );
}

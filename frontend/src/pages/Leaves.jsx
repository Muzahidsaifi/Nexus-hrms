import { useState } from 'react';
import { Plus, Check, X } from 'lucide-react';
import { api } from '../api.js';
import { useAuth, HR, LEAD } from '../auth.jsx';
import { PageHead, useFetch, Async, Badge, Modal, Input, Select, Textarea, Tabs, useAction, useToast, Empty, fdate, todayStr, useForm, Progress, Avatar, Confirm } from '../ui.jsx';

export default function Leaves() {
  const { can, employee } = useAuth();
  const [tab, setTab] = useState('mine');
  const [apply, setApply] = useState(false);
  const bal = useFetch(() => (employee ? api.get('/leaves/balance') : Promise.resolve([])), [employee?.id]);
  const mine = useFetch(() => api.get('/leaves?scope=mine'), []);
  const [filter, setFilter] = useState('pending');
  const team = useFetch(() => (can(LEAD) ? api.get(`/leaves${filter === 'all' ? '' : `?status=${filter}`}`) : Promise.resolve([])), [filter]);
  const refresh = () => { bal.reload(); mine.reload(); team.reload(); };
  const tabs = [['mine', 'My leaves'], ...(can(LEAD) ? [['approvals', 'Approvals']] : []), ['calendar', 'Calendar']];

  return (
    <>
      <PageHead title="Leave management" sub="Apply, track and approve time off">{employee && <button className="btn primary" onClick={() => setApply(true)}><Plus size={16} /> Apply for leave</button>}</PageHead>
      <Tabs value={tab} onChange={setTab} items={tabs} />
      {tab === 'mine' && (
        <>
          <Async state={bal}>{(list) => <div className="grid g4">{list.filter((b) => b.allocated).map((b) => (
            <div key={b.id} className="card card-b"><div className="row between"><b>{b.name}</b><span className="small muted">{b.remaining} left</span></div><div className="mt"><Progress value={((b.used + b.pending) / b.allocated) * 100} color={b.color} /></div>
              <div className="tiny muted" style={{ marginTop: 6 }}>{b.used} used · {b.pending} pending · {b.allocated} / year</div></div>))}</div>}</Async>
          <div className="card"><Async state={mine} empty={<Empty text="You haven't applied for any leave yet" />}>{(rows) => <LeaveTable rows={rows} onChange={refresh} mine />}</Async></div>
        </>)}
      {tab === 'approvals' && (
        <>
          <Tabs value={filter} onChange={setFilter} items={[['pending', 'Pending'], ['approved', 'Approved'], ['rejected', 'Rejected'], ['all', 'All']]} />
          <div className="card"><Async state={team} empty={<Empty text={`No ${filter === 'all' ? '' : filter} requests`} />}>{(rows) => <LeaveTable rows={rows} onChange={refresh} approver />}</Async></div>
        </>)}
      {tab === 'calendar' && <LeaveCalendar />}
      {apply && <ApplyLeave balances={bal.data || []} onClose={() => setApply(false)} onSaved={() => { setApply(false); refresh(); }} />}
    </>
  );
}

function LeaveTable({ rows, onChange, mine, approver }) {
  const { employee, can } = useAuth();
  const [run, busy] = useAction();
  const [rej, setRej] = useState(null);
  const [cancel, setCancel] = useState(null);
  const decide = (id, act, note) => run(() => api.put(`/leaves/${id}/${act}`, { note }), act === 'approve' ? 'Leave approved' : 'Leave rejected').then(onChange);
  return (
    <>
      <div className="table-wrap"><table>
        <thead><tr>{!mine && <th>Employee</th>}<th>Type</th><th>Dates</th><th>Days</th><th className="hide-sm">Reason</th><th>Status</th><th /></tr></thead>
        <tbody>{rows.map((r) => (
          <tr key={r.id}>
            {!mine && <td><div className="row"><Avatar name={r.employee_name} /><div><b>{r.employee_name}</b><div className="tiny muted">{r.emp_code}</div></div></div></td>}
            <td><span style={{ color: r.color, fontWeight: 700 }}>●</span> {r.type_name}</td><td className="nowrap">{fdate(r.from_date)}{r.to_date !== r.from_date && ` → ${fdate(r.to_date)}`}</td><td>{r.days}</td>
            <td className="hide-sm" style={{ maxWidth: 220 }}><div className="ellipsis">{r.reason}</div>{r.decision_note && <div className="tiny muted ellipsis">Note: {r.decision_note}</div>}</td>
            <td><Badge>{r.status}</Badge>{r.decided_by_name && <div className="tiny muted">by {r.decided_by_name}</div>}</td>
            <td className="right nowrap">
              {approver && r.status === 'pending' && r.employee_id !== employee?.id && <div className="row" style={{ justifyContent: 'flex-end' }}>
                <button className="btn sm ok" disabled={busy || (!can(HR) && r.days > 5)} title={!can(HR) && r.days > 5 ? 'Over 5 days needs HR approval' : ''} onClick={() => decide(r.id, 'approve')}><Check size={14} /> Approve</button>
                <button className="btn sm danger" disabled={busy || (!can(HR) && r.days > 5)} onClick={() => setRej(r)}><X size={14} /> Reject</button></div>}
              {(r.status === 'pending' || (r.status === 'approved' && r.from_date > todayStr())) && r.employee_id === employee?.id && <button className="btn sm ghost" onClick={() => setCancel(r)}>Cancel</button>}
            </td>
          </tr>))}</tbody></table></div>
      {rej && <RejectModal onClose={() => setRej(null)} onSubmit={async (note) => { await decide(rej.id, 'reject', note); setRej(null); }} />}
      {cancel && <Confirm title="Cancel leave" message="Cancel this leave request? Your balance will be restored." confirmText="Cancel leave" danger onClose={() => setCancel(null)} onConfirm={async () => { await api.put(`/leaves/${cancel.id}/cancel`); onChange(); }} />}
    </>
  );
}

function RejectModal({ onClose, onSubmit }) {
  const [note, setNote] = useState('');
  return <Modal title="Reject leave request" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Back</button><button className="btn danger" onClick={() => onSubmit(note)}>Reject</button></>}><Textarea label="Reason (shown to the employee)" value={note} onChange={(e) => setNote(e.target.value)} /></Modal>;
}

function ApplyLeave({ balances, onClose, onSaved }) {
  const types = useFetch(() => api.get('/leave-types'));
  const f = useForm({ leave_type_id: '', from_date: todayStr(), to_date: todayStr(), reason: '', half_day: false });
  const [run, busy] = useAction();
  const bal = balances.find((b) => String(b.id) === String(f.v.leave_type_id));
  const save = async () => {
    if (!f.v.leave_type_id) throw new Error('Choose a leave type');
    if (f.v.to_date < f.v.from_date) throw new Error('End date cannot be before start date');
    if ((f.v.reason || '').trim().length < 3) throw new Error('Please add a reason');
    await api.post('/leaves', { ...f.v, half_day: f.v.half_day && f.v.from_date === f.v.to_date });
  };
  return (
    <Modal title="Apply for leave" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy} onClick={async () => { if (await run(async () => { await save(); return true; }, 'Leave request submitted')) onSaved(); }}>Submit</button></>}>
      <div className="form-grid">
        <Select full label="Leave type" placeholder="Select type" options={(types.data || []).map((t) => ({ value: t.id, label: t.name }))} {...f.bind('leave_type_id')} />
        {bal?.allocated > 0 && <div className="full alert info">Balance: <b>{bal.remaining}</b> day(s) remaining of {bal.allocated}</div>}
        <Input label="From" type="date" {...f.bind('from_date')} onChange={(e) => { f.set('from_date', e.target.value); if (f.v.to_date < e.target.value) f.set('to_date', e.target.value); }} />
        <Input label="To" type="date" min={f.v.from_date} {...f.bind('to_date')} />
        {f.v.from_date === f.v.to_date && <label className="row full"><input type="checkbox" checked={f.v.half_day} onChange={(e) => f.set('half_day', e.target.checked)} /> Half day</label>}
        <Textarea full label="Reason" {...f.bind('reason')} />
        <div className="full tiny muted">Weekends and company holidays are excluded automatically. Requests over 5 working days require HR approval.</div>
      </div>
    </Modal>
  );
}

function LeaveCalendar() {
  const [month, setMonth] = useState(todayStr().slice(0, 7));
  const d = useFetch(() => api.get(`/leaves/calendar?month=${month}`), [month]);
  const [y, m] = month.split('-').map(Number);
  const first = new Date(y, m - 1, 1).getDay(); const days = new Date(y, m, 0).getDate();
  const cells = [...Array(first).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)];
  const key = (day) => `${month}-${String(day).padStart(2, '0')}`;
  return (
    <div className="card"><div className="card-h"><h3>{new Date(y, m - 1).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })}</h3><input className="input" type="month" style={{ width: 170 }} value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} /></div>
      <div className="card-b"><Async state={d}>{(x) => (
        <div className="cal">{['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((h) => <div key={h} className="h">{h}</div>)}
          {cells.map((day, i) => {
            if (!day) return <div key={i} />;
            const k = key(day); const wk = [0, 6].includes(new Date(y, m - 1, day).getDay());
            return <div key={i} className={`d ${k === todayStr() ? 'today' : ''} ${wk ? 'off' : ''}`}><b>{day}</b>
              {x.holidays.filter((h) => h.date === k).map((h) => <span key={h.id} className="pill" style={{ background: '#7C3AED' }}>🎉 {h.name}</span>)}
              {x.leaves.filter((l) => l.from_date <= k && l.to_date >= k).slice(0, 2).map((l, j) => <span key={j} className="pill" style={{ background: l.color }} title={`${l.employee_name} — ${l.type_name}`}>{l.employee_name.split(' ')[0]}</span>)}
              {x.leaves.filter((l) => l.from_date <= k && l.to_date >= k).length > 2 && <span className="tiny muted">+{x.leaves.filter((l) => l.from_date <= k && l.to_date >= k).length - 2}</span>}</div>;
          })}</div>)}</Async></div></div>
  );
}

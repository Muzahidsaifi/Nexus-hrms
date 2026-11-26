import { useState } from 'react';
import { Download, PencilLine } from 'lucide-react';
import { api } from '../api.js';
import { useAuth, HR, LEAD } from '../auth.jsx';
import { PageHead, useFetch, Async, Avatar, Badge, Modal, Input, Select, Tabs, Kpi, useAction, useToast, Empty, fdate, todayStr, useForm } from '../ui.jsx';
import { useEmployeeOptions } from './Employees.jsx';

const ym = (d = new Date()) => d.toLocaleDateString('en-CA').slice(0, 7);

export default function Attendance() {
  const { can, employee } = useAuth();
  const toast = useToast();
  const [tab, setTab] = useState('mine');
  const [month, setMonth] = useState(ym());
  const [manual, setManual] = useState(false);
  const from = `${month}-01`;
  const last = new Date(+month.slice(0, 4), +month.slice(5, 7), 0).getDate();
  const to = `${month}-${String(last).padStart(2, '0')}`;
  const mine = useFetch(() => (employee ? api.get(`/attendance?employee_id=${employee.id}&from=${from}&to=${to}&limit=200`) : Promise.resolve([])), [month, employee?.id]);
  const summary = useFetch(() => api.get(`/attendance/summary?month=${month}`), [month]);
  const today = useFetch(() => (can(LEAD) ? api.get('/attendance/today-all') : Promise.resolve([])), []);
  const tabs = [['mine', 'My attendance'], ...(can(LEAD) ? [['team', 'Today'], ['summary', 'Monthly summary']] : [])];

  const exportIt = (fmt) => api.download(`/reports/export?type=attendance&from=${from}&to=${to}&format=${fmt}`, `attendance-${month}.${fmt}`).catch((e) => toast.err(e.message));

  const stats = (rows) => ({ present: rows.filter((r) => ['present', 'half_day'].includes(r.status)).length, late: rows.filter((r) => r.is_late).length, hours: rows.reduce((s, r) => s + (r.hours || 0), 0).toFixed(1), leave: rows.filter((r) => r.status === 'on_leave').length });

  return (
    <>
      <PageHead title="Attendance" sub="Clock in from the dashboard; review your records here">
        <input className="input" type="month" style={{ width: 170 }} value={month} max={ym()} onChange={(e) => e.target.value && setMonth(e.target.value)} aria-label="Month" />
        {can(HR) && <><button className="btn" onClick={() => exportIt('csv')}><Download size={15} /> CSV</button><button className="btn" onClick={() => exportIt('pdf')}><Download size={15} /> PDF</button><button className="btn primary" onClick={() => setManual(true)}><PencilLine size={15} /> Manual entry</button></>}
      </PageHead>
      <Tabs value={tab} onChange={setTab} items={tabs} />
      {tab === 'mine' && (
        <Async state={mine}>{(rows) => { const s = stats(rows); return (
          <>
            <div className="grid g4"><Kpi label="Days present" value={s.present} color="#10B981" /><Kpi label="Late marks" value={s.late} color="#F59E0B" /><Kpi label="Hours worked" value={s.hours} color="#2563EB" /><Kpi label="Leave days" value={s.leave} color="#7C3AED" /></div>
            <div className="card">{!rows.length ? <Empty text="No attendance records for this month" /> : <div className="table-wrap"><table><thead><tr><th>Date</th><th>Status</th><th>In</th><th>Out</th><th>Hours</th><th className="hide-sm">Overtime</th><th className="hide-sm">Source</th></tr></thead>
              <tbody>{rows.map((r) => <tr key={r.id}><td>{fdate(r.date)}</td><td><Badge>{r.status}</Badge> {r.is_late ? <Badge tone="amber">late</Badge> : null}</td><td>{r.check_in || '—'}</td><td>{r.check_out || '—'}</td><td>{r.hours || '—'}</td><td className="hide-sm">{r.overtime || '—'}</td><td className="hide-sm">{r.source}</td></tr>)}</tbody></table></div>}</div>
          </>); }}</Async>)}
      {tab === 'team' && (
        <div className="card"><Async state={today} empty={<Empty text="No team members" />}>{(rows) => (
          <div className="table-wrap"><table><thead><tr><th>Employee</th><th>Status</th><th>In</th><th>Out</th></tr></thead>
            <tbody>{rows.map((r) => <tr key={r.id}><td><div className="row"><Avatar name={r.name} /><div><b>{r.name}</b><div className="tiny muted">{r.designation}</div></div></div></td>
              <td>{r.status ? <><Badge>{r.status}</Badge> {r.is_late ? <Badge tone="amber">late</Badge> : null}</> : <Badge tone="red">not in</Badge>}</td><td>{r.check_in || '—'}</td><td>{r.check_out || '—'}</td></tr>)}</tbody></table></div>)}</Async></div>)}
      {tab === 'summary' && (
        <div className="card"><Async state={summary}>{(s) => (
          <>
            <div className="card-h"><h3>{month} · {s.working_days} working days</h3></div>
            <div className="table-wrap"><table><thead><tr><th>Employee</th><th>Present</th><th>Half days</th><th>Leave</th><th>Absent</th><th>Late</th><th>Hours</th><th className="hide-sm">Overtime</th></tr></thead>
              <tbody>{s.data.map((r) => <tr key={r.id}><td><b>{r.name}</b><div className="tiny muted">{r.emp_code}</div></td><td>{r.present}</td><td>{r.half_days}</td><td>{r.leave_days}</td><td style={{ color: r.absent ? '#f87171' : undefined }}>{r.absent}</td><td>{r.late}</td><td>{r.hours}</td><td className="hide-sm">{r.overtime}</td></tr>)}</tbody></table></div>
          </>)}</Async></div>)}
      {manual && <ManualEntry onClose={() => setManual(false)} onSaved={() => { setManual(false); summary.reload(); mine.reload(); today.reload(); }} />}
    </>
  );
}

function ManualEntry({ onClose, onSaved }) {
  const emps = useEmployeeOptions();
  const f = useForm({ employee_id: '', date: todayStr(), status: 'present', check_in: '09:00', check_out: '18:00', notes: '' });
  const [run, busy] = useAction();
  const save = async () => {
    if (!f.v.employee_id) throw new Error('Choose an employee');
    const b = { ...f.v }; if (b.status === 'absent' || b.status === 'on_leave') { b.check_in = ''; b.check_out = ''; }
    await api.post('/attendance', b);
  };
  return (
    <Modal title="Manual attendance entry" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy} onClick={async () => { if (await run(async () => { await save(); return true; }, 'Attendance saved')) onSaved(); }}>Save</button></>}>
      <div className="form-grid">
        <Select full label="Employee" placeholder="Select employee" options={emps.data || []} {...f.bind('employee_id')} />
        <Input label="Date" type="date" max={todayStr()} {...f.bind('date')} /><Select label="Status" options={['present', 'half_day', 'absent', 'on_leave']} {...f.bind('status')} />
        <Input label="Check in" type="time" {...f.bind('check_in')} /><Input label="Check out" type="time" {...f.bind('check_out')} />
        <Input full label="Notes" {...f.bind('notes')} />
      </div>
    </Modal>
  );
}

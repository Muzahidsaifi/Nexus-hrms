import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ResponsiveContainer, BarChart, Bar, LineChart, Line, PieChart, Pie, Cell, XAxis, YAxis, Tooltip, CartesianGrid, AreaChart, Area } from 'recharts';
import { Users, UserCheck, CalendarOff, UserX, Briefcase, Wallet, Clock, LogIn, LogOut, Cake, PartyPopper, Megaphone, Sparkles, ListChecks, Target, GraduationCap, Inbox } from 'lucide-react';
import { api } from '../api.js';
import { useAuth, HR, FIN } from '../auth.jsx';
import { Kpi, useFetch, Async, Badge, Avatar, fdate, fdt, money, useAction, Progress, ago, label } from '../ui.jsx';

export const PALETTE = ['#2563EB', '#7C3AED', '#06B6D4', '#10B981', '#F59E0B', '#EC4899', '#8B5CF6', '#14B8A6'];
export const axis = { tick: { fill: '#94a3b8', fontSize: 11 }, stroke: 'rgba(148,163,184,.25)' };
export const tip = { contentStyle: { background: '#111827', border: '1px solid rgba(255,255,255,.15)', borderRadius: 10, color: '#f8fafc', fontSize: 12 }, labelStyle: { color: '#94a3b8' }, cursor: { fill: 'rgba(148,163,184,.08)' } };

function ClockCard() {
  const { employee } = useAuth();
  const [rec, setRec] = useState(undefined);
  const [now, setNow] = useState(new Date());
  const [run, busy] = useAction();
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 1000); return () => clearInterval(t); }, []);
  useEffect(() => { if (employee) api.get('/attendance/today').then(setRec).catch(() => setRec(null)); }, [employee]);
  if (!employee) return null;

  const geo = () => new Promise((res) => {
    if (!navigator.geolocation) return res({});
    navigator.geolocation.getCurrentPosition((p) => res({ lat: +p.coords.latitude.toFixed(5), lng: +p.coords.longitude.toFixed(5) }), () => res({}), { timeout: 4000, maximumAge: 60000 });
  });
  const clockIn = () => run(async () => setRec(await api.post('/attendance/clock-in', { ...(await geo()), source: 'web' })), 'Clocked in. Have a great day!');
  const clockOut = () => run(async () => setRec(await api.post('/attendance/clock-out')), 'Clocked out. See you tomorrow!');
  const state = !rec?.check_in ? 'out' : !rec.check_out ? 'in' : 'done';
  return (
    <div className="card card-b row between wrap" style={{ background: 'linear-gradient(120deg, rgba(37,99,235,.22), rgba(124,58,237,.18))' }}>
      <div>
        <div className="muted small">{now.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}</div>
        <div style={{ fontSize: 34, fontWeight: 800, letterSpacing: '-.03em' }}>{now.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</div>
        <div className="small muted">
          {state === 'out' && 'You have not clocked in yet'}
          {state === 'in' && <>Clocked in at <b>{rec.check_in}</b> {rec.is_late ? <Badge tone="amber">late</Badge> : null}</>}
          {state === 'done' && <>Worked <b>{rec.hours}h</b> · {rec.check_in} → {rec.check_out}</>}
        </div>
      </div>
      {state === 'out' && <button className="btn primary" style={{ padding: '12px 24px' }} disabled={busy || rec === undefined} onClick={clockIn}><LogIn size={18} /> Clock in</button>}
      {state === 'in' && <button className="btn danger" style={{ padding: '12px 24px' }} disabled={busy} onClick={clockOut}><LogOut size={18} /> Clock out</button>}
      {state === 'done' && <Badge tone="green">Day complete ✓</Badge>}
    </div>
  );
}

export default function Dashboard() {
  const { user, can } = useAuth();
  const d = useFetch(() => api.get('/dashboard'));
  const insights = useFetch(() => (can(...HR, 'finance_manager') ? api.get('/insights') : Promise.resolve([])), []);
  const h = new Date().getHours();
  return (
    <>
      <div className="page-head"><div><h1>{h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'}, {user.name.split(' ')[0]} 👋</h1><p>Here's what's happening today.</p></div></div>
      <ClockCard />
      <Async state={d}>
        {(x) => (
          <>
            {x.kpis && (
              <div className="grid g4">
                <Kpi label="Employees" value={x.kpis.employees} icon={Users} color="#2563EB" sub={`${x.kpis.open_jobs} open jobs`} />
                <Kpi label="Present today" value={x.kpis.present} icon={UserCheck} color="#10B981" sub={`${x.kpis.absent} not in yet`} />
                <Kpi label="On leave" value={x.kpis.on_leave} icon={CalendarOff} color="#F59E0B" sub={`${x.kpis.pending_leaves} requests pending`} />
                {can(...FIN) ? <Kpi label={`Payroll ${x.kpis.last_payroll_period || ''}`} value={x.kpis.last_payroll ? money(x.kpis.last_payroll) : '—'} icon={Wallet} color="#7C3AED" sub={`${x.kpis.pending_expenses} expense claims pending`} />
                  : <Kpi label="Active candidates" value={x.kpis.candidates} icon={Briefcase} color="#7C3AED" sub={`${x.kpis.open_jobs} open jobs`} />}
              </div>
            )}
            {x.my && (
              <div className="grid g4">
                <Kpi label="My open tasks" value={x.my.open_tasks} icon={ListChecks} color="#06B6D4" />
                <Kpi label="Goal progress" value={`${x.my.goals.avg}%`} icon={Target} color="#EC4899" sub={`${x.my.goals.total} active goals`} />
                <Kpi label="Courses in progress" value={x.my.courses} icon={GraduationCap} color="#14B8A6" />
                <Link to="/leaves"><Kpi label="Waiting on you" value={x.my.pending_approvals} icon={Inbox} color="#F59E0B" sub={`${x.my.my_pending_leaves} of your leave requests pending`} /></Link>
              </div>
            )}
            {x.charts && (
              <>
                <div className="grid g-main">
                  <div className="card"><div className="card-h"><h3>Attendance — last 7 days</h3></div><div className="card-b" style={{ height: 270 }}>
                    <ResponsiveContainer><BarChart data={x.charts.attendance7}><CartesianGrid vertical={false} stroke="rgba(148,163,184,.12)" /><XAxis dataKey="label" {...axis} /><YAxis allowDecimals={false} {...axis} /><Tooltip {...tip} />
                      <Bar dataKey="present" name="Present" fill="#2563EB" radius={[5, 5, 0, 0]} /><Bar dataKey="late" name="Late" fill="#F59E0B" radius={[5, 5, 0, 0]} /></BarChart></ResponsiveContainer></div></div>
                  <div className="card"><div className="card-h"><h3>By department</h3></div><div className="card-b" style={{ height: 270 }}>
                    <ResponsiveContainer><PieChart><Pie data={x.charts.departments} dataKey="value" nameKey="name" innerRadius={55} outerRadius={85} paddingAngle={3} stroke="none">{x.charts.departments.map((_, i) => <Cell key={i} fill={PALETTE[i % 8]} />)}</Pie><Tooltip {...tip} /></PieChart></ResponsiveContainer>
                    <div className="row wrap tiny" style={{ justifyContent: 'center' }}>{x.charts.departments.map((c, i) => <span key={c.name}><i style={{ display: 'inline-block', width: 8, height: 8, borderRadius: 2, background: PALETTE[i % 8], marginRight: 4 }} />{c.name} ({c.value})</span>)}</div></div></div>
                </div>
                <div className="grid g2">
                  <div className="card"><div className="card-h"><h3>Headcount growth</h3></div><div className="card-b" style={{ height: 220 }}>
                    <ResponsiveContainer><AreaChart data={x.charts.joiners}><defs><linearGradient id="hg" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#7C3AED" stopOpacity={0.5} /><stop offset="100%" stopColor="#7C3AED" stopOpacity={0} /></linearGradient></defs>
                      <CartesianGrid vertical={false} stroke="rgba(148,163,184,.12)" /><XAxis dataKey="label" {...axis} /><YAxis allowDecimals={false} {...axis} domain={['dataMin - 1', 'dataMax + 1']} /><Tooltip {...tip} /><Area dataKey="headcount" name="Headcount" stroke="#7C3AED" fill="url(#hg)" strokeWidth={2} /></AreaChart></ResponsiveContainer></div></div>
                  <div className="card"><div className="card-h"><h3>Hiring funnel</h3></div><div className="card-b" style={{ height: 220 }}>
                    <ResponsiveContainer><BarChart data={x.charts.funnel} layout="vertical"><CartesianGrid horizontal={false} stroke="rgba(148,163,184,.12)" /><XAxis type="number" allowDecimals={false} {...axis} /><YAxis type="category" dataKey="stage" width={72} {...axis} /><Tooltip {...tip} />
                      <Bar dataKey="count" name="Candidates" radius={[0, 5, 5, 0]}>{x.charts.funnel.map((_, i) => <Cell key={i} fill={PALETTE[i]} />)}</Bar></BarChart></ResponsiveContainer></div></div>
                </div>
              </>
            )}
            {x.my?.leave_balance?.length > 0 && (
              <div className="card"><div className="card-h"><h3>My leave balance</h3><Link to="/leaves" className="btn sm">Apply for leave</Link></div>
                <div className="card-b grid g4">{x.my.leave_balance.map((l) => (
                  <div key={l.name}><div className="row between small"><span>{l.name}</span><b>{l.days_per_year - l.used} left</b></div><Progress value={(l.used / l.days_per_year) * 100} color={l.color} /><div className="tiny muted">{l.used} of {l.days_per_year} used</div></div>))}</div></div>
            )}
            <div className="grid g3">
              <div className="card"><div className="card-h"><h3><Cake size={15} style={{ verticalAlign: -2 }} /> Birthdays</h3></div><div className="card-b col">
                {!x.birthdays.length && <span className="muted">None in the next 30 days</span>}
                {x.birthdays.map((b) => <div key={b.id} className="row"><Avatar name={b.name} /><div className="grow"><b>{b.name}</b></div><Badge tone={b.in_days === 0 ? 'green' : 'blue'}>{b.in_days === 0 ? 'Today 🎂' : `in ${b.in_days}d`}</Badge></div>)}</div></div>
              <div className="card"><div className="card-h"><h3><PartyPopper size={15} style={{ verticalAlign: -2 }} /> Upcoming holidays</h3></div><div className="card-b col">
                {!x.holidays.length && <span className="muted">No upcoming holidays</span>}
                {x.holidays.map((hd) => <div key={hd.id} className="row between"><b>{hd.name}</b><span className="muted small">{fdate(hd.date)}</span></div>)}</div></div>
              <div className="card"><div className="card-h"><h3><Megaphone size={15} style={{ verticalAlign: -2 }} /> Announcements</h3><Link to="/company" className="tiny" style={{ color: '#60a5fa' }}>All</Link></div><div className="card-b col">
                {!x.announcements.length && <span className="muted">No announcements</span>}
                {x.announcements.map((a) => <div key={a.id}><div className="row between"><b className="small">{a.title}</b><Badge>{a.kind}</Badge></div><div className="tiny muted">{a.body.slice(0, 90)}{a.body.length > 90 ? '…' : ''}</div></div>)}</div></div>
            </div>
            {can(...HR, 'finance_manager') && (
              <div className="grid g2">
                <div className="card"><div className="card-h"><h3><Sparkles size={15} style={{ verticalAlign: -2 }} /> Smart insights</h3><Badge tone="purple">rule-based</Badge></div><div className="card-b col">
                  <Async state={insights}>{(list) => !list.length ? <span className="muted">No issues detected 🎉</span> : list.slice(0, 6).map((i, k) => (
                    <div key={k} className="row" style={{ alignItems: 'flex-start' }}><Badge tone={i.severity === 'high' ? 'red' : i.severity === 'medium' ? 'amber' : 'blue'}>{i.type}</Badge><div><b className="small">{i.title}</b><div className="tiny muted">{i.detail}</div></div></div>))}</Async></div></div>
                {x.activity?.length > 0 && <div className="card"><div className="card-h"><h3>Recent activity</h3></div><div className="card-b col">{x.activity.map((a) => (
                  <div key={a.id} className="row between small"><span><b>{a.user_name || 'System'}</b> {label(a.action)} {a.resource}{a.details ? ` · ${a.details.slice(0, 30)}` : ''}</span><span className="tiny muted nowrap">{ago(a.created_at)}</span></div>))}</div></div>}
              </div>
            )}
          </>
        )}
      </Async>
    </>
  );
}

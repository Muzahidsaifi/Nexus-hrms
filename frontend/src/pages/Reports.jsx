import { useState } from 'react';
import { ResponsiveContainer, BarChart, Bar, LineChart, Line, PieChart, Pie, Cell, XAxis, YAxis, Tooltip, CartesianGrid, Legend } from 'recharts';
import { Download, FileText, Sparkles } from 'lucide-react';
import { api } from '../api.js';
import { useAuth, HR, FIN, REC } from '../auth.jsx';
import { PageHead, useFetch, Async, Badge, Tabs, Kpi, useAction, Empty, money, label } from '../ui.jsx';
import { PALETTE, axis, tip } from './Dashboard.jsx';

const EXPORTS = [
  ['employees', 'Employee directory', HR], ['attendance', 'Attendance (last 30 days)', HR], ['leaves', 'Leave requests', HR],
  ['payroll', 'Payroll (latest run)', FIN], ['recruitment', 'Recruitment pipeline', REC], ['expenses', 'Expense claims', FIN],
];

const Pie1 = ({ data }) => (
  <ResponsiveContainer width="100%" height={230}><PieChart><Pie data={data} dataKey="value" nameKey="name" innerRadius={50} outerRadius={85} paddingAngle={2}>{data.map((d, i) => <Cell key={i} fill={d.color || PALETTE[i % PALETTE.length]} />)}</Pie><Tooltip {...tip} /><Legend wrapperStyle={{ fontSize: 12 }} /></PieChart></ResponsiveContainer>
);
const Bars = ({ data, x = 'name', y = 'value', fmt, color = '#2563EB' }) => (
  <ResponsiveContainer width="100%" height={230}><BarChart data={data}><CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,.15)" /><XAxis dataKey={x} {...axis} /><YAxis {...axis} tickFormatter={fmt} width={fmt ? 56 : 32} /><Tooltip {...tip} formatter={fmt ? (v) => fmt(v) : undefined} /><Bar dataKey={y} fill={color} radius={[6, 6, 0, 0]} /></BarChart></ResponsiveContainer>
);

export default function Reports() {
  const { can } = useAuth();
  const [tab, setTab] = useState('analytics');
  const a = useFetch(() => api.get('/analytics'), []);
  const ins = useFetch(() => (can(HR, 'finance_manager') ? api.get('/insights') : Promise.resolve([])), []);
  const [run, busy] = useAction();
  const dl = (type, format) => run(() => api.download(`/reports/export?type=${type}&format=${format}`, `${type}.${format}`), 'Download started');
  const allowed = EXPORTS.filter(([, , roles]) => can(roles));
  return (
    <>
      <PageHead title="Reports & analytics" sub="Workforce insights and data exports" />
      <Tabs value={tab} onChange={setTab} items={[['analytics', 'Analytics'], ['insights', 'AI insights'], ['export', 'Export data']]} />
      {tab === 'analytics' && <Async state={a}>{(x) => (
        <>
          <div className="grid g4 mb"><Kpi label="Headcount" value={x.headcount} color="#2563EB" /><Kpi label="Attrition (YTD)" value={`${x.attrition_rate}%`} color="#EF4444" /><Kpi label="Avg candidate score" value={x.recruitment.avg_score} color="#7C3AED" /><Kpi label="Open pipeline" value={x.recruitment.funnel.filter((f) => !['hired', 'rejected'].includes(f.stage)).reduce((s, f) => s + f.count, 0)} color="#06B6D4" /></div>
          <div className="grid g2">
            <div className="card"><div className="card-h"><h3>Gender mix</h3></div><div className="card-b"><Pie1 data={x.gender.map((g) => ({ ...g, name: label(g.name) }))} /></div></div>
            <div className="card"><div className="card-h"><h3>Employment type</h3></div><div className="card-b"><Pie1 data={x.employment_type.map((g) => ({ ...g, name: label(g.name) }))} /></div></div>
            <div className="card"><div className="card-h"><h3>Tenure</h3></div><div className="card-b"><Bars data={x.tenure} color="#06B6D4" /></div></div>
            <div className="card"><div className="card-h"><h3>Approved leave days by type</h3></div><div className="card-b"><Pie1 data={x.leave_by_type.filter((l) => l.value > 0)} /></div></div>
            <div className="card"><div className="card-h"><h3>Performance ratings</h3></div><div className="card-b">{x.ratings.length ? <Bars data={x.ratings} x="rating" color="#10B981" /> : <Empty text="No ratings yet" />}</div></div>
            <div className="card"><div className="card-h"><h3>Hiring funnel</h3></div><div className="card-b"><Bars data={x.recruitment.funnel} x="stage" y="count" color="#7C3AED" /></div></div>
            <div className="card"><div className="card-h"><h3>Candidate sources</h3></div><div className="card-b">{x.recruitment.sources.length ? <Pie1 data={x.recruitment.sources} /> : <Empty text="No candidates" />}</div></div>
            {x.salary_by_dept && <div className="card"><div className="card-h"><h3>Average monthly pay by department</h3></div><div className="card-b"><Bars data={x.salary_by_dept} fmt={money} color="#F59E0B" /></div></div>}
            {x.payroll_trend && <div className="card" style={{ gridColumn: '1 / -1' }}><div className="card-h"><h3>Payroll trend</h3></div><div className="card-b">{x.payroll_trend.length ? <ResponsiveContainer width="100%" height={260}><LineChart data={x.payroll_trend}><CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,.15)" /><XAxis dataKey="label" {...axis} /><YAxis {...axis} tickFormatter={money} width={70} /><Tooltip {...tip} formatter={(v) => money(v)} /><Legend wrapperStyle={{ fontSize: 12 }} /><Line dataKey="total_gross" name="Gross" stroke="#2563EB" strokeWidth={2} /><Line dataKey="total_net" name="Net" stroke="#10B981" strokeWidth={2} /><Line dataKey="total_deductions" name="Deductions" stroke="#EF4444" strokeWidth={2} /></LineChart></ResponsiveContainer> : <Empty text="No payroll runs yet" />}</div></div>}
          </div>
        </>)}</Async>}
      {tab === 'insights' && (can(HR, 'finance_manager') ? <div className="card"><div className="card-h"><h3><Sparkles size={16} /> Automated insights</h3><span className="tiny muted">Rule-based heuristics over live data</span></div>
        <Async state={ins} empty={<Empty text="All clear — nothing needs attention" />}>{(rows) => <div className="card-b">{rows.map((r, i) => <div key={i} className="row" style={{ padding: '10px 0', borderBottom: '1px solid var(--border)', alignItems: 'flex-start' }}><Badge>{r.severity}</Badge><div><b>{r.title}</b> <span className="tiny muted">· {r.type}</span><div className="small muted">{r.detail}</div></div></div>)}</div>}</Async></div>
        : <div className="card"><Empty text="Insights are available to HR and Finance" /></div>)}
      {tab === 'export' && <div className="grid g3">{allowed.map(([k, name]) => <div key={k} className="card card-b"><div className="row"><FileText size={18} /><b>{name}</b></div><div className="row wrap mt">{['csv', 'pdf', 'json'].map((f) => <button key={f} className="btn sm" disabled={busy} onClick={() => dl(k, f)}><Download size={14} /> {f.toUpperCase()}</button>)}</div></div>)}</div>}
    </>
  );
}

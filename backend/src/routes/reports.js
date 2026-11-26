// Dashboard, analytics + rule-based insights, CSV/PDF exports
const router = require('express').Router();
const PDFDocument = require('pdfkit');
const L = require('../lib');
const { db, wrap, HR, FIN, REC, allow, bad, HttpError } = L;

const ACTIVE = "e.deleted_at IS NULL AND e.status='active'";

router.get('/dashboard', L.auth, wrap(async (req, res) => {
  const today = L.today();
  const isHR = HR.includes(req.user.role);
  const me = req.user.employee?.id;
  const out = { role: req.user.role, today };

  if (isHR || FIN.includes(req.user.role) || req.user.role === 'team_lead') {
    const total = db.prepare(`SELECT COUNT(*) c FROM employees e WHERE ${ACTIVE}`).get().c;
    const present = db.prepare(`SELECT COUNT(*) c FROM attendance WHERE date=? AND status IN ('present','half_day')`).get(today).c;
    const onLeave = db.prepare(`SELECT COUNT(*) c FROM leave_requests WHERE status='approved' AND from_date<=? AND to_date>=?`).get(today, today).c;
    const lastRun = db.prepare("SELECT * FROM payroll_runs WHERE status IN ('approved','paid') ORDER BY year DESC, month DESC LIMIT 1").get();
    out.kpis = {
      employees: total, present, on_leave: onLeave, absent: Math.max(0, total - present - onLeave),
      pending_leaves: db.prepare("SELECT COUNT(*) c FROM leave_requests WHERE status='pending'").get().c,
      open_jobs: db.prepare("SELECT COUNT(*) c FROM jobs WHERE status='open'").get().c,
      candidates: db.prepare("SELECT COUNT(*) c FROM candidates WHERE stage NOT IN ('hired','rejected')").get().c,
      last_payroll: lastRun ? lastRun.total_net : null, last_payroll_period: lastRun ? `${L.pad(lastRun.month)}/${lastRun.year}` : null,
      pending_expenses: db.prepare("SELECT COUNT(*) c FROM expenses WHERE status='pending'").get().c,
    };
    out.charts = {
      departments: db.prepare(`SELECT COALESCE(d.name,'Unassigned') name, COUNT(*) value FROM employees e LEFT JOIN departments d ON d.id=e.department_id WHERE ${ACTIVE} GROUP BY d.id ORDER BY value DESC`).all(),
      attendance7: (() => {
        const days = []; const d = new Date(today + 'T00:00:00');
        for (let i = 6; i >= 0; i--) { const x = new Date(d); x.setDate(d.getDate() - i); days.push(L.ymd(x)); }
        return days.map((dt) => ({ date: dt, label: dt.slice(5), present: db.prepare("SELECT COUNT(*) c FROM attendance WHERE date=? AND status IN ('present','half_day')").get(dt).c,
          late: db.prepare('SELECT COUNT(*) c FROM attendance WHERE date=? AND is_late=1').get(dt).c }));
      })(),
      joiners: (() => {
        const out2 = []; const d = new Date(today + 'T00:00:00'); d.setDate(1);
        for (let i = 5; i >= 0; i--) { const x = new Date(d); x.setMonth(d.getMonth() - i); const k = L.ymd(x).slice(0, 7);
          out2.push({ label: k, joined: db.prepare("SELECT COUNT(*) c FROM employees WHERE deleted_at IS NULL AND substr(joining_date,1,7)=?").get(k).c,
            headcount: db.prepare("SELECT COUNT(*) c FROM employees WHERE deleted_at IS NULL AND joining_date<=?").get(k + '-31').c }); }
        return out2;
      })(),
      funnel: STAGES().map((s) => ({ stage: s, count: db.prepare('SELECT COUNT(*) c FROM candidates WHERE stage=?').get(s).c })),
    };
    out.activity = isHR ? db.prepare('SELECT id,user_name,action,resource,details,created_at FROM audit_logs ORDER BY id DESC LIMIT 8').all() : [];
  }
  // approvals waiting on me
  if (me) {
    const team = db.prepare('SELECT id FROM employees WHERE manager_id=?').all(me).map((r) => r.id);
    let pending = 0;
    if (isHR) pending = db.prepare("SELECT COUNT(*) c FROM leave_requests WHERE status='pending' AND employee_id!=?").get(me).c;
    else if (team.length) pending = db.prepare(`SELECT COUNT(*) c FROM leave_requests WHERE status='pending' AND days<=5 AND employee_id IN (${team.map(() => '?').join(',')})`).get(...team).c;
    out.my = {
      attendance: db.prepare('SELECT * FROM attendance WHERE employee_id=? AND date=?').get(me, today) || null,
      open_tasks: db.prepare("SELECT COUNT(*) c FROM tasks WHERE assignee_id=? AND status!='done'").get(me).c,
      pending_approvals: pending,
      my_pending_leaves: db.prepare("SELECT COUNT(*) c FROM leave_requests WHERE employee_id=? AND status='pending'").get(me).c,
      goals: db.prepare("SELECT COUNT(*) total, COALESCE(ROUND(AVG(progress)),0) avg FROM goals WHERE employee_id=? AND status='active'").get(me),
      courses: db.prepare("SELECT COUNT(*) c FROM enrollments WHERE employee_id=? AND status!='completed'").get(me).c,
      leave_balance: db.prepare("SELECT t.name, t.color, t.days_per_year, COALESCE((SELECT SUM(days) FROM leave_requests r WHERE r.employee_id=? AND r.leave_type_id=t.id AND r.status='approved' AND substr(r.from_date,1,4)=?),0) used FROM leave_types t WHERE t.days_per_year>0").all(me, today.slice(0, 4)),
    };
  }
  // birthdays in next 30 days
  const rows = db.prepare(`SELECT id, first_name||' '||last_name AS name, dob FROM employees e WHERE ${ACTIVE} AND dob IS NOT NULL`).all();
  const t0 = new Date(today + 'T00:00:00');
  out.birthdays = rows.map((r) => {
    const [, m, d] = r.dob.split('-').map(Number);
    let n = new Date(t0.getFullYear(), m - 1, d); if (n < t0) n = new Date(t0.getFullYear() + 1, m - 1, d);
    return { ...r, next: L.ymd(n), in_days: Math.round((n - t0) / 864e5) };
  }).filter((r) => r.in_days <= 30).sort((a, b) => a.in_days - b.in_days).slice(0, 6);
  out.holidays = db.prepare('SELECT * FROM holidays WHERE date>=? ORDER BY date LIMIT 5').all(today);
  out.announcements = db.prepare('SELECT * FROM announcements ORDER BY id DESC LIMIT 4').all();
  res.json(out);
}));
function STAGES() { return ['applied', 'screening', 'interview', 'offer', 'hired']; }

// ---------------- analytics ----------------
router.get('/analytics', L.auth, allow(HR, 'finance_manager', 'recruiter'), wrap(async (req, res) => {
  const total = db.prepare(`SELECT COUNT(*) c FROM employees e WHERE ${ACTIVE}`).get().c;
  const year = L.today().slice(0, 4);
  const exits = db.prepare("SELECT COUNT(*) c FROM employees WHERE status='terminated' AND substr(COALESCE(deleted_at, updated_at),1,4)=?").get(year).c;
  const canSalary = [...HR, 'finance_manager'].includes(req.user.role);
  const out = {
    headcount: total,
    attrition_rate: total + exits ? +((exits / (total + exits)) * 100).toFixed(1) : 0,
    gender: db.prepare(`SELECT COALESCE(gender,'unspecified') name, COUNT(*) value FROM employees e WHERE ${ACTIVE} GROUP BY gender`).all(),
    employment_type: db.prepare(`SELECT employment_type name, COUNT(*) value FROM employees e WHERE ${ACTIVE} GROUP BY employment_type`).all(),
    tenure: (() => {
      const b = { '<1y': 0, '1-3y': 0, '3-5y': 0, '5y+': 0 };
      db.prepare(`SELECT joining_date FROM employees e WHERE ${ACTIVE}`).all().forEach((r) => {
        const y = (Date.now() - new Date(r.joining_date)) / (365.25 * 864e5);
        b[y < 1 ? '<1y' : y < 3 ? '1-3y' : y < 5 ? '3-5y' : '5y+']++;
      });
      return Object.entries(b).map(([name, value]) => ({ name, value }));
    })(),
    leave_by_type: db.prepare(`SELECT t.name, t.color, COALESCE(SUM(r.days),0) value FROM leave_types t LEFT JOIN leave_requests r ON r.leave_type_id=t.id AND r.status='approved' GROUP BY t.id`).all(),
    ratings: db.prepare("SELECT CAST(ROUND(manager_rating) AS INT) rating, COUNT(*) value FROM reviews WHERE manager_rating IS NOT NULL GROUP BY 1 ORDER BY 1").all(),
    recruitment: {
      funnel: ['applied', 'screening', 'interview', 'offer', 'hired', 'rejected'].map((s) => ({ stage: s, count: db.prepare('SELECT COUNT(*) c FROM candidates WHERE stage=?').get(s).c })),
      sources: db.prepare('SELECT source name, COUNT(*) value FROM candidates GROUP BY source').all(),
      avg_score: Math.round(db.prepare('SELECT COALESCE(AVG(score),0) a FROM candidates').get().a),
    },
  };
  if (canSalary) {
    out.salary_by_dept = db.prepare(`SELECT COALESCE(d.name,'Unassigned') name, ROUND(AVG(s.basic+s.hra+s.allowances)) value FROM employees e JOIN salary_structures s ON s.employee_id=e.id AND s.is_current=1
      LEFT JOIN departments d ON d.id=e.department_id WHERE ${ACTIVE} GROUP BY d.id`).all();
    out.payroll_trend = db.prepare("SELECT month, year, total_net, total_gross, total_deductions FROM payroll_runs ORDER BY year DESC, month DESC LIMIT 6").all().reverse()
      .map((r) => ({ ...r, label: `${r.year}-${L.pad(r.month)}` }));
  }
  res.json(out);
}));

// Rule-based insights (transparent heuristics; the structure is ready to swap in an ML/LLM service)
router.get('/insights', L.auth, allow(HR, 'finance_manager'), wrap(async (req, res) => {
  const insights = [];
  const since = new Date(); since.setDate(since.getDate() - 30); const from = L.ymd(since);
  db.prepare(`SELECT e.id, e.first_name||' '||e.last_name AS name, SUM(a.is_late) late FROM attendance a JOIN employees e ON e.id=a.employee_id
    WHERE a.date>=? AND ${ACTIVE} GROUP BY e.id HAVING late>=4 ORDER BY late DESC LIMIT 5`).all(from)
    .forEach((r) => insights.push({ type: 'attendance', severity: 'medium', title: 'Frequent late arrivals', detail: `${r.name} was late ${r.late} times in the last 30 days.` }));
  // attrition-risk heuristic: low manager rating + low attendance
  db.prepare(`SELECT e.first_name||' '||e.last_name AS name, r.manager_rating FROM reviews r JOIN employees e ON e.id=r.employee_id
    WHERE r.manager_rating IS NOT NULL AND r.manager_rating<=2.5 AND ${ACTIVE} ORDER BY r.id DESC LIMIT 5`).all()
    .forEach((r) => insights.push({ type: 'attrition', severity: 'high', title: 'Attrition risk', detail: `${r.name} received a low review rating (${r.manager_rating}/5). Consider a retention conversation.` }));
  // payroll anomaly: net deviating >35% from the department average in latest run
  const run = db.prepare('SELECT id FROM payroll_runs ORDER BY year DESC, month DESC LIMIT 1').get();
  if (run) {
    const rows = db.prepare(`SELECT p.net, p.lop_days, e.first_name||' '||e.last_name AS name, e.department_id FROM payslips p JOIN employees e ON e.id=p.employee_id WHERE p.run_id=?`).all(run.id);
    const avg = {}; rows.forEach((r) => { (avg[r.department_id] ||= []).push(r.net); });
    rows.forEach((r) => { const a = avg[r.department_id]; const m = a.reduce((x, y) => x + y, 0) / a.length;
      if (a.length > 2 && Math.abs(r.net - m) / m > 0.35) insights.push({ type: 'payroll', severity: 'medium', title: 'Payroll anomaly', detail: `${r.name}'s net pay deviates >35% from the department average.` });
      if (r.lop_days >= 5) insights.push({ type: 'payroll', severity: 'low', title: 'High loss-of-pay', detail: `${r.name} has ${r.lop_days} LOP days in the latest run.` }); });
  }
  const stale = db.prepare("SELECT COUNT(*) c FROM leave_requests WHERE status='pending' AND created_at < datetime('now','-3 days')").get().c;
  if (stale) insights.push({ type: 'leave', severity: 'medium', title: 'Stale leave requests', detail: `${stale} leave request(s) have been pending for more than 3 days.` });
  const top = db.prepare("SELECT c.name, j.title, c.score FROM candidates c JOIN jobs j ON j.id=c.job_id WHERE c.stage IN ('applied','screening') ORDER BY c.score DESC LIMIT 3").all();
  top.forEach((c) => insights.push({ type: 'recruitment', severity: 'info', title: 'Top-ranked candidate', detail: `${c.name} scores ${c.score}/100 for ${c.title}.` }));
  res.json(insights);
}));

// ---------------- exports ----------------
const DATASETS = {
  employees: { roles: HR, sql: () => ({ q: `SELECT e.emp_code AS "Emp ID", e.first_name||' '||e.last_name AS Name, e.email AS Email, e.phone AS Phone, COALESCE(d.name,'') AS Department, e.designation AS Designation, e.employment_type AS Type, e.joining_date AS Joined, e.status AS Status FROM employees e LEFT JOIN departments d ON d.id=e.department_id WHERE e.deleted_at IS NULL ORDER BY e.emp_code`, a: [] }) },
  attendance: { roles: HR, sql: (q) => ({ q: `SELECT a.date AS Date, e.emp_code AS "Emp ID", e.first_name||' '||e.last_name AS Name, a.status AS Status, a.check_in AS "Check in", a.check_out AS "Check out", a.hours AS Hours, a.overtime AS Overtime, a.is_late AS Late FROM attendance a JOIN employees e ON e.id=a.employee_id WHERE a.date BETWEEN ? AND ? ORDER BY a.date, e.emp_code`, a: [q.from || L.today().slice(0, 7) + '-01', q.to || L.today()] }) },
  leaves: { roles: HR, sql: () => ({ q: `SELECT e.emp_code AS "Emp ID", e.first_name||' '||e.last_name AS Name, t.name AS Type, r.from_date AS "From", r.to_date AS "To", r.days AS Days, r.status AS Status, r.reason AS Reason FROM leave_requests r JOIN employees e ON e.id=r.employee_id JOIN leave_types t ON t.id=r.leave_type_id ORDER BY r.id DESC`, a: [] }) },
  payroll: { roles: FIN, sql: (q) => ({ q: `SELECT e.emp_code AS "Emp ID", e.first_name||' '||e.last_name AS Name, p.basic AS Basic, p.hra AS HRA, p.allowances AS Allowances, p.bonus AS Bonus, p.reimbursements AS Reimb, p.gross AS Gross, p.pf AS PF, p.esi AS ESI, p.prof_tax AS "Prof Tax", p.tds AS TDS, p.lop_deduction AS LOP, p.net AS "Net Pay", p.lop_days AS "LOP Days" FROM payslips p JOIN employees e ON e.id=p.employee_id WHERE p.run_id=? ORDER BY e.emp_code`, a: [q.run_id || 0] }) },
  recruitment: { roles: REC, sql: () => ({ q: `SELECT c.name AS Candidate, c.email AS Email, j.title AS Job, c.stage AS Stage, c.score AS Score, c.experience AS "Exp (yrs)", c.source AS Source, substr(c.created_at,1,10) AS Applied FROM candidates c JOIN jobs j ON j.id=c.job_id ORDER BY c.id DESC`, a: [] }) },
  expenses: { roles: FIN, sql: () => ({ q: `SELECT e.emp_code AS "Emp ID", e.first_name||' '||e.last_name AS Name, x.title AS Title, x.category AS Category, x.amount AS Amount, x.expense_date AS Date, x.status AS Status FROM expenses x JOIN employees e ON e.id=x.employee_id ORDER BY x.id DESC`, a: [] }) },
};
router.get('/reports/export', L.auth, wrap(async (req, res) => {
  const ds = DATASETS[req.query.type];
  if (!ds) throw bad('Unknown report type. Use: ' + Object.keys(DATASETS).join(', '));
  if (!ds.roles.includes(req.user.role)) throw new HttpError(403, 'You do not have access to this report');
  const { q, a } = ds.sql(req.query);
  const rows = db.prepare(q).all(...a);
  L.audit(req, 'export', 'report', req.query.type, `${rows.length} rows`);
  const name = `${req.query.type}-${L.today()}`;
  if (req.query.format === 'json') return res.json(rows);
  if (req.query.format === 'pdf') {
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${name}.pdf"`);
    const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 30 });
    doc.pipe(res);
    doc.fontSize(16).fillColor('#2563EB').text(`${req.query.type.toUpperCase()} REPORT`).fontSize(9).fillColor('#666').text(`Generated ${L.today()} · ${rows.length} rows`).moveDown();
    if (rows.length) {
      const cols = Object.keys(rows[0]).slice(0, 9); const w = (842 - 60) / cols.length; let y = doc.y;
      const head = () => { doc.rect(30, y, 782, 18).fill('#EEF2FF'); doc.fillColor('#1e3a8a').fontSize(8); cols.forEach((c, i) => doc.text(c, 34 + i * w, y + 5, { width: w - 6, lineBreak: false })); y += 22; };
      head();
      rows.forEach((r) => { if (y > 540) { doc.addPage(); y = 30; head(); } doc.fillColor('#222').fontSize(8); cols.forEach((c, i) => doc.text(String(r[c] ?? ''), 34 + i * w, y, { width: w - 6, lineBreak: false, ellipsis: true })); y += 16; });
    } else doc.fillColor('#666').text('No data for the selected filters.');
    doc.end(); return;
  }
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${name}.csv"`);
  res.send('﻿' + L.csv(rows)); // BOM so Excel opens UTF-8 correctly
}));

module.exports = router;

// Attendance, leave, payroll, expenses
const router = require('express').Router();
const PDFDocument = require('pdfkit');
const L = require('../lib');
const { db, wrap, validate, pick, insert, update, HR, FIN, allow, bad, notFound, HttpError } = L;

const setting = (k, d) => db.prepare('SELECT value FROM settings WHERE key=?').get(k)?.value ?? d;
const myEmp = (req) => { if (!req.user.employee) throw bad('Your account has no employee profile'); return req.user.employee; };
const teamIds = (req) => {
  const me = req.user.employee?.id;
  if (!me) return [];
  return [me, ...db.prepare('SELECT id FROM employees WHERE manager_id=? AND deleted_at IS NULL').all(me).map((r) => r.id)];
};
const mins = (hm) => { const [h, m] = hm.split(':').map(Number); return h * 60 + m; };

// =====================================================================
// ATTENDANCE
// =====================================================================
router.get('/attendance/today', L.auth, wrap(async (req, res) => {
  const e = myEmp(req);
  res.json(db.prepare('SELECT * FROM attendance WHERE employee_id=? AND date=?').get(e.id, L.today()) || null);
}));

router.post('/attendance/clock-in', L.auth, wrap(async (req, res) => {
  const e = myEmp(req);
  const date = L.today();
  const existing = db.prepare('SELECT * FROM attendance WHERE employee_id=? AND date=?').get(e.id, date);
  if (existing?.check_in) throw bad('You have already clocked in today');
  if (existing?.status === 'on_leave') throw bad('You are on approved leave today');
  const now = L.hhmm();
  const late = mins(now) > mins(setting('late_after', '09:30')) ? 1 : 0;
  const src = ['web', 'mobile', 'qr', 'biometric'].includes(req.body.source) ? req.body.source : 'web';
  const data = { employee_id: e.id, date, check_in: now, status: 'present', is_late: late, source: src, lat: req.body.lat ?? null, lng: req.body.lng ?? null, notes: req.body.mode === 'remote' ? 'Remote' : null };
  if (existing) update('attendance', existing.id, data); else insert('attendance', data);
  res.status(201).json(db.prepare('SELECT * FROM attendance WHERE employee_id=? AND date=?').get(e.id, date));
}));

router.post('/attendance/clock-out', L.auth, wrap(async (req, res) => {
  const e = myEmp(req);
  const rec = db.prepare('SELECT * FROM attendance WHERE employee_id=? AND date=?').get(e.id, L.today());
  if (!rec?.check_in) throw bad('You have not clocked in today');
  if (rec.check_out) throw bad('You have already clocked out today');
  const now = L.hhmm();
  const hours = Math.max(0, +((mins(now) - mins(rec.check_in)) / 60).toFixed(2));
  const std = parseFloat(setting('work_hours', '8'));
  const status = hours < std / 2 ? 'half_day' : 'present';
  db.prepare('UPDATE attendance SET check_out=?, hours=?, overtime=?, status=? WHERE id=?').run(now, hours, Math.max(0, +(hours - std).toFixed(2)), status, rec.id);
  res.json(db.prepare('SELECT * FROM attendance WHERE id=?').get(rec.id));
}));

router.get('/attendance', L.auth, wrap(async (req, res) => {
  const { from, to, employee_id } = req.query;
  const where = []; const args = [];
  if (HR.includes(req.user.role)) { if (employee_id) { where.push('a.employee_id=?'); args.push(employee_id); } }
  else {
    const ids = req.user.role === 'team_lead' ? teamIds(req) : [req.user.employee?.id || -1];
    const target = employee_id ? Number(employee_id) : null;
    if (target && !ids.includes(target)) throw new HttpError(403, 'Not allowed');
    const use = target ? [target] : ids;
    where.push(`a.employee_id IN (${use.map(() => '?').join(',')})`); args.push(...use);
  }
  if (from) { where.push('a.date>=?'); args.push(from); }
  if (to) { where.push('a.date<=?'); args.push(to); }
  const { limit, offset } = L.pageParams({ ...req.query, limit: req.query.limit || 100 });
  const rows = db.prepare(`SELECT a.*, e.first_name||' '||e.last_name AS name, e.emp_code FROM attendance a JOIN employees e ON e.id=a.employee_id
    ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY a.date DESC, e.first_name LIMIT ? OFFSET ?`).all(...args, limit, offset);
  res.json(rows);
}));

// HR manual entry / correction
router.post('/attendance', L.auth, allow(HR), wrap(async (req, res) => {
  const d = validate(req.body, { employee_id: 'required|int', date: 'required|date', status: 'required|enum:present,absent,half_day,on_leave', check_in: 'string', check_out: 'string' });
  if (d.date > L.today()) throw bad('Cannot mark attendance for a future date');
  let hours = 0;
  if (d.check_in && d.check_out) hours = Math.max(0, +((mins(d.check_out) - mins(d.check_in)) / 60).toFixed(2));
  const data = { ...d, hours, source: 'manual', notes: req.body.notes || null, is_late: d.check_in && mins(d.check_in) > mins(setting('late_after', '09:30')) ? 1 : 0 };
  const ex = db.prepare('SELECT id FROM attendance WHERE employee_id=? AND date=?').get(d.employee_id, d.date);
  if (ex) update('attendance', ex.id, data); else insert('attendance', data);
  L.audit(req, 'manual_attendance', 'attendance', d.employee_id, `${d.date} ${d.status}`);
  res.status(201).json({ ok: true });
}));

// Who's in today (HR / lead)
router.get('/attendance/today-all', L.auth, allow(HR, 'team_lead'), wrap(async (req, res) => {
  const ids = HR.includes(req.user.role) ? null : teamIds(req);
  const rows = db.prepare(`SELECT e.id, e.emp_code, e.first_name||' '||e.last_name AS name, e.designation, a.check_in, a.check_out, a.status, a.is_late
    FROM employees e LEFT JOIN attendance a ON a.employee_id=e.id AND a.date=? WHERE e.deleted_at IS NULL AND e.status='active' ORDER BY e.first_name`).all(L.today());
  res.json(ids ? rows.filter((r) => ids.includes(r.id)) : rows);
}));

// Monthly summary: ?month=YYYY-MM
router.get('/attendance/summary', L.auth, wrap(async (req, res) => {
  const month = req.query.month || L.today().slice(0, 7);
  const [y, m] = month.split('-').map(Number);
  const from = `${month}-01`; const to = `${month}-${L.pad(L.daysInMonth(y, m))}`;
  let ids = null;
  if (!HR.includes(req.user.role)) ids = req.user.role === 'team_lead' ? teamIds(req) : [req.user.employee?.id || -1];
  const rows = db.prepare(`SELECT e.id, e.emp_code, e.first_name||' '||e.last_name AS name,
      SUM(CASE WHEN a.status='present' THEN 1 ELSE 0 END) AS present,
      SUM(CASE WHEN a.status='half_day' THEN 1 ELSE 0 END) AS half_days,
      SUM(CASE WHEN a.status='on_leave' THEN 1 ELSE 0 END) AS leave_days,
      SUM(CASE WHEN a.status='absent' THEN 1 ELSE 0 END) AS absent,
      SUM(a.is_late) AS late, ROUND(COALESCE(SUM(a.hours),0),1) AS hours, ROUND(COALESCE(SUM(a.overtime),0),1) AS overtime
    FROM employees e LEFT JOIN attendance a ON a.employee_id=e.id AND a.date BETWEEN ? AND ?
    WHERE e.deleted_at IS NULL AND e.status='active' GROUP BY e.id ORDER BY e.first_name`).all(from, to);
  res.json({ month, working_days: L.workingDays(from, to), data: ids ? rows.filter((r) => ids.includes(r.id)) : rows });
}));

// =====================================================================
// LEAVES
// =====================================================================
router.get('/leave-types', L.auth, wrap(async (req, res) => res.json(db.prepare('SELECT * FROM leave_types ORDER BY id').all())));

function leaveBalance(empId, year) {
  const types = db.prepare('SELECT * FROM leave_types ORDER BY id').all();
  return types.map((t) => {
    const sum = (st) => db.prepare(`SELECT COALESCE(SUM(days),0) s FROM leave_requests WHERE employee_id=? AND leave_type_id=? AND status=? AND substr(from_date,1,4)=?`).get(empId, t.id, st, String(year)).s;
    const used = sum('approved'); const pending = sum('pending');
    return { ...t, allocated: t.days_per_year, used, pending, remaining: t.days_per_year ? t.days_per_year - used - pending : null };
  });
}
router.get('/leaves/balance', L.auth, wrap(async (req, res) => {
  let id = req.user.employee?.id;
  if (req.query.employee_id && (HR.includes(req.user.role) || teamIds(req).includes(+req.query.employee_id))) id = +req.query.employee_id;
  if (!id) throw bad('No employee profile');
  res.json(leaveBalance(id, req.query.year || new Date().getFullYear()));
}));

const LEAVE_SELECT = `SELECT r.*, t.name AS type_name, t.code AS type_code, t.color, t.is_paid, e.first_name||' '||e.last_name AS employee_name, e.emp_code,
  u.name AS decided_by_name FROM leave_requests r JOIN leave_types t ON t.id=r.leave_type_id JOIN employees e ON e.id=r.employee_id LEFT JOIN users u ON u.id=r.decided_by`;

router.get('/leaves', L.auth, wrap(async (req, res) => {
  const { status, scope } = req.query;
  const where = []; const args = [];
  if (scope === 'mine' || (!HR.includes(req.user.role) && req.user.role !== 'team_lead')) { where.push('r.employee_id=?'); args.push(req.user.employee?.id || -1); }
  else if (!HR.includes(req.user.role)) { const ids = teamIds(req); where.push(`r.employee_id IN (${ids.map(() => '?').join(',')})`); args.push(...ids); }
  if (status) { where.push('r.status=?'); args.push(status); }
  res.json(db.prepare(`${LEAVE_SELECT} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY r.id DESC LIMIT 300`).all(...args));
}));

router.get('/leaves/calendar', L.auth, wrap(async (req, res) => {
  const month = req.query.month || L.today().slice(0, 7);
  const [y, m] = month.split('-').map(Number);
  const from = `${month}-01`; const to = `${month}-${L.pad(L.daysInMonth(y, m))}`;
  const leaves = db.prepare(`SELECT r.from_date, r.to_date, t.color, t.name AS type_name, e.first_name||' '||e.last_name AS employee_name
    FROM leave_requests r JOIN leave_types t ON t.id=r.leave_type_id JOIN employees e ON e.id=r.employee_id
    WHERE r.status='approved' AND r.from_date<=? AND r.to_date>=?`).all(to, from);
  res.json({ leaves, holidays: db.prepare('SELECT * FROM holidays WHERE date BETWEEN ? AND ?').all(from, to) });
}));

router.post('/leaves', L.auth, wrap(async (req, res) => {
  const e = myEmp(req);
  const d = validate(req.body, { leave_type_id: 'required|int', from_date: 'required|date', to_date: 'required|date', reason: 'required|string|min:3|max:500' });
  if (d.to_date < d.from_date) throw bad('End date cannot be before start date');
  const type = db.prepare('SELECT * FROM leave_types WHERE id=?').get(d.leave_type_id);
  if (!type) throw bad('Unknown leave type');
  let days = L.workingDays(d.from_date, d.to_date);
  if (req.body.half_day) { if (d.from_date !== d.to_date) throw bad('Half-day leave must be a single day'); days = days ? 0.5 : 0; }
  if (days <= 0) throw bad('The selected dates contain no working days (weekends/holidays are excluded)');
  const clash = db.prepare(`SELECT 1 FROM leave_requests WHERE employee_id=? AND status IN ('pending','approved') AND from_date<=? AND to_date>=?`).get(e.id, d.to_date, d.from_date);
  if (clash) throw bad('You already have a leave request overlapping these dates');
  if (type.days_per_year) {
    const bal = leaveBalance(e.id, d.from_date.slice(0, 4)).find((b) => b.id === type.id);
    if (days > bal.remaining) throw bad(`Insufficient ${type.name} balance: ${bal.remaining} day(s) remaining, ${days} requested`);
  }
  const id = insert('leave_requests', { ...d, employee_id: e.id, days });
  const emp = db.prepare('SELECT first_name||\' \'||last_name AS n, manager_id FROM employees WHERE id=?').get(e.id);
  const mgrUser = emp.manager_id ? L.userIdOfEmployee(emp.manager_id) : null;
  const msg = `${emp.n} requested ${days} day(s) of ${type.name} (${d.from_date} → ${d.to_date})`;
  if (mgrUser) L.notify(mgrUser, 'Leave request', msg, '/leaves');
  L.notifyRoles(['hr_manager', 'hr_admin'], 'Leave request', msg, '/leaves');
  res.status(201).json(db.prepare(`${LEAVE_SELECT} WHERE r.id=?`).get(id));
}));

function canDecide(req, lr) {
  if (lr.employee_id === req.user.employee?.id) throw new HttpError(403, 'You cannot approve or reject your own request');
  if (HR.includes(req.user.role)) return true;
  const mgr = db.prepare('SELECT manager_id FROM employees WHERE id=?').get(lr.employee_id)?.manager_id;
  if (mgr && mgr === req.user.employee?.id) {
    if (lr.days > 5) throw new HttpError(403, 'Requests longer than 5 days need HR approval (multi-level approval)');
    return true;
  }
  throw new HttpError(403, 'You are not an approver for this request');
}

router.put('/leaves/:id/approve', L.auth, wrap(async (req, res) => {
  const lr = db.prepare('SELECT * FROM leave_requests WHERE id=?').get(req.params.id);
  if (!lr) throw notFound('Leave request not found');
  if (lr.status !== 'pending') throw bad(`Request is already ${lr.status}`);
  canDecide(req, lr);
  const tx = db.transaction(() => {
    db.prepare("UPDATE leave_requests SET status='approved', decided_by=?, decided_at=datetime('now'), decision_note=? WHERE id=?").run(req.user.id, req.body.note || null, lr.id);
    // mark attendance for the leave days
    const hs = L.holidaySet();
    for (const day of L.eachDay(lr.from_date, lr.to_date)) {
      if (L.isWeekend(day) || hs.has(day)) continue;
      const ex = db.prepare('SELECT id FROM attendance WHERE employee_id=? AND date=?').get(lr.employee_id, day);
      if (ex) db.prepare("UPDATE attendance SET status='on_leave' WHERE id=? AND check_in IS NULL").run(ex.id);
      else insert('attendance', { employee_id: lr.employee_id, date: day, status: 'on_leave', source: 'manual', notes: 'Approved leave' });
    }
  });
  tx();
  L.audit(req, 'approve', 'leave', lr.id);
  L.notify(L.userIdOfEmployee(lr.employee_id), 'Leave approved ✅', `Your leave (${lr.from_date} → ${lr.to_date}) was approved.`, '/leaves');
  res.json(db.prepare(`${LEAVE_SELECT} WHERE r.id=?`).get(lr.id));
}));

router.put('/leaves/:id/reject', L.auth, wrap(async (req, res) => {
  const lr = db.prepare('SELECT * FROM leave_requests WHERE id=?').get(req.params.id);
  if (!lr) throw notFound('Leave request not found');
  if (lr.status !== 'pending') throw bad(`Request is already ${lr.status}`);
  canDecide(req, lr);
  db.prepare("UPDATE leave_requests SET status='rejected', decided_by=?, decided_at=datetime('now'), decision_note=? WHERE id=?").run(req.user.id, req.body.note || null, lr.id);
  L.audit(req, 'reject', 'leave', lr.id);
  L.notify(L.userIdOfEmployee(lr.employee_id), 'Leave rejected', `Your leave (${lr.from_date} → ${lr.to_date}) was rejected.${req.body.note ? ' Reason: ' + req.body.note : ''}`, '/leaves');
  res.json(db.prepare(`${LEAVE_SELECT} WHERE r.id=?`).get(lr.id));
}));

router.put('/leaves/:id/cancel', L.auth, wrap(async (req, res) => {
  const lr = db.prepare('SELECT * FROM leave_requests WHERE id=?').get(req.params.id);
  if (!lr) throw notFound('Leave request not found');
  if (lr.employee_id !== req.user.employee?.id && !HR.includes(req.user.role)) throw new HttpError(403, 'Not allowed');
  if (!['pending', 'approved'].includes(lr.status)) throw bad(`Cannot cancel a ${lr.status} request`);
  if (lr.status === 'approved' && lr.from_date <= L.today()) throw bad('Leave that has already started cannot be cancelled');
  db.transaction(() => {
    db.prepare("UPDATE leave_requests SET status='cancelled' WHERE id=?").run(lr.id);
    db.prepare("DELETE FROM attendance WHERE employee_id=? AND date BETWEEN ? AND ? AND status='on_leave' AND check_in IS NULL").run(lr.employee_id, lr.from_date, lr.to_date);
  })();
  res.json({ ok: true });
}));

// =====================================================================
// PAYROLL
// =====================================================================
// Simplified Indian new-regime TDS estimate (annual taxable -> monthly). Illustrative, not tax advice.
function monthlyTDS(annualGross) {
  const taxable = Math.max(0, annualGross - 75000);
  if (taxable <= 1200000) return 0; // 87A rebate
  const slabs = [[400000, 0], [800000, 0.05], [1200000, 0.1], [1600000, 0.15], [2000000, 0.2], [2400000, 0.25], [Infinity, 0.3]];
  let tax = 0; let prev = 0;
  for (const [limit, rate] of slabs) { if (taxable > prev) tax += (Math.min(taxable, limit) - prev) * rate; prev = limit; }
  return Math.round((tax * 1.04) / 12);
}
const r2 = (n) => Math.round(n * 100) / 100;

function computePayslip(emp, sal, month, year, bonus = 0, reimb = 0) {
  const from = `${year}-${L.pad(month)}-01`; const to = `${year}-${L.pad(month)}-${L.pad(L.daysInMonth(year, month))}`;
  const hs = L.holidaySet();
  const wdFull = L.workingDays(from, to);
  const joinFrom = emp.joining_date > from ? emp.joining_date : from;
  const wdEmployed = joinFrom > to ? 0 : L.workingDays(joinFrom, to);
  const today = L.today();
  const att = new Map(db.prepare('SELECT date,status FROM attendance WHERE employee_id=? AND date BETWEEN ? AND ?').all(emp.id, from, to).map((a) => [a.date, a.status]));
  const unpaid = new Set();
  db.prepare(`SELECT r.from_date, r.to_date FROM leave_requests r JOIN leave_types t ON t.id=r.leave_type_id WHERE r.employee_id=? AND r.status='approved' AND t.is_paid=0 AND r.from_date<=? AND r.to_date>=?`)
    .all(emp.id, to, from).forEach((r) => L.eachDay(r.from_date, r.to_date).forEach((d) => unpaid.add(d)));
  let lop = wdFull - wdEmployed; // days before joining
  for (const d of L.eachDay(joinFrom, to)) {
    if (d > today || L.isWeekend(d) || hs.has(d)) continue; // future days are assumed paid
    const st = att.get(d);
    if (unpaid.has(d)) lop += 1;
    else if (st === 'present' || st === 'on_leave') continue;
    else if (st === 'half_day') lop += 0.5;
    else lop += 1; // absent or no record
  }
  lop = Math.min(lop, wdFull);
  const gross = sal.basic + sal.hra + sal.allowances;
  const lopDed = wdFull ? r2((gross / wdFull) * lop) : 0;
  const pf = r2(Math.min(sal.basic, 15000) * 0.12);
  const esi = gross <= 21000 ? r2(gross * 0.0075) : 0;
  const pt = gross > 15000 ? 200 : 0;
  const tds = monthlyTDS(gross * 12);
  const totalDed = r2(lopDed + pf + esi + pt + tds);
  const net = r2(gross + bonus + reimb - totalDed);
  return { employee_id: emp.id, basic: sal.basic, hra: sal.hra, allowances: sal.allowances, bonus, reimbursements: reimb, gross, pf, esi, prof_tax: pt, tds,
    lop_deduction: lopDed, total_deductions: totalDed, net, working_days: wdFull, paid_days: wdFull - lop, lop_days: lop };
}

function buildRun(runId, month, year) {
  db.prepare('DELETE FROM payslips WHERE run_id=?').run(runId);
  const end = `${year}-${L.pad(month)}-${L.pad(L.daysInMonth(year, month))}`;
  const emps = db.prepare("SELECT * FROM employees WHERE deleted_at IS NULL AND status='active' AND joining_date<=?").all(end);
  let g = 0; let d = 0; let n = 0; let c = 0;
  for (const e of emps) {
    const sal = db.prepare('SELECT * FROM salary_structures WHERE employee_id=? AND is_current=1').get(e.id);
    if (!sal) continue;
    const reimb = db.prepare("SELECT COALESCE(SUM(amount),0) s FROM expenses WHERE employee_id=? AND status='approved'").get(e.id).s;
    const p = computePayslip(e, sal, month, year, 0, reimb);
    insert('payslips', { ...p, run_id: runId });
    g += p.gross + p.reimbursements; d += p.total_deductions; n += p.net; c++;
  }
  db.prepare('UPDATE payroll_runs SET total_gross=?, total_deductions=?, total_net=?, employees_count=? WHERE id=?').run(r2(g), r2(d), r2(n), c, runId);
}

router.get('/payroll/runs', L.auth, allow(FIN), wrap(async (req, res) => {
  res.json(db.prepare('SELECT * FROM payroll_runs ORDER BY year DESC, month DESC').all());
}));

router.post('/payroll/runs', L.auth, allow(FIN), wrap(async (req, res) => {
  const d = validate(req.body, { month: 'required|int|min:1|max:12', year: 'required|int|min:2020|max:2100' });
  let run = db.prepare('SELECT * FROM payroll_runs WHERE month=? AND year=?').get(d.month, d.year);
  if (run && run.status !== 'draft') throw bad(`Payroll for ${d.month}/${d.year} is already ${run.status}`);
  const id = run ? run.id : insert('payroll_runs', { month: d.month, year: d.year, created_by: req.user.id });
  db.transaction(() => buildRun(id, d.month, d.year))();
  L.audit(req, 'generate', 'payroll', id, `${d.month}/${d.year}`);
  res.status(201).json(db.prepare('SELECT * FROM payroll_runs WHERE id=?').get(id));
}));

router.get('/payroll/runs/:id', L.auth, allow(FIN), wrap(async (req, res) => {
  const run = db.prepare('SELECT * FROM payroll_runs WHERE id=?').get(req.params.id);
  if (!run) throw notFound('Payroll run not found');
  run.payslips = db.prepare(`SELECT p.*, e.first_name||' '||e.last_name AS name, e.emp_code, d.name AS department FROM payslips p JOIN employees e ON e.id=p.employee_id
    LEFT JOIN departments d ON d.id=e.department_id WHERE p.run_id=? ORDER BY e.first_name`).all(run.id);
  res.json(run);
}));

// adjust bonus/incentive/reimbursement on a draft payslip
router.put('/payroll/payslips/:id', L.auth, allow(FIN), wrap(async (req, res) => {
  const p = db.prepare('SELECT p.*, r.status AS run_status FROM payslips p JOIN payroll_runs r ON r.id=p.run_id WHERE p.id=?').get(req.params.id);
  if (!p) throw notFound('Payslip not found');
  if (p.run_status !== 'draft') throw bad('Only draft payroll can be adjusted');
  const bonus = Math.max(0, Number(req.body.bonus ?? p.bonus)); const reimb = Math.max(0, Number(req.body.reimbursements ?? p.reimbursements));
  const net = r2(p.gross + bonus + reimb - p.total_deductions);
  db.prepare('UPDATE payslips SET bonus=?, reimbursements=?, net=? WHERE id=?').run(bonus, reimb, net, p.id);
  const t = db.prepare('SELECT SUM(gross+bonus+reimbursements) g, SUM(total_deductions) d, SUM(net) n FROM payslips WHERE run_id=?').get(p.run_id);
  db.prepare('UPDATE payroll_runs SET total_gross=?, total_deductions=?, total_net=? WHERE id=?').run(r2(t.g), r2(t.d), r2(t.n), p.run_id);
  L.audit(req, 'adjust', 'payslip', p.id, `bonus=${bonus}`);
  res.json(db.prepare('SELECT * FROM payslips WHERE id=?').get(p.id));
}));

router.put('/payroll/runs/:id/approve', L.auth, allow(FIN), wrap(async (req, res) => {
  const run = db.prepare('SELECT * FROM payroll_runs WHERE id=?').get(req.params.id);
  if (!run) throw notFound('Payroll run not found');
  if (run.status !== 'draft') throw bad(`Run is already ${run.status}`);
  if (!run.employees_count) throw bad('Run has no payslips');
  db.prepare("UPDATE payroll_runs SET status='approved', approved_by=? WHERE id=?").run(req.user.id, run.id);
  L.audit(req, 'approve', 'payroll', run.id);
  res.json(db.prepare('SELECT * FROM payroll_runs WHERE id=?').get(run.id));
}));

router.put('/payroll/runs/:id/pay', L.auth, allow(FIN), wrap(async (req, res) => {
  const run = db.prepare('SELECT * FROM payroll_runs WHERE id=?').get(req.params.id);
  if (!run) throw notFound('Payroll run not found');
  if (run.status !== 'approved') throw bad('Approve the payroll before marking it paid');
  db.transaction(() => {
    db.prepare("UPDATE payroll_runs SET status='paid', paid_at=datetime('now') WHERE id=?").run(run.id);
    db.prepare("SELECT employee_id FROM payslips WHERE run_id=?").all(run.id).forEach((p) => {
      db.prepare("UPDATE expenses SET status='reimbursed' WHERE employee_id=? AND status='approved'").run(p.employee_id);
      L.notify(L.userIdOfEmployee(p.employee_id), 'Salary credited 💰', `Your payslip for ${L.pad(run.month)}/${run.year} is ready.`, '/payroll');
    });
  })();
  L.audit(req, 'pay', 'payroll', run.id);
  res.json(db.prepare('SELECT * FROM payroll_runs WHERE id=?').get(run.id));
}));

router.delete('/payroll/runs/:id', L.auth, allow(FIN), wrap(async (req, res) => {
  const run = db.prepare('SELECT * FROM payroll_runs WHERE id=?').get(req.params.id);
  if (!run) throw notFound('Payroll run not found');
  if (run.status !== 'draft') throw bad('Only draft runs can be deleted');
  db.prepare('DELETE FROM payroll_runs WHERE id=?').run(run.id);
  res.json({ ok: true });
}));

router.get('/payroll/my-payslips', L.auth, wrap(async (req, res) => {
  const e = myEmp(req);
  res.json(db.prepare(`SELECT p.*, r.month, r.year, r.status AS run_status FROM payslips p JOIN payroll_runs r ON r.id=p.run_id
    WHERE p.employee_id=? AND r.status IN ('approved','paid') ORDER BY r.year DESC, r.month DESC`).all(e.id));
}));

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
router.get('/payroll/payslips/:id/pdf', L.auth, wrap(async (req, res) => {
  const p = db.prepare(`SELECT p.*, r.month, r.year, r.status AS run_status, e.first_name||' '||e.last_name AS name, e.emp_code, e.designation, e.bank_account, e.pan, e.joining_date,
    d.name AS department FROM payslips p JOIN payroll_runs r ON r.id=p.run_id JOIN employees e ON e.id=p.employee_id LEFT JOIN departments d ON d.id=e.department_id WHERE p.id=?`).get(req.params.id);
  if (!p) throw notFound('Payslip not found');
  const isOwner = p.employee_id === req.user.employee?.id;
  if (!isOwner && !FIN.includes(req.user.role)) throw new HttpError(403, 'Not allowed');
  if (isOwner && !FIN.includes(req.user.role) && p.run_status === 'draft') throw new HttpError(403, 'Payslip not yet released');
  const company = setting('company_name', 'Nexus HRM');
  const inr = (n) => 'Rs. ' + Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="payslip-${p.emp_code}-${p.year}-${L.pad(p.month)}.pdf"`);
  const doc = new PDFDocument({ size: 'A4', margin: 40 });
  doc.pipe(res);
  doc.rect(0, 0, 595, 90).fill('#2563EB');
  doc.fillColor('#fff').fontSize(22).text(company, 40, 28).fontSize(11).text(`Payslip — ${MONTHS[p.month - 1]} ${p.year}`, 40, 58);
  doc.fillColor('#111');
  let y = 115;
  const kv = (k, v, x) => { doc.fontSize(9).fillColor('#666').text(k, x, y); doc.fontSize(11).fillColor('#111').text(String(v ?? '—'), x, y + 12); };
  kv('Employee', p.name, 40); kv('Employee ID', p.emp_code, 230); kv('Department', p.department || '—', 400); y += 38;
  kv('Designation', p.designation || '—', 40); kv('Date of joining', p.joining_date, 230); kv('PAN', p.pan || '—', 400); y += 38;
  kv('Working days', p.working_days, 40); kv('Paid days', p.paid_days, 230); kv('LOP days', p.lop_days, 400); y += 50;
  const table = (title, rows, x) => {
    let ty = y; doc.rect(x, ty, 245, 22).fill('#EEF2FF'); doc.fillColor('#1e3a8a').fontSize(10).text(title, x + 8, ty + 6); ty += 30;
    rows.forEach(([k, v]) => { doc.fillColor('#333').fontSize(10).text(k, x + 8, ty); doc.text(inr(v), x + 100, ty, { width: 137, align: 'right' }); ty += 20; });
    return ty;
  };
  const e1 = table('EARNINGS', [['Basic', p.basic], ['HRA', p.hra], ['Allowances', p.allowances], ['Bonus', p.bonus], ['Reimbursements', p.reimbursements]], 40);
  const e2 = table('DEDUCTIONS', [['PF (12%)', p.pf], ['ESI', p.esi], ['Prof. Tax', p.prof_tax], ['TDS (est.)', p.tds], ['LOP', p.lop_deduction]], 310);
  y = Math.max(e1, e2) + 10;
  doc.rect(40, y, 515, 40).fill('#111827'); doc.fillColor('#fff').fontSize(12).text('NET PAY', 55, y + 13);
  doc.fontSize(16).text(inr(p.net), 300, y + 11, { width: 240, align: 'right' });
  doc.fillColor('#888').fontSize(8).text('This is a system-generated payslip. TDS is an estimate under the new tax regime.', 40, y + 60);
  doc.end();
}));

// =====================================================================
// EXPENSES
// =====================================================================
const EXP_SELECT = `SELECT x.*, e.first_name||' '||e.last_name AS employee_name, e.emp_code FROM expenses x JOIN employees e ON e.id=x.employee_id`;
router.get('/expenses', L.auth, wrap(async (req, res) => {
  const where = []; const args = [];
  if (!FIN.includes(req.user.role) && !HR.includes(req.user.role)) { where.push('x.employee_id=?'); args.push(req.user.employee?.id || -1); }
  if (req.query.status) { where.push('x.status=?'); args.push(req.query.status); }
  res.json(db.prepare(`${EXP_SELECT} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY x.id DESC LIMIT 300`).all(...args));
}));
router.post('/expenses', L.auth, wrap(async (req, res) => {
  const e = myEmp(req);
  const d = validate(req.body, { title: 'required|string|max:120', category: 'required|enum:travel,food,equipment,software,training,other', amount: 'required|number|min:1',
    expense_date: 'required|date', description: 'string|max:500' });
  if (d.expense_date > L.today()) throw bad('Expense date cannot be in the future');
  const id = insert('expenses', { ...d, employee_id: e.id, receipt: req.body.receipt || null });
  L.notifyRoles(['finance_manager', 'hr_admin'], 'New expense claim', `${req.user.name} submitted "${d.title}" for ₹${d.amount}`, '/expenses');
  res.status(201).json(db.prepare(`${EXP_SELECT} WHERE x.id=?`).get(id));
}));
function decideExpense(status) {
  return wrap(async (req, res) => {
    const x = db.prepare('SELECT * FROM expenses WHERE id=?').get(req.params.id);
    if (!x) throw notFound('Expense not found');
    if (x.status !== 'pending') throw bad(`Expense already ${x.status}`);
    if (x.employee_id === req.user.employee?.id) throw new HttpError(403, 'You cannot decide your own claim');
    db.prepare("UPDATE expenses SET status=?, decided_by=?, decided_at=datetime('now'), decision_note=? WHERE id=?").run(status, req.user.id, req.body.note || null, x.id);
    L.audit(req, status, 'expense', x.id);
    L.notify(L.userIdOfEmployee(x.employee_id), `Expense ${status}`, `Your claim "${x.title}" was ${status}.`, '/expenses');
    res.json(db.prepare(`${EXP_SELECT} WHERE x.id=?`).get(x.id));
  });
}
router.put('/expenses/:id/approve', L.auth, allow(FIN), decideExpense('approved'));
router.put('/expenses/:id/reject', L.auth, allow(FIN), decideExpense('rejected'));
router.delete('/expenses/:id', L.auth, wrap(async (req, res) => {
  const x = db.prepare('SELECT * FROM expenses WHERE id=?').get(req.params.id);
  if (!x) throw notFound('Expense not found');
  if (x.employee_id !== req.user.employee?.id || x.status !== 'pending') throw new HttpError(403, 'Only your own pending claims can be withdrawn');
  db.prepare('DELETE FROM expenses WHERE id=?').run(x.id);
  res.json({ ok: true });
}));

router.buildRun = buildRun;
module.exports = router;

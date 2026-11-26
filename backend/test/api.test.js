// End-to-end API tests (node:test). Runs against a temp database with demo data.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const os = require('os'), path = require('path'), fs = require('fs');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-'));
process.env.DB_PATH = path.join(tmp, 't.db');
process.env.UPLOAD_DIR = path.join(tmp, 'up');
process.env.NODE_ENV = 'test';
process.env.AUTH_RATE_LIMIT = '10000';
process.env.RATE_LIMIT = '100000';

const { seed } = require('../src/seed');
const app = require('../src/server');
let server, base;
const T = {}; // tokens by role

async function api(method, url, body, token, raw = false) {
  const res = await fetch(base + '/api/v1' + url, {
    method, headers: { ...(body && !(body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    body: body ? (body instanceof FormData ? body : JSON.stringify(body)) : undefined,
  });
  if (raw) return res;
  let data = null; try { data = await res.json(); } catch (_) {}
  return { status: res.status, data };
}
const login = async (email, password = 'Demo@1234') => (await api('POST', '/auth/login', { email, password })).data;

before(async () => {
  seed();
  server = app.listen(0); base = 'http://127.0.0.1:' + server.address().port;
  for (const [k, e] of Object.entries({ admin: 'admin@nexus.com', hr: 'hr@nexus.com', fin: 'finance@nexus.com', rec: 'recruiter@nexus.com', lead: 'lead@nexus.com', emp: 'employee@nexus.com', meera: 'meera@nexus.com' })) {
    const r = await login(e); assert.ok(r.accessToken, 'login ' + e); T[k] = r.accessToken;
  }
});
after(() => server.close());

test('auth: validation, lock, refresh rotation, reset', async () => {
  assert.equal((await api('POST', '/auth/login', { email: 'bad', password: 'x' })).status, 400);
  assert.equal((await api('POST', '/auth/login', { email: 'nobody@x.com', password: 'x' })).status, 401);
  assert.equal((await api('GET', '/employees')).status, 401);
  const s = await api('POST', '/auth/signup', { name: 'Test User', email: 'test.user@x.com', password: 'Passw0rdX' });
  assert.equal(s.status, 201); assert.equal(s.data.user.role, 'employee');
  assert.equal((await api('POST', '/auth/signup', { name: 'Test User', email: 'test.user@x.com', password: 'Passw0rdX' })).status, 409);
  assert.equal((await api('POST', '/auth/signup', { name: 'Weak', email: 'weak@x.com', password: 'short' })).status, 400);
  assert.equal((await api('POST', '/auth/signup', { name: 'Weak', email: 'weak@x.com', password: 'onlyletters' })).status, 400);
  const r1 = await api('POST', '/auth/refresh', { refreshToken: s.data.refreshToken }); assert.equal(r1.status, 200);
  assert.equal((await api('POST', '/auth/refresh', { refreshToken: s.data.refreshToken })).status, 401, 'old refresh token must be revoked');
  // lockout after 5 wrong passwords
  for (let i = 0; i < 4; i++) assert.equal((await api('POST', '/auth/login', { email: 'test.user@x.com', password: 'wrong' + i })).status, 401);
  assert.equal((await api('POST', '/auth/login', { email: 'test.user@x.com', password: 'wrong5' })).status, 423);
  assert.equal((await api('POST', '/auth/login', { email: 'test.user@x.com', password: 'Passw0rdX' })).status, 423);
  const f = await api('POST', '/auth/forgot-password', { email: 'test.user@x.com' }); assert.ok(f.data.resetToken);
  assert.equal((await api('POST', '/auth/reset-password', { token: f.data.resetToken, password: 'NewPass123' })).status, 200);
  assert.equal((await api('POST', '/auth/login', { email: 'test.user@x.com', password: 'NewPass123' })).status, 200, 'reset clears lock');
  assert.equal((await api('POST', '/auth/reset-password', { token: f.data.resetToken, password: 'Another123' })).status, 400, 'token single-use');
  const me = await api('GET', '/auth/me', null, T.emp); assert.equal(me.data.user.email, 'employee@nexus.com');
  assert.equal((await api('POST', '/auth/change-password', { currentPassword: 'wrong', newPassword: 'Whatever123' }, T.emp)).status, 400);
});

test('rbac: employees', async () => {
  assert.equal((await api('POST', '/employees', { first_name: 'X', email: 'x@y.com', joining_date: '2026-01-01' }, T.emp)).status, 403);
  assert.equal((await api('DELETE', '/employees/2', null, T.hr)).status, 403, 'hr_manager cannot delete');
  const list = await api('GET', '/employees?limit=5', null, T.emp);
  assert.equal(list.status, 200); assert.ok(list.data.total >= 16); assert.equal(list.data.data[0].bank_account, undefined, 'employees must not see bank data');
  const lh = await api('GET', '/employees?limit=5', null, T.hr); assert.ok(lh.data.data[0].bank_account);
  assert.equal((await api('GET', '/users', null, T.emp)).status, 403);
  assert.equal((await api('GET', '/audit-logs', null, T.hr)).status, 403);
  assert.equal((await api('GET', '/audit-logs', null, T.admin)).status, 200);
  assert.equal((await api('GET', '/payroll/runs', null, T.lead)).status, 403);
});

test('employees: CRUD, search, org chart, salary, soft delete', async () => {
  const bad = await api('POST', '/employees', { first_name: 'A', email: 'not-an-email', joining_date: 'yesterday' }, T.hr); assert.equal(bad.status, 400);
  const c = await api('POST', '/employees', { first_name: 'Zed', last_name: 'Zebra', email: 'zed@acme.test', joining_date: '2026-11-01', department_id: 1, designation: 'Intern', create_login: true, basic: 30000 }, T.hr);
  assert.equal(c.status, 201); assert.ok(c.data.tempPassword);
  assert.equal((await api('POST', '/employees', { first_name: 'Zed', email: 'zed@acme.test', joining_date: '2026-11-01' }, T.hr)).status, 409);
  assert.equal((await login('zed@acme.test', c.data.tempPassword)).user.role, 'employee');
  const id = c.data.id;
  const s = await api('GET', '/employees?q=zebra', null, T.hr); assert.equal(s.data.total, 1);
  assert.equal((await api('PUT', `/employees/${id}`, { manager_id: id }, T.hr)).status, 400);
  const u = await api('PUT', `/employees/${id}`, { designation: 'Engineer', city: 'Pune' }, T.hr); assert.equal(u.data.designation, 'Engineer');
  const ow = await api('PUT', '/employees/' + (await api('GET', '/auth/me', null, T.emp)).data.employee.id, { status: 'terminated', phone: '123' }, T.emp);
  assert.equal(ow.data.status, 'active', 'employee cannot change own status');
  const sal = await api('PUT', `/employees/${id}/salary`, { basic: 35000 }, T.fin); assert.equal(sal.status, 200);
  assert.equal((await api('PUT', `/employees/${id}/salary`, { basic: 35000 }, T.emp)).status, 403);
  const hist = await api('GET', `/employees/${id}/salary-history`, null, T.fin); assert.equal(hist.data.length, 2);
  const oc = await api('GET', '/employees/org-chart', null, T.emp); assert.ok(oc.data.length >= 1 && oc.data[0].children.length > 0);
  assert.equal((await api('DELETE', `/employees/${id}`, null, T.admin)).status, 200);
  assert.equal((await api('GET', `/employees/${id}`, null, T.hr)).status, 404);
  assert.equal((await api('POST', '/auth/login', { email: 'zed@acme.test', password: c.data.tempPassword })).status, 403, 'deleted user cannot login');
});

test('attendance: clock in/out, duplicates, summary, manual', async () => {
  const s = await api('POST', '/auth/signup', { name: 'Clock Tester', email: 'clock@x.com', password: 'Passw0rdX' });
  const t = s.data.accessToken;
  assert.equal((await api('POST', '/attendance/clock-out', {}, t)).status, 400, 'cannot clock out before in');
  const ci = await api('POST', '/attendance/clock-in', { lat: 12.9, lng: 77.5 }, t); assert.equal(ci.status, 201); assert.ok(ci.data.check_in);
  assert.equal((await api('POST', '/attendance/clock-in', {}, t)).status, 400);
  const co = await api('POST', '/attendance/clock-out', {}, t); assert.equal(co.status, 200); assert.ok(co.data.check_out);
  assert.equal((await api('POST', '/attendance/clock-out', {}, t)).status, 400);
  assert.ok((await api('GET', '/attendance/today', null, t)).data.check_out);
  const sum = await api('GET', '/attendance/summary', null, T.hr); assert.ok(sum.data.data.length >= 16); assert.ok(sum.data.working_days > 15);
  assert.equal((await api('GET', '/attendance/summary', null, T.emp)).data.data.length, 1, 'employee sees only self');
  assert.equal((await api('POST', '/attendance', { employee_id: 6, date: '2999-01-01', status: 'present' }, T.hr)).status, 400, 'future date rejected');
  assert.equal((await api('POST', '/attendance', { employee_id: 6, date: '2026-11-03', status: 'absent' }, T.hr)).status, 201);
  assert.equal((await api('POST', '/attendance', { employee_id: 6, date: '2026-11-03', status: 'absent' }, T.emp)).status, 403);
  assert.equal((await api('GET', '/attendance/today-all', null, T.emp)).status, 403);
  assert.ok((await api('GET', '/attendance/today-all', null, T.hr)).data.length >= 16);
});

test('leaves: balance, validation, approvals, multi-level, cancel', async () => {
  const types = (await api('GET', '/leave-types', null, T.emp)).data; const cl = types.find((t) => t.code === 'CL'), pl = types.find((t) => t.code === 'PL');
  const base = (await api('GET', '/leaves/balance', null, T.emp)).data.find((b) => b.code === 'CL');
  assert.equal((await api('POST', '/leaves', { leave_type_id: cl.id, from_date: '2027-03-10', to_date: '2027-03-09', reason: 'x y z' }, T.emp)).status, 400, 'end before start');
  assert.equal((await api('POST', '/leaves', { leave_type_id: cl.id, from_date: '2027-03-13', to_date: '2027-03-14', reason: 'weekend only' }, T.emp)).status, 400, 'weekend-only has no working days');
  assert.equal((await api('POST', '/leaves', { leave_type_id: cl.id, from_date: '2027-04-01', to_date: '2027-04-30', reason: 'too long' }, T.emp)).status, 400, 'exceeds balance');
  const ok = await api('POST', '/leaves', { leave_type_id: cl.id, from_date: '2027-03-01', to_date: '2027-03-02', reason: 'family trip' }, T.emp); assert.equal(ok.status, 201); assert.equal(ok.data.days, 2);
  assert.equal((await api('POST', '/leaves', { leave_type_id: cl.id, from_date: '2027-03-02', to_date: '2027-03-03', reason: 'overlap!' }, T.emp)).status, 400, 'overlap');
  assert.equal((await api('PUT', `/leaves/${ok.data.id}/approve`, {}, T.emp)).status, 403, 'cannot self-approve');
  assert.equal((await api('PUT', `/leaves/${ok.data.id}/approve`, {}, T.meera)).status, 403, 'non-approver');
  assert.equal((await api('PUT', `/leaves/${ok.data.id}/approve`, {}, T.lead)).status, 200, 'manager approves');
  assert.equal((await api('PUT', `/leaves/${ok.data.id}/approve`, {}, T.hr)).status, 400, 'already approved');
  const bal2 = (await api('GET', '/leaves/balance?year=2027', null, T.emp)).data.find((b) => b.code === 'CL'); assert.equal(bal2.used, 2);
  assert.equal((await api('PUT', `/leaves/${ok.data.id}/cancel`, {}, T.emp)).status, 200);
  assert.equal((await api('GET', '/leaves/balance?year=2027', null, T.emp)).data.find((b) => b.code === 'CL').used, 0, 'cancel restores balance');
  const long = await api('POST', '/leaves', { leave_type_id: pl.id, from_date: '2027-05-03', to_date: '2027-05-12', reason: 'long vacation' }, T.emp); assert.equal(long.status, 201); assert.ok(long.data.days > 5);
  assert.equal((await api('PUT', `/leaves/${long.data.id}/approve`, {}, T.lead)).status, 403, 'manager cannot approve >5 days');
  assert.equal((await api('PUT', `/leaves/${long.data.id}/reject`, { note: 'busy period' }, T.hr)).status, 200);
  const mine = await api('GET', '/leaves?scope=mine', null, T.emp); assert.ok(mine.data.every((l) => l.employee_name.startsWith('Ravi')));
  assert.ok((await api('GET', '/leaves?status=pending', null, T.hr)).data.length >= 3);
  assert.equal((await api('GET', '/leaves/calendar?month=2026-11', null, T.emp)).status, 200);
});

test('payroll: run, adjust, approve, pay, payslips, pdf', async () => {
  const d = new Date(); const m = d.getMonth() + 1, y = d.getFullYear();
  assert.equal((await api('POST', '/payroll/runs', { month: 13, year: y }, T.fin)).status, 400);
  assert.equal((await api('POST', '/payroll/runs', { month: m, year: y }, T.emp)).status, 403);
  const run = await api('POST', '/payroll/runs', { month: m, year: y }, T.fin); assert.equal(run.status, 201); assert.ok(run.data.employees_count >= 16); assert.ok(run.data.total_net > 0);
  const again = await api('POST', '/payroll/runs', { month: m, year: y }, T.fin); assert.equal(again.status, 201, 'draft can be regenerated');
  const det = await api('GET', `/payroll/runs/${run.data.id}`, null, T.fin);
  const p = det.data.payslips[0];
  assert.ok(Math.abs(p.net - (p.gross + p.bonus + p.reimbursements - p.total_deductions)) < 0.02, 'net = gross + additions − deductions');
  assert.ok(p.pf <= 1800.01);
  const adj = await api('PUT', `/payroll/payslips/${p.id}`, { bonus: 5000 }, T.fin); assert.equal(adj.status, 200); assert.ok(Math.abs(adj.data.net - (p.net + 5000)) < 0.02);
  assert.equal((await api('PUT', `/payroll/runs/${run.data.id}/pay`, {}, T.fin)).status, 400, 'must approve before pay');
  assert.equal((await api('PUT', `/payroll/runs/${run.data.id}/approve`, {}, T.fin)).status, 200);
  assert.equal((await api('PUT', `/payroll/payslips/${p.id}`, { bonus: 1 }, T.fin)).status, 400, 'approved run is locked');
  assert.equal((await api('POST', '/payroll/runs', { month: m, year: y }, T.fin)).status, 400, 'cannot regenerate approved');
  assert.equal((await api('PUT', `/payroll/runs/${run.data.id}/pay`, {}, T.fin)).status, 200);
  const mine = await api('GET', '/payroll/my-payslips', null, T.emp); assert.ok(mine.data.length >= 3);
  const pdf = await api('GET', `/payroll/payslips/${mine.data[0].id}/pdf`, null, T.emp, true);
  assert.equal(pdf.status, 200); assert.equal(pdf.headers.get('content-type'), 'application/pdf'); const buf = Buffer.from(await pdf.arrayBuffer()); assert.equal(buf.slice(0, 4).toString(), '%PDF');
  const other = det.data.payslips.find((x) => x.employee_id !== mine.data[0].employee_id);
  assert.equal((await api('GET', `/payroll/payslips/${other.id}/pdf`, null, T.emp, true)).status, 403, 'cannot read others payslips');
});

test('expenses: submit, approve, reimburse rules', async () => {
  assert.equal((await api('POST', '/expenses', { title: 'x', category: 'bogus', amount: 10, expense_date: '2026-01-01' }, T.emp)).status, 400);
  assert.equal((await api('POST', '/expenses', { title: 'Taxi', category: 'travel', amount: 500, expense_date: '2999-01-01' }, T.emp)).status, 400);
  const x = await api('POST', '/expenses', { title: 'Taxi', category: 'travel', amount: 500, expense_date: '2026-11-10' }, T.emp); assert.equal(x.status, 201);
  assert.equal((await api('PUT', `/expenses/${x.data.id}/approve`, {}, T.emp)).status, 403);
  assert.equal((await api('PUT', `/expenses/${x.data.id}/approve`, {}, T.fin)).status, 200);
  assert.equal((await api('PUT', `/expenses/${x.data.id}/reject`, {}, T.fin)).status, 400);
  assert.equal((await api('DELETE', `/expenses/${x.data.id}`, null, T.emp)).status, 403, 'only pending can be withdrawn');
  assert.ok((await api('GET', '/expenses', null, T.emp)).data.every((e) => e.employee_name.startsWith('Ravi')));
});

test('recruitment: careers portal, scoring, pipeline, interview, convert, offer', async () => {
  const all = (await api('GET', '/careers/jobs')).data; assert.ok(all.length >= 4);
  const jobs = [all.find((j) => j.title === 'Senior Backend Engineer')];
  const fd = new FormData(); Object.entries({ job_id: jobs[0].id, name: 'Applicant One', email: 'applicant1@mail.test', experience: 5, skills: 'Node.js, Docker, PostgreSQL', phone: '9999999999' }).forEach(([k, v]) => fd.append(k, v));
  fd.append('resume', new Blob(['%PDF-1.4 test'], { type: 'application/pdf' }), 'cv.pdf');
  const ap = await api('POST', '/careers/apply', fd); assert.equal(ap.status, 201);
  const fd2 = new FormData(); Object.entries({ job_id: jobs[0].id, name: 'Applicant One', email: 'applicant1@mail.test' }).forEach(([k, v]) => fd2.append(k, v));
  assert.equal((await api('POST', '/careers/apply', fd2)).status, 409, 'duplicate application');
  const fd3 = new FormData(); fd3.append('job_id', jobs[0].id); fd3.append('name', 'Bad'); fd3.append('email', 'nope'); assert.equal((await api('POST', '/careers/apply', fd3)).status, 400);
  const cand = (await api('GET', '/candidates?q=Applicant One', null, T.rec)).data[0]; assert.ok(cand.score > 60, 'skill match should score well: ' + cand.score); assert.ok(cand.resume);
  assert.equal((await api('GET', '/candidates', null, T.emp)).status, 403);
  assert.equal((await api('PUT', `/candidates/${cand.id}/stage`, { stage: 'nonsense' }, T.rec)).status, 400);
  const iv = await api('POST', '/interviews', { candidate_id: cand.id, scheduled_at: '2027-02-01T10:00', interviewer_id: 5 }, T.rec); assert.equal(iv.status, 201);
  assert.equal((await api('POST', '/interviews', { candidate_id: cand.id, scheduled_at: '2027-02-01T10:00', interviewer_id: 5 }, T.rec)).status, 409, 'interviewer double-booked');
  assert.equal((await api('GET', `/candidates/${cand.id}`, null, T.rec)).data.stage, 'interview', 'auto-moves to interview');
  assert.equal((await api('PUT', `/interviews/${iv.data.id}`, { feedback: 'ok', rating: 4 }, T.meera)).status, 403, 'only assigned interviewer');
  assert.equal((await api('PUT', `/interviews/${iv.data.id}`, { feedback: 'Great fit', rating: 5 }, T.lead)).status, 200);
  assert.equal((await api('POST', `/candidates/${cand.id}/convert`, { joining_date: '2027-01-01' }, T.hr)).status, 400, 'must be hired first');
  await api('PUT', `/candidates/${cand.id}/stage`, { stage: 'hired' }, T.rec);
  const cv = await api('POST', `/candidates/${cand.id}/convert`, { joining_date: '2027-01-01', basic: 90000 }, T.hr); assert.equal(cv.status, 201);
  assert.equal((await api('POST', `/candidates/${cand.id}/convert`, { joining_date: '2027-01-01' }, T.hr)).status, 409);
  const offer = await api('GET', `/candidates/${cand.id}/offer-letter?ctc=1800000`, null, T.hr, true); assert.equal(offer.headers.get('content-type'), 'application/pdf');
  const nj = await api('POST', '/jobs', { title: 'QA Lead', exp_min: 6, exp_max: 2 }, T.rec); assert.equal(nj.status, 400);
  const j = await api('POST', '/jobs', { title: 'QA Lead', exp_min: 2, exp_max: 6, skills: 'Selenium' }, T.rec); assert.equal(j.status, 201);
  assert.equal((await api('DELETE', `/jobs/${j.data.id}`, null, T.rec)).status, 200);
});

test('performance: cycle, self/manager review, goals', async () => {
  const cyc = await api('POST', '/review-cycles', { name: 'Test Cycle', start_date: '2026-11-01', end_date: '2026-12-31' }, T.hr); assert.equal(cyc.status, 201);
  const mine = (await api('GET', `/reviews?cycle_id=${cyc.data.id}`, null, T.emp)).data.find((r) => r.employee_name.startsWith('Ravi')); assert.ok(mine);
  assert.equal((await api('PUT', `/reviews/${mine.id}/manager`, { manager_rating: 4, manager_comments: 'good work' }, T.lead)).status, 400, 'needs self review first');
  assert.equal((await api('PUT', `/reviews/${mine.id}/self`, { self_rating: 7, self_comments: 'great year' }, T.emp)).status, 400, 'rating range');
  assert.equal((await api('PUT', `/reviews/${mine.id}/self`, { self_rating: 4, self_comments: 'delivered everything' }, T.emp)).status, 200);
  assert.equal((await api('PUT', `/reviews/${mine.id}/self`, { self_rating: 4, self_comments: 'delivered everything' }, T.meera)).status, 403);
  assert.equal((await api('PUT', `/reviews/${mine.id}/manager`, { manager_rating: 4, manager_comments: 'good work', promotion_recommended: true }, T.emp)).status, 403);
  const done = await api('PUT', `/reviews/${mine.id}/manager`, { manager_rating: 4.5, manager_comments: 'excellent ownership', promotion_recommended: true }, T.lead); assert.equal(done.data.status, 'completed');
  const g = await api('POST', '/goals', { title: 'Learn Rust', kind: 'okr' }, T.emp); assert.equal(g.status, 201);
  const gp = await api('PUT', `/goals/${g.data.id}`, { progress: 100 }, T.emp); assert.equal(gp.data.status, 'completed');
  assert.equal((await api('PUT', `/goals/${g.data.id}`, { progress: 10 }, T.meera)).status, 403);
});

test('projects, tasks, lms, assets', async () => {
  assert.equal((await api('POST', '/projects', { name: 'X' }, T.emp)).status, 403);
  const p = await api('POST', '/projects', { name: 'Test Project', priority: 'high' }, T.lead); assert.equal(p.status, 201);
  const t = await api('POST', '/tasks', { project_id: p.data.id, title: 'Do it', assignee_id: 6, estimated_hours: 4 }, T.emp); assert.equal(t.status, 201);
  assert.equal((await api('PUT', `/tasks/${t.data.id}`, { status: 'in_progress' }, T.emp)).data.status, 'in_progress', 'assignee can move own task');
  assert.equal((await api('PUT', `/tasks/${t.data.id}`, { status: 'done' }, T.meera)).status, 403);
  assert.equal((await api('PUT', `/tasks/${t.data.id}`, { status: 'weird' }, T.lead)).status, 400);
  assert.equal((await api('POST', `/tasks/${t.data.id}/log-time`, { hours: 2.5 }, T.emp)).data.logged_hours, 2.5);
  assert.equal((await api('POST', `/tasks/${t.data.id}/comments`, { body: 'on it' }, T.emp)).status, 201);
  assert.equal((await api('GET', `/tasks?project_id=${p.data.id}`, null, T.emp)).data[0].comments, 1);
  assert.ok((await api('GET', '/workload', null, T.lead)).data.length >= 1);
  // lms
  const c = await api('POST', '/courses', { title: 'Test Course', duration_hours: 2 }, T.hr); assert.equal(c.status, 201);
  assert.equal((await api('POST', '/courses', { title: 'x' }, T.emp)).status, 403);
  assert.equal((await api('POST', `/courses/${c.data.id}/enroll`, {}, T.emp)).status, 201);
  assert.equal((await api('POST', `/courses/${c.data.id}/enroll`, {}, T.emp)).status, 409);
  const en = (await api('GET', '/courses', null, T.emp)).data.find((x) => x.id === c.data.id).enrollment_id;
  assert.equal((await api('GET', `/enrollments/${en}/certificate`, null, T.emp, true)).status, 400, 'no certificate before completion');
  assert.equal((await api('PUT', `/enrollments/${en}/progress`, { progress: 100 }, T.emp)).data.status, 'completed');
  assert.equal((await api('GET', `/enrollments/${en}/certificate`, null, T.emp, true)).headers.get('content-type'), 'application/pdf');
  // assets
  const a = await api('POST', '/assets', { name: 'Test Laptop', category: 'Laptop', value: 90000 }, T.hr); assert.equal(a.status, 201); assert.match(a.data.asset_code, /^AST-\d{4}$/);
  assert.equal((await api('POST', `/assets/${a.data.id}/assign`, { employee_id: 6 }, T.emp)).status, 403);
  assert.equal((await api('POST', `/assets/${a.data.id}/assign`, { employee_id: 6 }, T.hr)).data.status, 'assigned');
  assert.equal((await api('POST', `/assets/${a.data.id}/assign`, { employee_id: 7 }, T.hr)).status, 400, 'already assigned');
  assert.equal((await api('DELETE', `/assets/${a.data.id}`, null, T.hr)).status, 400, 'cannot delete assigned asset');
  assert.ok((await api('GET', '/assets', null, T.emp)).data.every((x) => x.assigned_to === 6));
  assert.equal((await api('POST', `/assets/${a.data.id}/return`, {}, T.emp)).data.status, 'available');
  assert.equal((await api('POST', '/assets/request', { category: 'Monitor', reason: 'Need a second screen' }, T.emp)).status, 201);
});

test('admin: users, settings, holidays, announcements, notifications, search', async () => {
  const users = (await api('GET', '/users', null, T.admin)).data;
  const self = users.find((u) => u.email === 'admin@nexus.com');
  assert.equal((await api('PUT', `/users/${self.id}`, { role: 'employee' }, T.admin)).status, 400, 'cannot demote self');
  assert.equal((await api('PUT', `/users/${self.id}`, { is_active: false }, T.admin)).status, 400);
  const emp = users.find((u) => u.email === 'tanya@nexus.com');
  assert.equal((await api('PUT', `/users/${emp.id}`, { role: 'superhero' }, T.admin)).status, 400);
  assert.equal((await api('PUT', `/users/${emp.id}`, { role: 'recruiter' }, T.admin)).data.role, 'recruiter');
  assert.ok((await api('POST', `/users/${emp.id}/reset-password`, {}, T.admin)).data.tempPassword);
  assert.equal((await api('PUT', '/settings', { company_name: 'Globex' }, T.hr)).status, 403);
  assert.equal((await api('PUT', '/settings', { company_name: 'Globex' }, T.admin)).status, 200);
  const st = (await api('GET', '/settings', null, T.emp)).data; assert.equal(st.company_name, 'Globex'); assert.equal(st.jwt_secret, undefined, 'secret never exposed');
  assert.equal((await api('POST', '/holidays', { date: '2027-05-01', name: 'May Day' }, T.admin)).status, 201);
  assert.equal((await api('POST', '/holidays', { date: '2027-05-01', name: 'Dup' }, T.admin)).status, 409);
  assert.equal((await api('POST', '/announcements', { title: 'Hello', body: 'World' }, T.emp)).status, 403);
  assert.equal((await api('POST', '/announcements', { title: 'Hello', body: 'World', kind: 'urgent' }, T.hr)).status, 201);
  const n = (await api('GET', '/notifications', null, T.emp)).data; assert.ok(n.unread > 0);
  assert.equal((await api('PUT', '/notifications/read-all', {}, T.emp)).status, 200);
  assert.equal((await api('GET', '/notifications', null, T.emp)).data.unread, 0);
  assert.ok((await api('GET', '/search?q=priya', null, T.emp)).data.employees.length >= 1);
  const up = new FormData(); up.append('file', new Blob(['x'], { type: 'application/x-msdownload' }), 'evil.exe');
  assert.equal((await api('POST', '/upload', up, T.emp)).status, 400, 'dangerous file types rejected');
  const up2 = new FormData(); up2.append('file', new Blob(['hello'], { type: 'text/csv' }), 'ok.csv');
  const u = await api('POST', '/upload', up2, T.emp); assert.equal(u.status, 201);
  assert.equal((await fetch(base + u.data.url)).status, 401, 'files require auth');
  assert.equal((await fetch(base + u.data.url + '?token=' + T.emp)).status, 200);
  assert.equal((await fetch(base + '/api/v1/files/..%2F..%2Fpackage.json?token=' + T.emp)).status, 404, 'no path traversal');
});

test('dashboard, analytics, insights, exports for each role', async () => {
  for (const r of ['admin', 'hr', 'fin', 'rec', 'lead', 'emp']) { const d = await api('GET', '/dashboard', null, T[r]); assert.equal(d.status, 200, r); assert.ok(d.data.holidays); }
  const d = (await api('GET', '/dashboard', null, T.hr)).data; assert.ok(d.kpis.employees >= 16); assert.equal(d.charts.attendance7.length, 7); assert.ok(d.charts.departments.length >= 5);
  assert.ok((await api('GET', '/dashboard', null, T.emp)).data.my.leave_balance.length >= 4);
  assert.equal((await api('GET', '/dashboard', null, T.emp)).data.kpis, undefined, 'employees get no company KPIs');
  assert.equal((await api('GET', '/analytics', null, T.emp)).status, 403);
  const a = (await api('GET', '/analytics', null, T.hr)).data; assert.ok(a.salary_by_dept.length && a.payroll_trend.length >= 2);
  assert.equal((await api('GET', '/analytics', null, T.rec)).data.salary_by_dept, undefined, 'recruiter cannot see salary analytics');
  assert.equal((await api('GET', '/insights', null, T.hr)).status, 200);
  const csv = await api('GET', '/reports/export?type=employees', null, T.hr, true); assert.match(csv.headers.get('content-type'), /text\/csv/); const txt = await csv.text(); assert.ok(txt.includes('EMP0001') && txt.split('\n').length >= 17);
  assert.equal((await api('GET', '/reports/export?type=payroll&run_id=1', null, T.hr, true)).status, 403, 'hr_manager cannot export payroll');
  assert.equal((await api('GET', '/reports/export?type=payroll&run_id=1', null, T.fin, true)).status, 200);
  assert.equal((await api('GET', '/reports/export?type=employees', null, T.emp, true)).status, 403);
  assert.equal((await api('GET', '/reports/export?type=nope', null, T.hr, true)).status, 400);
  const pdf = await api('GET', '/reports/export?type=attendance&format=pdf', null, T.hr, true); assert.equal(pdf.headers.get('content-type'), 'application/pdf');
  assert.equal((await api('GET', '/does-not-exist', null, T.hr)).status, 404);
});

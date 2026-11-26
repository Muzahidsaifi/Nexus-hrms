// Demo data. Run `npm run seed` to RESET the database with sample data, or it runs automatically on an empty DB.
const bcrypt = require('bcryptjs');
const L = require('./lib');
const { db, insert } = L;

const DEMO_PASSWORD = 'Demo@1234';

// tiny deterministic PRNG so the demo data is reproducible
let seedState = 42;
const rnd = () => { seedState = (seedState * 1664525 + 1013904223) % 4294967296; return seedState / 4294967296; };
const pickOne = (a) => a[Math.floor(rnd() * a.length)];
const between = (a, b) => a + Math.floor(rnd() * (b - a + 1));
const addDays = (s, n) => { const d = new Date(s + 'T00:00:00'); d.setDate(d.getDate() + n); return L.ymd(d); };

function wipe() {
  db.pragma('foreign_keys = OFF');
  ['task_comments', 'tasks', 'projects', 'enrollments', 'courses', 'assets', 'announcements', 'notifications', 'interviews', 'candidates', 'jobs', 'reviews', 'review_cycles',
    'goals', 'payslips', 'payroll_runs', 'expenses', 'leave_requests', 'leave_types', 'holidays', 'attendance', 'salary_structures', 'employee_docs', 'employees', 'departments',
    'refresh_tokens', 'audit_logs', 'users'].forEach((t) => db.prepare(`DELETE FROM ${t}`).run());
  db.prepare("DELETE FROM sqlite_sequence").run();
  db.pragma('foreign_keys = ON');
}

function seed({ reset = false } = {}) {
  if (reset) wipe();
  if (db.prepare('SELECT COUNT(*) c FROM users').get().c > 0) return false;
  const today = L.today();
  const hash = bcrypt.hashSync(DEMO_PASSWORD, 8);

  const set = db.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value');
  Object.entries({ company_name: 'Acme Technologies Pvt. Ltd.', company_email: 'hr@acme.example', company_phone: '+91 80 1234 5678', company_address: 'Bengaluru, Karnataka, India',
    currency: 'INR', timezone: 'Asia/Kolkata', work_start: '09:00', late_after: '09:30', work_hours: '8' }).forEach(([k, v]) => set.run(k, v));

  const depts = {};
  [['Engineering', 'Product engineering & platform'], ['Design', 'UX, UI & brand'], ['Sales', 'Revenue & accounts'], ['Marketing', 'Growth & content'],
    ['Finance', 'Accounting & payroll'], ['Human Resources', 'People operations']].forEach(([n, d]) => (depts[n] = insert('departments', { name: n, description: d })));

  // [name, email, role, dept, designation, basic, gender, dob(MM-DD), joinOffsetDays, managerKey]
  const people = [
    ['Sarah Admin', 'admin@nexus.com', 'super_admin', 'Human Resources', 'Chief People Officer', 150000, 'female', '11-23', -1800, null],
    ['Sofia Diaz', 'hr@nexus.com', 'hr_manager', 'Human Resources', 'HR Manager', 70000, 'female', '12-02', -1200, 'admin@nexus.com'],
    ['Aisha Modi', 'finance@nexus.com', 'finance_manager', 'Finance', 'Finance Manager', 85000, 'female', '11-27', -1500, 'admin@nexus.com'],
    ['Rohit Verma', 'recruiter@nexus.com', 'recruiter', 'Human Resources', 'Talent Acquisition Lead', 60000, 'male', '03-14', -700, 'hr@nexus.com'],
    ['Alex Chen', 'lead@nexus.com', 'team_lead', 'Engineering', 'Engineering Lead', 120000, 'male', '07-09', -1600, 'admin@nexus.com'],
    ['Ravi Kumar', 'employee@nexus.com', 'employee', 'Engineering', 'Backend Developer', 65000, 'male', '12-05', -500, 'lead@nexus.com'],
    ['Priya Sharma', 'priya@nexus.com', 'team_lead', 'Design', 'Lead Designer', 95000, 'female', '11-20', -1400, 'admin@nexus.com'],
    ['Neha Joshi', 'neha@nexus.com', 'employee', 'Sales', 'Sales Executive', 45000, 'female', '04-18', -400, 'admin@nexus.com'],
    ['James Park', 'james@nexus.com', 'employee', 'Marketing', 'Marketing Manager', 72000, 'male', '08-30', -900, 'admin@nexus.com'],
    ['Rahul Gupta', 'rahul@nexus.com', 'employee', 'Engineering', 'DevOps Engineer', 80000, 'male', '01-12', -800, 'lead@nexus.com'],
    ['Meera Shah', 'meera@nexus.com', 'employee', 'Design', 'UX Designer', 55000, 'female', '11-30', -300, 'priya@nexus.com'],
    ['Karan Mehta', 'karan@nexus.com', 'employee', 'Engineering', 'Frontend Developer', 62000, 'male', '09-21', -250, 'lead@nexus.com'],
    ['Ananya Iyer', 'ananya@nexus.com', 'employee', 'Finance', 'Accountant', 42000, 'female', '05-03', -600, 'finance@nexus.com'],
    ['Dev Patel', 'dev@nexus.com', 'employee', 'Sales', 'Account Executive', 48000, 'male', '10-11', -200, 'neha@nexus.com'],
    ['Tanya Singh', 'tanya@nexus.com', 'employee', 'Marketing', 'Content Strategist', 46000, 'female', '02-25', -150, 'james@nexus.com'],
    ['Vikram Rao', 'vikram@nexus.com', 'employee', 'Engineering', 'QA Engineer', 52000, 'male', '06-17', -90, 'lead@nexus.com'],
  ];
  const emp = {}; const user = {};
  people.forEach(([name, email, role, dept, desig, basic, gender, md, off, mgr], i) => {
    const [first, ...rest] = name.split(' ');
    const uid = insert('users', { email, password: hash, name, role });
    const dob = `${between(1985, 1999)}-${md}`;
    const id = insert('employees', { emp_code: 'EMP' + String(i + 1).padStart(4, '0'), user_id: uid, first_name: first, last_name: rest.join(' '), email, phone: '+91 98' + between(10000000, 99999999),
      gender, dob, city: 'Bengaluru', department_id: depts[dept], designation: desig, manager_id: mgr ? emp[mgr] : null, joining_date: addDays(today, off),
      employment_type: 'full_time', work_mode: pickOne(['office', 'hybrid', 'office']), pan: 'ABCDE' + between(1000, 9999) + 'F', bank_name: 'HDFC Bank',
      bank_account: String(between(10000000, 99999999)) + String(between(1000, 9999)), bank_ifsc: 'HDFC0001234', skills: 'Communication, Teamwork' });
    insert('salary_structures', { employee_id: id, basic, hra: Math.round(basic * 0.4), allowances: Math.round(basic * 0.25), effective_from: addDays(today, off) });
    emp[email] = id; user[email] = uid;
  });
  db.prepare('UPDATE departments SET head_id=? WHERE name=?').run(emp['lead@nexus.com'], 'Engineering');
  db.prepare('UPDATE departments SET head_id=? WHERE name=?').run(emp['priya@nexus.com'], 'Design');
  db.prepare('UPDATE departments SET head_id=? WHERE name=?').run(emp['finance@nexus.com'], 'Finance');
  db.prepare('UPDATE departments SET head_id=? WHERE name=?').run(emp['hr@nexus.com'], 'Human Resources');

  // holidays (editable in Admin)
  [['2026-01-26', 'Republic Day'], ['2026-03-04', 'Holi'], ['2026-08-15', 'Independence Day'], ['2026-10-02', 'Gandhi Jayanti'], ['2026-10-20', 'Dussehra'],
    ['2026-11-08', 'Diwali'], ['2026-12-25', 'Christmas'], ['2027-01-26', 'Republic Day']].forEach(([date, name]) => insert('holidays', { date, name }));

  // leave types
  [['Casual Leave', 'CL', 12, 1, '#2563EB'], ['Sick Leave', 'SL', 10, 1, '#EF4444'], ['Paid Leave', 'PL', 15, 1, '#10B981'], ['Comp-off', 'CO', 6, 1, '#F59E0B'],
    ['Maternity Leave', 'ML', 182, 1, '#EC4899'], ['Paternity Leave', 'PTL', 15, 1, '#8B5CF6'], ['Loss of Pay', 'LOP', 0, 0, '#64748B']]
    .forEach(([name, code, d, paid, color]) => insert('leave_types', { name, code, days_per_year: d, is_paid: paid, color }));

  // attendance — last 75 days
  const hs = L.holidaySet();
  const empIds = Object.values(emp);
  for (let off = -75; off <= 0; off++) {
    const d = addDays(today, off);
    if (L.isWeekend(d) || hs.has(d)) continue;
    for (const id of empIds) {
      const join = db.prepare('SELECT joining_date FROM employees WHERE id=?').get(id).joining_date;
      if (d < join) continue;
      if (off === 0) { if (rnd() < 0.6) { const h = between(8, 9); const m = between(0, 59); insert('attendance', { employee_id: id, date: d, check_in: `${L.pad(h)}:${L.pad(m)}`, status: 'present', is_late: h * 60 + m > 570 ? 1 : 0, source: 'web' }); } continue; }
      const r = rnd();
      if (r < 0.06) { insert('attendance', { employee_id: id, date: d, status: 'absent', source: 'manual' }); continue; }
      const inH = between(8, 9); const inM = inH === 8 ? between(30, 59) : between(0, 55);
      const hours = +(7.2 + rnd() * 2.4).toFixed(2);
      const outMin = inH * 60 + inM + Math.round(hours * 60);
      insert('attendance', { employee_id: id, date: d, check_in: `${L.pad(inH)}:${L.pad(inM)}`, check_out: `${L.pad(Math.floor(outMin / 60))}:${L.pad(outMin % 60)}`,
        hours, overtime: Math.max(0, +(hours - 8).toFixed(2)), status: 'present', is_late: inH * 60 + inM > 570 ? 1 : 0, source: pickOne(['web', 'web', 'mobile', 'biometric']) });
    }
  }

  // leave requests
  const lt = Object.fromEntries(db.prepare('SELECT id, code FROM leave_types').all().map((t) => [t.code, t.id]));
  const nextWD = (from, n) => { let d = from; let c = 0; while (c < n) { d = addDays(d, 1); if (!L.isWeekend(d) && !hs.has(d)) c++; } return d; };
  const leave = (email, code, from, days, status, reason) => {
    const to = days > 1 ? nextWD(from, days - 1) : from;
    const id = insert('leave_requests', { employee_id: emp[email], leave_type_id: lt[code], from_date: from, to_date: to, days: L.workingDays(from, to), reason, status,
      decided_by: status === 'pending' ? null : user['hr@nexus.com'], decided_at: status === 'pending' ? null : new Date().toISOString() });
    return id;
  };
  leave('priya@nexus.com', 'CL', addDays(today, -40), 2, 'approved', 'Family function');
  leave('ravi@nexus.com'.replace('ravi', 'employee'), 'SL', addDays(today, -25), 1, 'approved', 'Fever');
  leave('karan@nexus.com', 'PL', addDays(today, -60), 3, 'approved', 'Vacation');
  leave('employee@nexus.com', 'CL', addDays(today, 10), 2, 'pending', 'Personal work');
  leave('meera@nexus.com', 'SL', addDays(today, 3), 1, 'pending', 'Medical appointment');
  leave('dev@nexus.com', 'PL', addDays(today, 14), 4, 'pending', 'Trip');
  leave('tanya@nexus.com', 'CL', addDays(today, 7), 1, 'rejected', 'Errands');

  // expenses
  [['employee@nexus.com', 'Client visit cab', 'travel', 1850, 'pending'], ['neha@nexus.com', 'Conference ticket', 'training', 12500, 'approved'], ['karan@nexus.com', 'Mechanical keyboard', 'equipment', 6400, 'pending'],
    ['james@nexus.com', 'Ad tool subscription', 'software', 3200, 'rejected']].forEach(([e, title, category, amount, status], i) =>
    insert('expenses', { employee_id: emp[e], title, category, amount, expense_date: addDays(today, -(i + 2) * 3), status, description: 'Demo expense claim' }));

  // recruitment
  const jobs = [
    ['Senior Backend Engineer', 'Engineering', 'Bengaluru', 3, 8, 1800000, 3000000, 'Node.js, PostgreSQL, AWS, Docker', 2],
    ['Product Designer', 'Design', 'Remote', 2, 6, 1200000, 2000000, 'Figma, UX research, Design systems', 1],
    ['Data Analyst', 'Finance', 'Bengaluru', 1, 4, 800000, 1400000, 'SQL, Excel, Power BI, Python', 1],
    ['Sales Manager', 'Sales', 'Mumbai', 5, 10, 1500000, 2500000, 'B2B sales, CRM, Negotiation', 1],
  ];
  const jobIds = jobs.map(([title, dept, location, emin, emax, smin, smax, skills, openings]) =>
    insert('jobs', { title, department_id: depts[dept], location, exp_min: emin, exp_max: emax, salary_min: smin, salary_max: smax, skills, openings, status: 'open',
      description: `We are hiring a ${title}. You will work with a collaborative team on impactful products.` }));
  const names = ['Arjun Nair', 'Lisa Wang', 'Nisha Patel', 'Karthik Menon', 'Sneha Reddy', 'Amit Das', 'Pooja Kapoor', 'Rohan Gupta', 'Divya Nambiar', 'Faisal Khan', 'Isha Bansal', 'Manish Tiwari'];
  const stages = ['applied', 'applied', 'screening', 'screening', 'interview', 'interview', 'offer', 'hired', 'applied', 'rejected', 'screening', 'applied'];
  const candIds = names.map((n, i) => {
    const job = jobs[i % jobs.length];
    return insert('candidates', { job_id: jobIds[i % jobs.length], name: n, email: n.toLowerCase().replace(/\s/g, '.') + '@mail.example', phone: '+91 9' + between(100000000, 999999999),
      experience: between(1, 9), skills: job[7].split(', ').slice(0, between(2, 4)).join(', '), stage: stages[i], score: between(48, 95), source: pickOne(['careers', 'linkedin', 'referral', 'naukri']),
      current_company: pickOne(['Infosys', 'TCS', 'Flipkart', 'Zoho', 'Freshworks', 'Swiggy']), expected_salary: between(10, 28) * 100000 });
  });
  insert('interviews', { candidate_id: candIds[4], interviewer_id: emp['lead@nexus.com'], round: 1, scheduled_at: addDays(today, 2) + 'T11:00', mode: 'video' });
  insert('interviews', { candidate_id: candIds[5], interviewer_id: emp['priya@nexus.com'], round: 1, scheduled_at: addDays(today, -3) + 'T15:00', mode: 'video', status: 'completed', rating: 4, feedback: 'Strong portfolio, good communication.' });

  // performance
  const cyc = insert('review_cycles', { name: 'H1 2026 Review', start_date: addDays(today, -120), end_date: addDays(today, 30), status: 'active' });
  empIds.forEach((id, i) => {
    const e = db.prepare('SELECT manager_id FROM employees WHERE id=?').get(id);
    const state = i % 3;
    insert('reviews', { cycle_id: cyc, employee_id: id, reviewer_id: e.manager_id, self_rating: state ? +(3 + rnd() * 2).toFixed(1) : null, self_comments: state ? 'Delivered all key goals this half and mentored new joiners.' : null,
      manager_rating: state === 2 ? +(2.5 + rnd() * 2.5).toFixed(1) : null, manager_comments: state === 2 ? 'Consistent performer with good ownership.' : null,
      status: state === 0 ? 'pending' : state === 1 ? 'self_submitted' : 'completed', promotion_recommended: state === 2 && rnd() > 0.7 ? 1 : 0 });
  });
  [['employee@nexus.com', 'Ship payroll API v2', 'okr', 65], ['employee@nexus.com', 'Reduce p95 latency by 30%', 'kpi', 40], ['lead@nexus.com', 'Hire 3 engineers', 'goal', 50], ['priya@nexus.com', 'Launch design system', 'okr', 80]]
    .forEach(([e, title, kind, progress]) => insert('goals', { employee_id: emp[e], title, kind, progress, target_date: addDays(today, 45), description: 'Quarterly objective' }));

  // projects & tasks
  const p1 = insert('projects', { name: 'HRMS Platform v2', description: 'Rebuild the core HR platform', status: 'active', priority: 'high', start_date: addDays(today, -60), end_date: addDays(today, 60), manager_id: emp['lead@nexus.com'] });
  const p2 = insert('projects', { name: 'Brand Refresh', description: 'New visual identity', status: 'active', priority: 'medium', start_date: addDays(today, -30), end_date: addDays(today, 40), manager_id: emp['priya@nexus.com'] });
  [[p1, 'Design database schema', 'done', 'employee@nexus.com', 'high'], [p1, 'Implement auth service', 'done', 'employee@nexus.com', 'critical'], [p1, 'Build payroll module', 'in_progress', 'employee@nexus.com', 'high'],
    [p1, 'Attendance geo-fencing', 'todo', 'karan@nexus.com', 'medium'], [p1, 'CI/CD pipeline', 'review', 'rahul@nexus.com', 'high'], [p1, 'Write API docs', 'backlog', 'vikram@nexus.com', 'low'],
    [p2, 'Logo exploration', 'done', 'meera@nexus.com', 'medium'], [p2, 'Design tokens', 'in_progress', 'meera@nexus.com', 'high'], [p2, 'Landing page mockups', 'todo', 'priya@nexus.com', 'medium']]
    .forEach(([pid, title, status, who, priority], i) => insert('tasks', { project_id: pid, title, status, assignee_id: emp[who], priority, due_date: addDays(today, i * 3 - 6), estimated_hours: between(4, 24), logged_hours: status === 'done' ? between(4, 20) : between(0, 8) }));

  // LMS
  const courses = [['Advanced Node.js', 'Engineering', 'advanced', 12, 'Alex Chen'], ['Design Systems', 'Design', 'intermediate', 8, 'Priya Sharma'], ['Leadership Essentials', 'Management', 'beginner', 6, 'Sofia Diaz'],
    ['Data Privacy & Compliance', 'Compliance', 'beginner', 3, 'Sofia Diaz'], ['Excel for Finance', 'Finance', 'intermediate', 5, 'Aisha Modi']]
    .map(([title, category, level, duration_hours, instructor]) => insert('courses', { title, category, level, duration_hours, instructor, description: `${title} — self-paced course for the team.` }));
  empIds.forEach((id, i) => { const c = courses[i % courses.length]; const p = pickOne([0, 25, 50, 75, 100]);
    insert('enrollments', { course_id: c, employee_id: id, progress: p, status: p === 100 ? 'completed' : p ? 'in_progress' : 'enrolled', completed_at: p === 100 ? addDays(today, -5) : null }); });
  insert('enrollments', { course_id: courses[3], employee_id: emp['employee@nexus.com'], progress: 30, status: 'in_progress' });

  // assets
  [['MacBook Pro 14"', 'Laptop', 189000, 'employee@nexus.com'], ['Dell UltraSharp 27"', 'Monitor', 42000, 'priya@nexus.com'], ['iPhone 15', 'Mobile', 79000, 'james@nexus.com'], ['ThinkPad X1', 'Laptop', 145000, null],
    ['Logitech MX Keys', 'Accessory', 11000, null], ['MacBook Air M2', 'Laptop', 125000, 'lead@nexus.com']].forEach(([name, category, value, who], i) =>
    insert('assets', { asset_code: 'AST-' + String(i + 1).padStart(4, '0'), name, category, value, serial_no: 'SN' + between(100000, 999999), purchase_date: addDays(today, -between(60, 600)),
      status: who ? 'assigned' : 'available', assigned_to: who ? emp[who] : null, assigned_on: who ? addDays(today, -30) : null, condition: pickOne(['new', 'excellent', 'good']) }));

  // announcements + welcome notifications
  insert('announcements', { title: 'Welcome to Nexus HRM', body: 'Your new HR platform is live. Mark attendance, apply for leave and track goals from one place.', kind: 'general', author: 'Sarah Admin' });
  insert('announcements', { title: 'Year-end performance reviews open', body: 'Please submit your self-assessments by the end of next month.', kind: 'policy', author: 'Sofia Diaz' });
  Object.values(user).forEach((uid) => L.notify(uid, 'Welcome to Nexus HRM 👋', 'Explore the dashboard to get started.', '/dashboard'));

  // payroll for the previous two months (paid), so payroll/analytics have real data
  const hr = require('./routes/hr');
  const t = new Date(today + 'T00:00:00');
  for (let back = 2; back >= 1; back--) {
    const d = new Date(t.getFullYear(), t.getMonth() - back, 1);
    const run = insert('payroll_runs', { month: d.getMonth() + 1, year: d.getFullYear(), created_by: user['finance@nexus.com'] });
    hr.buildRun(run, d.getMonth() + 1, d.getFullYear());
    db.prepare("UPDATE payroll_runs SET status='paid', approved_by=?, paid_at=datetime('now') WHERE id=?").run(user['finance@nexus.com'], run);
  }
  return true;
}

module.exports = { seed, DEMO_PASSWORD };

if (require.main === module) {
  seed({ reset: true });
  console.log('✅ Database reset and seeded. Demo password for all accounts:', DEMO_PASSWORD);
  console.log('   admin@nexus.com (Super Admin) · hr@nexus.com · finance@nexus.com · recruiter@nexus.com · lead@nexus.com · employee@nexus.com');
}

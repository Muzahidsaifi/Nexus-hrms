// Employees, departments, org chart, users admin, settings, audit logs, announcements, notifications, uploads
const router = require('express').Router();
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');
const multer = require('multer');
const L = require('../lib');
const { db, wrap, validate, pick, insert, update, HR, ADMIN, FIN, allow, bad, notFound, HttpError } = L;
const { nextEmpCode } = require('./auth');

const UPLOAD_DIR = process.env.UPLOAD_DIR || path.join(__dirname, '..', '..', 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });
const ALLOWED = ['.pdf', '.doc', '.docx', '.png', '.jpg', '.jpeg', '.xlsx', '.csv'];
const upload = multer({
  storage: multer.diskStorage({
    destination: UPLOAD_DIR,
    filename: (req, file, cb) => cb(null, crypto.randomBytes(12).toString('hex') + path.extname(file.originalname).toLowerCase()),
  }),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => cb(ALLOWED.includes(path.extname(file.originalname).toLowerCase()) ? null : bad('File type not allowed'), true),
});

// ---------------- files ----------------
router.post('/upload', L.auth, upload.single('file'), wrap(async (req, res) => {
  if (!req.file) throw bad('No file uploaded');
  res.status(201).json({ filename: req.file.filename, original: req.file.originalname, size: req.file.size, url: `/api/v1/files/${req.file.filename}` });
}));
router.get('/files/:name', L.auth, wrap(async (req, res) => {
  const name = path.basename(req.params.name);
  const p = path.join(UPLOAD_DIR, name);
  if (!fs.existsSync(p)) throw notFound('File not found');
  res.sendFile(p);
}));

// ---------------- departments ----------------
router.get('/departments', L.auth, wrap(async (req, res) => {
  res.json(db.prepare(`SELECT d.*, (SELECT COUNT(*) FROM employees e WHERE e.department_id=d.id AND e.deleted_at IS NULL AND e.status='active') AS employees,
    (SELECT first_name||' '||last_name FROM employees h WHERE h.id=d.head_id) AS head_name FROM departments d ORDER BY d.name`).all());
}));
router.post('/departments', L.auth, allow(ADMIN), wrap(async (req, res) => {
  const d = validate(req.body, { name: 'required|string|min:2|max:60', description: 'string|max:300' });
  if (db.prepare('SELECT 1 FROM departments WHERE name=?').get(d.name)) throw new HttpError(409, 'Department already exists');
  const id = insert('departments', { ...d, head_id: req.body.head_id || null });
  L.audit(req, 'create', 'department', id, d.name);
  res.status(201).json(db.prepare('SELECT * FROM departments WHERE id=?').get(id));
}));
router.put('/departments/:id', L.auth, allow(ADMIN), wrap(async (req, res) => {
  update('departments', req.params.id, pick(req.body, ['name', 'description', 'head_id']));
  L.audit(req, 'update', 'department', req.params.id);
  res.json(db.prepare('SELECT * FROM departments WHERE id=?').get(req.params.id));
}));
router.delete('/departments/:id', L.auth, allow(ADMIN), wrap(async (req, res) => {
  const n = db.prepare('SELECT COUNT(*) c FROM employees WHERE department_id=? AND deleted_at IS NULL').get(req.params.id).c;
  if (n) throw bad(`Cannot delete: ${n} employee(s) still belong to this department`);
  db.prepare('DELETE FROM departments WHERE id=?').run(req.params.id);
  L.audit(req, 'delete', 'department', req.params.id);
  res.json({ ok: true });
}));

// ---------------- employees ----------------
const EMP_COLS = ['first_name', 'last_name', 'email', 'phone', 'gender', 'dob', 'address', 'city', 'department_id', 'designation', 'manager_id',
  'employment_type', 'work_mode', 'joining_date', 'status', 'emergency_name', 'emergency_phone', 'bank_name', 'bank_account', 'bank_ifsc', 'pan', 'skills', 'photo'];
const SENSITIVE = ['bank_name', 'bank_account', 'bank_ifsc', 'pan'];

function empSelect(where = '1=1') {
  return `SELECT e.*, d.name AS department, m.first_name||' '||m.last_name AS manager_name, u.role
    FROM employees e LEFT JOIN departments d ON d.id=e.department_id
    LEFT JOIN employees m ON m.id=e.manager_id LEFT JOIN users u ON u.id=e.user_id
    WHERE e.deleted_at IS NULL AND ${where}`;
}

router.get('/employees', L.auth, wrap(async (req, res) => {
  const { q, department_id, status, sort } = req.query;
  const { page, limit, offset } = L.pageParams(req.query);
  const where = []; const args = [];
  if (q) { where.push("(e.first_name||' '||e.last_name LIKE ? OR e.email LIKE ? OR e.emp_code LIKE ? OR e.designation LIKE ?)"); const s = `%${q}%`; args.push(s, s, s, s); }
  if (department_id) { where.push('e.department_id=?'); args.push(department_id); }
  if (status) { where.push('e.status=?'); args.push(status); }
  const w = where.length ? where.join(' AND ') : '1=1';
  const order = { name: 'e.first_name', joined: 'e.joining_date DESC', code: 'e.emp_code' }[sort] || 'e.emp_code';
  const total = db.prepare(`SELECT COUNT(*) c FROM employees e WHERE e.deleted_at IS NULL AND ${w}`).get(...args).c;
  const rows = db.prepare(empSelect(w) + ` ORDER BY ${order} LIMIT ? OFFSET ?`).all(...args, limit, offset);
  const canSee = HR.includes(req.user.role);
  rows.forEach((r) => { if (!canSee) SENSITIVE.forEach((k) => delete r[k]); });
  res.json({ data: rows, total, page, limit });
}));

router.get('/employees/org-chart', L.auth, wrap(async (req, res) => {
  const rows = db.prepare(`SELECT e.id, e.emp_code, e.first_name||' '||e.last_name AS name, e.designation, e.manager_id, d.name AS department
    FROM employees e LEFT JOIN departments d ON d.id=e.department_id WHERE e.deleted_at IS NULL AND e.status='active'`).all();
  const byId = new Map(rows.map((r) => [r.id, { ...r, children: [] }]));
  const roots = [];
  byId.forEach((n) => (n.manager_id && byId.has(n.manager_id) ? byId.get(n.manager_id).children.push(n) : roots.push(n)));
  res.json(roots);
}));

router.get('/employees/:id', L.auth, wrap(async (req, res) => {
  const e = db.prepare(empSelect('e.id=?')).get(req.params.id);
  if (!e) throw notFound('Employee not found');
  const self = req.user.employee?.id === e.id;
  if (!HR.includes(req.user.role) && !self) SENSITIVE.forEach((k) => delete e[k]);
  e.documents = db.prepare('SELECT * FROM employee_docs WHERE employee_id=? ORDER BY id DESC').all(e.id);
  e.assets = db.prepare('SELECT id, asset_code, name, category, assigned_on FROM assets WHERE assigned_to=?').all(e.id);
  if (HR.includes(req.user.role) || FIN.includes(req.user.role) || self)
    e.salary = db.prepare('SELECT * FROM salary_structures WHERE employee_id=? AND is_current=1').get(e.id) || null;
  e.reports = db.prepare("SELECT id, first_name||' '||last_name AS name, designation FROM employees WHERE manager_id=? AND deleted_at IS NULL").all(e.id);
  res.json(e);
}));

router.post('/employees', L.auth, allow(HR), wrap(async (req, res) => {
  const d = validate(req.body, { first_name: 'required|string|max:60', last_name: 'string|max:60', email: 'required|email', joining_date: 'required|date',
    phone: 'string|max:20', designation: 'string|max:80', dob: 'date' });
  if (db.prepare('SELECT 1 FROM employees WHERE email=?').get(d.email) || db.prepare('SELECT 1 FROM users WHERE email=?').get(d.email))
    throw new HttpError(409, 'An employee/user with this email already exists');
  const data = { ...pick(req.body, EMP_COLS), ...d, emp_code: nextEmpCode(), last_name: d.last_name || '' };
  let tempPassword = null; let userId = null;
  const tx = db.transaction(() => {
    if (req.body.create_login) {
      tempPassword = 'Welcome@' + crypto.randomInt(1000, 9999);
      const role = L.ROLES.includes(req.body.role) ? req.body.role : 'employee';
      userId = insert('users', { email: d.email, password: bcrypt.hashSync(tempPassword, 10), name: `${d.first_name} ${d.last_name || ''}`.trim(), role });
      data.user_id = userId;
    }
    const id = insert('employees', data);
    if (req.body.basic) insert('salary_structures', { employee_id: id, basic: +req.body.basic, hra: +req.body.hra || +req.body.basic * 0.4, allowances: +req.body.allowances || 0, effective_from: d.joining_date });
    return id;
  });
  const id = tx();
  L.audit(req, 'create', 'employee', id, `${d.first_name} ${d.last_name || ''}`);
  L.notifyRoles(HR, 'New employee added', `${d.first_name} ${d.last_name || ''} joined`, '/employees');
  res.status(201).json({ ...db.prepare(empSelect('e.id=?')).get(id), tempPassword });
}));

router.put('/employees/:id', L.auth, wrap(async (req, res) => {
  const e = db.prepare('SELECT * FROM employees WHERE id=? AND deleted_at IS NULL').get(req.params.id);
  if (!e) throw notFound('Employee not found');
  const self = req.user.employee?.id === e.id;
  if (!HR.includes(req.user.role) && !self) throw new HttpError(403, 'Not allowed');
  // employees may only edit their own contact details
  const cols = HR.includes(req.user.role) ? EMP_COLS : ['phone', 'address', 'city', 'emergency_name', 'emergency_phone', 'skills', 'photo', 'bank_name', 'bank_account', 'bank_ifsc', 'pan'];
  const data = pick(req.body, cols);
  if (data.email) validate(data, { email: 'email' });
  if (data.manager_id && Number(data.manager_id) === e.id) throw bad('An employee cannot be their own manager');
  data.updated_at = new Date().toISOString();
  update('employees', e.id, data);
  if (data.email && e.user_id) db.prepare('UPDATE users SET email=? WHERE id=?').run(data.email, e.user_id);
  if (data.status === 'terminated' && e.user_id) db.prepare('UPDATE users SET is_active=0 WHERE id=?').run(e.user_id);
  L.audit(req, 'update', 'employee', e.id, Object.keys(data).join(','));
  res.json(db.prepare(empSelect('e.id=?')).get(e.id));
}));

router.delete('/employees/:id', L.auth, allow(ADMIN), wrap(async (req, res) => {
  const e = db.prepare('SELECT * FROM employees WHERE id=? AND deleted_at IS NULL').get(req.params.id);
  if (!e) throw notFound('Employee not found');
  if (e.user_id === req.user.id) throw bad('You cannot delete yourself');
  db.prepare("UPDATE employees SET deleted_at=datetime('now'), status='terminated' WHERE id=?").run(e.id);
  if (e.user_id) db.prepare('UPDATE users SET is_active=0 WHERE id=?').run(e.user_id);
  L.audit(req, 'delete', 'employee', e.id, e.email);
  res.json({ ok: true });
}));

router.put('/employees/:id/salary', L.auth, allow(FIN), wrap(async (req, res) => {
  const d = validate(req.body, { basic: 'required|number|min:0', hra: 'number|min:0', allowances: 'number|min:0', effective_from: 'date' });
  if (!db.prepare('SELECT 1 FROM employees WHERE id=?').get(req.params.id)) throw notFound('Employee not found');
  db.prepare('UPDATE salary_structures SET is_current=0 WHERE employee_id=?').run(req.params.id);
  const id = insert('salary_structures', { employee_id: req.params.id, basic: d.basic, hra: d.hra ?? d.basic * 0.4, allowances: d.allowances || 0, effective_from: d.effective_from || L.today() });
  L.audit(req, 'salary_revision', 'employee', req.params.id, `basic=${d.basic}`);
  L.notify(L.userIdOfEmployee(+req.params.id), 'Salary revised', 'Your salary structure has been updated.', '/payroll');
  res.json(db.prepare('SELECT * FROM salary_structures WHERE id=?').get(id));
}));
router.get('/employees/:id/salary-history', L.auth, allow(FIN), wrap(async (req, res) => {
  res.json(db.prepare('SELECT * FROM salary_structures WHERE employee_id=? ORDER BY id DESC').all(req.params.id));
}));

router.post('/employees/:id/docs', L.auth, upload.single('file'), wrap(async (req, res) => {
  const e = db.prepare('SELECT * FROM employees WHERE id=?').get(req.params.id);
  if (!e) throw notFound('Employee not found');
  if (!HR.includes(req.user.role) && req.user.employee?.id !== e.id) throw new HttpError(403, 'Not allowed');
  if (!req.file) throw bad('No file uploaded');
  const id = insert('employee_docs', { employee_id: e.id, kind: req.body.kind || 'document', filename: req.file.originalname, path: req.file.filename });
  res.status(201).json(db.prepare('SELECT * FROM employee_docs WHERE id=?').get(id));
}));
router.delete('/employee-docs/:id', L.auth, allow(HR), wrap(async (req, res) => {
  db.prepare('DELETE FROM employee_docs WHERE id=?').run(req.params.id);
  res.json({ ok: true });
}));

// ---------------- user administration ----------------
router.get('/users', L.auth, allow(ADMIN), wrap(async (req, res) => {
  res.json(db.prepare('SELECT id,email,name,role,is_active,last_login,created_at FROM users ORDER BY id').all());
}));
router.put('/users/:id', L.auth, allow(ADMIN), wrap(async (req, res) => {
  const u = db.prepare('SELECT * FROM users WHERE id=?').get(req.params.id);
  if (!u) throw notFound('User not found');
  const data = {};
  if (req.body.role !== undefined) {
    if (!L.ROLES.includes(req.body.role)) throw bad('Invalid role');
    if (u.id === req.user.id && req.body.role !== u.role) throw bad('You cannot change your own role');
    data.role = req.body.role;
  }
  if (req.body.is_active !== undefined) {
    if (u.id === req.user.id) throw bad('You cannot deactivate yourself');
    data.is_active = req.body.is_active ? 1 : 0;
  }
  update('users', u.id, data);
  if (data.is_active === 0) db.prepare('UPDATE refresh_tokens SET revoked=1 WHERE user_id=?').run(u.id);
  L.audit(req, 'update', 'user', u.id, JSON.stringify(data));
  res.json(db.prepare('SELECT id,email,name,role,is_active FROM users WHERE id=?').get(u.id));
}));
router.post('/users/:id/reset-password', L.auth, allow(ADMIN), wrap(async (req, res) => {
  const tmp = 'Reset@' + crypto.randomInt(1000, 9999);
  db.prepare('UPDATE users SET password=?, failed_attempts=0, locked_until=NULL WHERE id=?').run(bcrypt.hashSync(tmp, 10), req.params.id);
  db.prepare('UPDATE refresh_tokens SET revoked=1 WHERE user_id=?').run(req.params.id);
  L.audit(req, 'admin_reset_password', 'user', req.params.id);
  res.json({ tempPassword: tmp });
}));

// ---------------- settings + audit ----------------
router.get('/settings', L.auth, wrap(async (req, res) => {
  const o = {};
  db.prepare("SELECT key,value FROM settings WHERE key NOT LIKE 'jwt_%'").all().forEach((r) => (o[r.key] = r.value));
  res.json(o);
}));
router.put('/settings', L.auth, allow(ADMIN), wrap(async (req, res) => {
  const allowed = ['company_name', 'company_address', 'company_email', 'company_phone', 'currency', 'timezone', 'work_start', 'late_after', 'work_hours'];
  const st = db.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value');
  for (const k of allowed) if (req.body[k] !== undefined) st.run(k, String(req.body[k]));
  L.audit(req, 'update', 'settings', null, Object.keys(req.body).join(','));
  res.json({ ok: true });
}));
router.get('/audit-logs', L.auth, allow(ADMIN), wrap(async (req, res) => {
  const { page, limit, offset } = L.pageParams(req.query);
  const total = db.prepare('SELECT COUNT(*) c FROM audit_logs').get().c;
  res.json({ data: db.prepare('SELECT * FROM audit_logs ORDER BY id DESC LIMIT ? OFFSET ?').all(limit, offset), total, page, limit });
}));

// ---------------- holidays ----------------
router.get('/holidays', L.auth, wrap(async (req, res) => res.json(db.prepare('SELECT * FROM holidays ORDER BY date').all())));
router.post('/holidays', L.auth, allow(ADMIN), wrap(async (req, res) => {
  const d = validate(req.body, { date: 'required|date', name: 'required|string|max:80' });
  if (db.prepare('SELECT 1 FROM holidays WHERE date=?').get(d.date)) throw new HttpError(409, 'A holiday already exists on that date');
  res.status(201).json({ id: insert('holidays', d), ...d });
}));
router.delete('/holidays/:id', L.auth, allow(ADMIN), wrap(async (req, res) => { db.prepare('DELETE FROM holidays WHERE id=?').run(req.params.id); res.json({ ok: true }); }));

// ---------------- announcements ----------------
router.get('/announcements', L.auth, wrap(async (req, res) => res.json(db.prepare('SELECT * FROM announcements ORDER BY id DESC LIMIT 50').all())));
router.post('/announcements', L.auth, allow(HR), wrap(async (req, res) => {
  const d = validate(req.body, { title: 'required|string|max:120', body: 'required|string|max:2000', kind: 'enum:general,urgent,policy,event' });
  const id = insert('announcements', { ...d, kind: d.kind || 'general', author: req.user.name });
  db.prepare('SELECT id FROM users WHERE is_active=1').all().forEach((u) => L.notify(u.id, '📢 ' + d.title, d.body.slice(0, 120), '/announcements'));
  L.audit(req, 'create', 'announcement', id, d.title);
  res.status(201).json(db.prepare('SELECT * FROM announcements WHERE id=?').get(id));
}));
router.delete('/announcements/:id', L.auth, allow(HR), wrap(async (req, res) => { db.prepare('DELETE FROM announcements WHERE id=?').run(req.params.id); res.json({ ok: true }); }));

// ---------------- notifications ----------------
router.get('/notifications', L.auth, wrap(async (req, res) => {
  const rows = db.prepare('SELECT * FROM notifications WHERE user_id=? ORDER BY id DESC LIMIT 100').all(req.user.id);
  res.json({ data: rows, unread: db.prepare('SELECT COUNT(*) c FROM notifications WHERE user_id=? AND is_read=0').get(req.user.id).c });
}));
router.put('/notifications/read-all', L.auth, wrap(async (req, res) => { db.prepare('UPDATE notifications SET is_read=1 WHERE user_id=?').run(req.user.id); res.json({ ok: true }); }));
router.put('/notifications/:id/read', L.auth, wrap(async (req, res) => { db.prepare('UPDATE notifications SET is_read=1 WHERE id=? AND user_id=?').run(req.params.id, req.user.id); res.json({ ok: true }); }));
router.delete('/notifications/:id', L.auth, wrap(async (req, res) => { db.prepare('DELETE FROM notifications WHERE id=? AND user_id=?').run(req.params.id, req.user.id); res.json({ ok: true }); }));

// ---------------- global search ----------------
router.get('/search', L.auth, wrap(async (req, res) => {
  const q = `%${(req.query.q || '').trim()}%`;
  if (q.length < 3) return res.json({ employees: [], jobs: [], projects: [] });
  res.json({
    employees: db.prepare("SELECT id, emp_code, first_name||' '||last_name AS name, designation FROM employees WHERE deleted_at IS NULL AND (first_name||' '||last_name LIKE ? OR email LIKE ? OR emp_code LIKE ?) LIMIT 6").all(q, q, q),
    jobs: db.prepare('SELECT id, title FROM jobs WHERE title LIKE ? LIMIT 5').all(q),
    projects: db.prepare('SELECT id, name FROM projects WHERE name LIKE ? LIMIT 5').all(q),
  });
}));

module.exports = router;

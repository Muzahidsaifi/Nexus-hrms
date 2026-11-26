// Projects & tasks, LMS, assets
const router = require('express').Router();
const PDFDocument = require('pdfkit');
const L = require('../lib');
const { db, wrap, validate, pick, insert, update, HR, ADMIN, allow, bad, notFound, HttpError } = L;

const LEAD = [...HR, 'team_lead'];
const TASK_STATUS = ['backlog', 'todo', 'in_progress', 'review', 'done'];

// =====================================================================
// PROJECTS & TASKS
// =====================================================================
router.get('/projects', L.auth, wrap(async (req, res) => {
  res.json(db.prepare(`SELECT p.*, m.first_name||' '||m.last_name AS manager_name,
    (SELECT COUNT(*) FROM tasks t WHERE t.project_id=p.id) AS tasks_total,
    (SELECT COUNT(*) FROM tasks t WHERE t.project_id=p.id AND t.status='done') AS tasks_done
    FROM projects p LEFT JOIN employees m ON m.id=p.manager_id ORDER BY p.id DESC`).all());
}));
router.post('/projects', L.auth, allow(LEAD), wrap(async (req, res) => {
  const d = validate(req.body, { name: 'required|string|max:120', description: 'string|max:1000', priority: 'enum:low,medium,high,critical', status: 'enum:active,on_hold,completed,cancelled', start_date: 'date', end_date: 'date' });
  if (d.start_date && d.end_date && d.end_date < d.start_date) throw bad('End date cannot be before start date');
  const id = insert('projects', { ...d, manager_id: req.body.manager_id || req.user.employee?.id || null });
  L.audit(req, 'create', 'project', id, d.name);
  res.status(201).json(db.prepare('SELECT * FROM projects WHERE id=?').get(id));
}));
router.put('/projects/:id', L.auth, allow(LEAD), wrap(async (req, res) => {
  if (!db.prepare('SELECT 1 FROM projects WHERE id=?').get(req.params.id)) throw notFound('Project not found');
  update('projects', req.params.id, pick(req.body, ['name', 'description', 'status', 'priority', 'start_date', 'end_date', 'manager_id']));
  res.json(db.prepare('SELECT * FROM projects WHERE id=?').get(req.params.id));
}));
router.delete('/projects/:id', L.auth, allow(HR), wrap(async (req, res) => {
  db.prepare('DELETE FROM projects WHERE id=?').run(req.params.id);
  L.audit(req, 'delete', 'project', req.params.id);
  res.json({ ok: true });
}));

const TASK_SELECT = `SELECT t.*, a.first_name||' '||a.last_name AS assignee_name, p.name AS project_name,
  (SELECT COUNT(*) FROM task_comments c WHERE c.task_id=t.id) AS comments FROM tasks t LEFT JOIN employees a ON a.id=t.assignee_id JOIN projects p ON p.id=t.project_id`;
router.get('/tasks', L.auth, wrap(async (req, res) => {
  const where = []; const args = [];
  if (req.query.project_id) { where.push('t.project_id=?'); args.push(req.query.project_id); }
  if (req.query.mine === '1') { where.push('t.assignee_id=?'); args.push(req.user.employee?.id || -1); }
  res.json(db.prepare(`${TASK_SELECT} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY t.id DESC LIMIT 500`).all(...args));
}));
router.post('/tasks', L.auth, wrap(async (req, res) => {
  const d = validate(req.body, { project_id: 'required|int', title: 'required|string|max:150', description: 'string|max:2000', status: 'enum:backlog,todo,in_progress,review,done',
    priority: 'enum:low,medium,high,critical', due_date: 'date', estimated_hours: 'number|min:0', assignee_id: 'int' });
  if (!db.prepare('SELECT 1 FROM projects WHERE id=?').get(d.project_id)) throw bad('Unknown project');
  const id = insert('tasks', { ...d, status: d.status || 'todo' });
  if (d.assignee_id && d.assignee_id !== req.user.employee?.id) L.notify(L.userIdOfEmployee(d.assignee_id), 'Task assigned', d.title, '/projects');
  res.status(201).json(db.prepare(`${TASK_SELECT} WHERE t.id=?`).get(id));
}));
router.put('/tasks/:id', L.auth, wrap(async (req, res) => {
  const t = db.prepare('SELECT * FROM tasks WHERE id=?').get(req.params.id);
  if (!t) throw notFound('Task not found');
  const isAssignee = t.assignee_id && t.assignee_id === req.user.employee?.id;
  if (!LEAD.includes(req.user.role) && !isAssignee) throw new HttpError(403, 'Only the assignee, team leads or HR can edit this task');
  const cols = LEAD.includes(req.user.role) ? ['title', 'description', 'status', 'priority', 'due_date', 'estimated_hours', 'assignee_id'] : ['status', 'description'];
  const data = pick(req.body, cols);
  if (data.status && !TASK_STATUS.includes(data.status)) throw bad('Invalid status');
  update('tasks', t.id, data);
  if (data.assignee_id && data.assignee_id !== t.assignee_id) L.notify(L.userIdOfEmployee(+data.assignee_id), 'Task assigned', t.title, '/projects');
  res.json(db.prepare(`${TASK_SELECT} WHERE t.id=?`).get(t.id));
}));
router.delete('/tasks/:id', L.auth, allow(LEAD), wrap(async (req, res) => { db.prepare('DELETE FROM tasks WHERE id=?').run(req.params.id); res.json({ ok: true }); }));
router.post('/tasks/:id/log-time', L.auth, wrap(async (req, res) => {
  const { hours } = validate(req.body, { hours: 'required|number|min:0.1|max:24' });
  const t = db.prepare('SELECT * FROM tasks WHERE id=?').get(req.params.id);
  if (!t) throw notFound('Task not found');
  db.prepare('UPDATE tasks SET logged_hours=logged_hours+? WHERE id=?').run(hours, t.id);
  res.json(db.prepare(`${TASK_SELECT} WHERE t.id=?`).get(t.id));
}));
router.get('/tasks/:id/comments', L.auth, wrap(async (req, res) => res.json(db.prepare('SELECT * FROM task_comments WHERE task_id=? ORDER BY id').all(req.params.id))));
router.post('/tasks/:id/comments', L.auth, wrap(async (req, res) => {
  const { body } = validate(req.body, { body: 'required|string|max:1000' });
  const t = db.prepare('SELECT * FROM tasks WHERE id=?').get(req.params.id);
  if (!t) throw notFound('Task not found');
  const id = insert('task_comments', { task_id: t.id, user_id: req.user.id, user_name: req.user.name, body });
  if (t.assignee_id && t.assignee_id !== req.user.employee?.id) L.notify(L.userIdOfEmployee(t.assignee_id), 'New comment', `${req.user.name} on "${t.title}"`, '/projects');
  res.status(201).json(db.prepare('SELECT * FROM task_comments WHERE id=?').get(id));
}));
router.get('/workload', L.auth, allow(LEAD), wrap(async (req, res) => {
  res.json(db.prepare(`SELECT e.id, e.first_name||' '||e.last_name AS name,
    SUM(CASE WHEN t.status!='done' THEN 1 ELSE 0 END) AS open_tasks, SUM(CASE WHEN t.status='done' THEN 1 ELSE 0 END) AS done_tasks,
    ROUND(COALESCE(SUM(t.logged_hours),0),1) AS logged_hours, ROUND(COALESCE(SUM(CASE WHEN t.status!='done' THEN t.estimated_hours END),0),1) AS remaining_hours
    FROM employees e JOIN tasks t ON t.assignee_id=e.id GROUP BY e.id ORDER BY open_tasks DESC`).all());
}));

// =====================================================================
// LMS
// =====================================================================
router.get('/courses', L.auth, wrap(async (req, res) => {
  const me = req.user.employee?.id || -1;
  res.json(db.prepare(`SELECT c.*, (SELECT COUNT(*) FROM enrollments e WHERE e.course_id=c.id) AS enrolled,
    (SELECT COUNT(*) FROM enrollments e WHERE e.course_id=c.id AND e.status='completed') AS completed,
    en.id AS enrollment_id, en.progress AS my_progress, en.status AS my_status FROM courses c LEFT JOIN enrollments en ON en.course_id=c.id AND en.employee_id=? ORDER BY c.id DESC`).all(me));
}));
router.post('/courses', L.auth, allow(HR), wrap(async (req, res) => {
  const d = validate(req.body, { title: 'required|string|max:150', description: 'string|max:1000', category: 'string|max:50', level: 'enum:beginner,intermediate,advanced', duration_hours: 'number|min:0.5', instructor: 'string|max:80', video_url: 'string|max:300' });
  const id = insert('courses', d);
  L.audit(req, 'create', 'course', id, d.title);
  res.status(201).json(db.prepare('SELECT * FROM courses WHERE id=?').get(id));
}));
router.put('/courses/:id', L.auth, allow(HR), wrap(async (req, res) => {
  update('courses', req.params.id, pick(req.body, ['title', 'description', 'category', 'level', 'duration_hours', 'instructor', 'video_url']));
  res.json(db.prepare('SELECT * FROM courses WHERE id=?').get(req.params.id));
}));
router.delete('/courses/:id', L.auth, allow(HR), wrap(async (req, res) => { db.prepare('DELETE FROM courses WHERE id=?').run(req.params.id); res.json({ ok: true }); }));
router.post('/courses/:id/enroll', L.auth, wrap(async (req, res) => {
  const me = req.user.employee?.id;
  if (!me) throw bad('No employee profile');
  if (!db.prepare('SELECT 1 FROM courses WHERE id=?').get(req.params.id)) throw notFound('Course not found');
  if (db.prepare('SELECT 1 FROM enrollments WHERE course_id=? AND employee_id=?').get(req.params.id, me)) throw new HttpError(409, 'Already enrolled');
  insert('enrollments', { course_id: req.params.id, employee_id: me });
  res.status(201).json({ ok: true });
}));
router.post('/courses/:id/assign', L.auth, allow(HR), wrap(async (req, res) => {
  const ids = Array.isArray(req.body.employee_ids) ? req.body.employee_ids : [];
  if (!ids.length) throw bad('Select at least one employee');
  const c = db.prepare('SELECT * FROM courses WHERE id=?').get(req.params.id);
  if (!c) throw notFound('Course not found');
  let n = 0;
  ids.forEach((e) => { if (!db.prepare('SELECT 1 FROM enrollments WHERE course_id=? AND employee_id=?').get(c.id, e)) { insert('enrollments', { course_id: c.id, employee_id: e }); L.notify(L.userIdOfEmployee(e), 'Course assigned', c.title, '/learning'); n++; } });
  res.json({ assigned: n });
}));
router.put('/enrollments/:id/progress', L.auth, wrap(async (req, res) => {
  const en = db.prepare('SELECT * FROM enrollments WHERE id=?').get(req.params.id);
  if (!en || en.employee_id !== req.user.employee?.id) throw notFound('Enrollment not found');
  const p = Math.max(0, Math.min(100, Math.round(Number(req.body.progress))));
  if (Number.isNaN(p)) throw bad('progress must be a number');
  const status = p >= 100 ? 'completed' : p > 0 ? 'in_progress' : 'enrolled';
  db.prepare('UPDATE enrollments SET progress=?, status=?, completed_at=? WHERE id=?').run(p, status, p >= 100 ? new Date().toISOString().slice(0, 10) : null, en.id);
  res.json(db.prepare('SELECT * FROM enrollments WHERE id=?').get(en.id));
}));
router.get('/learning/leaderboard', L.auth, wrap(async (req, res) => {
  res.json(db.prepare(`SELECT e.id, e.first_name||' '||e.last_name AS name, SUM(CASE WHEN en.status='completed' THEN 1 ELSE 0 END) AS completed,
    COUNT(en.id) AS enrolled, ROUND(AVG(en.progress)) AS avg_progress FROM employees e JOIN enrollments en ON en.employee_id=e.id GROUP BY e.id ORDER BY completed DESC, avg_progress DESC LIMIT 10`).all());
}));
router.get('/enrollments/:id/certificate', L.auth, wrap(async (req, res) => {
  const en = db.prepare(`SELECT en.*, c.title, e.first_name||' '||e.last_name AS name FROM enrollments en JOIN courses c ON c.id=en.course_id JOIN employees e ON e.id=en.employee_id WHERE en.id=?`).get(req.params.id);
  if (!en) throw notFound('Enrollment not found');
  if (en.employee_id !== req.user.employee?.id && !HR.includes(req.user.role)) throw new HttpError(403, 'Not allowed');
  if (en.status !== 'completed') throw bad('Complete the course to receive a certificate');
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="certificate-${en.id}.pdf"`);
  const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 50 });
  doc.pipe(res);
  doc.rect(25, 25, 792, 545).lineWidth(3).stroke('#2563EB');
  doc.fontSize(34).fillColor('#2563EB').text('Certificate of Completion', 0, 130, { align: 'center' });
  doc.fontSize(14).fillColor('#555').text('This certifies that', 0, 205, { align: 'center' });
  doc.fontSize(30).fillColor('#111').text(en.name, 0, 235, { align: 'center' });
  doc.fontSize(14).fillColor('#555').text('has successfully completed the course', 0, 290, { align: 'center' });
  doc.fontSize(22).fillColor('#7C3AED').text(en.title, 0, 320, { align: 'center' });
  doc.fontSize(11).fillColor('#777').text(`Completed on ${en.completed_at || L.today()}`, 0, 400, { align: 'center' });
  doc.end();
}));

// =====================================================================
// ASSETS
// =====================================================================
const ASSET_SELECT = `SELECT a.*, e.first_name||' '||e.last_name AS assignee_name, e.emp_code AS assignee_code FROM assets a LEFT JOIN employees e ON e.id=a.assigned_to`;
router.get('/assets', L.auth, wrap(async (req, res) => {
  if (HR.includes(req.user.role)) return res.json(db.prepare(`${ASSET_SELECT} ORDER BY a.id DESC`).all());
  res.json(db.prepare(`${ASSET_SELECT} WHERE a.assigned_to=? ORDER BY a.id DESC`).all(req.user.employee?.id || -1));
}));
router.post('/assets', L.auth, allow(HR), wrap(async (req, res) => {
  const d = validate(req.body, { name: 'required|string|max:120', category: 'required|string|max:50', serial_no: 'string|max:60', purchase_date: 'date', value: 'number|min:0', condition: 'enum:new,excellent,good,fair,poor' });
  const n = db.prepare('SELECT COUNT(*) c FROM assets').get().c + 1;
  const id = insert('assets', { ...d, asset_code: 'AST-' + String(n).padStart(4, '0'), notes: req.body.notes || null });
  L.audit(req, 'create', 'asset', id, d.name);
  res.status(201).json(db.prepare(`${ASSET_SELECT} WHERE a.id=?`).get(id));
}));
router.put('/assets/:id', L.auth, allow(HR), wrap(async (req, res) => {
  const data = pick(req.body, ['name', 'category', 'serial_no', 'purchase_date', 'value', 'condition', 'status', 'notes']);
  if (data.status === 'assigned') throw bad('Use the assign action to assign an asset');
  update('assets', req.params.id, data);
  res.json(db.prepare(`${ASSET_SELECT} WHERE a.id=?`).get(req.params.id));
}));
router.delete('/assets/:id', L.auth, allow(HR), wrap(async (req, res) => {
  const a = db.prepare('SELECT * FROM assets WHERE id=?').get(req.params.id);
  if (a?.status === 'assigned') throw bad('Return the asset before deleting it');
  db.prepare('DELETE FROM assets WHERE id=?').run(req.params.id);
  res.json({ ok: true });
}));
router.post('/assets/:id/assign', L.auth, allow(HR), wrap(async (req, res) => {
  const { employee_id } = validate(req.body, { employee_id: 'required|int' });
  const a = db.prepare('SELECT * FROM assets WHERE id=?').get(req.params.id);
  if (!a) throw notFound('Asset not found');
  if (a.status !== 'available') throw bad(`Asset is ${a.status} and cannot be assigned`);
  if (!db.prepare('SELECT 1 FROM employees WHERE id=? AND deleted_at IS NULL').get(employee_id)) throw bad('Unknown employee');
  db.prepare("UPDATE assets SET status='assigned', assigned_to=?, assigned_on=? WHERE id=?").run(employee_id, L.today(), a.id);
  L.notify(L.userIdOfEmployee(employee_id), 'Asset assigned', `${a.name} (${a.asset_code}) is now assigned to you.`, '/assets');
  L.audit(req, 'assign', 'asset', a.id, `to ${employee_id}`);
  res.json(db.prepare(`${ASSET_SELECT} WHERE a.id=?`).get(a.id));
}));
router.post('/assets/:id/return', L.auth, wrap(async (req, res) => {
  const a = db.prepare('SELECT * FROM assets WHERE id=?').get(req.params.id);
  if (!a) throw notFound('Asset not found');
  if (a.status !== 'assigned') throw bad('Asset is not assigned');
  if (!HR.includes(req.user.role) && a.assigned_to !== req.user.employee?.id) throw new HttpError(403, 'Not allowed');
  db.prepare("UPDATE assets SET status='available', assigned_to=NULL, assigned_on=NULL WHERE id=?").run(a.id);
  L.audit(req, 'return', 'asset', a.id);
  res.json(db.prepare(`${ASSET_SELECT} WHERE a.id=?`).get(a.id));
}));
router.post('/assets/request', L.auth, wrap(async (req, res) => {
  const d = validate(req.body, { category: 'required|string|max:50', reason: 'required|string|min:5|max:300' });
  L.notifyRoles(HR, 'Asset request', `${req.user.name} requested a ${d.category}: ${d.reason}`, '/assets');
  res.status(201).json({ ok: true });
}));

module.exports = router;

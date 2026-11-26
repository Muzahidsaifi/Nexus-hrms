// Recruitment (ATS), performance management
const router = require('express').Router();
const PDFDocument = require('pdfkit');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const multer = require('multer');
const L = require('../lib');
const { db, wrap, validate, pick, insert, update, HR, REC, allow, bad, notFound, HttpError } = L;
const { nextEmpCode } = require('./auth');

const UPLOAD_DIR = process.env.UPLOAD_DIR || path.join(__dirname, '..', '..', 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });
const resumeUpload = multer({
  storage: multer.diskStorage({ destination: UPLOAD_DIR, filename: (r, f, cb) => cb(null, crypto.randomBytes(12).toString('hex') + path.extname(f.originalname).toLowerCase()) }),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (r, f, cb) => cb(['.pdf', '.doc', '.docx'].includes(path.extname(f.originalname).toLowerCase()) ? null : bad('Resume must be PDF/DOC/DOCX'), true),
});

const STAGES = ['applied', 'screening', 'interview', 'offer', 'hired', 'rejected'];

// Rule-based candidate score (0-100): skills overlap (60) + experience fit (30) + completeness (10).
// Structured so an ML/LLM ranker can replace it later.
function scoreCandidate(job, c) {
  const need = (job.skills || '').toLowerCase().split(/[,;\n]/).map((s) => s.trim()).filter(Boolean);
  const have = (c.skills || '').toLowerCase().split(/[,;\n]/).map((s) => s.trim()).filter(Boolean);
  const overlap = need.length ? need.filter((n) => have.some((h) => h.includes(n) || n.includes(h))).length / need.length : 0.5;
  const exp = Number(c.experience) || 0;
  let fit = 1;
  if (exp < job.exp_min) fit = Math.max(0, 1 - (job.exp_min - exp) / Math.max(1, job.exp_min));
  else if (exp > job.exp_max + 3) fit = 0.7;
  const complete = (c.phone ? 0.4 : 0) + (c.resume ? 0.4 : 0) + (c.cover_letter ? 0.2 : 0);
  return Math.round(overlap * 60 + fit * 30 + complete * 10);
}

// ---------- public careers portal ----------
router.get('/careers/jobs', wrap(async (req, res) => {
  res.json(db.prepare(`SELECT j.id,j.title,j.location,j.job_type,j.exp_min,j.exp_max,j.description,j.skills,j.openings,d.name AS department,j.created_at
    FROM jobs j LEFT JOIN departments d ON d.id=j.department_id WHERE j.status='open' ORDER BY j.id DESC`).all());
}));
router.post('/careers/apply', resumeUpload.single('resume'), wrap(async (req, res) => {
  const d = validate(req.body, { job_id: 'required|int', name: 'required|string|min:2|max:80', email: 'required|email', phone: 'string|max:20', experience: 'number|min:0|max:60',
    skills: 'string|max:500', cover_letter: 'string|max:2000', current_company: 'string|max:100', expected_salary: 'number|min:0' });
  const job = db.prepare("SELECT * FROM jobs WHERE id=? AND status='open'").get(d.job_id);
  if (!job) throw bad('This job is no longer accepting applications');
  if (db.prepare('SELECT 1 FROM candidates WHERE job_id=? AND email=?').get(d.job_id, d.email)) throw new HttpError(409, 'You have already applied for this job');
  const data = { ...d, resume: req.file?.filename || null, source: 'careers' };
  data.score = scoreCandidate(job, data);
  const id = insert('candidates', data);
  L.notifyRoles(REC, 'New application', `${d.name} applied for ${job.title}`, '/recruitment');
  res.status(201).json({ ok: true, id, message: 'Application submitted successfully' });
}));

// ---------- jobs ----------
router.get('/jobs', L.auth, allow(REC), wrap(async (req, res) => {
  res.json(db.prepare(`SELECT j.*, d.name AS department, (SELECT COUNT(*) FROM candidates c WHERE c.job_id=j.id) AS applicants,
    (SELECT COUNT(*) FROM candidates c WHERE c.job_id=j.id AND c.stage='hired') AS hired FROM jobs j LEFT JOIN departments d ON d.id=j.department_id ORDER BY j.id DESC`).all());
}));
const JOB_COLS = ['title', 'department_id', 'location', 'job_type', 'exp_min', 'exp_max', 'salary_min', 'salary_max', 'description', 'skills', 'openings', 'status'];
router.post('/jobs', L.auth, allow(REC), wrap(async (req, res) => {
  const d = validate(req.body, { title: 'required|string|max:120', openings: 'int|min:1', exp_min: 'int|min:0', exp_max: 'int|min:0', status: 'enum:open,paused,closed,draft' });
  if (d.exp_min != null && d.exp_max != null && d.exp_min > d.exp_max) throw bad('Minimum experience cannot exceed maximum');
  const id = insert('jobs', { ...pick(req.body, JOB_COLS), ...d });
  L.audit(req, 'create', 'job', id, d.title);
  res.status(201).json(db.prepare('SELECT * FROM jobs WHERE id=?').get(id));
}));
router.put('/jobs/:id', L.auth, allow(REC), wrap(async (req, res) => {
  if (!db.prepare('SELECT 1 FROM jobs WHERE id=?').get(req.params.id)) throw notFound('Job not found');
  update('jobs', req.params.id, pick(req.body, JOB_COLS));
  res.json(db.prepare('SELECT * FROM jobs WHERE id=?').get(req.params.id));
}));
router.delete('/jobs/:id', L.auth, allow(REC), wrap(async (req, res) => {
  db.prepare('DELETE FROM jobs WHERE id=?').run(req.params.id);
  L.audit(req, 'delete', 'job', req.params.id);
  res.json({ ok: true });
}));

// ---------- candidates ----------
const CAND_SELECT = `SELECT c.*, j.title AS job_title FROM candidates c JOIN jobs j ON j.id=c.job_id`;
router.get('/candidates', L.auth, allow(REC), wrap(async (req, res) => {
  const where = []; const args = [];
  if (req.query.job_id) { where.push('c.job_id=?'); args.push(req.query.job_id); }
  if (req.query.stage) { where.push('c.stage=?'); args.push(req.query.stage); }
  if (req.query.q) { where.push('(c.name LIKE ? OR c.email LIKE ?)'); args.push(`%${req.query.q}%`, `%${req.query.q}%`); }
  res.json(db.prepare(`${CAND_SELECT} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY c.score DESC, c.id DESC LIMIT 500`).all(...args));
}));
router.get('/candidates/:id', L.auth, allow(REC), wrap(async (req, res) => {
  const c = db.prepare(`${CAND_SELECT} WHERE c.id=?`).get(req.params.id);
  if (!c) throw notFound('Candidate not found');
  c.interviews = db.prepare(`SELECT i.*, e.first_name||' '||e.last_name AS interviewer FROM interviews i LEFT JOIN employees e ON e.id=i.interviewer_id WHERE i.candidate_id=? ORDER BY i.scheduled_at`).all(c.id);
  res.json(c);
}));
router.post('/candidates', L.auth, allow(REC), resumeUpload.single('resume'), wrap(async (req, res) => {
  const d = validate(req.body, { job_id: 'required|int', name: 'required|string|max:80', email: 'required|email', phone: 'string|max:20', experience: 'number|min:0', skills: 'string|max:500', source: 'string|max:40' });
  const job = db.prepare('SELECT * FROM jobs WHERE id=?').get(d.job_id);
  if (!job) throw bad('Unknown job');
  if (db.prepare('SELECT 1 FROM candidates WHERE job_id=? AND email=?').get(d.job_id, d.email)) throw new HttpError(409, 'Candidate already exists for this job');
  const data = { ...d, resume: req.file?.filename || null };
  data.score = scoreCandidate(job, data);
  const id = insert('candidates', data);
  res.status(201).json(db.prepare(`${CAND_SELECT} WHERE c.id=?`).get(id));
}));
router.put('/candidates/:id/stage', L.auth, allow(REC), wrap(async (req, res) => {
  const { stage } = validate(req.body, { stage: 'required|string' });
  if (!STAGES.includes(stage)) throw bad('Invalid stage');
  const c = db.prepare('SELECT * FROM candidates WHERE id=?').get(req.params.id);
  if (!c) throw notFound('Candidate not found');
  db.prepare('UPDATE candidates SET stage=? WHERE id=?').run(stage, c.id);
  L.audit(req, 'stage_change', 'candidate', c.id, `${c.stage} → ${stage}`);
  res.json(db.prepare(`${CAND_SELECT} WHERE c.id=?`).get(c.id));
}));
router.put('/candidates/:id', L.auth, allow(REC), wrap(async (req, res) => {
  update('candidates', req.params.id, pick(req.body, ['notes', 'score', 'phone', 'expected_salary', 'skills']));
  res.json(db.prepare(`${CAND_SELECT} WHERE c.id=?`).get(req.params.id));
}));
router.delete('/candidates/:id', L.auth, allow(REC), wrap(async (req, res) => { db.prepare('DELETE FROM candidates WHERE id=?').run(req.params.id); res.json({ ok: true }); }));

// convert a hired candidate to an employee
router.post('/candidates/:id/convert', L.auth, allow(HR), wrap(async (req, res) => {
  const c = db.prepare(`${CAND_SELECT} WHERE c.id=?`).get(req.params.id);
  if (!c) throw notFound('Candidate not found');
  if (c.stage !== 'hired') throw bad('Move the candidate to "hired" first');
  if (db.prepare('SELECT 1 FROM employees WHERE email=?').get(c.email)) throw new HttpError(409, 'An employee with this email already exists');
  const d = validate(req.body, { joining_date: 'required|date', basic: 'number|min:0' });
  const job = db.prepare('SELECT * FROM jobs WHERE id=?').get(c.job_id);
  const [first, ...rest] = c.name.split(/\s+/);
  const id = insert('employees', { emp_code: nextEmpCode(), first_name: first, last_name: rest.join(' '), email: c.email, phone: c.phone, joining_date: d.joining_date,
    department_id: job.department_id, designation: req.body.designation || job.title });
  if (d.basic) insert('salary_structures', { employee_id: id, basic: d.basic, hra: d.basic * 0.4, allowances: 0, effective_from: d.joining_date });
  L.audit(req, 'convert_candidate', 'employee', id, c.name);
  res.status(201).json({ employee_id: id });
}));

router.get('/candidates/:id/offer-letter', L.auth, allow(HR, 'recruiter'), wrap(async (req, res) => {
  const c = db.prepare(`${CAND_SELECT} WHERE c.id=?`).get(req.params.id);
  if (!c) throw notFound('Candidate not found');
  const ctc = Number(req.query.ctc) || c.expected_salary || 0;
  const join = req.query.joining_date || '';
  const company = db.prepare("SELECT value FROM settings WHERE key='company_name'").get()?.value || 'Nexus HRM';
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="offer-${c.name.replace(/\W+/g, '_')}.pdf"`);
  const doc = new PDFDocument({ size: 'A4', margin: 60 });
  doc.pipe(res);
  doc.fontSize(22).fillColor('#2563EB').text(company);
  doc.moveDown().fontSize(10).fillColor('#666').text(`Date: ${L.today()}`);
  doc.moveDown(2).fillColor('#111').fontSize(14).text('Offer of Employment');
  doc.moveDown().fontSize(11).text(`Dear ${c.name},`);
  doc.moveDown().text(`We are delighted to offer you the position of ${c.job_title} at ${company}.`);
  doc.moveDown().text(`Annual CTC: Rs. ${Number(ctc).toLocaleString('en-IN')}`);
  if (join) doc.text(`Proposed date of joining: ${join}`);
  doc.moveDown().text('This offer is subject to satisfactory background verification and submission of required documents. Please sign and return a copy of this letter to confirm your acceptance.');
  doc.moveDown(3).text('Sincerely,').moveDown().text('Human Resources').text(company);
  doc.end();
}));

// ---------- interviews ----------
router.get('/interviews', L.auth, allow(REC, 'team_lead'), wrap(async (req, res) => {
  const where = []; const args = [];
  if (req.query.candidate_id) { where.push('i.candidate_id=?'); args.push(req.query.candidate_id); }
  if (!REC.includes(req.user.role)) { where.push('i.interviewer_id=?'); args.push(req.user.employee?.id || -1); }
  res.json(db.prepare(`SELECT i.*, c.name AS candidate_name, j.title AS job_title, e.first_name||' '||e.last_name AS interviewer
    FROM interviews i JOIN candidates c ON c.id=i.candidate_id JOIN jobs j ON j.id=c.job_id LEFT JOIN employees e ON e.id=i.interviewer_id
    ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY i.scheduled_at DESC LIMIT 200`).all(...args));
}));
router.post('/interviews', L.auth, allow(REC), wrap(async (req, res) => {
  const d = validate(req.body, { candidate_id: 'required|int', scheduled_at: 'required|string', interviewer_id: 'int', round: 'int|min:1', mode: 'enum:video,in_person,phone' });
  if (isNaN(new Date(d.scheduled_at))) throw bad('scheduled_at must be a valid date/time');
  const cand = db.prepare('SELECT * FROM candidates WHERE id=?').get(d.candidate_id);
  if (!cand) throw notFound('Candidate not found');
  if (d.interviewer_id) {
    const clash = db.prepare("SELECT 1 FROM interviews WHERE interviewer_id=? AND scheduled_at=? AND status='scheduled'").get(d.interviewer_id, d.scheduled_at);
    if (clash) throw new HttpError(409, 'Interviewer already has an interview at that time');
  }
  const id = insert('interviews', d);
  if (cand.stage === 'applied' || cand.stage === 'screening') db.prepare("UPDATE candidates SET stage='interview' WHERE id=?").run(cand.id);
  if (d.interviewer_id) L.notify(L.userIdOfEmployee(d.interviewer_id), 'Interview scheduled', `${cand.name} — ${d.scheduled_at}`, '/recruitment');
  res.status(201).json(db.prepare('SELECT * FROM interviews WHERE id=?').get(id));
}));
router.put('/interviews/:id', L.auth, allow(REC, 'team_lead', 'employee'), wrap(async (req, res) => {
  const i = db.prepare('SELECT * FROM interviews WHERE id=?').get(req.params.id);
  if (!i) throw notFound('Interview not found');
  if (!REC.includes(req.user.role) && i.interviewer_id !== req.user.employee?.id) throw new HttpError(403, 'Only the assigned interviewer can submit feedback');
  const data = pick(req.body, ['status', 'rating', 'feedback']);
  if (data.rating != null && (data.rating < 1 || data.rating > 5)) throw bad('Rating must be 1-5');
  if (data.feedback && !data.status) data.status = 'completed';
  update('interviews', i.id, data);
  res.json(db.prepare('SELECT * FROM interviews WHERE id=?').get(i.id));
}));

// =====================================================================
// PERFORMANCE
// =====================================================================
router.get('/review-cycles', L.auth, wrap(async (req, res) => {
  res.json(db.prepare(`SELECT c.*, (SELECT COUNT(*) FROM reviews r WHERE r.cycle_id=c.id) AS total,
    (SELECT COUNT(*) FROM reviews r WHERE r.cycle_id=c.id AND r.status='completed') AS completed FROM review_cycles c ORDER BY c.id DESC`).all());
}));
router.post('/review-cycles', L.auth, allow(HR), wrap(async (req, res) => {
  const d = validate(req.body, { name: 'required|string|max:80', start_date: 'required|date', end_date: 'required|date' });
  if (d.end_date < d.start_date) throw bad('End date must be after start date');
  const id = insert('review_cycles', d);
  // launch: one review per active employee, reviewer = manager
  const emps = db.prepare("SELECT id, manager_id, user_id FROM employees WHERE deleted_at IS NULL AND status='active'").all();
  db.transaction(() => emps.forEach((e) => insert('reviews', { cycle_id: id, employee_id: e.id, reviewer_id: e.manager_id })))();
  emps.forEach((e) => L.notify(e.user_id, 'Performance review started', `Please complete your self-assessment for "${d.name}".`, '/performance'));
  L.audit(req, 'create', 'review_cycle', id, d.name);
  res.status(201).json(db.prepare('SELECT * FROM review_cycles WHERE id=?').get(id));
}));
router.put('/review-cycles/:id/close', L.auth, allow(HR), wrap(async (req, res) => {
  db.prepare("UPDATE review_cycles SET status='closed' WHERE id=?").run(req.params.id);
  res.json({ ok: true });
}));

const REV_SELECT = `SELECT r.*, e.first_name||' '||e.last_name AS employee_name, e.emp_code, e.designation, rv.first_name||' '||rv.last_name AS reviewer_name, c.name AS cycle_name
  FROM reviews r JOIN employees e ON e.id=r.employee_id LEFT JOIN employees rv ON rv.id=r.reviewer_id JOIN review_cycles c ON c.id=r.cycle_id`;
router.get('/reviews', L.auth, wrap(async (req, res) => {
  const where = []; const args = [];
  if (req.query.cycle_id) { where.push('r.cycle_id=?'); args.push(req.query.cycle_id); }
  if (!HR.includes(req.user.role)) {
    const me = req.user.employee?.id || -1;
    where.push('(r.employee_id=? OR r.reviewer_id=?)'); args.push(me, me);
  }
  res.json(db.prepare(`${REV_SELECT} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY r.id DESC LIMIT 500`).all(...args));
}));
router.put('/reviews/:id/self', L.auth, wrap(async (req, res) => {
  const r = db.prepare('SELECT * FROM reviews WHERE id=?').get(req.params.id);
  if (!r) throw notFound('Review not found');
  if (r.employee_id !== req.user.employee?.id) throw new HttpError(403, 'You can only submit your own self-assessment');
  if (r.status === 'completed') throw bad('Review is already completed');
  const d = validate(req.body, { self_rating: 'required|number|min:1|max:5', self_comments: 'required|string|min:5|max:2000' });
  db.prepare("UPDATE reviews SET self_rating=?, self_comments=?, status='self_submitted', updated_at=datetime('now') WHERE id=?").run(d.self_rating, d.self_comments, r.id);
  if (r.reviewer_id) L.notify(L.userIdOfEmployee(r.reviewer_id), 'Review awaiting you', 'A team member submitted their self-assessment.', '/performance');
  res.json(db.prepare(`${REV_SELECT} WHERE r.id=?`).get(r.id));
}));
router.put('/reviews/:id/manager', L.auth, wrap(async (req, res) => {
  const r = db.prepare('SELECT * FROM reviews WHERE id=?').get(req.params.id);
  if (!r) throw notFound('Review not found');
  if (r.employee_id === req.user.employee?.id) throw new HttpError(403, 'You cannot review yourself');
  if (!HR.includes(req.user.role) && r.reviewer_id !== req.user.employee?.id) throw new HttpError(403, 'Only the reviewing manager or HR can submit this');
  if (r.status === 'pending') throw bad('The employee has not submitted a self-assessment yet');
  const d = validate(req.body, { manager_rating: 'required|number|min:1|max:5', manager_comments: 'required|string|min:5|max:2000' });
  db.prepare("UPDATE reviews SET manager_rating=?, manager_comments=?, promotion_recommended=?, status='completed', updated_at=datetime('now') WHERE id=?")
    .run(d.manager_rating, d.manager_comments, req.body.promotion_recommended ? 1 : 0, r.id);
  L.notify(L.userIdOfEmployee(r.employee_id), 'Performance review completed', `Your manager rated you ${d.manager_rating}/5.`, '/performance');
  L.audit(req, 'complete', 'review', r.id);
  res.json(db.prepare(`${REV_SELECT} WHERE r.id=?`).get(r.id));
}));

// goals / OKRs / KPIs
router.get('/goals', L.auth, wrap(async (req, res) => {
  let id = req.user.employee?.id;
  const where = []; const args = [];
  if (req.query.employee_id && (HR.includes(req.user.role) || req.user.role === 'team_lead')) id = +req.query.employee_id;
  if (req.query.all === '1' && HR.includes(req.user.role)) { /* all */ } else { where.push('g.employee_id=?'); args.push(id || -1); }
  res.json(db.prepare(`SELECT g.*, e.first_name||' '||e.last_name AS employee_name FROM goals g JOIN employees e ON e.id=g.employee_id ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY g.id DESC`).all(...args));
}));
router.post('/goals', L.auth, wrap(async (req, res) => {
  const d = validate(req.body, { title: 'required|string|max:150', description: 'string|max:500', kind: 'enum:goal,okr,kpi', target_date: 'date' });
  let emp = req.user.employee?.id;
  if (req.body.employee_id && (HR.includes(req.user.role) || req.user.role === 'team_lead')) emp = +req.body.employee_id;
  if (!emp) throw bad('No employee profile');
  const id = insert('goals', { ...d, kind: d.kind || 'goal', employee_id: emp });
  if (emp !== req.user.employee?.id) L.notify(L.userIdOfEmployee(emp), 'New goal assigned', d.title, '/performance');
  res.status(201).json(db.prepare('SELECT * FROM goals WHERE id=?').get(id));
}));
router.put('/goals/:id', L.auth, wrap(async (req, res) => {
  const g = db.prepare('SELECT * FROM goals WHERE id=?').get(req.params.id);
  if (!g) throw notFound('Goal not found');
  if (g.employee_id !== req.user.employee?.id && !HR.includes(req.user.role) && req.user.role !== 'team_lead') throw new HttpError(403, 'Not allowed');
  const data = pick(req.body, ['title', 'description', 'target_date', 'progress', 'status']);
  if (data.progress != null) { data.progress = Math.max(0, Math.min(100, Math.round(+data.progress))); if (data.progress === 100) data.status = 'completed'; }
  update('goals', g.id, data);
  res.json(db.prepare('SELECT * FROM goals WHERE id=?').get(g.id));
}));
router.delete('/goals/:id', L.auth, wrap(async (req, res) => {
  const g = db.prepare('SELECT * FROM goals WHERE id=?').get(req.params.id);
  if (g && (g.employee_id === req.user.employee?.id || HR.includes(req.user.role))) db.prepare('DELETE FROM goals WHERE id=?').run(g.id);
  res.json({ ok: true });
}));

module.exports = router;

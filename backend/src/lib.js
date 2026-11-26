// Shared helpers: auth middleware, RBAC, audit, notifications, validation, dates.
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const db = require('./db');

// ---------- JWT secret (env or persisted random) ----------
function getSecret() {
  if (process.env.JWT_SECRET) return process.env.JWT_SECRET;
  let row = db.prepare("SELECT value FROM settings WHERE key='jwt_secret'").get();
  if (!row) {
    const v = crypto.randomBytes(48).toString('hex');
    db.prepare("INSERT INTO settings(key,value) VALUES('jwt_secret',?)").run(v);
    return v;
  }
  return row.value;
}
const SECRET = getSecret();

const ROLES = ['super_admin', 'hr_admin', 'hr_manager', 'recruiter', 'finance_manager', 'team_lead', 'employee'];
const HR = ['super_admin', 'hr_admin', 'hr_manager'];
const ADMIN = ['super_admin', 'hr_admin'];
const FIN = ['super_admin', 'hr_admin', 'finance_manager'];
const REC = ['super_admin', 'hr_admin', 'hr_manager', 'recruiter'];

class HttpError extends Error {
  constructor(status, message, details) { super(message); this.status = status; this.details = details; }
}
const bad = (m, d) => new HttpError(400, m, d);
const notFound = (m = 'Not found') => new HttpError(404, m);

// async wrapper so thrown errors reach the error handler
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

const signAccess = (u) => jwt.sign({ sub: u.id, role: u.role }, SECRET, { expiresIn: '30m' });
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');

// ---------- auth middleware ----------
function auth(req, res, next) {
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : req.query.token;
  if (!token) return next(new HttpError(401, 'Authentication required'));
  try {
    const p = jwt.verify(token, SECRET);
    const user = db.prepare('SELECT id,email,name,role,is_active FROM users WHERE id=?').get(p.sub);
    if (!user || !user.is_active) return next(new HttpError(401, 'Account disabled or missing'));
    user.employee = db.prepare('SELECT id,emp_code,department_id,manager_id FROM employees WHERE user_id=?').get(user.id) || null;
    req.user = user;
    next();
  } catch (e) {
    next(new HttpError(401, e.name === 'TokenExpiredError' ? 'Token expired' : 'Invalid token'));
  }
}
const allow = (...roles) => (req, res, next) =>
  roles.flat().includes(req.user.role) ? next() : next(new HttpError(403, 'You do not have permission for this action'));

// ---------- audit + notify ----------
function audit(req, action, resource, resource_id, details) {
  try {
    db.prepare('INSERT INTO audit_logs(user_id,user_name,action,resource,resource_id,details,ip) VALUES(?,?,?,?,?,?,?)')
      .run(req.user?.id || null, req.user?.name || null, action, resource, resource_id == null ? null : String(resource_id),
        details ? (typeof details === 'string' ? details : JSON.stringify(details)) : null, req.ip);
  } catch (_) { /* never break a request because of logging */ }
}
function notify(userId, title, body, link) {
  if (!userId) return;
  db.prepare('INSERT INTO notifications(user_id,title,body,link) VALUES(?,?,?,?)').run(userId, title, body || null, link || null);
}
function notifyRoles(roles, title, body, link) {
  const users = db.prepare(`SELECT id FROM users WHERE is_active=1 AND role IN (${roles.map(() => '?').join(',')})`).all(...roles);
  users.forEach((u) => notify(u.id, title, body, link));
}
const userIdOfEmployee = (empId) => db.prepare('SELECT user_id FROM employees WHERE id=?').get(empId)?.user_id;

// ---------- validation ----------
// rules: { field: 'required|string|email|number|date|int|enum:a,b|min:1|max:5' }
function validate(body, rules) {
  const errors = {};
  const out = {};
  for (const [field, rule] of Object.entries(rules)) {
    const parts = rule.split('|');
    let v = body[field];
    const required = parts.includes('required');
    if (v === undefined || v === null || v === '') {
      if (required) errors[field] = 'is required';
      continue;
    }
    for (const p of parts) {
      if (p === 'string') { v = String(v).trim(); }
      else if (p === 'email') { v = String(v).trim().toLowerCase(); if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) errors[field] = 'must be a valid email'; }
      else if (p === 'number') { v = Number(v); if (!Number.isFinite(v)) errors[field] = 'must be a number'; }
      else if (p === 'int') { v = Number(v); if (!Number.isInteger(v)) errors[field] = 'must be an integer'; }
      else if (p === 'date') { if (!/^\d{4}-\d{2}-\d{2}$/.test(String(v)) || isNaN(new Date(v))) errors[field] = 'must be a date (YYYY-MM-DD)'; }
      else if (p.startsWith('enum:')) { if (!p.slice(5).split(',').includes(String(v))) errors[field] = `must be one of ${p.slice(5)}`; }
      else if (p.startsWith('min:')) { if ((typeof v === 'number' ? v : String(v).length) < Number(p.slice(4))) errors[field] = `must be at least ${p.slice(4)}`; }
      else if (p.startsWith('max:')) { if ((typeof v === 'number' ? v : String(v).length) > Number(p.slice(4))) errors[field] = `must be at most ${p.slice(4)}`; }
    }
    out[field] = v;
  }
  if (Object.keys(errors).length) throw bad('Validation failed: ' + Object.entries(errors).map(([k, m]) => `${k} ${m}`).join('; '), errors);
  return out;
}

// pick only whitelisted columns that were actually sent
function pick(body, cols) {
  const o = {};
  for (const c of cols) if (body[c] !== undefined) o[c] = body[c] === '' ? null : body[c];
  return o;
}
function insert(table, data) {
  const k = Object.keys(data);
  const r = db.prepare(`INSERT INTO ${table}(${k.join(',')}) VALUES(${k.map(() => '?').join(',')})`).run(...Object.values(data));
  return r.lastInsertRowid;
}
function update(table, id, data) {
  const k = Object.keys(data);
  if (!k.length) return;
  db.prepare(`UPDATE ${table} SET ${k.map((c) => c + '=?').join(',')} WHERE id=?`).run(...Object.values(data), id);
}

// ---------- dates ----------
const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
// "now" in the company timezone (default India) so clock-in/late-marks are right on UTC servers
const TZ = process.env.APP_TZ || 'Asia/Kolkata';
function nowParts(d = new Date()) {
  const f = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
  return Object.fromEntries(f.formatToParts(d).map((x) => [x.type, x.value]));
}
const today = () => { const p = nowParts(); return `${p.year}-${p.month}-${p.day}`; };
const hhmm = (d = new Date()) => { const p = nowParts(d); return `${p.hour === '24' ? '00' : p.hour}:${p.minute}`; };
const daysInMonth = (y, m) => new Date(y, m, 0).getDate();
function eachDay(from, to) {
  const out = [];
  const d = new Date(from + 'T00:00:00');
  const end = new Date(to + 'T00:00:00');
  while (d <= end) { out.push(ymd(d)); d.setDate(d.getDate() + 1); }
  return out;
}
const isWeekend = (s) => { const g = new Date(s + 'T00:00:00').getDay(); return g === 0 || g === 6; };
const holidaySet = () => new Set(db.prepare('SELECT date FROM holidays').all().map((h) => h.date));
// working days between two dates inclusive (excludes weekends + holidays)
function workingDays(from, to) {
  const hs = holidaySet();
  return eachDay(from, to).filter((d) => !isWeekend(d) && !hs.has(d)).length;
}

// pagination helper
function pageParams(q) {
  const page = Math.max(1, parseInt(q.page) || 1);
  const limit = Math.min(200, Math.max(1, parseInt(q.limit) || 25));
  return { page, limit, offset: (page - 1) * limit };
}

function csv(rows) {
  if (!rows.length) return '';
  const cols = Object.keys(rows[0]);
  const esc = (v) => {
    if (v == null) return '';
    let s = String(v);
    if (/^[=+\-@]/.test(s)) s = "'" + s; // CSV injection guard
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [cols.join(','), ...rows.map((r) => cols.map((c) => esc(r[c])).join(','))].join('\n');
}

module.exports = {
  db, SECRET, ROLES, HR, ADMIN, FIN, REC, HttpError, bad, notFound, wrap, signAccess, sha, auth, allow, audit, notify,
  notifyRoles, userIdOfEmployee, validate, pick, insert, update, pad, ymd, today, hhmm, daysInMonth, eachDay, isWeekend,
  holidaySet, workingDays, pageParams, csv,
};

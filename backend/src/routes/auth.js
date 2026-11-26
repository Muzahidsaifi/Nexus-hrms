const router = require('express').Router();
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const L = require('../lib');
const { db, wrap, validate, HttpError, bad } = L;

const MAX_ATTEMPTS = 5;
const LOCK_MINUTES = 15;

function issueTokens(req, user) {
  const refresh = crypto.randomBytes(48).toString('hex');
  const exp = new Date(Date.now() + 30 * 864e5).toISOString();
  db.prepare('INSERT INTO refresh_tokens(user_id,token_hash,device,ip,expires_at) VALUES(?,?,?,?,?)')
    .run(user.id, L.sha(refresh), (req.headers['user-agent'] || '').slice(0, 200), req.ip, exp);
  return { accessToken: L.signAccess(user), refreshToken: refresh };
}
const publicUser = (u) => ({ id: u.id, email: u.email, name: u.name, role: u.role });

function nextEmpCode() {
  const r = db.prepare("SELECT emp_code FROM employees ORDER BY id DESC LIMIT 1").get();
  const n = r ? parseInt(r.emp_code.replace(/\D/g, '')) + 1 : 1;
  return 'EMP' + String(n).padStart(4, '0');
}

function createUserWithEmployee({ name, email, password, role }) {
  const [first, ...rest] = name.trim().split(/\s+/);
  const hash = bcrypt.hashSync(password, 10);
  const tx = db.transaction(() => {
    const uid = L.insert('users', { email, password: hash, name, role });
    L.insert('employees', {
      emp_code: nextEmpCode(), user_id: uid, first_name: first, last_name: rest.join(' '),
      email, joining_date: L.today(), designation: 'Team Member',
    });
    return uid;
  });
  return tx();
}

// POST /auth/signup  — first user becomes super_admin, everyone else is an employee
router.post('/signup', wrap(async (req, res) => {
  const d = validate(req.body, { name: 'required|string|min:2|max:80', email: 'required|email', password: 'required|string|min:8|max:100' });
  if (!/[A-Za-z]/.test(d.password) || !/\d/.test(d.password)) throw bad('Password must contain letters and numbers');
  if (db.prepare('SELECT 1 FROM users WHERE email=?').get(d.email)) throw new HttpError(409, 'Email already registered');
  const isFirst = db.prepare('SELECT COUNT(*) c FROM users').get().c === 0;
  const uid = createUserWithEmployee({ ...d, role: isFirst ? 'super_admin' : 'employee' });
  const user = db.prepare('SELECT * FROM users WHERE id=?').get(uid);
  L.notify(uid, 'Welcome to Nexus HRM', 'Your account is ready. Complete your profile to get started.', '/profile');
  res.status(201).json({ user: publicUser(user), ...issueTokens(req, user) });
}));

// POST /auth/login — with brute-force lock
router.post('/login', wrap(async (req, res) => {
  const d = validate(req.body, { email: 'required|email', password: 'required|string' });
  const user = db.prepare('SELECT * FROM users WHERE email=?').get(d.email);
  if (!user) throw new HttpError(401, 'Invalid email or password');
  if (user.locked_until && new Date(user.locked_until) > new Date()) {
    const mins = Math.ceil((new Date(user.locked_until) - new Date()) / 60000);
    throw new HttpError(423, `Account locked due to too many failed attempts. Try again in ${mins} min.`);
  }
  if (!user.is_active) throw new HttpError(403, 'Your account has been deactivated. Contact HR.');
  if (!bcrypt.compareSync(d.password, user.password)) {
    const attempts = user.failed_attempts + 1;
    if (attempts >= MAX_ATTEMPTS) {
      db.prepare('UPDATE users SET failed_attempts=0, locked_until=? WHERE id=?')
        .run(new Date(Date.now() + LOCK_MINUTES * 60000).toISOString(), user.id);
      throw new HttpError(423, `Too many failed attempts. Account locked for ${LOCK_MINUTES} minutes.`);
    }
    db.prepare('UPDATE users SET failed_attempts=? WHERE id=?').run(attempts, user.id);
    throw new HttpError(401, `Invalid email or password (${MAX_ATTEMPTS - attempts} attempts left)`);
  }
  db.prepare("UPDATE users SET failed_attempts=0, locked_until=NULL, last_login=datetime('now') WHERE id=?").run(user.id);
  req.user = user; L.audit(req, 'login', 'user', user.id, (req.headers['user-agent'] || '').slice(0, 120));
  res.json({ user: publicUser(user), ...issueTokens(req, user) });
}));

// POST /auth/refresh — rotation: old token revoked, new pair issued
router.post('/refresh', wrap(async (req, res) => {
  const { refreshToken } = req.body || {};
  if (!refreshToken) throw bad('refreshToken required');
  const row = db.prepare('SELECT * FROM refresh_tokens WHERE token_hash=?').get(L.sha(refreshToken));
  if (!row || row.revoked || new Date(row.expires_at) < new Date()) throw new HttpError(401, 'Session expired, please log in again');
  const user = db.prepare('SELECT * FROM users WHERE id=? AND is_active=1').get(row.user_id);
  if (!user) throw new HttpError(401, 'Account disabled');
  db.prepare('UPDATE refresh_tokens SET revoked=1 WHERE id=?').run(row.id);
  res.json({ user: publicUser(user), ...issueTokens(req, user) });
}));

router.post('/logout', wrap(async (req, res) => {
  const { refreshToken } = req.body || {};
  if (refreshToken) db.prepare('UPDATE refresh_tokens SET revoked=1 WHERE token_hash=?').run(L.sha(refreshToken));
  res.json({ ok: true });
}));

// Forgot / reset password. No email provider is configured, so in non-production the
// reset link/token is returned in the response (shown on screen) — wire SMTP to send it instead.
router.post('/forgot-password', wrap(async (req, res) => {
  const { email } = validate(req.body, { email: 'required|email' });
  const user = db.prepare('SELECT * FROM users WHERE email=?').get(email);
  const out = { ok: true, message: 'If that email exists, a reset link has been generated.' };
  if (user) {
    const token = crypto.randomBytes(24).toString('hex');
    db.prepare('UPDATE users SET reset_token=?, reset_expires=? WHERE id=?')
      .run(L.sha(token), new Date(Date.now() + 3600e3).toISOString(), user.id);
    if (process.env.NODE_ENV !== 'production' || process.env.SHOW_RESET_TOKEN === '1') out.resetToken = token;
  }
  res.json(out);
}));

router.post('/reset-password', wrap(async (req, res) => {
  const d = validate(req.body, { token: 'required|string', password: 'required|string|min:8' });
  const user = db.prepare('SELECT * FROM users WHERE reset_token=? AND reset_expires > ?').get(L.sha(d.token), new Date().toISOString());
  if (!user) throw bad('Reset link is invalid or has expired');
  db.prepare('UPDATE users SET password=?, reset_token=NULL, reset_expires=NULL, failed_attempts=0, locked_until=NULL WHERE id=?')
    .run(bcrypt.hashSync(d.password, 10), user.id);
  db.prepare('UPDATE refresh_tokens SET revoked=1 WHERE user_id=?').run(user.id);
  res.json({ ok: true });
}));

router.get('/me', L.auth, wrap(async (req, res) => {
  const emp = db.prepare(`SELECT e.*, d.name AS department FROM employees e LEFT JOIN departments d ON d.id=e.department_id WHERE e.user_id=?`).get(req.user.id);
  res.json({ user: publicUser(req.user), employee: emp || null });
}));

router.post('/change-password', L.auth, wrap(async (req, res) => {
  const d = validate(req.body, { currentPassword: 'required|string', newPassword: 'required|string|min:8' });
  const u = db.prepare('SELECT * FROM users WHERE id=?').get(req.user.id);
  if (!bcrypt.compareSync(d.currentPassword, u.password)) throw bad('Current password is incorrect');
  db.prepare('UPDATE users SET password=? WHERE id=?').run(bcrypt.hashSync(d.newPassword, 10), u.id);
  L.audit(req, 'change_password', 'user', u.id);
  res.json({ ok: true });
}));

// active sessions / devices
router.get('/sessions', L.auth, wrap(async (req, res) => {
  res.json(db.prepare(`SELECT id, device, ip, created_at, expires_at FROM refresh_tokens
    WHERE user_id=? AND revoked=0 AND expires_at > ? ORDER BY id DESC`).all(req.user.id, new Date().toISOString()));
}));
router.delete('/sessions/:id', L.auth, wrap(async (req, res) => {
  db.prepare('UPDATE refresh_tokens SET revoked=1 WHERE id=? AND user_id=?').run(req.params.id, req.user.id);
  res.json({ ok: true });
}));
router.get('/login-history', L.auth, wrap(async (req, res) => {
  res.json(db.prepare("SELECT created_at, ip, details AS device FROM audit_logs WHERE user_id=? AND action='login' ORDER BY id DESC LIMIT 20").all(req.user.id));
}));

module.exports = router;
module.exports.createUserWithEmployee = createUserWithEmployee;
module.exports.nextEmpCode = nextEmpCode;

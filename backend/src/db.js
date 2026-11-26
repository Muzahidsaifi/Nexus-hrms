// SQLite database + schema. Single file DB, WAL mode, foreign keys on.
const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');

const DB_PATH = process.env.DB_PATH || path.join(__dirname, '..', 'data', 'nexus.db');
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT UNIQUE NOT NULL,
  password TEXT NOT NULL,
  name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'employee',
  is_active INTEGER NOT NULL DEFAULT 1,
  failed_attempts INTEGER NOT NULL DEFAULT 0,
  locked_until TEXT,
  last_login TEXT,
  reset_token TEXT,
  reset_expires TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS refresh_tokens (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT UNIQUE NOT NULL,
  device TEXT,
  ip TEXT,
  expires_at TEXT NOT NULL,
  revoked INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER, user_name TEXT,
  action TEXT NOT NULL, resource TEXT, resource_id TEXT, details TEXT, ip TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS departments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT UNIQUE NOT NULL, description TEXT, head_id INTEGER,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS employees (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  emp_code TEXT UNIQUE NOT NULL,
  user_id INTEGER UNIQUE REFERENCES users(id),
  first_name TEXT NOT NULL, last_name TEXT NOT NULL DEFAULT '',
  email TEXT UNIQUE NOT NULL, phone TEXT, gender TEXT, dob TEXT,
  address TEXT, city TEXT,
  department_id INTEGER REFERENCES departments(id),
  designation TEXT, manager_id INTEGER REFERENCES employees(id),
  employment_type TEXT DEFAULT 'full_time', work_mode TEXT DEFAULT 'office',
  joining_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  emergency_name TEXT, emergency_phone TEXT,
  bank_name TEXT, bank_account TEXT, bank_ifsc TEXT, pan TEXT,
  skills TEXT, photo TEXT, deleted_at TEXT,
  created_at TEXT DEFAULT (datetime('now')), updated_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS employee_docs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  kind TEXT, filename TEXT, path TEXT, created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS salary_structures (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  basic REAL NOT NULL DEFAULT 0, hra REAL DEFAULT 0, allowances REAL DEFAULT 0,
  effective_from TEXT NOT NULL, is_current INTEGER DEFAULT 1,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS attendance (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  date TEXT NOT NULL, check_in TEXT, check_out TEXT,
  hours REAL DEFAULT 0, overtime REAL DEFAULT 0,
  status TEXT DEFAULT 'present', is_late INTEGER DEFAULT 0,
  source TEXT DEFAULT 'web', lat REAL, lng REAL, notes TEXT,
  UNIQUE(employee_id, date)
);
CREATE TABLE IF NOT EXISTS holidays (
  id INTEGER PRIMARY KEY AUTOINCREMENT, date TEXT UNIQUE NOT NULL, name TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS leave_types (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT UNIQUE NOT NULL, code TEXT UNIQUE NOT NULL,
  days_per_year REAL DEFAULT 0, is_paid INTEGER DEFAULT 1, color TEXT DEFAULT '#2563EB'
);
CREATE TABLE IF NOT EXISTS leave_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  leave_type_id INTEGER NOT NULL REFERENCES leave_types(id),
  from_date TEXT NOT NULL, to_date TEXT NOT NULL, days REAL NOT NULL,
  reason TEXT, status TEXT NOT NULL DEFAULT 'pending',
  decided_by INTEGER REFERENCES users(id), decided_at TEXT, decision_note TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS payroll_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  month INTEGER NOT NULL, year INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft',
  total_gross REAL DEFAULT 0, total_deductions REAL DEFAULT 0, total_net REAL DEFAULT 0,
  employees_count INTEGER DEFAULT 0, created_by INTEGER, approved_by INTEGER, paid_at TEXT,
  created_at TEXT DEFAULT (datetime('now')), UNIQUE(month, year)
);
CREATE TABLE IF NOT EXISTS payslips (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id INTEGER NOT NULL REFERENCES payroll_runs(id) ON DELETE CASCADE,
  employee_id INTEGER NOT NULL REFERENCES employees(id),
  basic REAL, hra REAL, allowances REAL, bonus REAL DEFAULT 0, reimbursements REAL DEFAULT 0,
  gross REAL, pf REAL, esi REAL, prof_tax REAL, tds REAL, lop_deduction REAL DEFAULT 0,
  total_deductions REAL, net REAL,
  working_days INTEGER, paid_days REAL, lop_days REAL DEFAULT 0,
  UNIQUE(run_id, employee_id)
);
CREATE TABLE IF NOT EXISTS expenses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  title TEXT NOT NULL, category TEXT, amount REAL NOT NULL, expense_date TEXT NOT NULL,
  description TEXT, receipt TEXT, status TEXT NOT NULL DEFAULT 'pending',
  decided_by INTEGER, decided_at TEXT, decision_note TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS jobs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL, department_id INTEGER REFERENCES departments(id),
  location TEXT, job_type TEXT DEFAULT 'full_time',
  exp_min INTEGER DEFAULT 0, exp_max INTEGER DEFAULT 5,
  salary_min REAL, salary_max REAL, description TEXT, skills TEXT,
  openings INTEGER DEFAULT 1, status TEXT DEFAULT 'open',
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS candidates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  job_id INTEGER NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  name TEXT NOT NULL, email TEXT NOT NULL, phone TEXT,
  experience REAL DEFAULT 0, current_company TEXT, expected_salary REAL,
  skills TEXT, resume TEXT, cover_letter TEXT, source TEXT DEFAULT 'careers',
  stage TEXT NOT NULL DEFAULT 'applied', score INTEGER DEFAULT 0, notes TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS interviews (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  candidate_id INTEGER NOT NULL REFERENCES candidates(id) ON DELETE CASCADE,
  interviewer_id INTEGER REFERENCES employees(id),
  round INTEGER DEFAULT 1, scheduled_at TEXT NOT NULL, mode TEXT DEFAULT 'video',
  status TEXT DEFAULT 'scheduled', rating INTEGER, feedback TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS review_cycles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL, start_date TEXT, end_date TEXT, status TEXT DEFAULT 'active',
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS reviews (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  cycle_id INTEGER NOT NULL REFERENCES review_cycles(id) ON DELETE CASCADE,
  employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  reviewer_id INTEGER REFERENCES employees(id),
  self_rating REAL, self_comments TEXT,
  manager_rating REAL, manager_comments TEXT,
  status TEXT DEFAULT 'pending', promotion_recommended INTEGER DEFAULT 0,
  updated_at TEXT DEFAULT (datetime('now')),
  UNIQUE(cycle_id, employee_id)
);
CREATE TABLE IF NOT EXISTS goals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  title TEXT NOT NULL, description TEXT, kind TEXT DEFAULT 'goal',
  target_date TEXT, progress INTEGER DEFAULT 0, status TEXT DEFAULT 'active',
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS projects (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL, description TEXT, status TEXT DEFAULT 'active',
  priority TEXT DEFAULT 'medium', start_date TEXT, end_date TEXT,
  manager_id INTEGER REFERENCES employees(id),
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS tasks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  title TEXT NOT NULL, description TEXT,
  assignee_id INTEGER REFERENCES employees(id),
  status TEXT NOT NULL DEFAULT 'todo', priority TEXT DEFAULT 'medium',
  due_date TEXT, estimated_hours REAL DEFAULT 0, logged_hours REAL DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS task_comments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  user_id INTEGER, user_name TEXT, body TEXT NOT NULL,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS courses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL, description TEXT, category TEXT, level TEXT DEFAULT 'beginner',
  duration_hours REAL DEFAULT 1, instructor TEXT, video_url TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS enrollments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  progress INTEGER DEFAULT 0, status TEXT DEFAULT 'enrolled', completed_at TEXT,
  enrolled_at TEXT DEFAULT (datetime('now')), UNIQUE(course_id, employee_id)
);
CREATE TABLE IF NOT EXISTS assets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  asset_code TEXT UNIQUE NOT NULL, name TEXT NOT NULL, category TEXT,
  serial_no TEXT, purchase_date TEXT, value REAL DEFAULT 0,
  condition TEXT DEFAULT 'good', status TEXT DEFAULT 'available',
  assigned_to INTEGER REFERENCES employees(id), assigned_on TEXT, notes TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS announcements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL, body TEXT NOT NULL, kind TEXT DEFAULT 'general',
  author TEXT, created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL, body TEXT, link TEXT, is_read INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_att_emp_date ON attendance(employee_id, date);
CREATE INDEX IF NOT EXISTS idx_leave_emp ON leave_requests(employee_id, status);
CREATE INDEX IF NOT EXISTS idx_emp_dept ON employees(department_id);
CREATE INDEX IF NOT EXISTS idx_cand_job ON candidates(job_id, stage);
CREATE INDEX IF NOT EXISTS idx_task_proj ON tasks(project_id, status);
CREATE INDEX IF NOT EXISTS idx_notif_user ON notifications(user_id, is_read);
`);

module.exports = db;

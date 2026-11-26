const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const compression = require('compression');
const morgan = require('morgan');
const rateLimit = require('express-rate-limit');
const path = require('path');
const fs = require('fs');
const L = require('./lib');
const { seed, DEMO_PASSWORD } = require('./seed');

const app = express();
app.set('trust proxy', 1); // behind Render/Nginx/Railway proxies

app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
      fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
      imgSrc: ["'self'", 'data:', 'blob:'],
      connectSrc: ["'self'"],
      objectSrc: ["'none'"],
      frameAncestors: ["'none'"],
    },
  },
  crossOriginEmbedderPolicy: false,
}));
app.use(compression());
app.use(cors({ origin: process.env.CORS_ORIGIN ? process.env.CORS_ORIGIN.split(',') : true, credentials: true }));
app.use(express.json({ limit: '1mb' }));
if (process.env.NODE_ENV !== 'test') app.use(morgan(process.env.NODE_ENV === 'production' ? 'combined' : 'dev'));

// rate limiting (global + stricter on auth)
const windowMs = 15 * 60 * 1000;
app.use('/api', rateLimit({ windowMs, limit: +process.env.RATE_LIMIT || 1500, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many requests, slow down.' } }));
const authLimiter = rateLimit({ windowMs, limit: +process.env.AUTH_RATE_LIMIT || 60, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many attempts. Please try again later.' } });

const api = express.Router();
api.get('/health', (req, res) => res.json({ status: 'ok', time: new Date().toISOString(), demo: process.env.DEMO_MODE !== '0', demoPassword: process.env.DEMO_MODE !== '0' ? DEMO_PASSWORD : undefined }));
api.use('/auth', authLimiter, require('./routes/auth'));
api.use(require('./routes/core'));
api.use(require('./routes/hr'));
api.use(require('./routes/talent'));
api.use(require('./routes/work'));
api.use(require('./routes/reports'));

// lightweight API reference (auto-generated from the router)
api.get('/docs', (req, res) => {
  const rows = [];
  const walk = (stack, base = '') => stack.forEach((l) => {
    if (l.route) Object.keys(l.route.methods).forEach((m) => rows.push(`${m.toUpperCase().padEnd(7)} ${base}${l.route.path}`));
    else if (l.name === 'router' && l.handle.stack) {
      const m = l.regexp.source.match(/^\^\\\/([\w-]+)\\\/\?\(\?=\\\/\|\$\)$/);
      walk(l.handle.stack, base + (m ? '/' + m[1] : ''));
    }
  });
  walk(api.stack);
  res.type('html').send(`<title>Nexus HRM API</title><body style="font:14px monospace;background:#0F172A;color:#cbd5e1;padding:24px"><h2 style="color:#60a5fa">Nexus HRM — REST API v1 (${rows.length} endpoints)</h2><p>Base: /api/v1 · Auth: Bearer JWT</p><pre>${rows.sort((a, b) => a.slice(8).localeCompare(b.slice(8))).join('\n')}</pre>`);
});
app.use('/api/v1', api);
app.use('/api', (req, res) => res.status(404).json({ error: 'API route not found' }));

// serve the built React app (single-service deployment)
const DIST = process.env.FRONTEND_DIST || path.join(__dirname, '..', '..', 'frontend', 'dist');
if (fs.existsSync(DIST)) {
  app.use(express.static(DIST, { maxAge: '7d', index: false }));
  app.use((req, res, next) => { if (req.method !== 'GET' || req.path.startsWith('/api')) return next(); res.sendFile(path.join(DIST, 'index.html')); });
}

// central error handler
app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
  if (err instanceof L.HttpError) return res.status(err.status).json({ error: err.message, details: err.details });
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON body' });
  if (err.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: 'File too large (max 5 MB)' });
  if (err.code && String(err.code).startsWith('SQLITE_CONSTRAINT')) {
    const m = /UNIQUE constraint failed: (\w+)\.(\w+)/.exec(err.message);
    return res.status(409).json({ error: m ? `${m[2].replace(/_/g, ' ')} already exists` : 'Operation violates a data constraint' });
  }
  console.error(err);
  res.status(500).json({ error: process.env.NODE_ENV === 'production' ? 'Internal server error' : err.message });
});

const PORT = process.env.PORT || 5000;
if (require.main === module) {
  if (process.env.DEMO_MODE !== '0' && seed()) console.log('🌱 Empty database detected — loaded demo data (password for all demo users: ' + DEMO_PASSWORD + ')');
  app.listen(PORT, () => console.log(`🚀 Nexus HRM running on http://localhost:${PORT}`));
}
module.exports = app;

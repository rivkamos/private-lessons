'use strict';

const path = require('path');
const express = require('express');
const { ValidationError } = require('../../domain/errors');
const { createLoginLimiter } = require('./loginLimiter');

const CLIENT_DIR = path.join(__dirname, '..', '..', '..', 'client');
const SESSION_COOKIE = 'sid';
const INVALID_LINK_MESSAGE = 'הקישור אינו תקין. יש לפנות למורה.';

function parseCookies(header) {
  const out = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    const key = part.slice(0, i).trim();
    const value = part.slice(i + 1).trim();
    try {
      out[key] = decodeURIComponent(value);
    } catch {
      out[key] = value;
    }
  }
  return out;
}

function securityHeaders(req, res, next) {
  res.set({
    'Content-Security-Policy':
      "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; " +
      "connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    // הקישור האישי נמצא בכתובת, אסור שידלוף דרך Referer
    'Referrer-Policy': 'no-referrer',
  });
  next();
}

function createApp({ services, clock, secureCookies = false }) {
  const app = express();
  app.disable('x-powered-by');
  app.use(securityHeaders);

  const limiter = createLoginLimiter({ clock });
  const api = express.Router();

  api.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    // בקשות משנות מצב חייבות להיות JSON: הגנה נוספת מ־CSRF מעבר ל־SameSite=Strict
    if (req.method !== 'GET' && req.method !== 'HEAD' && !req.is('application/json')) {
      return res.status(415).json({ error: 'יש לשלוח JSON' });
    }
    next();
  });
  api.use(express.json({ limit: '10kb' }));

  function sessionToken(req) {
    return parseCookies(req.headers.cookie)[SESSION_COOKIE];
  }

  function requireTeacher(req, res, next) {
    if (!services.auth.isValidSession(sessionToken(req))) {
      return res.status(401).json({ error: 'נדרשת כניסה' });
    }
    next();
  }

  // ---- מורה ----
  api.post('/teacher/login', (req, res) => {
    const ip = req.ip;
    if (limiter.isBlocked(ip)) {
      return res.status(429).json({ error: 'יותר מדי ניסיונות. נסו שוב בעוד כמה דקות.' });
    }
    const result = services.auth.login(req.body && req.body.password);
    if (!result) {
      limiter.recordFailure(ip);
      return res.status(401).json({ error: 'סיסמה שגויה' });
    }
    limiter.reset(ip);
    res.cookie(SESSION_COOKIE, result.token, {
      httpOnly: true,
      sameSite: 'strict',
      secure: secureCookies,
      path: '/',
      expires: result.expiresAt,
    });
    res.json({ ok: true });
  });

  api.post('/teacher/logout', (req, res) => {
    services.auth.logout(sessionToken(req));
    res.clearCookie(SESSION_COOKIE, { path: '/', httpOnly: true, sameSite: 'strict', secure: secureCookies });
    res.json({ ok: true });
  });

  api.get('/teacher/session', requireTeacher, (req, res) => res.json({ ok: true }));

  api.get('/teacher/students', requireTeacher, (req, res) => {
    res.json({ students: services.students.listStudents() });
  });

  api.post('/teacher/students', requireTeacher, (req, res) => {
    const body = req.body || {};
    const student = services.students.addStudent({ name: body.name, phone: body.phone });
    res.status(201).json({ student });
  });

  api.get('/teacher/settings', requireTeacher, (req, res) => {
    res.json({ settings: services.settings.getSettings() });
  });

  api.put('/teacher/settings', requireTeacher, (req, res) => {
    res.json({ settings: services.settings.updateSettings(req.body || {}) });
  });

  api.get('/teacher/availability', requireTeacher, (req, res) => {
    res.json({ windows: services.availability.listWindows() });
  });

  api.put('/teacher/availability', requireTeacher, (req, res) => {
    res.json({ windows: services.availability.setWindows((req.body || {}).windows) });
  });

  api.get('/teacher/lessons', requireTeacher, (req, res) => {
    res.json(services.lessons.getCalendar({ view: req.query.view, date: req.query.date }));
  });

  // ---- תלמיד (גישה לפי קישור אישי בלבד) ----
  function requireStudent(req, res, next) {
    const student = services.students.findByToken(req.params.token);
    if (!student) return res.status(404).json({ error: INVALID_LINK_MESSAGE });
    req.student = student;
    next();
  }

  api.get('/student/:token', requireStudent, (req, res) => {
    res.json({ student: { name: req.student.name } });
  });

  api.get('/student/:token/slots', requireStudent, (req, res) => {
    res.json(services.lessons.getAvailableDays());
  });

  api.get('/student/:token/lessons', requireStudent, (req, res) => {
    res.json({ lessons: services.lessons.listForStudent(req.student.id) });
  });

  api.post('/student/:token/lessons/:id/cancel', requireStudent, (req, res) => {
    res.json({ lesson: services.lessons.cancelByStudent(req.student.id, Number(req.params.id)) });
  });

  api.post('/student/:token/lessons', requireStudent, (req, res) => {
    const lesson = services.lessons.book(req.student.id, (req.body || {}).startsAt);
    res.status(201).json({ lesson });
  });

  api.use((req, res) => res.status(404).json({ error: 'לא נמצא' }));

  app.use('/api', api);

  // ---- דפים ----
  app.get('/', (req, res) => res.redirect('/admin'));
  app.get('/admin', (req, res) => res.sendFile(path.join(CLIENT_DIR, 'admin.html')));
  // אותו דף לכל אסימון, כך שהדף עצמו לא מגלה אם התלמיד קיים
  app.get('/s/:token', (req, res) => res.sendFile(path.join(CLIENT_DIR, 'student.html')));
  app.use(express.static(CLIENT_DIR, { index: false }));

  // ---- שגיאות ----
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err instanceof ValidationError) {
      return res.status(400).json({ error: err.message, field: err.field });
    }
    if (err.type === 'entity.parse.failed' || err.type === 'entity.too.large') {
      return res.status(400).json({ error: 'בקשה לא תקינה' });
    }
    console.error(err);
    res.status(500).json({ error: 'שגיאה בשרת' });
  });

  return app;
}

module.exports = { createApp };

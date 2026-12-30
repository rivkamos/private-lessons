'use strict';

const crypto = require('crypto');
const { ValidationError } = require('./errors');

// 32 בתים אקראיים = 256 ביט, בקידוד base64url זה 43 תווים
const TOKEN_BYTES = 32;
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const NAME_MAX = 80;

function normalizeName(name) {
  if (typeof name !== 'string') throw new ValidationError('יש להזין שם', 'name');
  const trimmed = name.trim().replace(/\s+/g, ' ');
  if (trimmed.length === 0) throw new ValidationError('יש להזין שם', 'name');
  if (trimmed.length > NAME_MAX) throw new ValidationError(`השם ארוך מדי (עד ${NAME_MAX} תווים)`, 'name');
  return trimmed;
}

function normalizePhone(phone) {
  if (typeof phone !== 'string') throw new ValidationError('יש להזין מספר טלפון', 'phone');
  const compact = phone.trim().replace(/[\s\-().]/g, '');
  if (compact.length === 0) throw new ValidationError('יש להזין מספר טלפון', 'phone');
  if (!/^\+?\d{9,15}$/.test(compact)) {
    throw new ValidationError('מספר הטלפון אינו תקין', 'phone');
  }
  return compact;
}

function toStudent(row) {
  return {
    id: row.id,
    name: row.name,
    phone: row.phone,
    linkToken: row.link_token,
    createdAt: row.created_at,
  };
}

function createStudentService({ db, clock }) {
  const insert = db.prepare(
    'INSERT INTO students (name, phone, link_token, created_at) VALUES (?, ?, ?, ?)'
  );
  const byId = db.prepare('SELECT * FROM students WHERE id = ?');
  const all = db.prepare('SELECT * FROM students ORDER BY name COLLATE NOCASE, id');
  const byToken = db.prepare('SELECT name FROM students WHERE link_token = ?');

  return {
    addStudent({ name, phone } = {}) {
      const cleanName = normalizeName(name);
      const cleanPhone = normalizePhone(phone);
      const token = crypto.randomBytes(TOKEN_BYTES).toString('base64url');
      const info = insert.run(cleanName, cleanPhone, token, clock.now().toISOString());
      return toStudent(byId.get(info.lastInsertRowid));
    },

    listStudents() {
      return all.all().map(toStudent);
    },

    /**
     * מחזיר רק את מה שהתלמיד עצמו רשאי לראות, או null.
     * אסימון שגוי ואסימון לא קיים מחזירים אותה תשובה בדיוק.
     */
    getStudentPage(token) {
      if (typeof token !== 'string' || !TOKEN_PATTERN.test(token)) return null;
      const row = byToken.get(token);
      if (!row) return null;
      return { name: row.name };
    },
  };
}

module.exports = { createStudentService, TOKEN_PATTERN };

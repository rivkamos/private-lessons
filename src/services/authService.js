'use strict';

const crypto = require('crypto');

const DEFAULT_SESSION_TTL_MS = 14 * 24 * 60 * 60 * 1000; // 14 ימים

function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 64);
  return { salt, hash };
}

function verifyPassword(password, stored) {
  if (typeof password !== 'string' || password.length === 0 || password.length > 1024) return false;
  const candidate = crypto.scryptSync(password, stored.salt, 64);
  return crypto.timingSafeEqual(candidate, stored.hash);
}

function sha256(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

/**
 * כניסת מורה וניהול סשנים.
 * הסיסמה מגיעה כטקסט (ממשתנה סביבה) ונשמרת בזיכרון רק כ־hash מסוג scrypt.
 * בטבלה נשמר רק hash של אסימון הסשן, כך שדליפה של ה־DB לא מאפשרת להתחזות לסשן.
 */
function createAuthService({ db, clock, teacherPassword, sessionTtlMs = DEFAULT_SESSION_TTL_MS }) {
  if (typeof teacherPassword !== 'string' || teacherPassword.length < 8) {
    throw new Error('TEACHER_PASSWORD must be at least 8 characters');
  }
  const stored = hashPassword(teacherPassword);

  const insertSession = db.prepare(
    'INSERT INTO teacher_sessions (token_hash, created_at, expires_at) VALUES (?, ?, ?)'
  );
  const findSession = db.prepare('SELECT expires_at FROM teacher_sessions WHERE token_hash = ?');
  const deleteSession = db.prepare('DELETE FROM teacher_sessions WHERE token_hash = ?');
  const purgeExpired = db.prepare('DELETE FROM teacher_sessions WHERE expires_at <= ?');

  return {
    /** @returns {{token: string, expiresAt: Date} | null} */
    login(password) {
      if (!verifyPassword(password, stored)) return null;
      const now = clock.now();
      purgeExpired.run(now.toISOString());
      const token = crypto.randomBytes(32).toString('base64url');
      const expiresAt = new Date(now.getTime() + sessionTtlMs);
      insertSession.run(sha256(token), now.toISOString(), expiresAt.toISOString());
      return { token, expiresAt };
    },

    isValidSession(token) {
      if (typeof token !== 'string' || token.length === 0 || token.length > 200) return false;
      const row = findSession.get(sha256(token));
      if (!row) return false;
      if (row.expires_at <= clock.now().toISOString()) {
        deleteSession.run(sha256(token));
        return false;
      }
      return true;
    },

    logout(token) {
      if (typeof token === 'string' && token.length > 0) deleteSession.run(sha256(token));
    },
  };
}

module.exports = { createAuthService };

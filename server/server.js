'use strict';

require('dotenv').config();

const fs = require('fs');
const path = require('path');
const { openDb } = require('./db');
const { systemClock } = require('./infrastructure/clock');
const { createServices } = require('./application');
const { createApp } = require('./interfaces/http/app');

const password = process.env.TEACHER_PASSWORD;
if (!password || password.length < 8) {
  console.error('חסר TEACHER_PASSWORD (לפחות 8 תווים). העתיקו את .env.example לקובץ .env והגדירו סיסמה.');
  process.exit(1);
}

const dbPath = process.env.DB_PATH || path.join(__dirname, '..', 'data', 'lessons.db');
fs.mkdirSync(path.dirname(dbPath), { recursive: true });

const db = openDb(dbPath);
const services = createServices({ db, clock: systemClock, teacherPassword: password });
const app = createApp({
  services,
  clock: systemClock,
  secureCookies: process.env.NODE_ENV === 'production',
});

const port = Number(process.env.PORT) || 3000;
app.listen(port, '0.0.0.0', () => {
  console.log(`השרת רץ: http://localhost:${port}/admin`);
});

'use strict';

// כל חישובי הזמן בשעון ישראל נמצאים כאן בלבד. ב־DB נשמר ISO ב־UTC.
const TIME_ZONE = 'Asia/Jerusalem';
const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

const partsFormat = new Intl.DateTimeFormat('en-CA', {
  timeZone: TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

// התאריך כבר מקומי, ולכן מעוצב כ־UTC כדי שלא יזוז
const labelFormat = new Intl.DateTimeFormat('he-IL', {
  timeZone: 'UTC',
  weekday: 'long',
  day: 'numeric',
  month: 'long',
});

/** @returns {{date: string, time: string}} תאריך ושעה בישראל */
function toIsrael(instant) {
  const p = {};
  for (const { type, value } of partsFormat.formatToParts(instant)) p[type] = value;
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}

/** "HH:MM" לדקות מחצות, או null */
function parseTime(text) {
  const m = typeof text === 'string' && /^([01]\d|2[0-3]):([0-5]\d)$/.exec(text);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

function formatTime(minutes) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
}

function utcNoon(date) {
  return new Date(date + 'T12:00:00.000Z');
}

function isDate(text) {
  if (typeof text !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const d = utcNoon(text);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(text);
}

function addDays(date, days) {
  return new Date(utcNoon(date).getTime() + days * DAY_MS).toISOString().slice(0, 10);
}

/** 0 = ראשון */
function weekday(date) {
  return utcNoon(date).getUTCDay();
}

function dateLabel(date) {
  return labelFormat.format(utcNoon(date));
}

function wallClockAsUtc(instant) {
  const { date, time } = toIsrael(instant);
  return Date.parse(`${date}T${time}:00.000Z`);
}

/**
 * שעה בישראל לרגע ב־UTC.
 * מחזיר null לשעה שלא קיימת (הקפיצה במעבר לשעון קיץ).
 */
function fromIsrael(date, minutes) {
  const wanted = Date.parse(date + 'T00:00:00.000Z') + minutes * MINUTE_MS;
  // ההיסט לפני ואחרי מעבר שעון אפשרי
  for (const probe of [wanted - DAY_MS, wanted + DAY_MS]) {
    const offset = wallClockAsUtc(new Date(probe)) - probe;
    const instant = new Date(wanted - offset);
    if (wallClockAsUtc(instant) === wanted) return instant;
  }
  return null;
}

module.exports = {
  MINUTE_MS,
  HOUR_MS,
  DAY_MS,
  toIsrael,
  fromIsrael,
  parseTime,
  formatTime,
  isDate,
  addDays,
  weekday,
  dateLabel,
};

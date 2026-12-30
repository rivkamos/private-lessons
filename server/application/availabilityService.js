'use strict';

const { ValidationError } = require('../domain/errors');
const { parseTime, formatTime } = require('../domain/time');

const LAST_WEEKDAY = 4; // ראשון (0) עד חמישי (4)
const MAX_WINDOWS = 40;
const INVALID_WINDOW_MESSAGE = 'טווח השעות אינו תקין';

function normalizeWindow(w) {
  const start = parseTime(w && w.start);
  const end = parseTime(w && w.end);
  if (!w || !Number.isInteger(w.weekday) || w.weekday < 0 || w.weekday > LAST_WEEKDAY) {
    throw new ValidationError('אפשר להגדיר שעות לימים ראשון עד חמישי', 'windows');
  }
  if (start === null || end === null || start >= end) {
    throw new ValidationError(INVALID_WINDOW_MESSAGE, 'windows');
  }
  return { weekday: w.weekday, start, end };
}

function toWindow(row) {
  return { weekday: row.weekday, start: formatTime(row.start_minute), end: formatTime(row.end_minute) };
}

function createAvailabilityService({ db }) {
  const all = db.prepare('SELECT * FROM availability ORDER BY weekday, start_minute');
  const clear = db.prepare('DELETE FROM availability');
  const insert = db.prepare('INSERT INTO availability (weekday, start_minute, end_minute) VALUES (?, ?, ?)');

  const replace = db.transaction((windows) => {
    clear.run();
    for (const w of windows) insert.run(w.weekday, w.start, w.end);
  });

  function listWindows() {
    return all.all().map(toWindow);
  }

  return {
    listWindows,

    /** מחליף את כל הזמינות השבועית */
    setWindows(windows) {
      if (!Array.isArray(windows) || windows.length > MAX_WINDOWS) {
        throw new ValidationError(INVALID_WINDOW_MESSAGE, 'windows');
      }
      const clean = windows.map(normalizeWindow).sort((a, b) => a.weekday - b.weekday || a.start - b.start);
      for (let i = 1; i < clean.length; i++) {
        if (clean[i].weekday === clean[i - 1].weekday && clean[i].start < clean[i - 1].end) {
          throw new ValidationError('יש חפיפה בין טווחי שעות באותו יום', 'windows');
        }
      }
      replace(clean);
      return listWindows();
    },
  };
}

module.exports = { createAvailabilityService };

'use strict';

const { ValidationError } = require('../domain/errors');
const time = require('../domain/time');

// כללים עסקיים: מוגדרים כאן בלבד
const LESSON_MINUTES = 45;
const MIN_NOTICE_MS = 20 * time.HOUR_MS;
const MAX_AHEAD_DAYS = 28;
const CANCEL_NOTICE_HOURS = 24;
const CANCEL_NOTICE_MS = CANCEL_NOTICE_HOURS * time.HOUR_MS;

const STATUS_BOOKED = 'booked';
const STATUS_CANCELLED_BY_STUDENT = 'cancelled_by_student';
const STATUS_LABELS = {
  [STATUS_BOOKED]: 'נקבע',
  [STATUS_CANCELLED_BY_STUDENT]: 'בוטל על ידי תלמיד',
};

const CANCEL_POLICY = `אי אפשר לבטל שיעור פחות מ־${CANCEL_NOTICE_HOURS} שעות לפני תחילתו.`;
const NOT_CANCELLABLE_MESSAGE = `נשארו פחות מ־${CANCEL_NOTICE_HOURS} שעות לשיעור, ולכן אי אפשר לבטל אותו.`;
const LESSON_NOT_FOUND_MESSAGE = 'השיעור לא נמצא';

const SLOT_TAKEN_MESSAGE = 'השעה כבר אינה פנויה. בחרו שעה אחרת.';
const VIEWS = ['day', 'week', 'month'];

/** טווח התאריכים של תצוגת יומן, ותאריכי העוגן לדפדוף */
function calendarRange(view, date) {
  if (view === 'day') {
    return { from: date, to: date, prev: time.addDays(date, -1), next: time.addDays(date, 1) };
  }
  if (view === 'week') {
    const from = time.addDays(date, -time.weekday(date));
    return { from, to: time.addDays(from, 6), prev: time.addDays(date, -7), next: time.addDays(date, 7) };
  }
  const from = date.slice(0, 8) + '01';
  const next = time.addDays(from, 32).slice(0, 8) + '01';
  return { from, to: time.addDays(next, -1), prev: time.addDays(from, -1).slice(0, 8) + '01', next };
}

function toLesson(row) {
  const start = time.toIsrael(new Date(row.starts_at));
  return {
    id: row.id,
    studentName: row.student_name,
    startsAt: row.starts_at,
    date: start.date,
    dateLabel: time.dateLabel(start.date),
    startTime: start.time,
    endTime: time.toIsrael(new Date(row.ends_at)).time,
    status: row.status,
    statusLabel: STATUS_LABELS[row.status],
  };
}

function createLessonService({ db, clock, availability, settings }) {
  const insert = db.prepare(
    'INSERT INTO lessons (student_id, starts_at, ends_at, created_at) VALUES (?, ?, ?, ?)'
  );
  const select =
    'SELECT lessons.*, students.name AS student_name FROM lessons JOIN students ON students.id = lessons.student_id';
  const byId = db.prepare(`${select} WHERE lessons.id = ?`);
  const startingIn = db.prepare(`${select} WHERE starts_at >= ? AND starts_at < ? ORDER BY starts_at`);
  const endingAfter = db.prepare(
    'SELECT starts_at, ends_at FROM lessons WHERE ends_at > ? AND status = ?'
  );
  const ofStudent = db.prepare(`${select} WHERE student_id = ? AND ends_at > ? ORDER BY starts_at`);
  const setStatus = db.prepare('UPDATE lessons SET status = ? WHERE id = ?');

  /** האם עדיין אפשר לבטל שיעור שמתחיל ברגע הזה */
  function inCancelWindow(startsAt) {
    return Date.parse(startsAt) - clock.now().getTime() >= CANCEL_NOTICE_MS;
  }

  /** מה שהתלמיד רואה על שיעור שלו */
  function toStudentLesson(row) {
    const { id, dateLabel, startTime, endTime, status, statusLabel } = toLesson(row);
    const active = status === STATUS_BOOKED;
    const canCancel = active && inCancelWindow(row.starts_at);
    return {
      id,
      dateLabel,
      startTime,
      endTime,
      status,
      statusLabel,
      canCancel,
      cancelNote: active && !canCancel ? NOT_CANCELLABLE_MESSAGE : '',
      zoomLink: active ? settings.getSettings().zoomLink : '',
    };
  }

  /** כל השעות הפנויות כרגע, לפי סדר */
  function freeSlots() {
    const now = clock.now().getTime();
    const earliest = now + MIN_NOTICE_MS;
    const latest = now + MAX_AHEAD_DAYS * time.DAY_MS;
    const { bufferMinutes } = settings.getSettings();
    const bufferMs = bufferMinutes * time.MINUTE_MS;
    const lessonMs = LESSON_MINUTES * time.MINUTE_MS;
    const busy = endingAfter.all(new Date(earliest - bufferMs).toISOString(), STATUS_BOOKED).map((r) => ({
      start: Date.parse(r.starts_at),
      end: Date.parse(r.ends_at),
    }));
    const windows = availability.listWindows();
    const today = time.toIsrael(new Date(now)).date;
    const slots = [];

    for (let day = 0; day <= MAX_AHEAD_DAYS; day++) {
      const date = time.addDays(today, day);
      const weekday = time.weekday(date);
      for (const w of windows.filter((x) => x.weekday === weekday)) {
        const end = time.parseTime(w.end);
        for (let m = time.parseTime(w.start); m + LESSON_MINUTES <= end; m += LESSON_MINUTES + bufferMinutes) {
          const instant = time.fromIsrael(date, m);
          if (!instant) continue;
          const start = instant.getTime();
          if (start < earliest || start > latest) continue;
          if (busy.some((b) => start < b.end + bufferMs && b.start < start + lessonMs + bufferMs)) continue;
          slots.push({ date, time: time.formatTime(m), startsAt: instant.toISOString() });
        }
      }
    }
    return slots;
  }

  // בדיקה ושמירה בטרנזקציה אחת, כדי שלא ייקבעו שני שיעורים על אותה שעה
  const bookTx = db.transaction((studentId, startsAt) => {
    if (!freeSlots().some((s) => s.startsAt === startsAt)) {
      throw new ValidationError(SLOT_TAKEN_MESSAGE, 'startsAt');
    }
    const endsAt = new Date(Date.parse(startsAt) + LESSON_MINUTES * time.MINUTE_MS).toISOString();
    return insert.run(studentId, startsAt, endsAt, clock.now().toISOString()).lastInsertRowid;
  });

  const cancelTx = db.transaction((studentId, lessonId) => {
    const row = Number.isInteger(lessonId) ? byId.get(lessonId) : undefined;
    // שיעור של תלמיד אחר ושיעור שלא קיים מקבלים תשובה זהה
    if (!row || row.student_id !== studentId || row.status !== STATUS_BOOKED) {
      throw new ValidationError(LESSON_NOT_FOUND_MESSAGE, 'lessonId');
    }
    if (!inCancelWindow(row.starts_at)) throw new ValidationError(NOT_CANCELLABLE_MESSAGE, 'lessonId');
    setStatus.run(STATUS_CANCELLED_BY_STUDENT, lessonId);
  });

  return {
    /** שעות פנויות מקובצות לפי יום */
    getAvailableDays() {
      const days = [];
      for (const slot of freeSlots()) {
        let day = days[days.length - 1];
        if (!day || day.date !== slot.date) {
          day = { date: slot.date, label: time.dateLabel(slot.date), slots: [] };
          days.push(day);
        }
        day.slots.push({
          time: slot.time,
          startsAt: slot.startsAt,
          cancelNote: inCancelWindow(slot.startsAt) ? '' : NOT_CANCELLABLE_MESSAGE,
        });
      }
      return { lessonMinutes: LESSON_MINUTES, cancelPolicy: CANCEL_POLICY, days };
    },

    /** מחזיר את מה שהתלמיד רואה אחרי הקביעה */
    book(studentId, startsAt) {
      const id = bookTx.immediate(studentId, startsAt);
      return toStudentLesson(byId.get(id));
    },

    /** שיעורים שעוד לא הסתיימו, של תלמיד אחד בלבד */
    listForStudent(studentId) {
      return ofStudent.all(studentId, clock.now().toISOString()).map(toStudentLesson);
    },

    cancelByStudent(studentId, lessonId) {
      cancelTx.immediate(studentId, lessonId);
      return toStudentLesson(byId.get(lessonId));
    },

    /** יומן המורה */
    getCalendar({ view = 'week', date } = {}) {
      if (!VIEWS.includes(view)) throw new ValidationError('תצוגה לא מוכרת', 'view');
      const anchor = date || time.toIsrael(clock.now()).date;
      if (!time.isDate(anchor)) throw new ValidationError('תאריך לא תקין', 'date');
      const range = calendarRange(view, anchor);
      const rows = startingIn.all(
        time.fromIsrael(range.from, 0).toISOString(),
        time.fromIsrael(time.addDays(range.to, 1), 0).toISOString()
      );
      return {
        view,
        date: anchor,
        ...range,
        fromLabel: time.dateLabel(range.from),
        toLabel: time.dateLabel(range.to),
        lessons: rows.map(toLesson),
      };
    },
  };
}

module.exports = { createLessonService };

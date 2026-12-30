'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { PASSWORD, fakeClock, makeServices } = require('./helpers');
const { ValidationError } = require('../server/application');

const DAY = 24 * 60 * 60 * 1000;

test('auth: wrong password is rejected, right password yields a session', () => {
  const { services } = makeServices();
  assert.equal(services.auth.login('wrong-password'), null);
  assert.equal(services.auth.login(''), null);
  assert.equal(services.auth.login(undefined), null);
  assert.equal(services.auth.login({}), null);

  const session = services.auth.login(PASSWORD);
  assert.ok(session);
  assert.ok(session.token.length >= 43);
  assert.equal(services.auth.isValidSession(session.token), true);
  assert.equal(services.auth.isValidSession('made-up-token'), false);
  assert.equal(services.auth.isValidSession(undefined), false);
});

test('auth: session expires according to the injected clock', () => {
  const { services, clock } = makeServices({ sessionTtlMs: DAY });
  const { token } = services.auth.login(PASSWORD);
  clock.advance(DAY - 1000);
  assert.equal(services.auth.isValidSession(token), true);
  clock.advance(2000);
  assert.equal(services.auth.isValidSession(token), false);
});

test('auth: logout invalidates the session', () => {
  const { services } = makeServices();
  const { token } = services.auth.login(PASSWORD);
  services.auth.logout(token);
  assert.equal(services.auth.isValidSession(token), false);
});

test('auth: session tokens are stored hashed, not in plaintext', () => {
  const { services, db } = makeServices();
  const { token } = services.auth.login(PASSWORD);
  const rows = db.prepare('SELECT token_hash FROM teacher_sessions').all();
  assert.equal(rows.length, 1);
  assert.notEqual(rows[0].token_hash, token);
});

test('auth: refuses to start with a short password', () => {
  assert.throws(() => makeServices({ teacherPassword: 'short' }));
});

test('students: add student stores name, phone and a long random token', () => {
  const { services } = makeServices();
  const s = services.students.addStudent({ name: '  דנה   כהן ', phone: '050-123 4567' });
  assert.equal(s.name, 'דנה כהן');
  assert.equal(s.phone, '0501234567');
  assert.match(s.linkToken, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(s.createdAt, '2026-12-02T10:00:00.000Z'); // מהשעון המזורק
});

test('students: tokens are unique', () => {
  const { services } = makeServices();
  const tokens = new Set();
  for (let i = 0; i < 50; i++) {
    tokens.add(services.students.addStudent({ name: 'ת' + i, phone: '0501234567' }).linkToken);
  }
  assert.equal(tokens.size, 50);
});

test('students: validation errors', () => {
  const { services } = makeServices();
  const bad = [
    [{ name: '', phone: '0501234567' }, 'name'],
    [{ name: '   ', phone: '0501234567' }, 'name'],
    [{ name: 'א'.repeat(81), phone: '0501234567' }, 'name'],
    [{ phone: '0501234567' }, 'name'],
    [{ name: 'דנה', phone: '' }, 'phone'],
    [{ name: 'דנה', phone: '123' }, 'phone'],
    [{ name: 'דנה', phone: 'abc-defg-hij' }, 'phone'],
    [{ name: 'דנה' }, 'phone'],
  ];
  for (const [input, field] of bad) {
    assert.throws(
      () => services.students.addStudent(input),
      (err) => err instanceof ValidationError && err.field === field,
      JSON.stringify(input)
    );
  }
  assert.equal(services.students.listStudents().length, 0);
});

test('students: international phone with + is accepted', () => {
  const { services } = makeServices();
  const s = services.students.addStudent({ name: 'דנה', phone: '+972 50-123-4567' });
  assert.equal(s.phone, '+972501234567');
});

test('student page: returns only the student own name', () => {
  const { services } = makeServices();
  const dana = services.students.addStudent({ name: 'דנה', phone: '0501111111' });
  const yossi = services.students.addStudent({ name: 'יוסי', phone: '0502222222' });

  assert.deepEqual(services.students.findByToken(dana.linkToken), { id: dana.id, name: 'דנה' });
  assert.deepEqual(services.students.findByToken(yossi.linkToken), { id: yossi.id, name: 'יוסי' });
});

test('student page: unknown, malformed and missing tokens all return null', () => {
  const { services } = makeServices();
  const dana = services.students.addStudent({ name: 'דנה', phone: '0501111111' });
  const almost = dana.linkToken.slice(0, -1) + (dana.linkToken.endsWith('A') ? 'B' : 'A');

  for (const t of [almost, 'x'.repeat(43), 'short', '', undefined, null, "' OR 1=1 --", 'a'.repeat(1000)]) {
    assert.equal(services.students.findByToken(t), null, String(t));
  }
});

const HOUR = DAY / 24;

// השעון מתחיל ביום רביעי 2026-12-02 בשעה 12:00 בישראל
function withAvailability(windows, opts) {
  const ctx = makeServices(opts);
  ctx.services.availability.setWindows(windows);
  ctx.student = ctx.services.students.addStudent({ name: 'דנה', phone: '0501111111' });
  return ctx;
}

const allWeek = [0, 1, 2, 3, 4].map((weekday) => ({ weekday, start: '10:00', end: '13:00' }));
const slotsOf = (services) => services.lessons.getAvailableDays().days.flatMap((d) => d.slots);

test('slots: at least 20 hours ahead and at most 4 weeks', () => {
  const { services, clock } = withAvailability(allWeek);
  const now = clock.now().getTime();
  const slots = slotsOf(services);
  assert.ok(slots.length > 0);
  for (const s of slots) {
    const diff = Date.parse(s.startsAt) - now;
    assert.ok(diff >= 20 * HOUR && diff <= 28 * DAY, s.startsAt);
  }
  // חמישי 10:00 הוא 22 שעות מעכשיו, ואחרי 3 שעות כבר פחות מ־20
  assert.equal(slots[0].startsAt, '2026-12-03T08:00:00.000Z');
  clock.advance(3 * HOUR);
  assert.equal(slotsOf(services)[0].startsAt, '2026-12-03T09:00:00.000Z');
});

test('slots: Israel time across both DST changes', () => {
  const cases = [
    ['2027-03-20T10:00:00.000Z', '2027-03-25T14:00:00.000Z', '2027-03-28T13:00:00.000Z'],
    ['2027-10-25T10:00:00.000Z', '2027-10-28T13:00:00.000Z', '2027-10-31T14:00:00.000Z'],
  ];
  for (const [now, before, after] of cases) {
    const windows = [0, 4].map((weekday) => ({ weekday, start: '16:00', end: '16:45' }));
    const { services } = withAvailability(windows, { clock: fakeClock(now) });
    const slots = slotsOf(services);
    const starts = slots.map((s) => s.startsAt);
    assert.ok(starts.includes(before) && starts.includes(after), starts.join());
    assert.ok(slots.every((s) => s.time === '16:00'));
  }
});

test('booking: slot disappears and the buffer is kept', () => {
  const { services, student } = withAvailability(allWeek);
  const [first, second] = slotsOf(services);
  assert.equal(Date.parse(second.startsAt) - Date.parse(first.startsAt), HOUR);
  const lesson = services.lessons.book(student.id, first.startsAt);
  assert.equal(lesson.startTime, '10:00');
  assert.equal(lesson.endTime, '10:45');
  assert.equal(slotsOf(services)[0].startsAt, second.startsAt);

  // הגדלת המרווח חוסמת גם שעות סמוכות
  services.settings.updateSettings({ zoomLink: '', bufferMinutes: 30 });
  const next = slotsOf(services)[0];
  assert.ok(Date.parse(next.startsAt) >= Date.parse(first.startsAt) + 75 * 60 * 1000);
});

test('booking: taken or unavailable time is rejected', () => {
  const { services, student } = withAvailability(allWeek);
  const [first] = slotsOf(services);
  services.lessons.book(student.id, first.startsAt);
  for (const bad of [first.startsAt, '2026-12-03T08:15:00.000Z', '2027-06-01T08:00:00.000Z', 'x', undefined]) {
    assert.throws(() => services.lessons.book(student.id, bad), ValidationError, String(bad));
  }
});

test('availability and settings: validation', () => {
  const { services } = makeServices();
  const bad = [
    [{ weekday: 5, start: '10:00', end: '11:00' }],
    [{ weekday: 0, start: '11:00', end: '10:00' }],
    [{ weekday: 0, start: '', end: '10:00' }],
    [
      { weekday: 0, start: '10:00', end: '12:00' },
      { weekday: 0, start: '11:00', end: '13:00' },
    ],
    'x',
  ];
  for (const windows of bad) {
    assert.throws(() => services.availability.setWindows(windows), ValidationError);
  }
  assert.deepEqual(services.settings.getSettings(), { zoomLink: '', bufferMinutes: 15 });
  for (const input of [
    { zoomLink: 'javascript:alert(1)', bufferMinutes: 15 },
    { zoomLink: '', bufferMinutes: -1 },
  ]) {
    assert.throws(() => services.settings.updateSettings(input), ValidationError);
  }
});

test('calendar: day, week and month by Israel date', () => {
  const { services, student } = withAvailability(allWeek);
  services.lessons.book(student.id, slotsOf(services)[0].startsAt);

  const week = services.lessons.getCalendar({ view: 'week', date: '2026-12-03' });
  assert.equal(week.from, '2026-11-29');
  assert.equal(week.to, '2026-12-05');
  assert.equal(week.lessons[0].studentName, 'דנה');
  assert.equal(week.lessons[0].startTime, '10:00');
  assert.equal(services.lessons.getCalendar({ view: 'day', date: '2026-12-04' }).lessons.length, 0);
  const month = services.lessons.getCalendar({ view: 'month', date: '2026-12-15' });
  assert.deepEqual([month.from, month.to, month.next], ['2026-12-01', '2026-12-31', '2027-01-01']);
  assert.equal(month.lessons.length, 1);
  assert.throws(() => services.lessons.getCalendar({ view: 'year' }), ValidationError);
});

test('cancel: allowed until 24 hours before, and the slot becomes free', () => {
  const { services, student, clock } = withAvailability(allWeek);
  const slot = slotsOf(services)[5];
  const { id, canCancel } = services.lessons.book(student.id, slot.startsAt);
  assert.equal(canCancel, true);
  assert.ok(!slotsOf(services).some((s) => s.startsAt === slot.startsAt));

  // בדיוק 24 שעות לפני: עדיין מותר
  clock.advance(Date.parse(slot.startsAt) - clock.now().getTime() - DAY);
  assert.equal(services.lessons.listForStudent(student.id)[0].canCancel, true);
  assert.equal(services.lessons.cancelByStudent(student.id, id).status, 'cancelled_by_student');
  assert.ok(slotsOf(services).some((s) => s.startsAt === slot.startsAt));
  assert.throws(() => services.lessons.cancelByStudent(student.id, id), ValidationError);

  const calendar = services.lessons.getCalendar({ view: 'month', date: slot.startsAt.slice(0, 10) });
  assert.equal(calendar.lessons[0].statusLabel, 'בוטל על ידי תלמיד');
});

test('cancel: late cancel is rejected, and booking in the 20-24h window says so', () => {
  const { services, student } = withAvailability(allWeek);
  const [first] = slotsOf(services); // 22 שעות מעכשיו
  assert.ok(first.cancelNote);
  const lesson = services.lessons.book(student.id, first.startsAt);
  assert.equal(lesson.canCancel, false);
  assert.ok(lesson.cancelNote);
  assert.throws(() => services.lessons.cancelByStudent(student.id, lesson.id), ValidationError);
  assert.equal(services.lessons.listForStudent(student.id)[0].status, 'booked');
});

test('cancel: a student sees and cancels only own lessons', () => {
  const { services, student } = withAvailability(allWeek);
  const other = services.students.addStudent({ name: 'יוסי', phone: '0502222222' });
  const { id } = services.lessons.book(student.id, slotsOf(services)[5].startsAt);
  assert.deepEqual(services.lessons.listForStudent(other.id), []);
  for (const bad of [id, id + 100, NaN]) {
    assert.throws(() => services.lessons.cancelByStudent(other.id, bad), ValidationError);
  }
  assert.equal(services.lessons.listForStudent(student.id)[0].status, 'booked');
});

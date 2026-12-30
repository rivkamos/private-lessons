'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { PASSWORD, makeServices } = require('./helpers');
const { ValidationError } = require('../src/services');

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

  assert.deepEqual(services.students.getStudentPage(dana.linkToken), { name: 'דנה' });
  assert.deepEqual(services.students.getStudentPage(yossi.linkToken), { name: 'יוסי' });
});

test('student page: unknown, malformed and missing tokens all return null', () => {
  const { services } = makeServices();
  const dana = services.students.addStudent({ name: 'דנה', phone: '0501111111' });
  const almost = dana.linkToken.slice(0, -1) + (dana.linkToken.endsWith('A') ? 'B' : 'A');

  for (const t of [almost, 'x'.repeat(43), 'short', '', undefined, null, "' OR 1=1 --", 'a'.repeat(1000)]) {
    assert.equal(services.students.getStudentPage(t), null, String(t));
  }
});

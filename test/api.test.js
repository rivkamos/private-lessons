'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { PASSWORD, makeServices } = require('./helpers');
const { createApp } = require('../server/interfaces/http/app');

async function startServer() {
  const { services, clock } = makeServices();
  const app = createApp({ services, clock });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const base = `http://127.0.0.1:${server.address().port}`;

  async function request(path, { method = 'GET', body, cookie, contentType } = {}) {
    const headers = {};
    if (cookie) headers.Cookie = cookie;
    if (body !== undefined) headers['Content-Type'] = contentType || 'application/json';
    const res = await fetch(base + path, {
      method,
      headers,
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
      redirect: 'manual',
    });
    const text = await res.text();
    let json;
    try {
      json = JSON.parse(text);
    } catch {
      json = undefined;
    }
    return { status: res.status, headers: res.headers, text, json };
  }

  async function login() {
    const res = await request('/api/teacher/login', { method: 'POST', body: { password: PASSWORD } });
    assert.equal(res.status, 200);
    const setCookie = res.headers.get('set-cookie');
    return setCookie.split(';')[0];
  }

  return { server, request, login };
}

test('API', async (t) => {
  const { server, request, login } = await startServer();
  t.after(() => server.close());

  await t.test('admin endpoints require a session (server side)', async () => {
    assert.equal((await request('/api/teacher/students')).status, 401);
    assert.equal(
      (await request('/api/teacher/students', { method: 'POST', body: { name: 'א', phone: '0501234567' } })).status,
      401
    );
    assert.equal((await request('/api/teacher/students', { cookie: 'sid=forged' })).status, 401);
    assert.equal((await request('/api/teacher/session')).status, 401);
  });

  await t.test('wrong password is rejected and sets no cookie', async () => {
    const res = await request('/api/teacher/login', { method: 'POST', body: { password: 'nope' } });
    assert.equal(res.status, 401);
    assert.equal(res.headers.get('set-cookie'), null);
  });

  await t.test('login cookie is HttpOnly and SameSite=Strict', async () => {
    const res = await request('/api/teacher/login', { method: 'POST', body: { password: PASSWORD } });
    const c = res.headers.get('set-cookie');
    assert.match(c, /HttpOnly/i);
    assert.match(c, /SameSite=Strict/i);
  });

  await t.test('non-JSON POST is rejected (CSRF guard)', async () => {
    const cookie = await login();
    const res = await request('/api/teacher/students', {
      method: 'POST',
      cookie,
      body: 'name=x&phone=0501234567',
      contentType: 'application/x-www-form-urlencoded',
    });
    assert.equal(res.status, 415);
  });

  await t.test('teacher adds a student, student page shows only own name', async () => {
    const cookie = await login();
    const add = await request('/api/teacher/students', {
      method: 'POST',
      cookie,
      body: { name: 'דנה כהן', phone: '050-1234567' },
    });
    assert.equal(add.status, 201);
    const { linkToken } = add.json.student;

    const other = await request('/api/teacher/students', {
      method: 'POST',
      cookie,
      body: { name: 'יוסי לוי', phone: '052-7654321' },
    });

    const page = await request('/api/student/' + linkToken);
    assert.equal(page.status, 200);
    assert.deepEqual(page.json, { student: { name: 'דנה כהן' } });
    assert.ok(!page.text.includes('יוסי'));
    assert.ok(!page.text.includes('0501234567'));
    assert.ok(!page.text.includes(other.json.student.linkToken));

    const list = await request('/api/teacher/students', { cookie });
    assert.equal(list.json.students.length, 2);
  });

  await t.test('validation error returns 400 with field', async () => {
    const cookie = await login();
    const res = await request('/api/teacher/students', { method: 'POST', cookie, body: { name: 'דנה', phone: '1' } });
    assert.equal(res.status, 400);
    assert.equal(res.json.field, 'phone');
  });

  await t.test('invalid link does not reveal whether a student exists', async () => {
    const a = await request('/api/student/' + 'A'.repeat(43)); // תבנית תקינה, לא קיים
    const b = await request('/api/student/garbage');
    assert.equal(a.status, 404);
    assert.equal(b.status, 404);
    assert.equal(a.text, b.text);
  });

  await t.test('student page HTML is identical for any token', async () => {
    const a = await request('/s/' + 'A'.repeat(43));
    const b = await request('/s/whatever');
    assert.equal(a.status, 200);
    assert.equal(a.text, b.text);
    assert.match(a.text, /dir="rtl"/);
    assert.equal(a.headers.get('referrer-policy'), 'no-referrer');
  });

  await t.test('booking flow: only one student gets the slot, teacher sees it', async () => {
    const cookie = await login();
    assert.equal((await request('/api/teacher/lessons')).status, 401);
    assert.equal((await request('/api/teacher/availability', { method: 'PUT', body: { windows: [] } })).status, 401);
    assert.equal((await request('/api/teacher/settings')).status, 401);

    const windows = [0, 1, 2, 3, 4].map((weekday) => ({ weekday, start: '10:00', end: '13:00' }));
    await request('/api/teacher/availability', { method: 'PUT', cookie, body: { windows } });
    await request('/api/teacher/settings', {
      method: 'PUT',
      cookie,
      body: { zoomLink: 'https://zoom.us/j/1', bufferMinutes: 15 },
    });
    const links = [];
    for (const name of ['אורי', 'נועה']) {
      const res = await request('/api/teacher/students', { method: 'POST', cookie, body: { name, phone: '0501234567' } });
      links.push('/api/student/' + res.json.student.linkToken);
    }

    const slots = await request(links[0] + '/slots');
    const { startsAt } = slots.json.days[0].slots[0];
    const [a, b] = await Promise.all(
      links.map((l) => request(l + '/lessons', { method: 'POST', body: { startsAt } }))
    );
    assert.deepEqual([a.status, b.status].sort(), [201, 400]);
    assert.equal([a, b].find((r) => r.status === 201).json.lesson.zoomLink, 'https://zoom.us/j/1');

    const calendar = await request('/api/teacher/lessons?view=month', { cookie });
    assert.equal(calendar.json.lessons.length, 1);

    const bad = '/api/student/' + 'A'.repeat(43);
    assert.equal((await request(bad + '/slots')).status, 404);
    assert.equal((await request(bad + '/lessons', { method: 'POST', body: { startsAt } })).status, 404);
  });

  await t.test('student cancels own lesson only', async () => {
    const cookie = await login();
    const links = [];
    for (const name of ['שיר', 'טל']) {
      const res = await request('/api/teacher/students', { method: 'POST', cookie, body: { name, phone: '0501234567' } });
      links.push('/api/student/' + res.json.student.linkToken);
    }
    const slots = await request(links[0] + '/slots');
    const { startsAt } = slots.json.days.at(-1).slots[0];
    const booked = await request(links[0] + '/lessons', { method: 'POST', body: { startsAt } });
    const path = '/lessons/' + booked.json.lesson.id + '/cancel';

    assert.deepEqual((await request(links[1] + '/lessons')).json.lessons, []);
    assert.equal((await request(links[1] + path, { method: 'POST', body: {} })).status, 400);
    assert.equal((await request(links[0] + path, { method: 'POST' })).status, 415);
    const res = await request(links[0] + path, { method: 'POST', body: {} });
    assert.equal(res.status, 200);
    assert.equal(res.json.lesson.status, 'cancelled_by_student');
    assert.equal((await request('/api/student/garbage' + path, { method: 'POST', body: {} })).status, 404);
  });

  await t.test('logout ends the session', async () => {
    const cookie = await login();
    await request('/api/teacher/logout', { method: 'POST', cookie, body: {} });
    assert.equal((await request('/api/teacher/students', { cookie })).status, 401);
  });

  await t.test('login is rate limited after repeated failures', async () => {
    let last;
    for (let i = 0; i < 11; i++) {
      last = await request('/api/teacher/login', { method: 'POST', body: { password: 'bad' } });
    }
    assert.equal(last.status, 429);
  });
});

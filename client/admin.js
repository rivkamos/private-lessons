'use strict';

(function () {
  const loginView = $('login-view');
  const mainView = $('main-view');
  const addDialog = $('add-dialog');

  let view = 'week';
  let calendar = null;
  let windows = [];
  const DAY_NAMES = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי'];

  /** קריאה לנתיבי המורה: סשן שפג מחזיר למסך הכניסה */
  async function teacherApi(path, opts) {
    const result = await api(path, opts);
    if (result.status === 401 && path !== '/teacher/login') showLogin();
    return result;
  }

  function showLogin() {
    addDialog.close();
    mainView.classList.add('hidden');
    loginView.classList.remove('hidden');
    $('password').focus();
  }

  function showMain() {
    loginView.classList.add('hidden');
    mainView.classList.remove('hidden');
    loadStudents();
    loadCalendar();
    loadAvailability();
    loadSettings();
  }

  function studentLink(token) {
    return location.origin + '/s/' + token;
  }

  async function copyText(text, input) {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch {
      /* נמשיך לגיבוי */
    }
    // גיבוי לדפדפנים או לכתובות שאינן HTTPS
    input.focus();
    input.select();
    try {
      return document.execCommand('copy');
    } catch {
      return false;
    }
  }

  function renderStudent(s, highlight) {
    const li = el('li', highlight ? 'highlight' : '');

    const head = el('div', 'student-head');
    head.append(el('span', 'student-name', s.name), el('span', 'phone muted', s.phone));

    const row = el('div', 'link-row');
    const input = el('input');
    input.type = 'text';
    input.readOnly = true;
    input.className = 'ltr';
    input.value = studentLink(s.linkToken);
    input.setAttribute('aria-label', 'הקישור האישי של ' + s.name);
    input.addEventListener('focus', () => input.select());

    const btn = el('button', 'secondary', 'העתקה');
    btn.type = 'button';
    btn.addEventListener('click', async () => {
      const ok = await copyText(input.value, input);
      btn.textContent = ok ? 'הועתק ✓' : 'סמנו והעתיקו';
      setTimeout(() => (btn.textContent = 'העתקה'), 2000);
    });

    row.append(input, btn);
    li.append(head, row);
    return li;
  }

  async function loadStudents(highlightId) {
    const { ok, data } = await teacherApi('/teacher/students');
    if (!ok) return;
    const list = $('students');
    list.replaceChildren(...data.students.map((s) => renderStudent(s, s.id === highlightId)));
    $('empty-msg').classList.toggle('hidden', data.students.length > 0);
  }

  async function loadCalendar(date) {
    const query = new URLSearchParams({ view });
    const anchor = date || (calendar && calendar.date);
    if (anchor) query.set('date', anchor);
    const { ok, data } = await teacherApi('/teacher/lessons?' + query);
    if (!ok) return;
    calendar = data;
    $('range-label').textContent =
      data.from === data.to ? data.fromLabel : data.fromLabel + ' – ' + data.toLabel;
    for (const btn of $('view-tabs').children) {
      btn.setAttribute('aria-pressed', String(btn.dataset.view === view));
    }
    const items = [];
    let day = '';
    for (const lesson of data.lessons) {
      if (lesson.date !== day) {
        day = lesson.date;
        items.push(el('li', 'day-title', lesson.dateLabel));
      }
      const cancelled = lesson.status !== 'booked';
      const li = el('li', cancelled ? 'row cancelled' : 'row');
      li.append(
        el('span', 'phone', lesson.startTime + '–' + lesson.endTime),
        el('span', 'student-name', lesson.studentName)
      );
      if (cancelled) li.append(el('span', 'status', lesson.statusLabel));
      items.push(li);
    }
    $('lessons').replaceChildren(...items);
    $('no-lessons').classList.toggle('hidden', data.lessons.length > 0);
  }

  function renderWindows() {
    const items = windows.map((w, i) => {
      const li = el('li', 'row');
      const remove = el('button', 'secondary', 'הסרה');
      remove.type = 'button';
      remove.addEventListener('click', () => saveWindows(windows.filter((_, j) => j !== i)));
      li.append(
        el('span', '', 'יום ' + DAY_NAMES[w.weekday]),
        el('span', 'phone', w.start + '–' + w.end),
        remove
      );
      return li;
    });
    $('windows').replaceChildren(...items);
    $('no-windows').classList.toggle('hidden', windows.length > 0);
  }

  async function saveWindows(next) {
    $('window-error').textContent = '';
    const { ok, data } = await teacherApi('/teacher/availability', { method: 'PUT', body: { windows: next } });
    if (!ok) {
      $('window-error').textContent = data.error || 'השמירה נכשלה';
      return;
    }
    windows = data.windows;
    renderWindows();
  }

  async function loadAvailability() {
    const { ok, data } = await teacherApi('/teacher/availability');
    if (!ok) return;
    windows = data.windows;
    renderWindows();
  }

  function showSettings(settings) {
    $('zoomLink').value = settings.zoomLink;
    $('bufferMinutes').value = settings.bufferMinutes;
  }

  async function loadSettings() {
    const { ok, data } = await teacherApi('/teacher/settings');
    if (ok) showSettings(data.settings);
  }

  $('view-tabs').addEventListener('click', (e) => {
    if (!e.target.dataset.view) return;
    view = e.target.dataset.view;
    loadCalendar();
  });
  $('prev-btn').addEventListener('click', () => calendar && loadCalendar(calendar.prev));
  $('next-btn').addEventListener('click', () => calendar && loadCalendar(calendar.next));

  // שיעורים חדשים מופיעים בחזרה לחלון ובכל דקה
  function refreshCalendar() {
    if (!document.hidden && !mainView.classList.contains('hidden')) loadCalendar();
  }
  document.addEventListener('visibilitychange', refreshCalendar);
  setInterval(refreshCalendar, 60 * 1000);

  $('window-form').addEventListener('submit', (e) => {
    e.preventDefault();
    saveWindows(
      windows.concat({ weekday: Number($('weekday').value), start: $('from-time').value, end: $('to-time').value })
    );
  });

  $('settings-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    $('settings-error').textContent = '';
    $('settings-saved').textContent = '';
    const { ok, data } = await teacherApi('/teacher/settings', {
      method: 'PUT',
      body: { zoomLink: $('zoomLink').value, bufferMinutes: Number($('bufferMinutes').value) },
    });
    if (ok) {
      showSettings(data.settings);
      $('settings-saved').textContent = 'ההגדרות נשמרו';
    } else {
      $('settings-error').textContent = data.error || 'השמירה נכשלה';
    }
  });

  $('login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = $('login-error');
    err.textContent = '';
    const btn = e.submitter || e.target.querySelector('button');
    btn.disabled = true;
    const { ok, data } = await teacherApi('/teacher/login', {
      method: 'POST',
      body: { password: $('password').value },
    });
    btn.disabled = false;
    if (ok) {
      $('password').value = '';
      showMain();
    } else {
      err.textContent = data.error || 'הכניסה נכשלה';
    }
  });

  $('open-add-btn').addEventListener('click', () => {
    $('add-form').reset();
    $('add-error').textContent = '';
    addDialog.showModal();
  });

  $('cancel-add-btn').addEventListener('click', () => addDialog.close());

  $('add-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = $('add-error');
    err.textContent = '';
    const btn = e.submitter || e.target.querySelector('button');
    btn.disabled = true;
    const { ok, data } = await teacherApi('/teacher/students', {
      method: 'POST',
      body: { name: $('name').value, phone: $('phone').value },
    });
    btn.disabled = false;
    if (ok) {
      addDialog.close();
      await loadStudents(data.student.id);
    } else if (data.error) {
      err.textContent = data.error;
      if (data.field) $(data.field).focus();
    }
  });

  $('logout-btn').addEventListener('click', async () => {
    await teacherApi('/teacher/logout', { method: 'POST' });
    $('students').replaceChildren();
    $('lessons').replaceChildren();
    calendar = null;
    showLogin();
  });

  teacherApi('/teacher/session').then(({ ok }) => (ok ? showMain() : showLogin()));
})();

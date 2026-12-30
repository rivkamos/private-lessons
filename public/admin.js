'use strict';


function choose(a){
  alert(a)
}



 function checkEmptyInput(){

  if(document.getElementById("myInput").value == ""){
      document.getElementById("l-my-input").innerText = "חובה להזין ערך בשדה";
    }
  }

(function () {
  const $ = (id) => document.getElementById(id);

  const loginView = $('login-view');
  const mainView = $('main-view');

 

  async function api(path, { method = 'GET', body } = {}) {
    const opts = { method, credentials: 'same-origin', headers: {} };
    if (method !== 'GET') {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(body || {});
    }
    let res;
    try {
      res = await fetch('/api' + path, opts);
    } catch {
      return { ok: false, status: 0, data: { error: 'אין חיבור לשרת' } };
    }
    const data = await res.json().catch(() => ({}));
    if (res.status === 401 && path !== '/teacher/login') showLogin();
    return { ok: res.ok, status: res.status, data };
  }

  function showLogin() {
    mainView.classList.add('hidden');
    loginView.classList.remove('hidden');
    $('password').focus();
  }

  function showMain() {
    loginView.classList.add('hidden');
    mainView.classList.remove('hidden');
    loadStudents();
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
    const li = document.createElement('li');
    if (highlight) li.classList.add('highlight');

    const head = document.createElement('div');
    head.className = 'student-head';
    const name = document.createElement('span');
    name.className = 'student-name';
    name.textContent = s.name;
    const phone = document.createElement('span');
    phone.className = 'phone muted';
    phone.textContent = s.phone;
    head.append(name, phone);

    const row = document.createElement('div');
    row.className = 'link-row';
    const input = document.createElement('input');
    input.type = 'text';
    input.readOnly = true;
    input.className = 'ltr';
    input.value = studentLink(s.linkToken);
    input.setAttribute('aria-label', 'הקישור האישי של ' + s.name);
    input.addEventListener('focus', () => input.select());

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'secondary';
    btn.textContent = 'העתקה';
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
    const { ok, data } = await api('/teacher/students');
    if (!ok) return;
    const list = $('students');
    list.replaceChildren(...data.students.map((s) => renderStudent(s, s.id === highlightId)));
    $('empty-msg').classList.toggle('hidden', data.students.length > 0);
  }

  $('login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = $('login-error');
    err.textContent = '';
    const btn = e.submitter || e.target.querySelector('button');
    btn.disabled = true;
    const { ok, data } = await api('/teacher/login', {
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

  $('add-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = $('add-error');
    err.textContent = '';
    const btn = e.submitter || e.target.querySelector('button');
    btn.disabled = true;
    const { ok, data } = await api('/teacher/students', {
      method: 'POST',
      body: { name: $('name').value, phone: $('phone').value },
    });
    btn.disabled = false;
    if (ok) {
      $('name').value = '';
      $('phone').value = '';
      await loadStudents(data.student.id);
    } else if (data.error) {
      err.textContent = data.error;
      if (data.field) $(data.field).focus();
    }
  });

  $('logout-btn').addEventListener('click', async () => {
    await api('/teacher/logout', { method: 'POST' });
    $('students').replaceChildren();
    showLogin();
  });

  api('/teacher/session').then(({ ok }) => (ok ? showMain() : showLogin()));
})();

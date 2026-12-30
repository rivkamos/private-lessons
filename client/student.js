'use strict';

(function () {
  const token = location.pathname.split('/')[2] || '';
  const base = '/student/' + encodeURIComponent(token);

  let days = [];
  let day = null;
  let slot = null;

  function showError(message) {
    $('loading').classList.add('hidden');
    $('error-msg').textContent = message || 'שגיאה. נסו שוב מאוחר יותר.';
    $('error-view').classList.remove('hidden');
  }

  function choice(label, selected, onClick) {
    const btn = el('button', 'secondary', label);
    btn.type = 'button';
    btn.setAttribute('aria-pressed', String(selected));
    btn.addEventListener('click', onClick);
    return btn;
  }

  function render() {
    $('days').replaceChildren(
      ...days.map((d) =>
        choice(d.label, d === day, () => {
          day = d;
          slot = null;
          $('book-error').textContent = '';
          render();
        })
      )
    );
    $('times').replaceChildren(
      ...(day ? day.slots : []).map((s) =>
        choice(s.time, s === slot, () => {
          slot = s;
          render();
        })
      )
    );
    $('no-slots').classList.toggle('hidden', days.length > 0);
    $('days-title').classList.toggle('hidden', days.length === 0);
    $('times-title').classList.toggle('hidden', !day);
    $('chosen').textContent = slot ? 'נבחר: ' + day.label + ' בשעה ' + slot.time : '';
    $('chosen-note').textContent = slot ? slot.cancelNote : '';
    $('book-btn').classList.toggle('hidden', !slot);
  }

  async function loadSlots() {
    const { ok, data } = await api(base + '/slots');
    if (!ok) {
      $('book-error').textContent = data.error || 'טעינת המועדים נכשלה';
      return;
    }
    days = data.days;
    day = days.find((d) => day && d.date === day.date) || null;
    slot = null;
    $('lesson-length').textContent = 'שיעור בזום, ' + data.lessonMinutes + ' דקות.';
    $('cancel-policy').textContent = data.cancelPolicy;
    render();
  }

  function zoomAnchor(href) {
    const link = el('a', 'ltr zoom-link', href);
    link.href = href;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    return link;
  }

  function renderLesson(lesson) {
    const li = el('li', 'lesson');
    li.append(
      el('div', 'student-name', lesson.dateLabel + ', ' + lesson.startTime + '–' + lesson.endTime),
      el('div', 'muted', lesson.statusLabel)
    );
    if (lesson.zoomLink) li.append(zoomAnchor(lesson.zoomLink));
    if (lesson.cancelNote) li.append(el('div', 'muted', lesson.cancelNote));
    if (lesson.canCancel) {
      const btn = el('button', 'secondary', 'ביטול השיעור');
      btn.type = 'button';
      btn.addEventListener('click', () => cancel(lesson, btn));
      li.append(btn);
    }
    return li;
  }

  async function loadLessons() {
    const { ok, data } = await api(base + '/lessons');
    if (!ok) {
      $('cancel-error').textContent = data.error || 'טעינת השיעורים נכשלה';
      return;
    }
    $('my-lessons').replaceChildren(...data.lessons.map(renderLesson));
    $('no-lessons').classList.toggle('hidden', data.lessons.length > 0);
  }

  async function cancel(lesson, btn) {
    if (!confirm('לבטל את השיעור ב' + lesson.dateLabel + ' בשעה ' + lesson.startTime + '?')) return;
    btn.disabled = true;
    $('cancel-error').textContent = '';
    const { ok, data } = await api(base + '/lessons/' + lesson.id + '/cancel', { method: 'POST' });
    if (ok) $('booked').classList.add('hidden');
    else $('cancel-error').textContent = data.error || 'הביטול נכשל';
    await Promise.all([loadLessons(), loadSlots()]);
  }

  function showBooked(lesson) {
    $('booked-when').textContent = lesson.dateLabel + ', ' + lesson.startTime + '–' + lesson.endTime;
    $('booked-zoom').textContent = lesson.zoomLink ? 'קישור הזום:' : 'קישור הזום יישלח על ידי המורה.';
    const link = $('booked-link');
    link.textContent = lesson.zoomLink;
    if (lesson.zoomLink) link.href = lesson.zoomLink;
    else link.removeAttribute('href');
    $('booked-note').textContent = lesson.cancelNote;
    $('booked').classList.remove('hidden');
    $('booked').scrollIntoView({ block: 'nearest' });
  }

  $('book-btn').addEventListener('click', async () => {
    const btn = $('book-btn');
    btn.disabled = true;
    $('book-error').textContent = '';
    const { ok, data } = await api(base + '/lessons', { method: 'POST', body: { startsAt: slot.startsAt } });
    btn.disabled = false;
    if (ok) showBooked(data.lesson);
    else $('book-error').textContent = data.error || 'הקביעה נכשלה';
    await Promise.all([loadLessons(), loadSlots()]);
  });

  api(base).then(async ({ ok, data }) => {
    if (!ok) return showError(data.error);
    $('loading').classList.add('hidden');
    $('greeting').textContent = 'שלום ' + data.student.name;
    document.title = 'שלום ' + data.student.name;
    $('student-view').classList.remove('hidden');
    await Promise.all([loadLessons(), loadSlots()]);
  });
})();

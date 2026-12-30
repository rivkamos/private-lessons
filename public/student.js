'use strict';

function Add(){
  var result = 5 + 5;
  alert(result);
}

(function () {
  const $ = (id) => document.getElementById(id);

  function showError(message) {
    $('loading').classList.add('hidden');
    $('error-msg').textContent = message;
    $('error-view').classList.remove('hidden');
  }

  const token = location.pathname.split('/')[2] || '';

  fetch('/api/student/' + encodeURIComponent(token), { credentials: 'omit' })
    .then(async (res) => {
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return showError(data.error || 'הקישור אינו תקין. יש לפנות למורה.');
      $('loading').classList.add('hidden');
      $('greeting').textContent = 'שלום ' + data.student.name;
      document.title = 'שלום ' + data.student.name;
      $('student-view').classList.remove('hidden');
    })
    .catch(() => showError('אין חיבור לשרת. נסו שוב מאוחר יותר.'));
})();

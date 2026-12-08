/* Halaman peserta: evaluasi pelatihan dan sertifikat.
   Status datang bersama polling kuis (quizState). Form evaluasi tampil layar penuh,
   dikelompokkan per bagian; skala 1–5 dengan tombol besar, pilihan, dan isian teks. */
(function () {
  var api = App.api, $ = App.$, el = App.el;
  var motionOk = !(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  var SKALA = 'Skala 1-5', PILIHAN = 'Pilihan';

  var me = null;
  var state = null;       // { open, done, doneAt }
  var cert = null;        // { status: none|waiting|locked|ready, number }
  var form = null;        // { questions, scale, training }
  var answers = {};
  var lastFocus = null;
  var lastSig = '';

  /* ---------- Kartu di tab Absen ---------- */

  function render() {
    var card = $('ev-card');
    card.textContent = '';
    var locked = !!cert && cert.status === 'locked';
    var show = state && (state.open || state.done || locked);
    card.hidden = !show;
    if (!show) return;
    if (!state.done) {
      card.className = 'ev-card';
      card.appendChild(el('div', { className: 'pq-card-head' }, [
        el('span', { className: 'led out' + (state.open ? ' is-pulse' : ''), 'aria-hidden': 'true' }),
        el('div', null, [
          el('p', { className: 'pq-kicker', text: state.open ? 'Evaluasi pelatihan dibuka' : locked ? 'Sertifikat sudah terbit' : 'Evaluasi ditutup' }),
          el('h2', { text: state.open ? 'Bagaimana pelatihannya?' : locked ? 'Isi evaluasi untuk mengunduh' : 'Evaluasi sudah ditutup' })
        ])
      ]));
      var line;
      if (state.open) line = locked
        ? 'Sertifikatmu sudah diterbitkan trainer. Isi evaluasi dulu (sekitar 3 menit), lalu tombol unduhnya muncul di sini.'
        : 'Sekitar 3 menit. Jawabanmu membantu trainer memperbaiki kelas berikutnya, dan sertifikat bisa diunduh setelah evaluasi terisi.';
      else line = locked
        ? 'Sertifikatmu sudah terbit, tapi baru bisa diunduh setelah evaluasi terisi. Minta trainer membuka evaluasi lagi.'
        : 'Hubungi trainer kalau kamu belum sempat mengisi.';
      card.appendChild(el('p', { className: 'pq-card-line', text: line }));
      if (state.open) card.appendChild(el('button', { type: 'button', className: 'btn btn-primary btn-block', id: 'ev-open', text: 'Isi evaluasi', on: { click: openForm } }));
      return;
    }
    card.className = 'ev-card is-done';
    var ready = !!cert && cert.status === 'ready';
    card.appendChild(el('div', { className: 'pq-card-head' }, [
      el('span', { className: 'led on', 'aria-hidden': 'true' }),
      el('div', null, [
        el('p', { className: 'pq-kicker', text: ready ? 'Sertifikat' : 'Evaluasi terkirim' }),
        el('h2', { text: ready ? 'Sertifikatmu sudah siap' : 'Terima kasih atas masukanmu' })
      ])
    ]));
    card.appendChild(el('p', { className: 'pq-card-line', text: ready
      ? 'Nomor ' + cert.number + '. Simpan PDF-nya, atau cetak kalau perlu.'
      : 'Sertifikat akan muncul di sini setelah trainer menerbitkannya.' }));
    if (ready) {
      card.appendChild(el('button', { type: 'button', className: 'btn btn-primary btn-block', id: 'ev-cert', text: 'Unduh sertifikat (PDF)', on: { click: download } }));
      card.appendChild(el('p', { className: 'notice notice-error', id: 'ev-cert-error', role: 'alert', hidden: true }));
    }
  }

  async function download() {
    var btn = $('ev-cert');
    btn.disabled = true;
    btn.textContent = 'Menyiapkan PDF…';
    App.setMsg($('ev-cert-error'), '');
    try {
      var r = await api('certDownload', { pid: me.id });
      App.saveFile(r.data, r.mimeType, r.fileName);
      btn.textContent = 'Unduh lagi';
    } catch (e) {
      App.setMsg($('ev-cert-error'), e.message);
      btn.textContent = 'Unduh sertifikat (PDF)';
    } finally {
      btn.disabled = false;
    }
  }

  /* ---------- Form ---------- */

  async function openForm() {
    var btn = $('ev-open');
    if (btn) { btn.disabled = true; btn.textContent = 'Memuat pertanyaan…'; }
    try {
      var r = await api('evalForm', { pid: me.id });
      if (r.done) { state.done = true; render(); return; }
      form = r;
      answers = {};
      lastFocus = document.activeElement;
      buildForm();
      $('ev').hidden = false;
      document.body.classList.add('pq-open');
      $('ev-scroll').scrollTop = 0;
      $('ev-close').focus();
    } catch (e) {
      App.setMsg($('me-error'), e.message);
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = 'Isi evaluasi'; }
    }
  }

  function closeForm() {
    $('ev').hidden = true;
    document.body.classList.remove('pq-open');
    if (lastFocus && document.body.contains(lastFocus)) lastFocus.focus();
  }

  $('ev-close').addEventListener('click', function () {
    if (!$('ev-form').hidden && Object.keys(answers).length && !window.confirm('Keluar dari evaluasi? Jawaban yang sudah dipilih belum terkirim.')) return;
    closeForm();
  });

  function buildForm() {
    $('ev-form').hidden = false;
    $('ev-thanks').hidden = true;
    $('ev-training').textContent = form.training;
    var box = $('ev-questions');
    box.textContent = '';
    var section = null, group = null;
    form.questions.forEach(function (q, i) {
      if (q.section !== section) {
        section = q.section;
        group = el('section', { className: 'ev-group' }, [el('h3', { text: section })]);
        box.appendChild(group);
      }
      group.appendChild(questionBlock(q, i));
    });
    updateProgress();
  }

  function questionBlock(q, i) {
    var id = 'evq-' + q.id;
    var head = el('p', { className: 'ev-q-text', id: id + '-t' }, [
      el('span', { className: 'ev-q-no', text: String(i + 1) }),
      el('span', { text: q.text }),
      q.required ? null : el('span', { className: 'ev-opt', text: ' (opsional)' })
    ]);
    var block = el('div', { className: 'ev-q', id: id, 'data-qid': q.id }, [head]);
    if (q.type === SKALA) {
      var row = el('div', { className: 'ev-scale', role: 'radiogroup', 'aria-labelledby': id + '-t' });
      form.scale.forEach(function (label, k) {
        var b = el('button', {
          type: 'button', className: 'ev-dot ev-s' + (k + 1), role: 'radio', 'aria-checked': 'false',
          'aria-label': (k + 1) + ', ' + label, title: label,
          on: { click: function () { pick(q, k + 1, row, b); } }
        }, [el('span', { text: String(k + 1) })]);
        row.appendChild(b);
      });
      block.appendChild(row);
      block.appendChild(el('div', { className: 'ev-ends', 'aria-hidden': 'true' }, [el('span', { text: form.scale[0] }), el('span', { text: form.scale[4] })]));
      block.appendChild(el('p', { className: 'ev-picked', 'aria-live': 'polite' }));
    } else if (q.type === PILIHAN) {
      var list = el('div', { className: 'ev-choices', role: 'radiogroup', 'aria-labelledby': id + '-t' });
      q.options.forEach(function (o) {
        var b = el('button', { type: 'button', className: 'ev-choice', role: 'radio', 'aria-checked': 'false', text: o, on: { click: function () { pick(q, o, list, b); } } });
        list.appendChild(b);
      });
      block.appendChild(list);
    } else {
      var ta = el('textarea', { className: 'ev-text', rows: '3', maxlength: '1000', 'aria-labelledby': id + '-t', placeholder: 'Tulis jawabanmu…' });
      ta.addEventListener('input', function () {
        if (ta.value.trim()) answers[q.id] = ta.value; else delete answers[q.id];
        block.classList.remove('is-missing');
        updateProgress();
      });
      block.appendChild(ta);
    }
    return block;
  }

  function pick(q, value, group, btn) {
    answers[q.id] = value;
    Array.prototype.forEach.call(group.children, function (c) {
      var on = c === btn;
      c.classList.toggle('is-on', on);
      c.setAttribute('aria-checked', on ? 'true' : 'false');
    });
    var block = group.parentNode;
    block.classList.remove('is-missing');
    var picked = block.querySelector('.ev-picked');
    if (picked) picked.textContent = form.scale[value - 1];
    updateProgress();
    // Lanjut ke pertanyaan berikutnya yang belum terjawab.
    var blocks = Array.prototype.slice.call(document.querySelectorAll('.ev-q'));
    var at = blocks.indexOf(block);
    var next = blocks.slice(at + 1).filter(function (b) { return !(b.getAttribute('data-qid') in answers); })[0];
    if (next && motionOk && next.querySelector('.ev-scale, .ev-choices')) {
      setTimeout(function () { next.scrollIntoView({ behavior: 'smooth', block: 'center' }); }, 180);
    }
  }

  function requiredLeft() {
    return form.questions.filter(function (q) { return q.required && !(q.id in answers); });
  }

  function updateProgress() {
    var req = form.questions.filter(function (q) { return q.required; }).length;
    var left = requiredLeft().length;
    $('ev-progress-text').textContent = (req - left) + ' dari ' + req + ' pertanyaan wajib terisi';
    $('ev-progress-fill').style.transform = 'scaleX(' + (req ? (req - left) / req : 1).toFixed(3) + ')';
    $('ev-submit').textContent = left ? 'Kirim evaluasi (' + left + ' lagi)' : 'Kirim evaluasi';
  }

  $('ev-submit').addEventListener('click', async function () {
    var left = requiredLeft();
    App.setMsg($('ev-error'), '');
    if (left.length) {
      left.forEach(function (q) { $('evq-' + q.id).classList.add('is-missing'); });
      var first = $('evq-' + left[0].id);
      first.scrollIntoView({ behavior: motionOk ? 'smooth' : 'auto', block: 'center' });
      App.setMsg($('ev-error'), 'Masih ada ' + left.length + ' pertanyaan wajib yang belum dijawab. Sudah kutandai.');
      return;
    }
    var btn = this;
    btn.disabled = true;
    btn.textContent = 'Mengirim…';
    try {
      var payload = {};
      Object.keys(answers).forEach(function (k) { payload[k] = answers[k]; });
      var r = await api('evalSubmit', { pid: me.id, answers: payload });
      state = { open: state.open, done: true, doneAt: r.doneAt || '' };
      var unlocked = !!cert && cert.status === 'locked';
      if (unlocked) cert = { status: 'ready', number: cert.number };
      $('ev-thanks-note').textContent = unlocked
        ? 'Evaluasimu sudah terkirim, dan sertifikatmu sekarang bisa diunduh dari kartu di tab Absen.'
        : 'Evaluasimu sudah terkirim. Sertifikat muncul di tab Absen setelah trainer menerbitkannya.';
      $('ev-form').hidden = true;
      $('ev-thanks').hidden = false;
      $('ev-scroll').scrollTop = 0;
      $('ev-back').focus();
      render();
    } catch (e) {
      App.setMsg($('ev-error'), e.message);
    } finally {
      btn.disabled = false;
      updateProgress();
    }
  });

  $('ev-back').addEventListener('click', closeForm);

  document.addEventListener('keydown', function (ev) {
    if (ev.key === 'Escape' && !$('ev').hidden) $('ev-close').click();
  });

  /* ---------- Dipanggil dari kuis.js setiap status diperbarui ---------- */

  window.EvalPeserta = {
    update: function (participant, evaluation, certificate) {
      me = participant;
      // Polling memanggil ini berulang; kartu hanya digambar ulang kalau isinya berubah,
      // supaya tombol yang sedang memproses unduhan tidak tergantikan.
      var sig = JSON.stringify([participant && participant.id, evaluation, certificate]);
      if (sig === lastSig) return;
      lastSig = sig;
      state = evaluation || null;
      cert = certificate || null;
      render();
    },
    reset: function () {
      me = null; state = null; cert = null; lastSig = '';
      $('ev-card').hidden = true;
      if (!$('ev').hidden) closeForm();
    },
  };
})();

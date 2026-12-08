/* Dashboard trainer: evaluasi pelatihan (buka/tutup, hasil, kuesioner) dan sertifikat.
   Bagian sertifikat diisi oleh sertifikat-admin.js lewat EvalAdmin.certHook. */
(function () {
  var A = window.AdminApp;
  if (!A) return;
  var $ = App.$, el = App.el;
  var SKALA = 'Skala 1-5', PILIHAN = 'Pilihan', TEKS = 'Teks';
  var TYPE_LABEL = {}; TYPE_LABEL[SKALA] = 'Skala 1–5'; TYPE_LABEL[PILIHAN] = 'Pilihan'; TYPE_LABEL[TEKS] = 'Isian teks';

  var visible = false;
  var results = null;        // hasil evaluasi training terpilih
  var resultsFor = null;
  var questions = null;      // { questions, sheetUrl, scale }
  var editing = null;
  var lastFocus = null;
  var loadingResults = false;

  function data() { return A.data(); }
  function currentTraining() { var id = A.state.training; return id && data() ? A.trainingById(id) : null; }
  function f2(n) { return n === null || n === undefined ? '–' : n.toFixed(2).replace('.', ','); }

  /* ---------- Sidebar ---------- */

  function renderRail() {
    var d = data();
    if (!d) return;
    var t = currentTraining();
    var open = d.trainings.filter(function (x) { return x.evalOpen && (!t || x.id === t.id); });
    $('rl-eval').className = 'led' + (open.length ? ' on' : '');
    $('n-eval').textContent = open.length ? 'dibuka' : '';
  }

  /* ---------- Muat data ---------- */

  async function loadResults() {
    var t = currentTraining();
    if (!t) { results = null; resultsFor = null; renderAll(); return; }
    if (loadingResults) return;
    loadingResults = true;
    var tid = t.id;
    try {
      var r = await A.call('evalResults', { trainingId: tid });
      if (!currentTraining() || currentTraining().id !== tid) return;
      results = r;
      resultsFor = tid;
      renderAll();
    } catch (e) {
      App.setMsg($('ev-res-note'), 'Hasil evaluasi belum bisa dimuat: ' + e.message);
    } finally {
      loadingResults = false;
    }
  }

  async function loadQuestions() {
    try {
      questions = await A.call('evalQuestions');
      renderQuestions();
    } catch (e) {
      App.setMsg($('evq-note'), 'Pertanyaan belum bisa dimuat: ' + e.message);
    }
  }

  function renderAll() {
    renderStatus();
    renderResults();
    if (EvalAdmin.certHook) EvalAdmin.certHook.render(results);
  }

  /* ---------- Kartu status ---------- */

  function renderStatus() {
    var box = $('ev-status');
    box.textContent = '';
    var d = data();
    if (!d) return;
    var t = currentTraining();
    box.classList.remove('is-live');
    if (!t) {
      box.appendChild(el('h3', { text: 'Evaluasi pelatihan' }));
      box.appendChild(el('p', { className: 'muted', text: 'Pilih training yang mau dievaluasi:' }));
      var pick = el('div', { className: 'pick-list' });
      d.trainings.forEach(function (x) {
        pick.appendChild(el('button', { type: 'button', className: 'chip', on: { click: function () { A.pickTraining(x.id); } } }, [
          el('span', { className: 'led' + (x.evalOpen ? ' on' : ''), 'aria-hidden': 'true' }), x.name
        ]));
      });
      box.appendChild(pick);
      return;
    }
    var r = resultsFor === t.id ? results : null;
    var open = !!t.evalOpen;
    if (open) box.classList.add('is-live');
    box.appendChild(el('div', { className: 'qz-live-head' }, [
      el('span', { className: 'led' + (open ? ' on' : ''), 'aria-hidden': 'true' }),
      el('div', null, [
        el('p', { className: 'qz-kicker', text: open ? 'Evaluasi dibuka' : r && r.respondents ? 'Evaluasi ditutup' : 'Evaluasi belum dibuka' }),
        el('h3', { text: t.name }),
        el('p', { className: 'muted', text: open
          ? 'Peserta mengisi dari kartu di tab Absen. Sertifikat baru bisa diunduh setelah peserta mengisi evaluasi.'
          : 'Buka evaluasi di hari terakhir, setelah post-test. Peserta langsung melihat kartunya di HP.' })
      ])
    ]));
    box.appendChild(el('dl', { className: 'qz-nums' }, [
      el('div', null, [el('dt', { text: 'Sudah mengisi' }), el('dd', { id: 'ev-n-resp', text: r ? r.respondents + '/' + r.participants : '–' })]),
      el('div', null, [el('dt', { text: 'Rata-rata (1–5)' }), el('dd', { text: r ? f2(r.overall) : '–' })]),
      el('div', null, [el('dt', { text: 'Belum mengisi' }), el('dd', { text: r ? String(r.pending.length) : '–' })])
    ]));
    if (A.canEdit(t.id)) {
      var btn = el('button', {
        type: 'button', className: 'btn ' + (open ? 'btn-ghost btn-danger-text' : 'btn-primary'), id: 'ev-toggle',
        text: open ? 'Tutup evaluasi' : 'Buka evaluasi', on: { click: function () { toggle(t, !open, this); } }
      });
      box.appendChild(el('div', { className: 'qz-actions' }, [btn]));
    }
    if (r && r.pending.length) {
      var names = r.pending.slice(0, 12).map(function (p) { return p.name; });
      box.appendChild(el('p', { className: 'hint', text: 'Belum mengisi: ' + names.join(', ') + (r.pending.length > 12 ? ', dan ' + (r.pending.length - 12) + ' lainnya' : '') + '.' }));
    }
  }

  async function toggle(t, open, btn) {
    if (!open && !window.confirm('Tutup evaluasi? Peserta yang belum mengisi tidak bisa mengisi lagi, dan sertifikatnya tidak bisa diunduh sampai evaluasi dibuka kembali.')) return;
    btn.disabled = true;
    try {
      await A.call('setEvalOpen', { trainingId: t.id, open: open });
      t.evalOpen = open;
      A.toast(open ? 'Evaluasi dibuka. Kartunya langsung muncul di HP peserta.' : 'Evaluasi ditutup.');
      renderRail();
      renderStatus();
      A.reload();
    } catch (e) {
      A.toast(e.message, true);
      btn.disabled = false;
    }
  }

  /* ---------- Hasil ---------- */

  function renderResults() {
    var t = currentTraining();
    var r = t && resultsFor === t.id ? results : null;
    var secBox = $('ev-sections'), rows = $('ev-rows'), texts = $('ev-texts'), legend = $('ev-legend');
    secBox.textContent = ''; rows.textContent = ''; texts.textContent = '';
    legend.hidden = true;
    if (!t) { App.setMsg($('ev-res-note'), 'Pilih training untuk melihat hasilnya.'); return; }
    if (!r) { App.setMsg($('ev-res-note'), 'Memuat hasil evaluasi…'); return; }
    if (!r.respondents) {
      App.setMsg($('ev-res-note'), t.evalOpen ? 'Belum ada peserta yang mengisi. Hasilnya muncul di sini begitu jawaban pertama masuk.' : 'Belum ada yang mengisi evaluasi untuk training ini.');
      return;
    }
    App.setMsg($('ev-res-note'), 'Diisi oleh ' + r.respondents + ' dari ' + r.participants + ' peserta. Arahkan kursor ke batang untuk melihat jumlah orangnya.');

    r.sections.forEach(function (s) {
      secBox.appendChild(el('div', { className: 'ev-sec' }, [
        el('p', { className: 'ev-sec-name', text: s.section }),
        el('p', { className: 'ev-sec-val' }, [el('b', { text: f2(s.avg) }), el('span', { text: ' dari 5' })]),
        el('span', { className: 'ev-meter', 'aria-hidden': 'true' }, [el('span', { style: 'width:' + (s.avg / 5 * 100).toFixed(1) + '%' })])
      ]));
    });

    legend.hidden = false;
    legend.textContent = '';
    r.scale.forEach(function (label, i) {
      legend.appendChild(el('span', { className: 'ev-key' }, [el('span', { className: 'lk-sw lk-' + (i + 1) }), (i + 1) + ' ' + label]));
    });

    var section = null;
    r.questions.forEach(function (q) {
      if (q.type === SKALA || q.avg !== null) {
        if (q.section !== section) { section = q.section; rows.appendChild(el('li', { className: 'ev-row-head', text: section })); }
        rows.appendChild(el('li', { className: 'ev-row' }, [
          el('p', { className: 'ev-row-text', text: q.text }),
          App.likertBar(q.dist, r.scale, false),
          el('p', { className: 'ev-row-avg' }, [el('b', { text: f2(q.avg) }), el('span', { text: q.n + ' jawaban' })])
        ]));
      }
    });

    r.questions.forEach(function (q) {
      if (q.type === PILIHAN && q.choices.length) {
        var max = Math.max.apply(null, q.choices.map(function (c) { return c.count; }));
        var total = q.choices.reduce(function (a, c) { return a + c.count; }, 0);
        texts.appendChild(el('section', { className: 'ev-tq' }, [
          el('h4', { text: q.text }),
          el('ul', { className: 'ev-bars' }, q.choices.map(function (c) {
            return el('li', null, [
              el('span', { className: 'ev-bar-label', text: c.option }),
              el('span', { className: 'ev-bar', title: c.count + ' orang' }, [el('span', { style: 'width:' + (c.count / max * 100).toFixed(1) + '%' })]),
              el('span', { className: 'ev-bar-val', text: c.count + ' (' + Math.round(c.count * 100 / total) + '%)' })
            ]);
          }))
        ]));
      }
      if (q.texts.length) {
        texts.appendChild(el('section', { className: 'ev-tq' }, [
          el('h4', null, [q.text, el('span', { className: 'muted', text: ' ' + q.texts.length + ' jawaban' })]),
          el('ul', { className: 'ev-quotes' }, q.texts.map(function (x) {
            return el('li', null, [el('p', { text: x.text }), el('span', { className: 'muted', text: x.name + (x.office ? ', ' + x.office : '') })]);
          }))
        ]));
      }
    });
  }

  $('ev-reload').addEventListener('click', function () { loadResults(); loadQuestions(); });

  /* ---------- Kuesioner ---------- */

  function renderQuestions() {
    if (!questions) return;
    var list = $('evq-list');
    list.textContent = '';
    var active = questions.questions.filter(function (q) { return q.active; }).length;
    $('evq-note').textContent = questions.questions.length + ' pertanyaan, ' + active + ' tampil ke peserta';
    if (questions.sheetUrl) $('evq-sheet').href = questions.sheetUrl;
    var admin = A.isAdmin();
    $('evq-sheet').hidden = !admin;
    $('evq-new').hidden = !admin;
    $('evq-ro').hidden = admin;
    var dl = $('eve-sections');
    dl.textContent = '';
    var seen = {};
    questions.questions.forEach(function (q) { if (!seen[q.section]) { seen[q.section] = 1; dl.appendChild(el('option', { value: q.section })); } });
    questions.questions.forEach(function (q, i) {
      var meta = el('p', { className: 'q-meta' }, [el('span', { className: 'pill', text: q.section }), el('span', { className: 'pill', text: TYPE_LABEL[q.type] || q.type })]);
      if (!q.required) meta.appendChild(el('span', { className: 'pill', text: 'Opsional' }));
      if (!q.active) meta.appendChild(el('span', { className: 'pill is-off', text: 'Disembunyikan' }));
      var body = el('div', { className: 'q-body' }, [meta, el('p', { className: 'q-text', text: q.text })]);
      if (q.type === PILIHAN) body.appendChild(el('p', { className: 'muted', text: q.options.join(' / ') }));
      list.appendChild(el('li', { className: 'q-item' + (q.active ? '' : ' is-off') }, [
        el('span', { className: 'q-no', text: String(q.no || i + 1) }),
        body,
        el('div', { className: 'q-actions' }, admin ? [
          el('button', { type: 'button', className: 'btn btn-ghost btn-small', text: 'Edit', 'aria-label': 'Edit pertanyaan ' + (q.no || i + 1), on: { click: function () { openEditor(q); } } })
        ] : [])
      ]));
    });
  }

  function typeValue() { var c = document.querySelector('input[name=eve-type]:checked'); return c ? c.value : SKALA; }
  function applyType() {
    var t = typeValue();
    $('eve-options-field').hidden = t !== PILIHAN;
    if (t === TEKS && !editing) $('eve-required').checked = false;
  }
  document.querySelectorAll('input[name=eve-type]').forEach(function (r) { r.addEventListener('change', applyType); });

  function openEditor(q) {
    editing = q;
    lastFocus = document.activeElement;
    $('eve-title').textContent = q ? 'Edit pertanyaan ' + (q.no || '') : 'Pertanyaan baru';
    $('eve-section').value = q ? q.section : 'Umum';
    $('eve-no').value = q && q.no ? String(q.no) : '';
    $('eve-text').value = q ? q.text : '';
    var type = q ? q.type : SKALA;
    document.querySelectorAll('input[name=eve-type]').forEach(function (r) { r.checked = r.value === type; });
    $('eve-options').value = q ? q.options.join('\n') : '';
    $('eve-required').checked = q ? q.required : true;
    $('eve-active').checked = q ? q.active : true;
    $('eve-delete').hidden = !q;
    App.setMsg($('eve-error'), '');
    $('eve-options-field').hidden = type !== PILIHAN;
    A.closeRail();
    $('qe-scrim').hidden = false;
    $('ev-editor').hidden = false;
    requestAnimationFrame(function () { $('ev-editor').classList.add('is-open'); });
    $('eve-text').focus();
  }

  function closeEditor() {
    if ($('ev-editor').hidden) return;
    $('ev-editor').classList.remove('is-open');
    $('ev-editor').hidden = true;
    if ($('q-editor').hidden && $('q-import').hidden) $('qe-scrim').hidden = true;
    editing = null;
    if (lastFocus && document.body.contains(lastFocus)) lastFocus.focus();
  }

  $('evq-new').addEventListener('click', function () { openEditor(null); });
  $('eve-close').addEventListener('click', closeEditor);
  $('qe-scrim').addEventListener('click', closeEditor);
  document.addEventListener('keydown', function (ev) { if (ev.key === 'Escape') closeEditor(); });

  $('eve-form').addEventListener('submit', async function (ev) {
    ev.preventDefault();
    var q = {
      id: editing ? editing.id : '', section: $('eve-section').value.trim(), no: $('eve-no').value,
      text: $('eve-text').value.trim(), type: typeValue(),
      options: $('eve-options').value.split('\n').map(function (x) { return x.trim(); }).filter(Boolean),
      required: $('eve-required').checked, active: $('eve-active').checked,
    };
    if (!q.text) { App.setMsg($('eve-error'), 'Tulis pertanyaannya dulu.'); $('eve-text').focus(); return; }
    if (q.type === PILIHAN && q.options.length < 2) { App.setMsg($('eve-error'), 'Isi minimal dua pilihan jawaban, satu per baris.'); $('eve-options').focus(); return; }
    $('eve-save').disabled = true;
    try {
      await A.call('saveEvalQuestion', { question: q });
      A.toast(editing ? 'Pertanyaan disimpan.' : 'Pertanyaan ditambahkan.');
      closeEditor();
      loadQuestions();
    } catch (e) {
      App.setMsg($('eve-error'), e.message);
    } finally {
      $('eve-save').disabled = false;
    }
  });

  $('eve-delete').addEventListener('click', async function () {
    if (!editing) return;
    if (!window.confirm('Hapus pertanyaan ini? Jawaban yang sudah masuk tetap tersimpan. Kalau hanya ingin menyembunyikannya, hilangkan centang "Tampilkan ke peserta".')) return;
    try {
      await A.call('deleteEvalQuestion', { id: editing.id });
      A.toast('Pertanyaan dihapus.');
      closeEditor();
      loadQuestions();
    } catch (e) { App.setMsg($('eve-error'), e.message); }
  });

  /* ---------- Dipanggil dari admin.js ---------- */

  window.EvalAdmin = {
    certHook: null,
    show: function () {
      visible = true;
      renderAll();
      loadResults();
      if (!questions) loadQuestions();
      if (EvalAdmin.certHook) EvalAdmin.certHook.show();
    },
    hide: function () { visible = false; },
    onData: function () {
      renderRail();
      if (!visible) return;
      var t = currentTraining();
      if ((t ? t.id : null) !== resultsFor) { results = null; loadResults(); }
      renderStatus();
    },
    reset: function () {
      closeEditor();
      visible = false; results = null; resultsFor = null; questions = null;
      if (EvalAdmin.certHook) EvalAdmin.certHook.reset();
    },
    reloadResults: loadResults,
    results: function () { return results; },
  };

  if (A.isOpen() && A.state.view === 'evaluasi') window.EvalAdmin.show();
})();

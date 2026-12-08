/* Dashboard trainer: kuis pre-test dan post-test.
   Bank soal (form, tempel banyak soal, atau langsung di sheet Soal), sesi live per training,
   dan layar proyektor: lobi dengan QR, papan peringkat live, podium, dan analisis per soal. */
(function () {
  var A = window.AdminApp;
  if (!A) return;
  var $ = App.$, el = App.el;
  var LETTERS = ['A', 'B', 'C', 'D', 'E'];
  var PG = 'Pilihan ganda', BS = 'Benar/Salah', MULTI = 'Pilihan jamak';
  var TYPE_LABEL = {}; TYPE_LABEL[PG] = 'Pilihan ganda'; TYPE_LABEL[BS] = 'Benar/Salah'; TYPE_LABEL[MULTI] = 'Jawaban lebih dari satu';
  var TIMES = [10, 15, 20, 30, 45, 60, 90, 120];
  var motionOk = !(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  var bank = null;          // { sets, questions, sheetUrl }
  var sessions = [];        // riwayat sesi training terpilih
  var sessionsFor = null;   // id training untuk riwayat yang dimuat
  var curSet = null;        // set yang sedang dibuka di bank soal
  var visible = false;
  var editing = null;       // soal yang sedang diedit, null = soal baru
  var editImage = '';       // link gambar soal di editor
  var lastFocus = null;
  var parsed = { items: [], errors: [] };
  var form = { kind: null, set: null, time: 30, showKey: true, shuffle: true, shuffleOptions: false, forTraining: null };
  var liveStats = {};       // sid -> ringkasan terakhir dari quizLive
  var cardTimer = 0;        // polling kecil untuk angka di kartu sesi
  var qp = { sid: null, timer: 0, data: null, topo: null, seen: {} };

  /* ---------- Data ---------- */

  function data() { return A.data(); }
  function currentTraining() { var id = A.state.training; return id && data() ? A.trainingById(id) : null; }
  function liveFor(tid) {
    var d = data();
    return d && d.quizzes ? d.quizzes.filter(function (s) { return s.trainingId === tid; })[0] || null : null;
  }
  function setLive(s) {
    var d = data();
    if (!d) return;
    d.quizzes = (d.quizzes || []).filter(function (x) { return x.id !== s.id && x.trainingId !== s.trainingId; });
    if (s.status !== 'Selesai') d.quizzes.push(s);
  }

  async function loadBank() {
    try {
      bank = await A.call('quizBank');
      if (!curSet || !bank.sets.some(function (s) { return s.name === curSet; })) curSet = bank.sets.length ? bank.sets[0].name : null;
      renderBank();
      renderSession();
    } catch (e) {
      App.setMsg($('qz-bank-note'), 'Bank soal belum bisa dimuat: ' + e.message);
    }
  }

  async function loadSessions() {
    var t = currentTraining();
    var tid = t ? t.id : '';
    try {
      var list = await A.call('quizSessions', { trainingId: tid });
      if ((currentTraining() ? currentTraining().id : '') !== tid) return;
      sessions = list;
      sessionsFor = tid;
      list.forEach(function (s) { liveStats[s.id] = { joined: s.joined, finished: s.finished, avgScore: s.avgScore }; });
      renderHistory();
      renderSession();
    } catch (e) {
      App.setMsg($('qz-hist-note'), 'Riwayat sesi belum bisa dimuat: ' + e.message);
    }
  }

  /* ---------- Sidebar ---------- */

  function renderRail() {
    var d = data();
    if (!d) return;
    var t = currentTraining();
    var list = (d.quizzes || []).filter(function (s) { return !t || s.trainingId === t.id; });
    var running = list.some(function (s) { return s.status === 'Berjalan'; });
    $('rl-kuis').className = 'led' + (running ? ' on' : list.length ? ' out is-pulse' : '');
    $('n-kuis').textContent = running ? 'live' : list.length ? 'lobi' : '';
  }

  /* ---------- Kartu sesi ---------- */

  function renderSession() {
    var box = $('qz-session');
    var d = data();
    if (!d) return;
    box.textContent = '';
    box.classList.remove('is-live');
    var t = currentTraining();
    if (!t) {
      box.appendChild(el('h3', { text: 'Sesi kuis' }));
      var active = d.trainings.filter(function (x) { return x.active; });
      box.appendChild(el('p', { className: 'muted', text: active.length ? 'Pilih training yang mau dibuatkan pre-test atau post-test:' : 'Belum ada training yang berjalan. Tambahkan dulu di menu Training.' }));
      var pick = el('div', { className: 'pick-list' });
      active.forEach(function (x) {
        pick.appendChild(el('button', { type: 'button', className: 'chip', on: { click: function () { A.pickTraining(x.id); } } }, [
          el('span', { className: 'led' + (liveFor(x.id) ? ' on' : ''), 'aria-hidden': 'true' }), x.name
        ]));
      });
      box.appendChild(pick);
      stopCardPoll();
      return;
    }
    var live = liveFor(t.id);
    if (live) renderLiveCard(box, live, t);
    else if (!A.canEdit(t.id)) { stopCardPoll(); renderReadOnlyCard(box, t); }
    else { stopCardPoll(); renderOpenForm(box, t); }
  }

  function renderReadOnlyCard(box, t) {
    box.appendChild(el('h3', { text: 'Sesi kuis' }));
    box.appendChild(el('p', { className: 'muted', text: 'Sesi kuis ' + t.name + ' dibuka oleh trainer training ini. Kamu bisa melihat riwayat dan hasilnya di bawah.' }));
  }

  function renderLiveCard(box, s, t) {
    var lobby = s.status === 'Lobi';
    var st = liveStats[s.id] || {};
    box.classList.add('is-live');
    box.appendChild(el('div', { className: 'qz-live-head' }, [
      el('span', { className: 'led ' + (lobby ? 'out is-pulse' : 'on'), 'aria-hidden': 'true' }),
      el('div', null, [
        el('p', { className: 'qz-kicker', text: s.kind + (lobby ? ', menunggu peserta gabung' : ', sedang berjalan') }),
        el('h3', { text: s.set }),
        el('p', { className: 'muted', text: t.name + '. ' + s.count + ' soal, ' + s.time + ' detik per soal' + (s.showKey ? ', jawaban benar ditampilkan setelah menjawab.' : '.') })
      ])
    ]));
    box.appendChild(el('dl', { className: 'qz-nums' }, [
      el('div', null, [el('dt', { text: 'Sudah gabung' }), el('dd', { id: 'qz-n-joined', text: st.joined === undefined ? '–' : String(st.joined) })]),
      el('div', null, [el('dt', { text: 'Selesai' }), el('dd', { id: 'qz-n-done', text: st.finished === undefined ? '–' : String(st.finished) })]),
      el('div', null, [el('dt', { text: 'Rata-rata nilai' }), el('dd', { id: 'qz-n-avg', text: st.avgScore === null || st.avgScore === undefined ? '–' : num(st.avgScore) })])
    ]));
    var actions = el('div', { className: 'qz-actions' }, [
      el('button', { type: 'button', className: 'btn btn-primary', text: 'Buka layar proyektor', on: { click: function () { openQP(s.id); } } })
    ]);
    var mine = A.canEdit(t.id);
    if (lobby && mine) actions.appendChild(el('button', { type: 'button', className: 'btn btn-ghost', text: 'Mulai kuis', on: { click: function () { startQuiz(s.id, this); } } }));
    if (mine) actions.appendChild(el('button', { type: 'button', className: 'btn btn-ghost btn-danger-text', text: lobby ? 'Tutup sesi' : 'Akhiri kuis', on: { click: function () { endQuiz(s.id, this); } } }));
    box.appendChild(actions);
    box.appendChild(el('p', { className: 'hint', text: 'Peserta membuka halaman peserta (scan QR di menu Kelas hari ini atau di layar proyektor kuis), lalu menekan Gabung.' }));
    startCardPoll(s.id);
  }

  function startCardPoll(sid) {
    if (cardTimer && cardTimer.sid === sid) return;
    stopCardPoll();
    var tick = async function () {
      if (!visible || qp.sid) return;
      try { applyLive(await A.call('quizLive', { sid: sid })); } catch (e) { /* coba lagi di putaran berikutnya */ }
    };
    cardTimer = { sid: sid, id: setInterval(tick, 5000) };
    tick();
  }
  function stopCardPoll() { if (cardTimer) clearInterval(cardTimer.id); cardTimer = 0; }

  /** Data live dari server: perbarui angka kartu, status sesi, dan layar proyektor kalau terbuka. */
  function applyLive(live) {
    liveStats[live.session.id] = live.summary;
    var before = liveFor(live.session.trainingId);
    setLive(live.session);
    renderRail();
    if ($('qz-n-joined')) {
      $('qz-n-joined').textContent = String(live.summary.joined);
      $('qz-n-done').textContent = String(live.summary.finished);
      $('qz-n-avg').textContent = live.summary.avgScore === null ? '–' : num(live.summary.avgScore);
    }
    if (!before || before.status !== live.session.status) { renderSession(); loadSessions(); }
    if (qp.sid === live.session.id) { qp.data = live; renderQP(); }
  }

  function renderOpenForm(box, t) {
    box.classList.remove('is-live');
    if (form.forTraining !== t.id) {
      form.forTraining = t.id;
      form.kind = null;
      form.set = null;
    }
    var finishedPre = sessionsFor === t.id && sessions.some(function (s) { return s.kind === 'Pre-test' && s.status === 'Selesai'; });
    if (!form.kind) form.kind = finishedPre ? 'Post-test' : 'Pre-test';
    var sets = bank ? bank.sets.filter(function (s) { return s.valid > 0; }) : [];
    if (!form.set || !sets.some(function (s) { return s.name === form.set; })) form.set = guessSet(sets, form.kind);

    box.appendChild(el('h3', { text: 'Buka sesi kuis' }));
    box.appendChild(el('p', { className: 'muted', text: 'Untuk ' + t.name + '. Sesi dibuka dulu sebagai lobi supaya peserta bisa gabung, lalu kamu mulai dari layar proyektor.' }));
    var kinds = el('fieldset', { className: 'seg' }, [el('legend', { text: 'Jenis' })]);
    ['Pre-test', 'Post-test'].forEach(function (k) {
      var input = el('input', { type: 'radio', name: 'qf-kind', value: k, on: { change: function () { form.kind = k; form.set = guessSet(sets, k); renderSession(); } } });
      input.checked = form.kind === k;
      kinds.appendChild(el('label', null, [input, el('span', { text: k })]));
    });
    box.appendChild(kinds);

    var row = el('div', { className: 'qe-row' });
    var setSel = el('select', { id: 'qf-set', on: { change: function () { form.set = this.value; } } });
    if (!bank) setSel.appendChild(el('option', { value: '', text: 'Memuat set soal…' }));
    else if (!sets.length) setSel.appendChild(el('option', { value: '', text: 'Belum ada set soal yang lengkap' }));
    sets.forEach(function (s) { setSel.appendChild(el('option', { value: s.name, text: s.name + ' (' + s.valid + ' soal)' })); });
    setSel.value = form.set || '';
    row.appendChild(el('div', { className: 'field' }, [el('label', { for: 'qf-set', text: 'Set soal' }), setSel]));
    var timeSel = el('select', { id: 'qf-time', on: { change: function () { form.time = +this.value; } } });
    TIMES.forEach(function (n) { timeSel.appendChild(el('option', { value: String(n), text: n + ' detik' })); });
    timeSel.value = String(form.time);
    row.appendChild(el('div', { className: 'field qe-time' }, [el('label', { for: 'qf-time', text: 'Waktu per soal' }), timeSel]));
    box.appendChild(row);

    box.appendChild(checkbox('qf-key', 'Tampilkan jawaban benar setelah peserta menjawab', 'showKey'));
    box.appendChild(checkbox('qf-shuffle', 'Acak urutan soal untuk tiap peserta', 'shuffle'));
    box.appendChild(checkbox('qf-shuffle-opt', 'Acak urutan pilihan jawaban', 'shuffleOptions', 'Matikan kalau ada pilihan seperti "Semua benar".'));
    var btn = el('button', { type: 'button', className: 'btn btn-primary', id: 'qf-open', text: 'Buka sesi ' + form.kind, on: { click: function () { openQuiz(t, this); } } });
    btn.disabled = !sets.length;
    box.appendChild(el('div', { className: 'qz-actions' }, [btn]));
    if (bank && !sets.length) box.appendChild(el('p', { className: 'hint', text: 'Tambahkan soal dulu di Bank soal di bawah.' }));
  }

  function checkbox(id, label, key, hint) {
    var input = el('input', { type: 'checkbox', id: id, on: { change: function () { form[key] = this.checked; } } });
    input.checked = !!form[key];
    return el('label', { className: 'check' }, [input, el('span', null, [label, hint ? el('span', { className: 'hint check-hint', text: hint }) : null])]);
  }

  function guessSet(sets, kind) {
    var word = kind === 'Post-test' ? /post/i : /pre/i;
    var hit = sets.filter(function (s) { return word.test(s.name); })[0];
    return hit ? hit.name : sets.length ? sets[0].name : null;
  }

  async function openQuiz(t, btn) {
    if (!form.set) { A.toast('Pilih set soal dulu.', true); return; }
    btn.disabled = true;
    btn.textContent = 'Membuka…';
    try {
      var s = await A.call('openQuiz', { form: { trainingId: t.id, kind: form.kind, set: form.set, time: form.time, showKey: form.showKey, shuffle: form.shuffle, shuffleOptions: form.shuffleOptions } });
      setLive(s);
      liveStats[s.id] = { joined: 0, finished: 0, avgScore: null };
      A.toast(s.kind + ' dibuka. Peserta bisa scan QR di layar ini lalu menekan Gabung.');
      renderRail();
      renderSession();
      loadSessions();
      openQP(s.id);
    } catch (e) {
      A.toast(e.message, true);
      btn.disabled = false;
      btn.textContent = 'Buka sesi ' + form.kind;
    }
  }

  async function startQuiz(sid, btn) {
    if (btn) btn.disabled = true;
    try {
      var s = await A.call('startQuiz', { sid: sid });
      setLive(s);
      A.toast(s.kind + ' dimulai. Peserta sekarang bisa menjawab.');
      renderRail();
      renderSession();
      if (qp.sid === sid) fetchQP();
    } catch (e) {
      A.toast(e.message, true);
      if (btn) btn.disabled = false;
    }
  }

  async function endQuiz(sid, btn) {
    var s = (data().quizzes || []).filter(function (x) { return x.id === sid; })[0];
    var msg = s && s.status === 'Lobi'
      ? 'Tutup sesi ini? Peserta yang sudah gabung belum mengerjakan apa pun.'
      : 'Akhiri kuis sekarang? Peserta yang belum selesai tidak bisa menjawab lagi.';
    if (!window.confirm(msg)) return;
    if (btn) btn.disabled = true;
    try {
      var done = await A.call('endQuiz', { sid: sid });
      setLive(done);
      A.toast(done.kind + ' selesai. Nilainya masuk ke report training.');
      renderRail();
      renderSession();
      loadSessions();
      if (qp.sid === sid) fetchQP();
    } catch (e) {
      A.toast(e.message, true);
      if (btn) btn.disabled = false;
    }
  }

  /* ---------- Riwayat ---------- */

  function renderHistory() {
    var ul = $('qz-hist');
    ul.textContent = '';
    var t = currentTraining();
    if (!t) { App.setMsg($('qz-hist-note'), 'Pilih training untuk melihat sesi kuisnya.'); return; }
    App.setMsg($('qz-hist-note'), sessions.length ? '' : 'Belum ada sesi kuis untuk training ini.');
    sessions.forEach(function (s) {
      var live = s.status !== 'Selesai';
      var bits = [shortStamp(s.openedAt), live ? (s.status === 'Lobi' ? 'lobi' : 'berjalan') : 'selesai', s.joined + ' peserta'];
      if (s.avgScore !== null) bits.push('rata-rata ' + num(s.avgScore));
      ul.appendChild(el('li', { className: 'qz-hist-row' + (live ? ' is-live' : '') }, [
        el('span', { className: 'pill' + (s.kind === 'Post-test' ? ' is-post' : '') }, [el('span', { className: 'led' + (live ? ' on' : ''), 'aria-hidden': 'true' }), s.kind]),
        el('div', { className: 'qz-hist-main' }, [el('b', { text: s.set }), el('span', { className: 'muted', text: bits.join(', ') })]),
        el('div', { className: 'qz-actions' }, [
          el('button', { type: 'button', className: 'btn btn-ghost btn-small', text: live ? 'Proyektor' : 'Lihat hasil', on: { click: function () { openQP(s.id); } } }),
          A.canEdit(t.id) ? el('button', { type: 'button', className: 'btn btn-ghost btn-small btn-danger-text', text: 'Hapus', 'aria-label': 'Hapus sesi ' + s.kind + ' ' + s.set, on: { click: function () { deleteQuiz(s, this); } } }) : null
        ])
      ]));
    });
  }

  async function deleteQuiz(s, btn) {
    if (!window.confirm('Hapus sesi ' + s.kind + ' "' + s.set + '" beserta nilai ' + s.joined + ' peserta? Ini tidak bisa dibatalkan.')) return;
    btn.disabled = true;
    try {
      await A.call('deleteQuiz', { sid: s.id });
      var d = data();
      d.quizzes = (d.quizzes || []).filter(function (x) { return x.id !== s.id; });
      A.toast('Sesi kuis dihapus.');
      renderRail();
      renderSession();
      loadSessions();
    } catch (e) {
      A.toast(e.message, true);
      btn.disabled = false;
    }
  }

  /* ---------- Bank soal ---------- */

  function renderBank() {
    if (!bank) return;
    var total = bank.questions.length;
    App.setMsg($('qz-bank-note'), total
      ? total + ' soal dalam ' + bank.sets.length + ' set' + (bank.canAssign ? '. Soal tersimpan di sheet Soal di Google Sheet; kamu juga bisa mengetik langsung di sana.' : ' milikmu. Set trainer lain tidak terlihat di sini.')
      : bank.canAssign ? 'Belum ada soal. Mulai dengan Tambah soal atau Tempel banyak soal.' : 'Belum ada set soal milikmu. Mulai dengan Tambah soal atau Tempel banyak soal.');
    if (bank.sheetUrl) $('qz-sheet').href = bank.sheetUrl;
    $('qz-sheet').hidden = !A.isAdmin();
    var dl = $('qe-sets');
    dl.textContent = '';
    bank.sets.forEach(function (s) { dl.appendChild(el('option', { value: s.name })); });

    var chips = $('qz-sets');
    chips.textContent = '';
    bank.sets.forEach(function (s) {
      var bad = s.count - s.valid;
      chips.appendChild(el('button', {
        type: 'button', className: 'chip' + (s.name === curSet ? ' is-on' : ''), 'aria-pressed': s.name === curSet ? 'true' : 'false',
        on: { click: function () { curSet = s.name; renderBank(); } }
      }, [bad ? el('span', { className: 'led out', 'aria-hidden': 'true' }) : null, s.name + ' ', el('b', { text: String(s.count) })]));
    });

    var set = bank.sets.filter(function (s) { return s.name === curSet; })[0];
    $('qz-set-bar').hidden = !set;
    var list = $('qz-list');
    list.textContent = '';
    if (!set) return;
    var bad = set.count - set.valid;
    $('qz-set-info').textContent = set.count + ' soal' + (bad ? ', ' + bad + ' perlu dicek dulu sebelum bisa dipakai' : ', semuanya siap dipakai') + '.';
    renderOwner(set);
    bank.questions.filter(function (q) { return q.set === curSet; }).forEach(function (q, i) { list.appendChild(questionItem(q, i)); });
  }

  function questionItem(q, i) {
    var meta = el('p', { className: 'q-meta' }, [el('span', { className: 'pill', text: TYPE_LABEL[q.type] || q.type })]);
    if (q.img) meta.appendChild(el('span', { className: 'pill', text: 'Bergambar' }));
    if (q.time) meta.appendChild(el('span', { className: 'pill', text: q.time + ' detik' }));
    var opts = el('ul', { className: 'q-opts' });
    if (q.type === BS) {
      opts.appendChild(el('li', { className: 'is-key', text: 'Kunci: ' + (q.key[0] === 'A' ? 'Benar' : q.key[0] === 'B' ? 'Salah' : '–') }));
    } else {
      q.options.forEach(function (o) {
        var isKey = q.key.indexOf(o.key) > -1;
        opts.appendChild(el('li', { className: isKey ? 'is-key' : '' }, [el('b', { text: o.key + '.' }), ' ' + o.text, isKey ? el('span', { className: 'sr-only', text: ' (jawaban benar)' }) : null]));
      });
    }
    var body = el('div', { className: 'q-body' }, [meta, el('div', { className: 'q-text' }, [App.richText(q.text)]), opts]);
    if (q.problems.length) body.appendChild(el('p', { className: 'notice notice-info q-problem', text: 'Perlu dicek: ' + q.problems.join(', ') + '.' }));
    return el('li', { className: 'q-item' + (q.problems.length ? ' has-problem' : '') }, [
      el('span', { className: 'q-no', text: String(q.no || i + 1) }),
      body,
      el('div', { className: 'q-actions' }, [
        el('button', { type: 'button', className: 'btn btn-ghost btn-small', text: 'Edit', 'aria-label': 'Edit soal ' + (q.no || i + 1), on: { click: function () { openEditor(q); } } }),
        el('button', { type: 'button', className: 'btn btn-ghost btn-small btn-danger-text', text: 'Hapus', 'aria-label': 'Hapus soal ' + (q.no || i + 1), on: { click: function () { deleteQuestion(q, this); } } })
      ])
    ]);
  }

  /** Admin: siapa pemilik set ini. Trainer hanya melihat dan memakai set miliknya. */
  function renderOwner(set) {
    var box = $('qz-owner');
    box.textContent = '';
    box.hidden = !bank.canAssign;
    if (!bank.canAssign) return;
    var sel = el('select', { id: 'qz-owner-sel', 'aria-label': 'Pemilik set ' + set.name });
    sel.appendChild(el('option', { value: '', text: 'Tanpa pemilik (hanya Admin)' }));
    (data().staff || []).forEach(function (a) { sel.appendChild(el('option', { value: a.username, text: a.name + (a.role === 'Admin' ? ' (Admin)' : '') })); });
    sel.value = set.owner || '';
    if (sel.value !== (set.owner || '')) { sel.appendChild(el('option', { value: set.owner, text: set.owner })); sel.value = set.owner; }
    sel.addEventListener('change', async function () {
      var box2 = this, to = box2.value;
      box2.disabled = true;
      try {
        await A.call('setSetOwner', { set: set.name, owner: to });
        set.owner = to;
        A.toast(to ? 'Set "' + set.name + '" sekarang milik ' + A.staffName(to) + '.' : 'Set "' + set.name + '" sekarang hanya terlihat oleh Admin.');
      } catch (e) { box2.value = set.owner || ''; A.toast(e.message, true); } finally { box2.disabled = false; }
    });
    box.appendChild(el('label', { for: 'qz-owner-sel', text: 'Pemilik' }));
    box.appendChild(sel);
  }

  async function deleteQuestion(q, btn) {
    if (!window.confirm('Hapus soal nomor ' + (q.no || '') + ' dari set "' + q.set + '"?')) return;
    btn.disabled = true;
    try {
      await A.call('deleteQuestion', { id: q.id });
      A.toast('Soal dihapus.');
      loadBank();
    } catch (e) { A.toast(e.message, true); btn.disabled = false; }
  }

  $('qz-rename').addEventListener('click', async function () {
    if (!curSet) return;
    var to = window.prompt('Nama baru untuk set "' + curSet + '":', curSet);
    if (to === null) return;
    to = to.trim();
    if (!to || to === curSet) return;
    try {
      await A.call('renameSet', { from: curSet, to: to });
      curSet = to;
      A.toast('Nama set diganti menjadi "' + to + '".');
      loadBank();
    } catch (e) { A.toast(e.message, true); }
  });

  $('qz-delset').addEventListener('click', async function () {
    var set = bank && bank.sets.filter(function (s) { return s.name === curSet; })[0];
    if (!set) return;
    if (!window.confirm('Hapus set "' + set.name + '" beserta ' + set.count + ' soalnya dari sheet Soal? Nilai sesi yang sudah lewat tidak ikut terhapus.')) return;
    try {
      await A.call('deleteSet', { set: set.name });
      curSet = null;
      A.toast('Set "' + set.name + '" dihapus.');
      loadBank();
    } catch (e) { A.toast(e.message, true); }
  });

  $('qz-reload').addEventListener('click', function () { loadBank(); loadSessions(); });
  $('qz-new').addEventListener('click', function () { openEditor(null); });
  $('qz-paste').addEventListener('click', openImport);

  /* ---------- Editor soal ---------- */

  function typeValue() { var c = document.querySelector('input[name=qe-type]:checked'); return c ? c.value : PG; }

  function buildOptionRows(type, values, keys) {
    var box = $('qe-opt-rows');
    box.textContent = '';
    LETTERS.forEach(function (L, i) {
      var mark = el('input', { type: type === MULTI ? 'checkbox' : 'radio', name: 'qe-key', value: L, 'aria-label': 'Tandai ' + L + ' sebagai jawaban benar' });
      mark.checked = keys.indexOf(L) > -1;
      var text = el('input', { type: 'text', className: 'qe-opt-text', maxlength: '600', placeholder: i < 2 ? 'Pilihan ' + L : 'Pilihan ' + L + ' (opsional)', 'aria-label': 'Teks pilihan ' + L });
      text.value = values[i] || '';
      box.appendChild(el('label', { className: 'qe-opt' }, [mark, el('span', { className: 'qe-letter', text: L }), text]));
    });
    $('qe-opt-hint').textContent = type === MULTI
      ? 'Isi 2 sampai 5 pilihan, lalu centang semua jawaban yang benar.'
      : 'Isi 2 sampai 5 pilihan, lalu tandai satu jawaban yang benar.';
  }

  function currentOptions() {
    return Array.prototype.map.call(document.querySelectorAll('.qe-opt-text'), function (i) { return i.value; });
  }
  function currentKeys() {
    return Array.prototype.filter.call(document.querySelectorAll('input[name=qe-key]'), function (i) { return i.checked; }).map(function (i) { return i.value; });
  }

  function applyType(type, keepValues) {
    var values = keepValues ? currentOptions() : null;
    var keys = keepValues ? currentKeys() : null;
    $('qe-options').hidden = type === BS;
    $('qe-bs').hidden = type !== BS;
    if (type !== BS) {
      if (type === PG && keys && keys.length > 1) keys = keys.slice(0, 1);
      buildOptionRows(type, values || [], keys || []);
    }
  }

  document.querySelectorAll('input[name=qe-type]').forEach(function (r) {
    r.addEventListener('change', function () { applyType(this.value, true); });
  });

  function openEditor(q, presetSet) {
    editing = q;
    lastFocus = document.activeElement;
    $('qe-title').textContent = q ? 'Edit soal ' + (q.no || '') : 'Soal baru';
    $('qe-set').value = q ? q.set : (presetSet || curSet || '');
    $('qe-no').value = q && q.no ? String(q.no) : '';
    var type = q ? q.type : PG;
    document.querySelectorAll('input[name=qe-type]').forEach(function (r) { r.checked = r.value === type; });
    $('qe-text').value = q ? q.text : '';
    $('qe-time').value = q && q.time ? String(q.time) : '';
    $('qe-expl').value = q ? q.explanation : '';
    App.setMsg($('qe-error'), '');
    $('qe-delete').hidden = !q;
    $('qe-options').hidden = type === BS;
    $('qe-bs').hidden = type !== BS;
    if (type === BS) {
      document.querySelectorAll('input[name=qe-bs]').forEach(function (r) { r.checked = r.value === (q && q.key[0] === 'B' ? 'Salah' : 'Benar'); });
      buildOptionRows(PG, [], []);
    } else {
      var values = [];
      if (q) q.options.forEach(function (o) { values[LETTERS.indexOf(o.key)] = o.text; });
      buildOptionRows(type, values, q ? q.key : []);
    }
    setImage(q ? q.image : '', q && q.img ? q.img : null, q ? q.id : null);
    openPanel('q-editor');
    (q ? $('qe-text') : ($('qe-set').value ? $('qe-text') : $('qe-set'))).focus();
  }

  function setImage(link, img, qid, localSrc) {
    editImage = link || '';
    var box = $('qe-img'), image = $('qe-img-el');
    $('qe-img-remove').hidden = !editImage;
    $('qe-img-state').textContent = '';
    box.hidden = !editImage;
    image.onerror = null;
    if (!editImage) { image.removeAttribute('src'); return; }
    if (localSrc) { image.src = localSrc; return; }
    if (img && img.src) {
      image.onerror = function () {
        image.onerror = null;
        if (!qid) return;
        A.call('quizAdminImage', { id: qid }).then(function (r) { image.src = 'data:' + r.mimeType + ';base64,' + r.data; }, function () {
          $('qe-img-state').textContent = 'Pratinjau tidak bisa dimuat, tapi link gambarnya tetap tersimpan.';
        });
      };
      image.src = img.src;
    }
  }

  $('qe-file').addEventListener('change', async function () {
    var file = this.files[0];
    this.value = '';
    if (!file) return;
    if (!/^image\/(png|jpeg|gif|webp)$/.test(file.type)) { A.toast('Pilih gambar JPG, PNG, GIF, atau WebP.', true); return; }
    var state = $('qe-img-state');
    state.textContent = 'Mengunggah gambar…';
    $('qe-save').disabled = $('qe-save-next').disabled = true;
    var local = URL.createObjectURL(file);
    try {
      var prepared = await prepImage(file);
      var r = await A.call('quizUpload', { fileName: file.name, mimeType: prepared.mime, data: prepared.data });
      setImage(r.image, r.img, null, local);
      state.textContent = r.shared ? 'Gambar tersimpan di folder Gambar soal di Google Drive.' : 'Gambar tersimpan, tapi Google Drive menolak membagikannya lewat link. HP peserta akan memuatnya lewat server, jadi sedikit lebih lambat.';
    } catch (e) {
      state.textContent = '';
      A.toast(e.message, true);
    } finally {
      $('qe-save').disabled = $('qe-save-next').disabled = false;
    }
  });

  $('qe-img-remove').addEventListener('click', function () { setImage('', null, null); });

  /** Gambar kecil dikirim apa adanya (diagram tetap tajam); gambar besar diperkecil ke 1600 px. */
  function prepImage(file) {
    if (file.size <= 1.2 * 1024 * 1024) return A.readBase64(file).then(function (d) { return { mime: file.type, data: d }; });
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () {
        var k = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
        var c = document.createElement('canvas');
        c.width = Math.round(img.naturalWidth * k);
        c.height = Math.round(img.naturalHeight * k);
        var ctx = c.getContext('2d');
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, c.width, c.height);
        ctx.drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        resolve({ mime: 'image/jpeg', data: c.toDataURL('image/jpeg', 0.88).split(',')[1] });
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('Gambar ini tidak bisa dibaca.')); };
      img.src = url;
    });
  }

  function editorPayload() {
    var type = typeValue();
    var q = {
      id: editing ? editing.id : '',
      set: $('qe-set').value.trim(),
      no: $('qe-no').value,
      type: type,
      text: $('qe-text').value,
      image: editImage,
      time: $('qe-time').value,
      explanation: $('qe-expl').value,
    };
    if (type === BS) {
      var c = document.querySelector('input[name=qe-bs]:checked');
      q.key = c ? c.value : 'Benar';
      q.options = [];
    } else {
      q.options = currentOptions();
      q.key = currentKeys();
    }
    return q;
  }

  function checkEditor(q) {
    if (!q.set) return ['qe-set', 'Isi nama set soal, misalnya "CCNA - Pre-test".'];
    if (!q.text.trim()) return ['qe-text', 'Tulis pertanyaannya dulu.'];
    if (q.type !== BS) {
      var filled = q.options.filter(function (o) { return o.trim(); }).length;
      if (filled < 2) return [null, 'Isi minimal dua pilihan jawaban.'];
      if (!q.key.length) return [null, q.type === MULTI ? 'Centang semua jawaban yang benar.' : 'Tandai jawaban yang benar.'];
      var emptyKey = q.key.filter(function (k) { return !q.options[LETTERS.indexOf(k)].trim(); });
      if (emptyKey.length) return [null, 'Pilihan ' + emptyKey.join(', ') + ' ditandai benar tapi teksnya kosong.'];
    }
    return null;
  }

  async function saveEditor(next) {
    var q = editorPayload();
    var bad = checkEditor(q);
    if (bad) {
      App.setMsg($('qe-error'), bad[1]);
      if (bad[0]) $(bad[0]).focus();
      return;
    }
    App.setMsg($('qe-error'), '');
    $('qe-save').disabled = $('qe-save-next').disabled = true;
    try {
      await A.call('saveQuestion', { question: q });
      curSet = q.set;
      A.toast(editing ? 'Soal disimpan.' : 'Soal ditambahkan ke set "' + q.set + '".');
      await loadBank();
      if (next) {
        var type = q.type;
        openEditor(null, q.set);
        document.querySelectorAll('input[name=qe-type]').forEach(function (r) { r.checked = r.value === type; });
        applyType(type, false);
        $('qe-text').focus();
      } else {
        closePanels();
      }
    } catch (e) {
      App.setMsg($('qe-error'), e.message);
    } finally {
      $('qe-save').disabled = $('qe-save-next').disabled = false;
    }
  }

  $('qe-form').addEventListener('submit', function (ev) { ev.preventDefault(); saveEditor(false); });
  $('qe-save-next').addEventListener('click', function () { saveEditor(true); });
  $('qe-close').addEventListener('click', closePanels);
  $('qe-scrim').addEventListener('click', closePanels);
  $('qe-delete').addEventListener('click', async function () {
    if (!editing) return;
    if (!window.confirm('Hapus soal ini dari set "' + editing.set + '"?')) return;
    try {
      await A.call('deleteQuestion', { id: editing.id });
      A.toast('Soal dihapus.');
      closePanels();
      loadBank();
    } catch (e) { App.setMsg($('qe-error'), e.message); }
  });

  function openPanel(id) {
    ['q-editor', 'q-import'].forEach(function (x) { if (x !== id) { $(x).classList.remove('is-open'); $(x).hidden = true; } });
    A.closeRail();
    $('qe-scrim').hidden = false;
    $(id).hidden = false;
    requestAnimationFrame(function () { $(id).classList.add('is-open'); });
  }

  function closePanels() {
    var any = !$('q-editor').hidden || !$('q-import').hidden;
    ['q-editor', 'q-import'].forEach(function (x) { $(x).classList.remove('is-open'); $(x).hidden = true; });
    $('qe-scrim').hidden = true;
    editing = null;
    if (any && lastFocus && document.body.contains(lastFocus)) lastFocus.focus();
  }

  /* ---------- Tempel banyak soal ---------- */

  function openImport() {
    lastFocus = document.activeElement;
    $('qi-set').value = curSet || '';
    App.setMsg($('qi-error'), '');
    openPanel('q-import');
    updatePreview();
    ($('qi-set').value ? $('qi-text') : $('qi-set')).focus();
  }

  var previewTimer = 0;
  $('qi-text').addEventListener('input', function () { clearTimeout(previewTimer); previewTimer = setTimeout(updatePreview, 180); });
  $('qi-close').addEventListener('click', closePanels);

  /**
   * Format ala Aiken (Moodle): pertanyaan (boleh beberapa baris), pilihan "A." sampai "E.",
   * lalu "ANSWER: B". Benar/Salah cukup "ANSWER: Benar". Baris WAKTU/PEMBAHASAN/GAMBAR/TIPE opsional.
   */
  function parseBulk(text) {
    var lines = String(text || '').replace(/\r\n?/g, '\n').split('\n');
    var out = [], cur = null, last = null;
    var OPT = /^\s*([A-Ea-e])\s*[.)]\s+(.*)$/;
    var ANS = /^\s*(ANSWER|KUNCI|JAWABAN)\s*[:=]\s*(.*)$/i;
    var META = /^\s*(WAKTU|TIME|PEMBAHASAN|PENJELASAN|GAMBAR|IMAGE|TIPE|TYPE)\s*[:=]\s*(.*)$/i;
    function finish(q) { if (q) out.push(q); }
    lines.forEach(function (raw, i) {
      var line = raw.replace(/\s+$/, '');
      if (!line.trim()) {
        if (cur && !cur.options.length && cur.text) cur.text += '\n';
        return;
      }
      var m;
      if ((m = META.exec(line)) && (cur || last)) {
        var target = cur || last, k = m[1].toUpperCase(), v = m[2].trim();
        if (k === 'WAKTU' || k === 'TIME') target.time = v.replace(/\D/g, '');
        else if (k === 'GAMBAR' || k === 'IMAGE') target.image = v;
        else if (k === 'TIPE' || k === 'TYPE') target.typeHint = v;
        else target.explanation = v;
        return;
      }
      if ((m = ANS.exec(line))) {
        if (!cur) { out.push({ line: i + 1, text: '', options: [], answer: m[2], orphan: true }); return; }
        cur.answer = m[2].trim();
        finish(cur);
        last = cur;
        cur = null;
        return;
      }
      if (cur && cur.text.trim() && (m = OPT.exec(line))) {
        cur.options.push({ key: m[1].toUpperCase(), text: m[2].trim() });
        return;
      }
      if (cur && cur.options.length) {
        cur.options[cur.options.length - 1].text += ' ' + line.trim();
        return;
      }
      if (!cur) {
        last = null;
        cur = { line: i + 1, text: line.replace(/^\s*(\d{1,3}\s*[.)]|no\.?\s*\d{1,3}\s*[.):]?)\s*/i, ''), options: [] };
      } else {
        cur.text += '\n' + line;
      }
    });
    if (cur) finish(cur);
    return out.map(normalizeBulk);
  }

  function normalizeBulk(q, idx) {
    var item = { n: idx + 1, line: q.line, text: (q.text || '').replace(/\n{3,}/g, '\n\n').trim(), errors: [] };
    var ans = String(q.answer || '').trim();
    var hint = (q.typeHint || '').toLowerCase().replace(/[^a-z]/g, '');
    var isBS = /^(bs|tf|benar|truefalse)/.test(hint) || (!q.options.length && /^(benar|salah|betul|true|false)$/i.test(ans));
    if (q.options.length === 2 && /^benar$/i.test(q.options[0].text) && /^salah$/i.test(q.options[1].text)) isBS = true;
    if (q.orphan) item.errors.push('baris ANSWER tanpa pertanyaan');
    if (!item.text && !q.orphan) item.errors.push('pertanyaan kosong');
    if (q.answer === undefined && !q.orphan) item.errors.push('tidak ada baris ANSWER');
    if (isBS) {
      item.type = BS;
      var word = ans.toUpperCase();
      if (/^(BENAR|BETUL|TRUE|A)$/.test(word)) item.key = 'Benar';
      else if (/^(SALAH|FALSE|B)$/.test(word)) item.key = 'Salah';
      else if (q.answer !== undefined) item.errors.push('jawaban Benar/Salah harus "Benar" atau "Salah"');
      item.options = [];
    } else {
      var opts = ['', '', '', '', ''];
      q.options.forEach(function (o) {
        var at = LETTERS.indexOf(o.key);
        if (opts[at]) item.errors.push('pilihan ' + o.key + ' ditulis dua kali');
        opts[at] = o.text;
      });
      var letters = [];
      var up = ans.toUpperCase();
      var parts = up.split(/[\s,;/&+]+/).filter(Boolean);
      if (parts.length === 1 && /^[A-E]{2,5}$/.test(parts[0])) parts = parts[0].split('');
      var unknown = parts.filter(function (p) { return !/^[A-E]$/.test(p) && p !== 'DAN'; });
      parts.forEach(function (p) { if (/^[A-E]$/.test(p) && letters.indexOf(p) < 0) letters.push(p); });
      letters.sort();
      if (unknown.length && letters.length) item.errors.push('kunci "' + unknown.join(', ') + '" tidak dikenali, pakai huruf A sampai E');
      var filled = opts.filter(Boolean).length;
      if (filled < 2 && !q.orphan) item.errors.push('pilihan jawaban kurang dari 2');
      if (q.answer !== undefined && !letters.length) item.errors.push('kunci "' + ans + '" tidak dikenali');
      letters.forEach(function (L) { if (!opts[LETTERS.indexOf(L)]) item.errors.push('kunci ' + L + ' tidak ada di pilihan'); });
      item.type = /^(pj|multi|jamak)/.test(hint) || letters.length > 1 ? MULTI : PG;
      item.options = opts;
      item.key = letters;
    }
    if (q.time) item.time = q.time;
    if (q.explanation) item.explanation = q.explanation;
    if (q.image) item.image = q.image;
    return item;
  }

  function updatePreview() {
    var box = $('qi-preview');
    box.textContent = '';
    var text = $('qi-text').value;
    parsed.items = text.trim() ? parseBulk(text) : [];
    var bad = parsed.items.filter(function (q) { return q.errors.length; });
    var good = parsed.items.length - bad.length;
    var btn = $('qi-submit');
    btn.disabled = !parsed.items.length || bad.length > 0;
    btn.textContent = good ? 'Tambahkan ' + good + ' soal' : 'Tambahkan soal';
    if (!parsed.items.length) {
      box.appendChild(el('p', { className: 'muted', text: 'Pratinjau muncul di sini setelah kamu menempel soal.' }));
      return;
    }
    var counts = {};
    parsed.items.forEach(function (q) { counts[q.type] = (counts[q.type] || 0) + 1; });
    var parts = Object.keys(counts).map(function (k) { return counts[k] + ' ' + (TYPE_LABEL[k] || k).toLowerCase(); });
    box.appendChild(el('p', { className: 'qi-sum' }, [
      el('b', { text: parsed.items.length + ' soal terbaca' }), ': ' + parts.join(', ') + '.',
      bad.length ? el('span', { className: 'qi-bad', text: ' ' + bad.length + ' perlu diperbaiki dulu.' }) : null
    ]));
    var ol = el('ol', { className: 'qi-list' });
    parsed.items.slice(0, 80).forEach(function (q) {
      var first = q.text.split('\n')[0] || '(tanpa pertanyaan)';
      var key = q.type === BS ? q.key || '?' : (q.key || []).join(', ') || '?';
      ol.appendChild(el('li', { className: q.errors.length ? 'is-bad' : '' }, [
        el('span', { className: 'qi-text', text: first.length > 90 ? first.slice(0, 87) + '…' : first }),
        el('span', { className: 'qi-meta', text: (TYPE_LABEL[q.type] || q.type) + ', kunci ' + key }),
        q.errors.length ? el('span', { className: 'qi-err', text: 'Baris ' + q.line + ': ' + q.errors.join(', ') + '.' }) : null
      ]));
    });
    box.appendChild(ol);
  }

  $('qi-submit').addEventListener('click', async function () {
    var set = $('qi-set').value.trim();
    if (!set) { App.setMsg($('qi-error'), 'Isi nama set untuk soal-soal ini.'); $('qi-set').focus(); return; }
    var items = parsed.items.filter(function (q) { return !q.errors.length; }).map(function (q) {
      return { type: q.type, text: q.text, options: q.options, key: q.key, time: q.time || '', explanation: q.explanation || '', image: q.image || '' };
    });
    if (!items.length) return;
    App.setMsg($('qi-error'), '');
    var btn = this;
    btn.disabled = true;
    btn.textContent = 'Menyimpan…';
    try {
      var r = await A.call('importQuestions', { set: set, questions: items });
      curSet = set;
      $('qi-text').value = '';
      A.toast(r.added + ' soal ditambahkan ke set "' + set + '".');
      closePanels();
      loadBank();
    } catch (e) {
      App.setMsg($('qi-error'), e.message);
      updatePreview();
    }
  });

  /* ---------- Layar proyektor kuis ---------- */

  function openQP(sid) {
    qp.sid = sid;
    qp.data = null;
    qp.seen = {};
    lastFocus = document.activeElement;
    A.closeRail();
    $('qp').hidden = false;
    $('qp-close').focus();
    if (!qp.topo && window.Topology) qp.topo = Topology.mount($('qp-topology'), { target: $('qp'), maxNodes: 70 });
    if (qp.topo) { qp.topo.setCalm(true); qp.topo.resume(); }
    try { if (document.documentElement.requestFullscreen && !document.fullscreenElement) document.documentElement.requestFullscreen().catch(function () {}); } catch (e) {}
    ['qp-lobby', 'qp-board', 'qp-final'].forEach(function (x) { $(x).hidden = true; });
    $('qp-title').textContent = 'Memuat…';
    fetchQP();
    clearInterval(qp.timer);
    qp.timer = setInterval(function () {
      if (document.visibilityState === 'visible' && qp.data && qp.data.session.status !== 'Selesai') fetchQP();
    }, 2500);
  }

  function closeQP() {
    if ($('qp').hidden) return;
    clearInterval(qp.timer);
    qp.sid = null;
    $('qp').hidden = true;
    if (qp.topo) qp.topo.pause();
    try { if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(function () {}); } catch (e) {}
    if (lastFocus && document.body.contains(lastFocus)) lastFocus.focus();
    renderSession();
  }

  async function fetchQP() {
    var sid = qp.sid;
    if (!sid) return;
    try {
      var live = await A.call('quizLive', { sid: sid });
      if (qp.sid !== sid) return;
      applyLive(live);
    } catch (e) {
      if (!qp.data) $('qp-title').textContent = e.message;
    }
  }

  function renderQP() {
    var L = qp.data, s = L.session;
    $('qp-kind').textContent = s.kind;
    $('qp-led').className = 'led' + (s.status === 'Berjalan' ? ' on' : s.status === 'Lobi' ? ' out is-pulse' : '');
    $('qp-title').textContent = s.set;
    $('qp-sub').textContent = s.trainingName + '. ' + L.total + ' soal, ' + s.time + ' detik per soal.';
    var mine = A.canEdit(s.trainingId);
    $('qp-start').hidden = !mine || s.status !== 'Lobi';
    $('qp-end').hidden = !mine || s.status === 'Selesai';
    $('qp-end').textContent = s.status === 'Lobi' ? 'Tutup sesi' : 'Akhiri kuis';
    $('qp-lobby').hidden = s.status !== 'Lobi';
    $('qp-board').hidden = s.status !== 'Berjalan';
    $('qp-final').hidden = s.status !== 'Selesai';
    if (s.status === 'Lobi') renderLobby(L);
    else if (s.status === 'Berjalan') renderBoard(L);
    else renderFinal(L);
  }

  function renderLobby(L) {
    var qr = $('qp-qr');
    var url = A.participantUrl();
    if (qr.dataset.url !== url) { qr.innerHTML = A.qrSvg(url); qr.dataset.url = url; } // SVG dari angka modul QR, bukan dari data pengguna
    $('qp-joined').textContent = String(L.summary.joined);
    $('qp-joined-label').textContent = L.summary.joined ? 'peserta sudah gabung' : 'peserta, menunggu yang pertama';
    var ul = $('qp-names');
    ul.textContent = '';
    L.players.slice().sort(function (a, b) { return a.joinedAt < b.joinedAt ? -1 : 1; }).forEach(function (p) {
      var fresh = !qp.seen[p.pid];
      qp.seen[p.pid] = true;
      ul.appendChild(el('li', { className: fresh && motionOk ? 'is-new' : '', text: p.name }));
    });
  }

  function renderBoard(L) {
    var sum = L.summary;
    var stats = $('qp-stats');
    stats.textContent = '';
    [[String(sum.joined), 'peserta mengerjakan'], [sum.finished + '/' + sum.joined, 'sudah selesai'], [sum.avgScore === null ? '–' : num(sum.avgScore), 'rata-rata nilai sementara']].forEach(function (x) {
      stats.appendChild(el('p', null, [el('b', { text: x[0] }), el('span', { text: x[1] })]));
    });
    var ol = $('qp-rows');
    var before = {};
    Array.prototype.forEach.call(ol.children, function (li) { before[li.dataset.pid] = li.getBoundingClientRect().top; });
    ol.textContent = '';
    var max = window.innerHeight < 760 ? 8 : 10;
    L.players.slice(0, max).forEach(function (p, i) {
      var pct = L.total ? Math.round(p.answered * 100 / L.total) : 0;
      ol.appendChild(el('li', { className: 'qp-row' + (i < 3 ? ' is-top' : '') + (p.done ? ' is-done' : ''), 'data-pid': p.pid }, [
        el('span', { className: 'qp-rank', text: String(i + 1) }),
        el('div', { className: 'qp-who' }, [el('b', { text: p.name }), el('span', { text: p.office })]),
        el('div', { className: 'qp-progress', 'aria-label': p.answered + ' dari ' + L.total + ' soal' }, [
          el('span', { className: 'qp-bar' }, [el('span', { style: 'width:' + pct + '%' })]),
          el('span', { className: 'qp-count', text: p.done ? 'selesai' : p.answered + '/' + L.total })
        ]),
        el('span', { className: 'qp-points', text: fmtPoints(p.points) })
      ]));
    });
    if (L.players.length > max) ol.appendChild(el('li', { className: 'qp-more', text: 'dan ' + (L.players.length - max) + ' peserta lainnya' }));
    if (!motionOk) return;
    Array.prototype.forEach.call(ol.children, function (li) {
      var old = before[li.dataset.pid];
      if (old === undefined) return;
      var dy = old - li.getBoundingClientRect().top;
      if (!dy) return;
      li.style.transform = 'translateY(' + dy + 'px)';
      li.style.transition = 'none';
      requestAnimationFrame(function () {
        li.style.transition = 'transform .6s cubic-bezier(.2,.8,.25,1)';
        li.style.transform = '';
      });
    });
  }

  function renderFinal(L) {
    var pod = $('qp-podium');
    pod.textContent = '';
    var top = L.players.slice(0, 3);
    var order = [1, 0, 2].filter(function (i) { return top[i]; });
    pod.style.gridTemplateColumns = 'repeat(' + Math.max(order.length, 1) + ', minmax(0, 210px))';
    if (!top.length) pod.appendChild(el('p', { className: 'qp-empty', text: 'Tidak ada peserta yang mengerjakan sesi ini.' }));
    order.forEach(function (i) {
      var p = top[i];
      if (!p) return;
      pod.appendChild(el('div', { className: 'qp-place qp-place-' + (i + 1) }, [
        el('p', { className: 'qp-place-name', text: p.name }),
        el('p', { className: 'qp-place-meta', text: 'Nilai ' + p.score + ', ' + fmtPoints(p.points) + ' poin' }),
        el('div', { className: 'qp-block' }, [el('span', { text: String(i + 1) })])
      ]));
    });
    var sum = L.summary;
    pod.appendChild(el('p', { className: 'qp-final-sum', text: sum.joined + ' peserta, ' + sum.finished + ' menyelesaikan semua soal. Rata-rata nilai ' + (sum.avgScore === null ? '–' : num(sum.avgScore)) + '.' }));
    var ol = $('qp-analysis');
    ol.textContent = '';
    (L.analysis || []).forEach(function (a) {
      var pct = a.pct === null ? 0 : a.pct;
      var level = a.pct === null ? '' : pct >= 70 ? 'is-good' : pct >= 40 ? 'is-mid' : 'is-low';
      ol.appendChild(el('li', { className: level }, [
        el('div', { className: 'qa-head' }, [el('b', { text: 'Soal ' + a.no }), el('span', { className: 'qa-pct', text: a.pct === null ? 'belum dijawab' : a.pct + '% benar' })]),
        el('div', { className: 'qa-text' }, [App.richText(a.text)]),
        el('span', { className: 'qa-bar' }, [el('span', { style: 'width:' + pct + '%' })]),
        el('p', { className: 'qa-meta', text: 'Kunci ' + a.key + (a.commonWrong ? '. Jawaban salah terbanyak: ' + a.commonWrong + ' (' + a.commonWrongCount + ' orang)' : '') + '.' })
      ]));
    });
  }

  $('qp-close').addEventListener('click', closeQP);
  $('qp-start').addEventListener('click', function () { if (qp.sid) startQuiz(qp.sid, this); });
  $('qp-end').addEventListener('click', function () { if (qp.sid) endQuiz(qp.sid, this).then(function () { $('qp-end').disabled = false; }); });

  document.addEventListener('keydown', function (ev) {
    if (ev.key !== 'Escape') return;
    if (!$('q-editor').hidden || !$('q-import').hidden) closePanels();
    else if (!$('qp').hidden) closeQP();
  });

  /* ---------- Bantuan ---------- */

  function num(n) { return n === null || n === undefined ? '–' : String(n).replace('.', ','); }
  function fmtPoints(n) { return String(Math.round(n || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, '.'); }
  function shortStamp(s) {
    var m = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})/.exec(s || '');
    return m ? A.shortDate(m[1]) + ' ' + m[2] : s || '';
  }

  /* ---------- Dipanggil dari admin.js ---------- */

  window.KuisAdmin = {
    show: function () {
      visible = true;
      renderSession();
      renderHistory();
      loadBank();
      loadSessions();
    },
    hide: function () { visible = false; stopCardPoll(); },
    onData: function () {
      renderRail();
      if (!visible) return;
      var t = currentTraining();
      if ((t ? t.id : '') !== sessionsFor) { sessions = []; renderHistory(); loadSessions(); }
      if (document.activeElement && document.activeElement.closest && document.activeElement.closest('#qz-session')) return; // jangan ganggu yang sedang diisi
      renderSession();
    },
    reset: function () {
      closePanels();
      closeQP();
      stopCardPoll();
      bank = null; sessions = []; sessionsFor = null; curSet = null; visible = false; liveStats = {};
    },
    parseBulk: parseBulk,
  };

  if (A.isOpen() && A.state.view === 'kuis') window.KuisAdmin.show();
})();

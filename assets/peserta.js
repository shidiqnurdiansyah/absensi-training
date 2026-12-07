/* Halaman peserta: daftar, check-in/check-out, kehadiran per hari, materi, profil. */
(function () {
  var api = App.api, $ = App.$, el = App.el, setMsg = App.setMsg, store = App.local;
  var KEY_PID = 'absensiTraining.pid';
  var KEY_CODE = 'absensiTraining.code';
  var HARI = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
  var BLN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

  var cfg = null;       // konfigurasi publik dari server
  var me = null;        // status peserta dari server
  var materials = [];
  var matFilter = 'Semua';
  var validCode = '';   // kode hari ini yang sudah terbukti benar
  var busy = false;

  App.applyAppName();

  var topo = window.Topology ? Topology.mount($('topology'), { target: document.body, maxNodes: 70 }) : null;

  function show(view) {
    ['loading', 'error', 'register', 'login', 'me'].forEach(function (v) { $('view-' + v).hidden = v !== view; });
    $('tabbar').hidden = view !== 'me';
    document.body.classList.toggle('has-tabbar', view === 'me');
    var entry = view !== 'me';
    document.body.classList.toggle('entry', entry);
    if (topo) { if (entry) topo.resume(); else topo.pause(); }
    $('topology-hint').hidden = !(entry && topo && !topo.reducedMotion) || view === 'loading';
    window.scrollTo(0, 0);
  }

  function showPane(name) {
    ['absen', 'materi', 'profil'].forEach(function (p) { $('pane-' + p).hidden = p !== name; });
    document.querySelectorAll('.tab-btn').forEach(function (b) {
      if (b.dataset.pane === name) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    });
    window.scrollTo(0, 0);
  }

  function urlCode() {
    var k = new URLSearchParams(window.location.search).get('k') || '';
    return k.replace(/\D/g, '').slice(0, 4);
  }

  function savedCode(today) {
    try {
      var s = JSON.parse(store.get(KEY_CODE) || 'null');
      return s && s.date === today ? s.code : '';
    } catch (e) { return ''; }
  }

  /* ---------- Start ---------- */

  async function init() {
    show('loading');
    var code = urlCode();
    try {
      cfg = await api('config', { code: code });
      if (!cfg.codeOk && !code) {
        var saved = savedCode(cfg.today);
        if (saved) {
          var again = await api('config', { code: saved });
          if (again.codeOk) { cfg = again; code = saved; }
        }
      }
    } catch (e) {
      setMsg($('fatal'), e.message);
      show('error');
      return;
    }
    $('today').textContent = cfg.todayLabel;
    if (cfg.codeOk) {
      validCode = code;
      store.set(KEY_CODE, JSON.stringify({ date: cfg.today, code: code }));
    }
    // Hapus ?k= dari alamat supaya link yang dibagikan ulang tidak membawa kode.
    if (window.location.search && window.history.replaceState) window.history.replaceState(null, '', window.location.pathname);
    fillTrainings();
    var pid = store.get(KEY_PID);
    if (pid) await loadMe(pid);
    else show('register');
  }

  function fillTrainings() {
    var sel = $('r-training');
    sel.textContent = '';
    sel.appendChild(el('option', { value: '', text: cfg.trainings.length ? 'Pilih training' : 'Belum ada training yang dibuka' }));
    cfg.trainings.forEach(function (t) { sel.appendChild(el('option', { value: t.id, text: t.name })); });
    if (cfg.trainings.length === 1) sel.value = cfg.trainings[0].id;
    $('reg-submit').disabled = !cfg.trainings.length;
    setMsg($('reg-info'), cfg.trainings.length ? '' : 'Trainer belum membuka training apa pun. Coba lagi setelah trainer membukanya.');
  }

  async function loadMe(pid) {
    show('loading');
    try {
      var st = await api('status', { pid: pid });
      if (!st.participant) {
        store.del(KEY_PID);
        setMsg($('reg-info'), 'Data kamu tidak ditemukan lagi. Masuk pakai email atau no HP, atau daftar ulang.');
        show('register');
        return;
      }
      me = st;
      me.history = me.history || [];
      renderMe(false);
      renderProfile();
      showPane('absen');
      show('me');
      loadMaterials();
    } catch (e) {
      setMsg($('fatal'), e.message);
      show('error');
    }
  }

  /* ---------- Absensi ---------- */

  function greeting() {
    var h = new Date().getHours();
    return h < 11 ? 'Selamat pagi,' : h < 15 ? 'Selamat siang,' : h < 18 ? 'Selamat sore,' : 'Selamat malam,';
  }

  function renderMe(flash) {
    var p = me.participant;
    $('greet').textContent = greeting();
    $('me-name').textContent = p.name;
    var days = trainingDays();
    var idx = days.indexOf(me.today);
    $('me-training').textContent = p.trainingName + (idx > -1 && days.length > 1 ? ', hari ke-' + (idx + 1) + ' dari ' + days.length : '');

    var led = $('me-led');
    led.className = 'led';
    var status, action = null, hint = '';
    if (!p.trainingActive) {
      status = 'Training ini sudah ditutup';
    } else if (!me.checkIn) {
      status = 'Belum check-in hari ini';
      action = 'Check-in sekarang';
    } else if (!me.checkOut) {
      led.classList.add('on');
      status = 'Kamu tercatat hadir';
      action = 'Check-out';
      hint = 'Tekan saat sesi hari ini selesai.';
    } else {
      led.classList.add('out');
      status = 'Sudah check-out. Sampai jumpa di sesi berikutnya.';
    }
    if (flash) { void led.offsetWidth; led.classList.add('flash'); }

    $('me-status').textContent = status;
    setTime($('me-in'), me.checkIn);
    setTime($('me-out'), me.checkOut);
    $('act').hidden = !action;
    $('act').textContent = action || '';
    $('act').disabled = false;
    setMsg($('act-hint'), hint);
    $('act-again').hidden = !(p.trainingActive && me.checkIn && me.checkOut);
    $('code-field').hidden = !(cfg.requireCode && !validCode && p.trainingActive && !(me.checkIn && me.checkOut));
    renderDays(days);
  }

  function setTime(node, t) {
    node.textContent = t || '–';
    node.classList.toggle('empty', !t);
  }

  /** Hari-hari training: hari kerja dalam periode training, plus hari lain yang kamu hadiri. */
  function trainingDays() {
    var hist = {};
    me.history.forEach(function (h) { hist[h.date] = h; });
    var t = me.training;
    var days = [];
    if (t && /^\d{4}-\d{2}-\d{2}$/.test(t.start) && /^\d{4}-\d{2}-\d{2}$/.test(t.end) && t.end >= t.start) {
      var all = [];
      var d = toUtc(t.start), end = toUtc(t.end);
      for (var i = 0; d <= end && i < 62; i++, d += 86400000) all.push(fromUtc(d));
      days = all.filter(function (x) { var dow = new Date(toUtc(x)).getUTCDay(); return (dow !== 0 && dow !== 6) || hist[x]; });
      if (!days.length) days = all;
    } else {
      days = Object.keys(hist);
      if (days.indexOf(me.today) < 0) days.push(me.today);
      days.sort();
    }
    return days;
  }

  function toUtc(ymd) { var m = ymd.split('-'); return Date.UTC(+m[0], +m[1] - 1, +m[2]); }
  function fromUtc(ms) { return new Date(ms).toISOString().slice(0, 10); }

  function renderDays(days) {
    var hist = {};
    me.history.forEach(function (h) { hist[h.date] = h; });
    if (me.checkIn) hist[me.today] = { date: me.today, checkIn: me.checkIn, checkOut: me.checkOut };
    var strip = $('day-strip');
    strip.textContent = '';
    if (!days.length) { $('days').hidden = true; return; }
    $('days').hidden = false;
    var elapsed = 0, present = 0;
    days.forEach(function (d) {
      var h = hist[d];
      var st = h && h.checkIn ? (h.checkOut ? 'out' : 'in') : d < me.today ? 'miss' : d === me.today ? 'today' : 'future';
      if (d <= me.today) { elapsed++; if (h && h.checkIn) present++; }
      var dt = new Date(toUtc(d));
      var label = HARI[dt.getUTCDay()] + ' ' + dt.getUTCDate();
      var desc = { in: 'hadir', out: 'hadir', miss: 'tidak tercatat hadir', today: 'hari ini, belum check-in', future: 'belum dimulai' }[st];
      strip.appendChild(el('li', { className: 'day is-' + st + (d === me.today ? ' is-now' : ''), title: label + ' ' + BLN[dt.getUTCMonth()] + ': ' + desc }, [
        el('span', { className: 'day-port', 'aria-hidden': 'true' }, [el('span', { className: 'led' + (st === 'in' ? ' on' : st === 'out' ? ' out' : '') })]),
        el('span', { className: 'day-label', text: label }),
        el('span', { className: 'sr-only', text: ': ' + desc })
      ]));
    });
    $('days-note').textContent = 'Hadir ' + present + ' dari ' + elapsed + ' hari yang sudah berjalan.';
  }

  async function doAttendance(type) {
    if (busy) return;
    setMsg($('me-error'), '');
    setMsg($('me-ok'), '');
    var code = validCode;
    if (cfg.requireCode && !code) {
      code = $('code').value.replace(/\D/g, '');
      if (code.length !== 4) {
        $('code').setAttribute('aria-invalid', 'true');
        setMsg($('me-error'), 'Isi 4 angka kode kehadiran dari layar trainer.');
        $('code').focus();
        return;
      }
    }
    busy = true;
    var btn = $('act');
    var label = btn.textContent;
    btn.disabled = true;
    btn.textContent = 'Menyimpan…';
    try {
      var res = await api(type === 'in' ? 'checkIn' : 'checkOut', { pid: me.participant.id, code: code });
      if (cfg.requireCode && code && !validCode) {
        validCode = code;
        store.set(KEY_CODE, JSON.stringify({ date: cfg.today, code: code }));
      }
      $('code').removeAttribute('aria-invalid');
      me.checkIn = res.checkIn;
      me.checkOut = res.checkOut;
      renderMe(type === 'in' && !res.already);
      if (type === 'in') setMsg($('me-ok'), res.already ? 'Kamu sudah check-in tadi pukul ' + res.checkIn + '.' : 'Check-in tercatat pukul ' + res.checkIn + '.');
      else setMsg($('me-ok'), 'Check-out tercatat pukul ' + res.checkOut + '.');
    } catch (e) {
      if (/kode kehadiran/i.test(e.message)) {
        validCode = '';
        store.del(KEY_CODE);
        renderMe(false);
        $('code').setAttribute('aria-invalid', 'true');
      }
      btn.disabled = false;
      btn.textContent = label;
      setMsg($('me-error'), e.message);
    } finally {
      busy = false;
    }
  }

  /* ---------- Materi ---------- */

  async function loadMaterials() {
    $('mat-groups').textContent = '';
    $('mat-chips').textContent = '';
    setMsg($('mat-note'), 'Memuat materi…');
    try {
      materials = await api('materials', { pid: me.participant.id });
      var badge = $('mat-badge');
      badge.textContent = materials.length ? String(materials.length) : '';
      badge.hidden = !materials.length;
      renderMaterials();
    } catch (e) {
      setMsg($('mat-note'), 'Materi belum bisa dimuat: ' + e.message);
    }
  }

  function renderMaterials() {
    var box = $('mat-groups');
    var chips = $('mat-chips');
    box.textContent = '';
    chips.textContent = '';
    if (!materials.length) {
      setMsg($('mat-note'), 'Belum ada materi untuk training ini. File dari trainer akan muncul di sini.');
      return;
    }
    var order = [];
    var groups = {};
    materials.forEach(function (m) {
      if (!groups[m.category]) { groups[m.category] = []; order.push(m.category); }
      groups[m.category].push(m);
    });
    if (order.indexOf(matFilter) < 0) matFilter = 'Semua';
    if (order.length > 1) {
      ['Semua'].concat(order).forEach(function (c) {
        var n = c === 'Semua' ? materials.length : groups[c].length;
        chips.appendChild(el('button', {
          type: 'button', className: 'chip' + (matFilter === c ? ' is-on' : ''), 'aria-pressed': matFilter === c ? 'true' : 'false',
          on: { click: function () { matFilter = c; renderMaterials(); } }
        }, [c + ' ', el('b', { text: String(n) })]));
      });
    }
    setMsg($('mat-note'), materials.length + ' file dan link dari trainer.');
    order.filter(function (c) { return matFilter === 'Semua' || c === matFilter; }).forEach(function (cat) {
      var ul = el('ul', { className: 'mat-list' });
      groups[cat].forEach(function (m) { ul.appendChild(materialItem(m)); });
      box.appendChild(el('div', { className: 'mat-group' }, [el('h3', { text: cat }), ul]));
    });
  }

  function materialItem(m) {
    var meta = [m.kind === 'Link' ? 'Link' : App.fileSize(m.size), 'diunggah ' + shortDate(m.uploadedAt)].filter(Boolean).join(', ');
    var actions = el('div', { className: 'mat-actions' });
    var dl = App.safeUrl(m.downloadUrl);
    var view = App.safeUrl(m.viewUrl);
    if (dl) actions.appendChild(el('a', { className: 'btn btn-primary btn-small', href: dl, target: '_blank', rel: 'noopener', text: 'Unduh', 'aria-label': 'Unduh ' + m.title }));
    if (view) actions.appendChild(el('a', { className: 'btn btn-ghost btn-small', href: view, target: '_blank', rel: 'noopener', text: m.kind === 'Link' ? 'Buka link' : 'Lihat', 'aria-label': (m.kind === 'Link' ? 'Buka link ' : 'Lihat ') + m.title }));
    return el('li', { className: 'mat' }, [
      el('span', { className: 'ftag' + (m.kind === 'Link' ? ' is-link' : ''), text: App.fileTag(m), 'aria-hidden': 'true' }),
      el('p', { className: 'mat-title', text: m.title }),
      el('p', { className: 'mat-meta', text: meta }),
      m.description ? el('p', { className: 'mat-desc', text: m.description }) : null,
      actions
    ]);
  }

  function shortDate(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s || '');
    return m ? (+m[3]) + ' ' + BLN[+m[2] - 1] : (s || '');
  }

  /* ---------- Profil ---------- */

  function renderProfile() {
    var p = me.participant, f = me.profile || {};
    var t = me.training;
    var period = t && t.start && t.end ? shortDate(t.start) + ' – ' + shortDate(t.end) + ' ' + t.end.slice(0, 4) : '';
    var rows = [
      ['Nama lengkap', p.name],
      ['Email', f.email],
      ['No HP', f.phone],
      ['Kantor asal', f.office],
      ['Training', p.trainingName + (period ? ' (' + period + ')' : '')],
      ['Terdaftar', f.registeredAt]
    ];
    var dl = $('profile');
    dl.textContent = '';
    rows.forEach(function (r) {
      if (!r[1]) return;
      dl.appendChild(el('div', null, [el('dt', { text: r[0] }), el('dd', { text: r[1] })]));
    });
  }

  /* ---------- Event ---------- */

  document.querySelectorAll('.tab-btn').forEach(function (b) {
    b.addEventListener('click', function () { showPane(b.dataset.pane); });
  });
  $('act').addEventListener('click', function () { doAttendance(me.checkIn ? 'out' : 'in'); });
  $('act-again').addEventListener('click', function () { doAttendance('out'); });
  $('code').addEventListener('input', function () {
    this.value = this.value.replace(/\D/g, '').slice(0, 4);
    this.removeAttribute('aria-invalid');
  });

  $('form-register').addEventListener('submit', async function (ev) {
    ev.preventDefault();
    if (busy) return;
    setMsg($('reg-error'), '');
    var fields = [['r-name', 'nama lengkap'], ['r-email', 'email'], ['r-phone', 'no HP'], ['r-office', 'kantor asal'], ['r-training', 'training']];
    var missing = fields.filter(function (f) {
      var empty = !$(f[0]).value.trim();
      $(f[0]).setAttribute('aria-invalid', empty ? 'true' : 'false');
      return empty;
    });
    if (missing.length) {
      setMsg($('reg-error'), 'Lengkapi dulu: ' + missing.map(function (f) { return f[1]; }).join(', ') + '.');
      $(missing[0][0]).focus();
      return;
    }
    var form = { name: $('r-name').value, email: $('r-email').value, phone: $('r-phone').value, office: $('r-office').value, trainingId: $('r-training').value };
    busy = true;
    $('reg-submit').disabled = true;
    $('reg-submit').textContent = 'Mendaftarkan…';
    try {
      var res = await api('register', { form: form });
      store.set(KEY_PID, res.participant.id);
      setMsg($('reg-info'), '');
      busy = false;
      await loadMe(res.participant.id);
      setMsg($('me-ok'), res.existed ? 'Email ini sudah terdaftar di training tersebut, jadi kamu langsung masuk.' : 'Pendaftaran berhasil. Sekarang kamu bisa check-in.');
      $('form-register').reset();
    } catch (e) {
      setMsg($('reg-error'), e.message);
    } finally {
      busy = false;
      $('reg-submit').disabled = !cfg.trainings.length;
      $('reg-submit').textContent = 'Daftar';
    }
  });

  $('form-login').addEventListener('submit', async function (ev) {
    ev.preventDefault();
    if (busy) return;
    setMsg($('login-error'), '');
    var q = $('l-id').value.trim();
    if (!q) { setMsg($('login-error'), 'Isi email atau no HP kamu.'); $('l-id').focus(); return; }
    busy = true;
    $('login-submit').disabled = true;
    $('login-submit').textContent = 'Mencari…';
    try {
      var p = await api('find', { identifier: q });
      store.set(KEY_PID, p.id);
      busy = false;
      await loadMe(p.id);
      $('form-login').reset();
    } catch (e) {
      setMsg($('login-error'), e.message);
    } finally {
      busy = false;
      $('login-submit').disabled = false;
      $('login-submit').textContent = 'Masuk';
    }
  });

  $('to-login').addEventListener('click', function () { show('login'); $('l-id').focus(); });
  $('to-register').addEventListener('click', function () { show('register'); $('r-name').focus(); });
  $('logout').addEventListener('click', function () {
    store.del(KEY_PID);
    me = null;
    materials = [];
    setMsg($('me-ok'), '');
    setMsg($('me-error'), '');
    show('login');
  });
  $('retry').addEventListener('click', init);

  init();
})();

/* Dashboard trainer: sidebar, kelas (kursi/port), daftar hadir, materi, kontak, training, report, akun.
   Menu Kuis ada di kuis-admin.js dan memakai jembatan window.AdminApp di bawah. */
(function () {
  var api = App.api, $ = App.$, el = App.el;
  var KEY_TOKEN = 'absensiTraining.adminToken';
  var KEY_TRAINING = 'absensiTraining.adminTraining';
  var KEY_USER = 'absensiTraining.adminUser';
  var POLL_MS = 30000;
  var VIEWS = {
    kelas: 'Kelas hari ini',
    hadir: 'Daftar hadir',
    materi: 'Materi & file',
    kontak: 'Buku kontak',
    training: 'Training',
    kuis: 'Kuis pre-test & post-test',
    evaluasi: 'Evaluasi & sertifikat',
    report: 'Report training',
    akun: 'Akun'
  };

  var token = '';
  var data = null;
  var state = { training: null, date: '', view: 'kelas', hadirFilter: 'all', hadirSearch: '', search: '', matSearch: '', matFolder: '', matPick: {}, drawerPid: null };
  var NO_FOLDER = '__tanpa_folder__';
  var me = null;          // akun yang sedang login
  var report = null;      // data report yang sedang dibuka
  var photoCache = {};    // id foto -> data URL
  var loading = false;
  var pollTimer = null;
  var lastQrUrl = '';
  var toastTimer = null;
  var lastFocus = null;
  var uploading = false;
  var pendingFiles = [];

  App.applyAppName();

  var topo = window.Topology ? Topology.mount($('login-topology'), { target: $('login') }) : null;
  if (!topo || topo.reducedMotion) $('topology-hint').hidden = true;
  var motionOk = !(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  var railTopo = null;   // latar jaringan tenang di sidebar, dibuat saat dashboard pertama kali dibuka
  var arriveTimer = 0;

  function checkServer() {
    $('server-led').className = 'led';
    $('server-text').textContent = 'Memeriksa server…';
    App.serverStatus().then(function (info) {
      $('server-led').className = 'led on';
      $('server-text').textContent = 'Server terhubung, API versi ' + info.version + '.';
    }, function (e) {
      $('server-led').className = 'led bad';
      $('server-text').textContent = 'Server belum terjangkau: ' + e.message + '.';
    });
  }

  function showLogin() {
    clearTimeout(arriveTimer);
    document.body.classList.remove('arriving');
    $('login').classList.remove('is-leaving');
    $('app').hidden = true;
    $('login').hidden = false;
    if (railTopo) railTopo.pause();
    if (topo) topo.resume();
    checkServer();
  }

  function call(action, params) {
    return api(action, Object.assign({ token: token }, params || {})).catch(function (e) {
      if (/Sesi admin berakhir/.test(e.message)) logout(e.message);
      throw e;
    });
  }

  function toast(msg, isError) {
    var t = $('toast');
    t.textContent = msg;
    t.classList.toggle('is-error', !!isError);
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.hidden = true; }, isError ? 8000 : 3500);
  }

  /* ---------- Login ---------- */

  $('login-form').addEventListener('submit', async function (ev) {
    ev.preventDefault();
    var user = $('username').value.trim();
    var pw = $('password').value;
    var err = $('login-error');
    App.setMsg(err, '');
    if (!user || !pw) { App.setMsg(err, 'Isi username dan password.'); (user ? $('password') : $('username')).focus(); return; }
    $('login-submit').disabled = true;
    $('login-submit').textContent = 'Memeriksa…';
    try {
      var res = await api('adminLogin', { username: user, password: pw });
      token = res.token;
      me = res.me;
      App.session.set(KEY_TOKEN, token);
      App.local.set(KEY_USER, res.me.username);
      $('password').value = '';
      startApp(true);
    } catch (e) {
      App.setMsg(err, e.message);
    } finally {
      $('login-submit').disabled = false;
      $('login-submit').textContent = 'Buka dashboard';
    }
  });

  function logout(message) {
    if (token && !message) api('adminLogout', { token: token }).catch(function () {});
    token = '';
    App.session.del(KEY_TOKEN);
    clearInterval(pollTimer);
    closeDrawer();
    closeProjector();
    if (window.KuisAdmin) KuisAdmin.reset();
    if (window.EvalAdmin) EvalAdmin.reset();
    showLogin();
    App.setMsg($('login-error'), message || '');
    me = null;
    report = null;
    photoCache = {};
    $('n-akun').textContent = '';
    $('sheet-link').hidden = true;
    $('drive-link').hidden = true;
    $('password').value = '';
    ($('username').value ? $('password') : $('username')).focus();
  }

  /**
   * Buka dashboard. Setelah login (animate), dashboard sudah tersusun di bawah layar login,
   * lalu kartu login menyusut, ping menyebar, dan layar login memudar membuka sidebar dan isi.
   */
  function startApp(animate) {
    var login = $('login');
    $('app').hidden = false;
    if (!railTopo && window.Topology) railTopo = Topology.mount($('rail-topology'), { target: $('rail'), maxNodes: 28 });
    if (railTopo) { railTopo.setCalm(true); railTopo.resume(); }
    showView(viewFromHash(), true);
    load();
    clearInterval(pollTimer);
    pollTimer = setInterval(function () {
      if (document.visibilityState === 'visible' && !uploading) load(true);
    }, POLL_MS);
    clearTimeout(arriveTimer);
    if (animate && motionOk && !login.hidden) {
      var card = $('login-form').getBoundingClientRect(), c = $('login-topology').getBoundingClientRect();
      if (topo) topo.ping(card.left - c.left + card.width / 2, card.top - c.top + card.height / 2);
      login.classList.add('is-leaving');
      document.body.classList.add('arriving');
      arriveTimer = setTimeout(function () {
        login.hidden = true;
        login.classList.remove('is-leaving');
        document.body.classList.remove('arriving');
        if (topo) topo.pause();
      }, 1150);
    } else {
      if (topo) topo.pause();
      login.hidden = true;
    }
  }

  /* ---------- Navigasi ---------- */

  function viewFromHash() {
    var v = (window.location.hash || '').replace('#', '');
    return VIEWS[v] ? v : 'kelas';
  }

  function showView(name, initial) {
    var prev = state.view;
    state.view = name;
    Object.keys(VIEWS).forEach(function (v) { $('view-' + v).hidden = v !== name; });
    document.querySelectorAll('.rail-link').forEach(function (a) {
      var on = a.dataset.view === name;
      a.classList.toggle('is-active', on);
      if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    var box = $('view-' + name);
    box.classList.remove('is-entering');
    if (!initial && motionOk && prev !== name) { void box.offsetWidth; box.classList.add('is-entering'); }
    moveGlow(!initial);
    if (window.KuisAdmin) { if (name === 'kuis') KuisAdmin.show(); else if (prev === 'kuis') KuisAdmin.hide(); }
    if (window.EvalAdmin) { if (name === 'evaluasi') EvalAdmin.show(); else if (prev === 'evaluasi') EvalAdmin.hide(); }
    $('view-title').textContent = VIEWS[name];
    $('date-control').hidden = !(name === 'kelas' || name === 'hadir');
    if (data) renderReadOnly();
    closeRail();
    window.scrollTo(0, 0);
    if (data && name === 'report') loadReport();
    if (data && name === 'akun') renderAkun();
  }

  window.addEventListener('hashchange', function () { if (token) showView(viewFromHash()); });

  /** Penanda menu aktif yang meluncur di sidebar. */
  function moveGlow(animate) {
    var glow = $('rail-glow');
    var link = document.querySelector('.rail-link.is-active');
    if (!glow || !link || $('app').hidden) return;
    if (!animate || !motionOk) glow.classList.add('no-anim');
    glow.style.transform = 'translateY(' + link.offsetTop + 'px)';
    glow.style.height = link.offsetHeight + 'px';
    glow.classList.add('is-ready');
    if (glow.classList.contains('no-anim')) { void glow.offsetWidth; glow.classList.remove('no-anim'); }
  }
  window.addEventListener('resize', function () { moveGlow(false); });
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { moveGlow(false); });
  document.querySelectorAll('.content > .view').forEach(function (v) {
    v.addEventListener('animationend', function (e) { if (e.animationName === 'view-in') v.classList.remove('is-entering'); });
  });

  /** Lampu sinkron di topbar: hijau berkedip tiap data diperbarui, merah kalau gagal. */
  function setSync(ok) {
    var led = $('sync-led');
    led.className = 'led ' + (ok ? 'on' : 'bad');
    if (ok && motionOk) { void led.offsetWidth; led.classList.add('flash'); }
    $('sync-text').textContent = ok ? 'Tersinkron ' + (data && data.serverTime ? data.serverTime : '') : 'Gagal sinkron, dicoba lagi';
  }

  function openRail() {
    $('rail').classList.add('is-open');
    $('rail-scrim').hidden = false;
    $('menu-btn').setAttribute('aria-expanded', 'true');
    var first = document.querySelector('.rail-link.is-active') || document.querySelector('.rail-link');
    if (first) first.focus();
  }
  function closeRail() {
    if (!$('rail').classList.contains('is-open')) return;
    $('rail').classList.remove('is-open');
    $('rail-scrim').hidden = true;
    $('menu-btn').setAttribute('aria-expanded', 'false');
  }
  $('menu-btn').addEventListener('click', function () {
    if ($('rail').classList.contains('is-open')) closeRail(); else openRail();
  });
  $('rail-scrim').addEventListener('click', closeRail);

  /* ---------- Data ---------- */

  /**
   * Muat ulang data dashboard. Kalau dipanggil saat pemuatan lain masih berjalan (misalnya trainer
   * menekan Check-out sesaat setelah login), permintaan itu diantrekan, tidak dibuang, supaya
   * tabel tidak tertinggal satu putaran polling.
   */
  var loadingPromise = null, reloadAgain = false;
  function load(quiet) {
    if (!token) return Promise.resolve();
    if (loading) { reloadAgain = true; return loadingPromise; }
    loading = true;
    loadingPromise = (async function () {
      try {
        do {
          reloadAgain = false;
          data = await call('dashboard', { date: state.date });
          render();
          setSync(true);
        } while (reloadAgain && token);
      } catch (e) {
        if (token) setSync(false);
        if (!quiet && token) toast(e.message, true);
      } finally {
        loading = false;
      }
    })();
    return loadingPromise;
  }

  function trainingById(id) { return data.trainings.filter(function (t) { return t.id === id; })[0] || null; }
  function isAdmin() { return !!me && me.role === 'Admin'; }
  /** Admin boleh semua; trainer hanya training yang menugaskannya (dari server: canEdit). */
  function canEdit(id) { if (isAdmin()) return true; var t = id ? trainingById(id) : null; return !!(t && t.canEdit); }
  function staffName(u) {
    var a = (data.staff || []).filter(function (x) { return x.username === u; })[0];
    return a ? a.name : u;
  }
  function trainerNames(t) { return (t.trainers || []).map(staffName).join(', '); }
  function participantById(id) { return data.participants.filter(function (p) { return p.id === id; })[0] || null; }

  function chooseTraining() {
    if (state.training === null) {
      var saved = App.local.get(KEY_TRAINING);
      var active = data.trainings.filter(function (t) { return t.active; });
      var mine = active.filter(function (t) { return t.canEdit; });
      if (saved !== null && (saved === '' || trainingById(saved))) state.training = saved;
      else if (!isAdmin() && mine.length === 1) state.training = mine[0].id;
      else state.training = active.length === 1 ? active[0].id : '';
    } else if (state.training && !trainingById(state.training)) {
      state.training = '';
    }
  }

  function attendanceMap() {
    var map = {};
    data.attendance.forEach(function (a) { map[a.pid] = a; });
    return map;
  }

  function roster(att) {
    var sel = state.training;
    return data.participants.filter(function (p) {
      if (sel) return p.trainingId === sel;
      var t = trainingById(p.trainingId);
      return (t && t.active) || !!att[p.id];
    }).sort(byName);
  }

  function byName(a, b) { return a.name.localeCompare(b.name, 'id', { sensitivity: 'base' }); }
  function statusOf(a) { return !a || !a.checkIn ? 'none' : a.checkOut ? 'out' : 'in'; }
  function ledClass(st) { return 'led' + (st === 'in' ? ' on' : st === 'out' ? ' out' : ''); }
  var STATUS_TEXT = { in: 'Di kelas', out: 'Sudah check-out', none: 'Belum hadir' };

  /* ---------- Render ---------- */

  function render() {
    me = data.me || me;
    chooseTraining();
    renderMe();
    renderReadOnly();
    var isToday = data.date === data.today;
    $('bar-date').textContent = data.todayLabel + (isToday ? '' : '. Menampilkan data ' + data.dateLabel + '.');
    $('f-date').value = data.date;
    $('f-date').max = data.today;
    // Link Google Sheet dan folder Drive hanya untuk Admin (server juga tidak mengirimnya ke trainer).
    var sheetUrl = isAdmin() && App.safeUrl(data.sheetUrl), driveUrl = isAdmin() && App.safeUrl(data.driveFolderUrl);
    $('sheet-link').hidden = !sheetUrl;
    $('drive-link').hidden = !driveUrl;
    if (sheetUrl) $('sheet-link').href = sheetUrl; else $('sheet-link').removeAttribute('href');
    if (driveUrl) $('drive-link').href = driveUrl; else $('drive-link').removeAttribute('href');

    renderTrainingSelect();
    var att = attendanceMap();
    var people = roster(att);
    var counts = { in: 0, out: 0, none: 0 };
    people.forEach(function (p) { counts[statusOf(att[p.id])]++; });

    var t = state.training ? trainingById(state.training) : null;
    $('face-title').textContent = isToday ? 'Kehadiran hari ini' : 'Kehadiran ' + data.dateLabel;
    $('face-training').textContent = t ? t.name + (t.active ? '' : ' (ditutup)') : 'Semua training yang dibuka';
    $('c-in').textContent = counts.in;
    $('c-out').textContent = counts.out;
    $('c-none').textContent = counts.none;
    $('face-foot').textContent = 'Klik kursi untuk melihat detail peserta. Diperbarui pukul ' + data.serverTime + ', menyegarkan diri setiap 30 detik.';

    renderRail(people, counts);
    renderPorts(people, att);
    renderHadir(people, att, counts, isToday);
    renderUploaderOptions();
    renderMateri();
    renderKontak();
    renderTrainings();
    renderQr();
    updateProjector(people, counts);
    if (state.drawerPid) renderDrawer();
    if (state.view === 'akun') renderAkun();
    if (state.view === 'report' && (!report || report.training.id !== state.training)) loadReport();
    if (window.KuisAdmin) KuisAdmin.onData();
    if (window.EvalAdmin) EvalAdmin.onData();
  }

  /** Training yang bukan miliknya tetap bisa dibuka trainer, tapi tombol perubahan disembunyikan. */
  var RO_VIEWS = { kelas: 1, hadir: 1, materi: 1, kuis: 1, evaluasi: 1, report: 1 };
  function renderReadOnly() {
    var t = state.training ? trainingById(state.training) : null;
    var ro = !!t && !canEdit(t.id);
    $('app').classList.toggle('is-ro', ro);
    var box = $('ro-banner');
    box.hidden = !ro || !RO_VIEWS[state.view];
    if (!ro) return;
    var who = trainerNames(t);
    box.textContent = '';
    box.appendChild(el('span', { className: 'led', 'aria-hidden': 'true' }));
    box.appendChild(el('p', null, [
      el('b', { text: 'Lihat saja. ' }),
      'Kamu bukan trainer di ' + t.name + (who ? ' (trainer: ' + who + ')' : '') + ', jadi tombol untuk mengubah data disembunyikan.'
    ]));
    $('require-code').disabled = !isAdmin();
  }

  function renderRail(people, counts) {
    var present = counts.in + counts.out;
    $('n-kelas').textContent = present + '/' + people.length;
    $('rl-kelas').className = 'led' + (counts.in ? ' on' : present ? ' out' : '');
    $('n-hadir').textContent = String(people.length);
    $('n-materi').textContent = String(data.materials.length);
    $('n-kontak').textContent = String(data.participants.length);
    $('n-training').textContent = String(data.trainings.filter(function (t) { return t.active; }).length);
    $('n-report').textContent = String(data.trainings.filter(function (t) { return !t.active; }).length || '');
  }

  function renderMe() {
    if (!me) return;
    var line = $('rail-me');
    line.textContent = '';
    line.appendChild(el('b', { text: me.name }));
    line.appendChild(document.createTextNode(me.username + ', ' + me.role));
    var parts = String(me.name || me.username || '?').trim().split(/\s+/);
    $('rail-avatar').textContent = (parts[0].charAt(0) + (parts.length > 1 ? parts[parts.length - 1].charAt(0) : '')).toUpperCase();
  }

  function renderTrainingSelect() {
    var sel = $('f-training');
    sel.textContent = '';
    sel.appendChild(el('option', { value: '', text: 'Semua training yang dibuka' }));
    var active = data.trainings.filter(function (t) { return t.active; });
    var closed = data.trainings.filter(function (t) { return !t.active; });
    if (isAdmin()) active.forEach(function (t) { sel.appendChild(el('option', { value: t.id, text: t.name })); });
    else {
      var groups = [['Training saya', active.filter(function (t) { return t.canEdit; })], ['Training lain, lihat saja', active.filter(function (t) { return !t.canEdit; })]];
      groups.forEach(function (g) {
        if (!g[1].length) return;
        var og = el('optgroup', { label: g[0] });
        g[1].forEach(function (t) { og.appendChild(el('option', { value: t.id, text: t.name })); });
        sel.appendChild(og);
      });
    }
    if (closed.length) {
      var g = el('optgroup', { label: 'Sudah ditutup' });
      closed.forEach(function (t) { g.appendChild(el('option', { value: t.id, text: t.name })); });
      sel.appendChild(g);
    }
    sel.value = state.training || '';
  }

  function renderPorts(people, att) {
    var list = $('ports');
    list.textContent = '';
    var empty = $('face-empty');
    if (!people.length) {
      App.setMsg(empty, data.trainings.length
        ? 'Belum ada peserta terdaftar di sini. Tampilkan QR di kelas supaya peserta bisa daftar dari HP.'
        : 'Belum ada training. Buka menu Training untuk menambahkan training pertama.');
      return;
    }
    empty.hidden = true;
    people.forEach(function (p, i) {
      var a = att[p.id];
      var st = statusOf(a);
      var time = st === 'none' ? 'Belum hadir' : a.checkIn + (a.checkOut ? ' – ' + a.checkOut : '');
      var label = p.name + ', ' + (st === 'in' ? 'hadir sejak ' + a.checkIn : st === 'out' ? 'hadir ' + a.checkIn + ' sampai ' + a.checkOut : 'belum hadir') + '. Buka detail.';
      list.appendChild(el('li', null, [
        el('button', { type: 'button', className: 'port is-' + st, 'aria-label': label, 'data-pid': p.id,
          on: { click: function () { openDrawer(p.id, i + 1, this); } } }, [
          el('span', { className: 'port-top', 'aria-hidden': 'true' }, [
            el('span', { className: 'port-num', text: String(i + 1).padStart(2, '0') }),
            el('span', { className: 'jack' }),
            el('span', { className: ledClass(st) })
          ]),
          el('span', { className: 'port-name', text: p.name, 'aria-hidden': 'true' }),
          el('span', { className: 'port-office', text: p.office, 'aria-hidden': 'true' }),
          el('span', { className: 'port-time', text: time, 'aria-hidden': 'true' })
        ])
      ]));
    });
  }

  function renderHadir(people, att, counts, isToday) {
    var chips = $('hadir-chips');
    chips.textContent = '';
    [['all', 'Semua', people.length], ['in', 'Di kelas', counts.in], ['out', 'Sudah check-out', counts.out], ['none', 'Belum hadir', counts.none]].forEach(function (c) {
      chips.appendChild(el('button', {
        type: 'button', className: 'chip' + (state.hadirFilter === c[0] ? ' is-on' : ''), 'aria-pressed': state.hadirFilter === c[0] ? 'true' : 'false',
        on: { click: function () { state.hadirFilter = c[0]; renderHadir(people, att, counts, isToday); } }
      }, [c[0] === 'all' ? null : el('span', { className: ledClass(c[0]), 'aria-hidden': 'true' }), c[1] + ' ', el('b', { text: String(c[2]) })]));
    });

    var q = state.hadirSearch.trim().toLowerCase();
    var rows = people.map(function (p, i) { return { p: p, n: i + 1, a: att[p.id], st: statusOf(att[p.id]) }; })
      .filter(function (r) { return state.hadirFilter === 'all' || r.st === state.hadirFilter; })
      .filter(function (r) { return !q || (r.p.name + ' ' + r.p.office).toLowerCase().indexOf(q) > -1; });

    var ro = state.training && !canEdit(state.training);
    $('hadir-note').textContent = ro ? 'Absen manual hanya bisa dilakukan trainer training ini.' : isToday
      ? 'Peserta yang lupa absen bisa kamu check-in atau check-out manual dari sini.'
      : 'Menampilkan data ' + data.dateLabel + '. Absen manual hanya bisa untuk hari ini.';
    var body = $('hadir-body');
    body.textContent = '';
    if (!rows.length) {
      body.appendChild(el('tr', { className: 'empty-row' }, [el('td', { colspan: '6', text: people.length ? 'Tidak ada peserta dengan status ini.' : 'Belum ada peserta untuk pilihan ini.' })]));
      return;
    }
    rows.forEach(function (r) {
      var p = r.p, a = r.a, st = r.st;
      body.appendChild(el('tr', null, [
        el('td', { className: 'num', text: String(r.n) }),
        el('td', null, [nameButton(p, r.n, st)]),
        el('td', { className: 'muted', text: p.office }),
        timeCell(a && a.checkIn, a && a.inBy),
        timeCell(a && a.checkOut, a && a.outBy),
        el('td', null, [el('div', { className: 'actions' }, markActions(p, st, isToday))])
      ]));
    });
  }

  function nameButton(p, num, st) {
    return el('button', { type: 'button', className: 'name-btn', 'aria-label': 'Buka detail ' + p.name,
      on: { click: function () { openDrawer(p.id, num, this); } } }, [
      st ? el('span', { className: ledClass(st), 'aria-hidden': 'true' }) : null, p.name
    ]);
  }

  function markActions(p, st, isToday) {
    var t = trainingById(p.trainingId);
    if (!isToday) return [el('span', { className: 'muted', text: '–' })];
    if (!canEdit(p.trainingId)) return [el('span', { className: 'muted', text: 'Lihat saja' })];
    if (st === 'none' && t && t.active) return [markButton(p, 'in', 'Check-in')];
    if (st === 'in') return [markButton(p, 'out', 'Check-out')];
    if (st === 'out') return [el('span', { className: 'muted', text: 'Selesai' })];
    return [el('span', { className: 'muted', text: 'Training ditutup' })];
  }

  function timeCell(time, by) {
    if (!time) return el('td', { className: 'muted', text: '–' });
    var manual = String(by || '').indexOf('Trainer') === 0;
    var who = manual && by.indexOf(': ') > -1 ? 'manual, ' + by.split(': ')[1] : 'manual';
    return el('td', { className: 'time' }, [time, manual ? el('small', { text: who }) : null]);
  }

  function markButton(p, type, label) {
    return el('button', {
      className: 'btn btn-ghost btn-small', type: 'button', 'aria-label': label + ' ' + p.name, text: label,
      on: { click: async function () {
        var b = this;
        b.disabled = true;
        try {
          var res = await call('mark', { pid: p.id, type: type });
          toast((type === 'in' ? 'Check-in ' : 'Check-out ') + p.name + ' tercatat pukul ' + (type === 'in' ? res.checkIn : res.checkOut) + '.');
          await load(true);
        } catch (e) {
          b.disabled = false;
          toast(e.message, true);
        }
      } }
    });
  }

  /* ---------- Panel detail peserta ---------- */

  function openDrawer(pid, num, origin) {
    state.drawerPid = pid;
    state.drawerNum = num;
    lastFocus = origin || document.activeElement;
    renderDrawer();
    $('drawer').hidden = false;
    $('drawer-scrim').hidden = false;
    requestAnimationFrame(function () { $('drawer').classList.add('is-open'); });
    $('drawer-close').focus();
  }

  function closeDrawer() {
    if ($('drawer').hidden) return;
    state.drawerPid = null;
    $('drawer').classList.remove('is-open');
    $('drawer').hidden = true;
    $('drawer-scrim').hidden = true;
    if (lastFocus && document.body.contains(lastFocus)) lastFocus.focus();
  }

  function renderDrawer() {
    var p = participantById(state.drawerPid);
    if (!p) { closeDrawer(); return; }
    var a = attendanceMap()[p.id];
    var st = statusOf(a);
    var isToday = data.date === data.today;
    $('d-num').textContent = state.drawerNum ? String(state.drawerNum).padStart(2, '0') : '';
    $('d-led').className = ledClass(st);
    $('d-name').textContent = p.name;
    $('d-sub').textContent = p.office + ', ' + p.trainingName;
    $('d-status').textContent = (isToday ? 'Hari ini: ' : data.dateLabel + ': ') + STATUS_TEXT[st].toLowerCase();
    $('d-in').textContent = (a && a.checkIn) || '–';
    $('d-out').textContent = (a && a.checkOut) || '–';
    var actions = $('d-actions');
    actions.textContent = '';
    markActions(p, st, isToday).forEach(function (n) { actions.appendChild(n); });

    var email = $('d-email');
    email.textContent = '';
    email.appendChild(el('a', { href: 'mailto:' + p.email, text: p.email }));
    var phone = $('d-phone');
    phone.textContent = '';
    phone.appendChild(el('a', { href: 'tel:' + p.phone, text: p.phone }));
    var days = (data.daysPresent && data.daysPresent[p.id]) || 0;
    $('d-days').textContent = days ? days + ' hari' : 'Belum pernah hadir';
    $('d-reg').textContent = p.registeredAt;

    var contact = $('d-contact');
    contact.textContent = '';
    var wa = waUrl(p.phone);
    if (wa) contact.appendChild(el('a', { className: 'btn btn-primary', href: wa, target: '_blank', rel: 'noopener', text: 'Chat WhatsApp' }));
    contact.appendChild(el('a', { className: 'btn btn-ghost', href: 'mailto:' + p.email, text: 'Kirim email' }));
  }

  $('drawer-close').addEventListener('click', closeDrawer);
  $('drawer-scrim').addEventListener('click', closeDrawer);

  /* ---------- Kontak ---------- */

  function renderKontak() {
    var body = $('kontak-body');
    body.textContent = '';
    var sel = state.training;
    var all = data.participants.filter(function (p) { return !sel || p.trainingId === sel; }).sort(byName);
    var q = state.search.trim().toLowerCase();
    var qDigits = q.replace(/\D/g, '');
    var rows = all.filter(function (p) {
      if (!q) return true;
      var hay = (p.name + ' ' + p.office + ' ' + p.email + ' ' + p.trainingName).toLowerCase();
      return hay.indexOf(q) > -1 || (qDigits.length >= 3 && p.phone.replace(/\D/g, '').indexOf(qDigits) > -1);
    });
    $('kontak-note').textContent = q
      ? rows.length + ' dari ' + all.length + ' peserta cocok dengan pencarian.'
      : all.length + ' peserta' + (sel ? ' di training ini.' : ' di semua training.');
    if (!rows.length) {
      body.appendChild(el('tr', { className: 'empty-row' }, [el('td', { colspan: '6', text: q ? 'Tidak ada peserta yang cocok. Coba kata kunci lain.' : 'Belum ada peserta terdaftar.' })]));
      return;
    }
    rows.forEach(function (p) {
      var days = (data.daysPresent && data.daysPresent[p.id]) || 0;
      var wa = waUrl(p.phone);
      body.appendChild(el('tr', null, [
        el('td', null, [nameButton(p, null, null)]),
        el('td', { text: p.office }),
        el('td', { className: 'muted', text: p.trainingName }),
        el('td', null, [el('a', { href: 'mailto:' + p.email, text: p.email })]),
        el('td', { style: 'white-space:nowrap' }, [el('a', { href: 'tel:' + p.phone, text: p.phone }),
          wa ? el('a', { className: 'wa', href: wa, target: '_blank', rel: 'noopener', text: 'WhatsApp' }) : null]),
        el('td', { className: 'muted', text: days + ' hari' })
      ]));
    });
  }

  function waUrl(phone) {
    var d = String(phone || '').replace(/\D/g, '');
    if (d.indexOf('0') === 0) d = '62' + d.slice(1);
    return d.length < 9 ? '' : 'https://wa.me/' + d;
  }

  /* ---------- Training ---------- */

  function renderTrainings() {
    var body = $('training-body');
    body.textContent = '';
    $('add-training').hidden = !isAdmin();
    $('training-note-trainer').hidden = isAdmin();
    if (!data.trainings.length) {
      body.appendChild(el('tr', { className: 'empty-row' }, [el('td', { colspan: '7', text: isAdmin() ? 'Belum ada training. Tambahkan lewat form di atas.' : 'Belum ada training.' })]));
      return;
    }
    var counts = {};
    data.participants.forEach(function (p) { counts[p.trainingId] = (counts[p.trainingId] || 0) + 1; });
    data.trainings.forEach(function (t) {
      var sel = el('select', {
        className: 'status-select', 'aria-label': 'Status ' + t.name,
        on: { change: async function () {
          var box = this;
          var status = box.value;
          box.disabled = true;
          try {
            await call('setTrainingStatus', { id: t.id, status: status });
            toast(status === 'Selesai'
              ? t.name + ' ditandai selesai. Peserta tidak bisa absen lagi, dan report-nya siap dibuat.'
              : t.name + ' berjalan lagi dan muncul di form pendaftaran.');
            await load(true);
          } catch (e) {
            box.value = t.status;
            toast(e.message, true);
          } finally { box.disabled = false; }
        } }
      }, [el('option', { value: 'Berjalan', text: 'Berjalan' }), el('option', { value: 'Selesai', text: 'Selesai' })]);
      sel.value = t.status || (t.active ? 'Berjalan' : 'Selesai');
      var editable = canEdit(t.id);
      var who = trainerNames(t);
      var trainerCell = el('td', { className: 'trainer-cell' }, [
        el('span', { className: who ? '' : 'muted', text: who || (isAdmin() ? 'Belum ada' : '–') }),
        isAdmin() ? el('button', { type: 'button', className: 'btn btn-ghost btn-small', text: 'Atur', 'aria-label': 'Atur trainer ' + t.name,
          on: { click: function () { openTrainerPicker(t, this); } } }) : null
      ]);
      body.appendChild(el('tr', { className: editable || isAdmin() ? '' : 'is-ro-row' }, [
        el('td', { className: 'muted', text: t.id }),
        el('td', null, [el('strong', { text: t.name }), !isAdmin() && editable ? el('span', { className: 'pill is-mine', text: 'Training saya' }) : null]),
        el('td', { className: 'muted', text: period(t) }),
        el('td', { text: String(counts[t.id] || 0) }),
        trainerCell,
        el('td', null, [editable ? sel : el('span', { className: 'muted', text: t.status })]),
        el('td', null, [el('a', { className: 'btn btn-ghost btn-small', href: '#report', text: 'Lihat report', 'aria-label': 'Lihat report ' + t.name,
          on: { click: function () { pickTraining(t.id); } } })])
      ]));
    });
  }

  /* Pilih trainer untuk satu training (Admin). */
  var pickerFor = null, pickerFocus = null;
  function openTrainerPicker(t, origin) {
    pickerFor = t;
    pickerFocus = origin;
    $('tp-title').textContent = 'Trainer ' + t.name;
    var list = $('tp-list');
    list.textContent = '';
    var trainers = (data.staff || []).filter(function (a) { return a.role !== 'Admin'; });
    if (!trainers.length) list.appendChild(el('li', { className: 'muted', text: 'Belum ada akun Trainer. Tambahkan dulu di menu Akun.' }));
    trainers.forEach(function (a) {
      var cb = el('input', { type: 'checkbox', value: a.username });
      cb.checked = (t.trainers || []).indexOf(a.username) > -1;
      list.appendChild(el('li', null, [el('label', { className: 'check' }, [cb, el('span', null, [el('b', { text: a.name }), el('span', { className: 'muted', text: ' ' + a.username })])])]));
    });
    App.setMsg($('tp-error'), '');
    $('tp-save').disabled = !trainers.length;
    $('drawer-scrim').hidden = false;
    $('trainer-picker').hidden = false;
    requestAnimationFrame(function () { $('trainer-picker').classList.add('is-open'); });
    var first = list.querySelector('input');
    (first || $('tp-close')).focus();
  }
  function closeTrainerPicker() {
    if ($('trainer-picker').hidden) return;
    $('trainer-picker').classList.remove('is-open');
    $('trainer-picker').hidden = true;
    if ($('drawer').hidden) $('drawer-scrim').hidden = true;
    pickerFor = null;
    if (pickerFocus && document.body.contains(pickerFocus)) pickerFocus.focus();
  }
  $('tp-close').addEventListener('click', closeTrainerPicker);
  $('drawer-scrim').addEventListener('click', closeTrainerPicker);
  document.addEventListener('keydown', function (ev) { if (ev.key === 'Escape') closeTrainerPicker(); });
  $('tp-save').addEventListener('click', async function () {
    if (!pickerFor) return;
    var picked = Array.prototype.filter.call($('tp-list').querySelectorAll('input'), function (x) { return x.checked; }).map(function (x) { return x.value; });
    var b = this;
    b.disabled = true;
    try {
      await call('setTrainingTrainers', { id: pickerFor.id, trainers: picked });
      toast(picked.length ? 'Trainer ' + pickerFor.name + ': ' + picked.map(staffName).join(', ') + '.' : pickerFor.name + ' sekarang tanpa trainer; hanya Admin yang bisa mengubahnya.');
      closeTrainerPicker();
      await load(true);
    } catch (e) { App.setMsg($('tp-error'), e.message); } finally { b.disabled = false; }
  });

  function period(t) {
    if (t.start && t.end) return shortDate(t.start) + ' – ' + shortDate(t.end);
    return t.start ? 'Mulai ' + shortDate(t.start) : t.end ? 'Sampai ' + shortDate(t.end) : '–';
  }

  function shortDate(ymd) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(ymd || '');
    if (!m) return ymd || '';
    var bln = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
    return (+m[3]) + ' ' + bln[+m[2] - 1] + ' ' + m[1];
  }

  /* ---------- Materi & file ---------- */

  function trainingLabel(id) {
    if (!id) return 'Umum (semua training)';
    var t = trainingById(id);
    return t ? t.name : id;
  }

  function renderUploaderOptions() {
    var sel = $('u-training');
    var keep = sel.dataset.touched ? sel.value : (state.training || '');
    sel.textContent = '';
    sel.appendChild(el('option', { value: '', text: 'Umum (semua training)' }));
    data.trainings.forEach(function (t) { if (canEdit(t.id)) sel.appendChild(el('option', { value: t.id, text: t.name + (t.active ? '' : ' (ditutup)') })); });
    sel.value = trainingById(keep) && canEdit(keep) ? keep : '';
    $('sync-drive').hidden = !isAdmin();
    var cat = $('u-category');
    if (!cat.options.length) data.categories.forEach(function (c) { cat.appendChild(el('option', { value: c, text: c })); });
    $('u-limit').textContent = 'Maksimal ' + data.maxUploadMb + ' MB per file. Bisa beberapa file sekaligus.';
    renderFolderList();
  }

  /** Nama folder yang sudah dipakai, untuk training tertentu (atau semua kalau tid undefined). */
  function folderNames(tid) {
    var seen = {}, out = [];
    data.materials.forEach(function (m) {
      if (!m.folder || seen[m.folder]) return;
      if (tid !== undefined && m.trainingId !== tid && m.trainingId !== '') return;
      seen[m.folder] = true;
      out.push(m.folder);
    });
    return out.sort(App.naturalCompare);
  }

  function renderFolderList() {
    var dl = $('u-folder-list');
    dl.textContent = '';
    folderNames($('u-training').value).forEach(function (f) { dl.appendChild(el('option', { value: f })); });
  }

  function renderMateri() {
    var body = $('materi-body');
    body.textContent = '';
    var sel = state.training;
    var all = data.materials.filter(function (m) { return !sel || m.trainingId === sel || m.trainingId === ''; });
    renderFolderFilter(all);
    var q = state.matSearch.trim().toLowerCase();
    var ff = state.matFolder;
    var rows = all.filter(function (m) {
      if (ff === NO_FOLDER ? m.folder : ff && m.folder !== ff) return false;
      return !q || (m.title + ' ' + m.fileName + ' ' + m.category + ' ' + (m.folder || '')).toLowerCase().indexOf(q) > -1;
    });
    // Urut per folder (alami, "Hari 2" sebelum "Hari 10"); materi tanpa folder di akhir.
    rows = rows.map(function (m, i) { return { m: m, i: i }; }).sort(function (a, b) {
      var x = a.m.folder || '', y = b.m.folder || '';
      if (x !== y) { if (!x) return 1; if (!y) return -1; return App.naturalCompare(x, y); }
      return a.i - b.i;
    }).map(function (o) { return o.m; });
    var visibleIds = {};
    rows.forEach(function (m) { visibleIds[m.id] = true; });
    Object.keys(state.matPick).forEach(function (id) { if (!visibleIds[id]) delete state.matPick[id]; });
    updatePickUi(rows);
    var shared = all.filter(function (m) { return m.visible; }).length;
    $('materi-note').textContent = q
      ? rows.length + ' dari ' + all.length + ' materi cocok dengan pencarian.'
      : all.length + ' materi' + (sel ? ' untuk training ini dan materi umum' : '') + ', ' + shared + ' bisa diunduh peserta.';
    if (!rows.length) {
      body.appendChild(el('tr', { className: 'empty-row' }, [el('td', { colspan: '8', text: q || ff ? 'Tidak ada materi yang cocok.' : 'Belum ada materi. Tarik file ke kotak di atas untuk mulai.' })]));
      return;
    }
    rows.forEach(function (m) {
      var box = el('input', {
        type: 'checkbox', 'aria-label': 'Peserta bisa mengunduh ' + m.title,
        on: { change: async function () {
          var cb = this;
          cb.disabled = true;
          try {
            await call('setMaterialVisible', { id: m.id, visible: cb.checked });
            m.visible = cb.checked;
            toast(cb.checked ? '"' + m.title + '" sekarang bisa diunduh peserta.' : '"' + m.title + '" disembunyikan dari peserta.');
            renderMateri();
          } catch (e) {
            cb.checked = !cb.checked;
            toast(e.message, true);
          } finally { cb.disabled = false; }
        } }
      });
      box.checked = m.visible;
      if (!m.canEdit) { box.disabled = true; box.title = 'Hanya trainer training ini atau pengunggahnya yang bisa mengubah.'; }
      var open = App.safeUrl(m.viewUrl);
      var sub = [m.kind === 'Link' ? m.viewUrl : m.fileName, App.fileSize(m.size)].filter(Boolean).join(', ');
      var pick = el('input', {
        type: 'checkbox', 'aria-label': 'Pilih ' + m.title,
        on: { change: function () { if (this.checked) state.matPick[m.id] = true; else delete state.matPick[m.id]; updatePickUi(rows); } }
      });
      pick.checked = !!state.matPick[m.id];
      if (!m.canEdit) { pick.disabled = true; pick.title = 'Hanya trainer training ini atau pengunggahnya yang bisa memindahkan.'; }
      body.appendChild(el('tr', null, [
        el('td', { className: 'col-pick' }, [pick]),
        el('td', null, [el('div', { className: 'mat-cell' }, [
          el('span', { className: 'ftag' + (m.kind === 'Link' ? ' is-link' : ''), text: App.fileTag(m), 'aria-hidden': 'true' }),
          el('div', null, [el('strong', { text: m.title }), el('span', { className: 'sub', text: sub }), m.description ? el('span', { className: 'sub', text: m.description }) : null])
        ])]),
        el('td', null, [m.folder ? el('span', { className: 'folder-tag', text: m.folder }) : el('span', { className: 'muted', text: '–' })]),
        el('td', { className: 'muted', text: trainingLabel(m.trainingId) }),
        el('td', { text: m.category }),
        el('td', { className: 'muted', text: shortDate(m.uploadedAt) }),
        el('td', null, [el('label', { className: 'check' }, [box, m.visible ? 'Ya' : 'Hanya trainer'])]),
        el('td', null, [el('div', { className: 'actions' }, [
          open ? el('a', { className: 'btn btn-ghost btn-small', href: open, target: '_blank', rel: 'noopener', text: 'Buka', 'aria-label': 'Buka ' + m.title }) : null,
          m.canEdit ? el('button', { className: 'btn btn-ghost btn-small btn-danger-text', type: 'button', text: 'Hapus', 'aria-label': 'Hapus ' + m.title, on: { click: function () { removeMaterial(m, this); } } }) : null
        ])])
      ]));
    });
  }

  function renderFolderFilter(all) {
    var sel = $('materi-folder');
    var names = [];
    all.forEach(function (m) { if (m.folder && names.indexOf(m.folder) < 0) names.push(m.folder); });
    names.sort(App.naturalCompare);
    if (state.matFolder && state.matFolder !== NO_FOLDER && names.indexOf(state.matFolder) < 0) state.matFolder = '';
    sel.textContent = '';
    sel.appendChild(el('option', { value: '', text: 'Semua folder' }));
    names.forEach(function (n) { sel.appendChild(el('option', { value: n, text: n })); });
    sel.appendChild(el('option', { value: NO_FOLDER, text: 'Tanpa folder' }));
    sel.value = state.matFolder;
  }

  function updatePickUi(rows) {
    var editable = rows.filter(function (m) { return m.canEdit; });
    var n = Object.keys(state.matPick).length;
    var btn = $('mat-move');
    btn.disabled = !n;
    btn.textContent = n ? 'Pindahkan ' + n + ' ke folder' : 'Pindahkan ke folder';
    var all = $('mat-pick-all');
    all.disabled = !editable.length;
    all.checked = !!editable.length && editable.every(function (m) { return state.matPick[m.id]; });
    all.indeterminate = !all.checked && n > 0;
    all.onchange = function () {
      var on = this.checked;
      editable.forEach(function (m) { if (on) state.matPick[m.id] = true; else delete state.matPick[m.id]; });
      renderMateri();
    };
  }

  async function moveToFolder() {
    var ids = Object.keys(state.matPick);
    if (!ids.length) return;
    var suggest = folderNames(state.training || undefined);
    var hint = suggest.length ? '\nFolder yang sudah ada: ' + suggest.join(', ') : '';
    var name = window.prompt('Pindahkan ' + ids.length + ' materi ke folder apa? Kosongkan untuk mengeluarkan dari folder.' + hint, state.matFolder && state.matFolder !== NO_FOLDER ? state.matFolder : '');
    if (name === null) return;
    var btn = $('mat-move');
    btn.disabled = true;
    try {
      var res = await call('setMaterialFolder', { ids: ids, folder: name });
      data.materials.forEach(function (m) { if (state.matPick[m.id]) m.folder = res.folder; });
      state.matPick = {};
      toast(res.folder ? ids.length + ' materi dipindahkan ke folder "' + res.folder + '".' : ids.length + ' materi dikeluarkan dari folder.');
      renderFolderList();
      renderMateri();
    } catch (e) {
      toast(e.message, true);
      btn.disabled = false;
    }
  }

  async function removeMaterial(m, btn) {
    var msg = m.kind === 'Link'
      ? 'Hapus link "' + m.title + '" dari daftar materi?'
      : 'Hapus "' + m.title + '"? File di Google Drive dipindahkan ke Sampah dan masih bisa dipulihkan selama 30 hari.';
    if (!window.confirm(msg)) return;
    btn.disabled = true;
    try {
      await call('deleteMaterial', { id: m.id });
      toast('"' + m.title + '" dihapus.');
      await load(true);
    } catch (e) {
      btn.disabled = false;
      toast(e.message, true);
    }
  }

  function uploadMeta() {
    return {
      trainingId: $('u-training').value,
      folder: $('u-folder').value,
      category: $('u-category').value,
      description: $('u-desc').value,
      visible: $('u-visible').checked && $('u-category').value !== 'Dokumen internal'
    };
  }

  function queueFiles(fileList) {
    var limit = (data ? data.maxUploadMb : 20) * 1024 * 1024;
    if (!uploading) {
      Array.prototype.slice.call($('queue').children).forEach(function (li) { if (li.className !== '') li.remove(); });
    }
    Array.prototype.forEach.call(fileList, function (f) {
      var item = el('li', null, [el('span', { className: 'q-name', text: f.name }), el('span', { className: 'q-state', text: 'Menunggu' })]);
      $('queue').appendChild(item);
      if (f.size > limit) {
        setQueueState(item, 'error', 'Lebih dari ' + data.maxUploadMb + ' MB. Taruh di folder Drive, lalu tekan "Ambil dari folder Drive".');
        return;
      }
      if (!f.size) { setQueueState(item, 'error', 'File kosong.'); return; }
      pendingFiles.push({ file: f, item: item, meta: uploadMeta() });
    });
    runQueue();
  }

  function setQueueState(item, kind, text) {
    item.className = kind === 'done' ? 'is-done' : kind === 'error' ? 'is-error' : '';
    item.querySelector('.q-state').textContent = text;
  }

  function readBase64(file) {
    return new Promise(function (resolve, reject) {
      var r = new FileReader();
      r.onload = function () { resolve(String(r.result).split(',')[1] || ''); };
      r.onerror = function () { reject(new Error('File tidak bisa dibaca dari komputer.')); };
      r.readAsDataURL(file);
    });
  }

  async function runQueue() {
    if (uploading) return;
    uploading = true;
    var done = 0;
    var warning = '';
    while (pendingFiles.length) {
      var job = pendingFiles.shift();
      setQueueState(job.item, '', 'Mengunggah…');
      try {
        var b64 = await readBase64(job.file);
        var res = await call('upload', Object.assign({ fileName: job.file.name, mimeType: job.file.type || 'application/octet-stream', data: b64 }, job.meta));
        setQueueState(job.item, 'done', res.warning ? 'Tersimpan, belum dibagikan' : 'Selesai, ' + App.fileSize(job.file.size));
        if (res.warning) warning = res.warning;
        done++;
      } catch (e) {
        setQueueState(job.item, 'error', e.message);
      }
    }
    uploading = false;
    $('u-files').value = '';
    if (done) {
      await load(true);
      if (warning) toast(warning, true);
      else toast(done + ' file berhasil diunggah.');
    }
  }

  /* ---------- QR & proyektor ---------- */

  function participantUrl() {
    return new URL('./', window.location.href).href + '?k=' + encodeURIComponent(data.code);
  }

  function qrSvg(text) {
    var qr = new QRLib.QRCode(-1, QRLib.QRErrorCorrectLevel.M);
    qr.addData(text);
    qr.make();
    var n = qr.getModuleCount(), q = 4, size = n + q * 2, d = '';
    for (var r = 0; r < n; r++) {
      for (var c = 0; c < n; c++) {
        if (qr.isDark(r, c)) d += 'M' + (c + q) + ' ' + (r + q) + 'h1v1h-1z';
      }
    }
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + size + ' ' + size + '" shape-rendering="crispEdges" role="img" aria-label="QR code halaman peserta">' +
      '<rect width="' + size + '" height="' + size + '" fill="#FFFFFF"/><path d="' + d + '" fill="#1B2A33"/></svg>';
  }

  function renderQr() {
    var url = participantUrl();
    $('code').textContent = data.code;
    $('pj-code').textContent = data.code;
    $('require-code').checked = data.requireCode;
    $('share-link').value = url;
    if (url === lastQrUrl) return;
    lastQrUrl = url;
    var svg = qrSvg(url); // SVG dibangun dari angka saja, bukan dari data pengguna
    $('qr').innerHTML = svg;
    $('pj-qr').innerHTML = svg;
  }

  function updateProjector(people, counts) {
    var t = state.training ? trainingById(state.training) : null;
    $('pj-training').textContent = t ? t.name : 'Semua training yang dibuka';
    $('pj-count').textContent = data.date === data.today
      ? (counts.in + counts.out) + ' dari ' + people.length + ' peserta sudah check-in'
      : 'Pilih tanggal hari ini untuk melihat jumlah yang hadir';
  }

  function openProjector() {
    if (!data) return;
    closeRail();
    if (data.date !== data.today) { state.date = ''; load(); }
    lastFocus = document.activeElement;
    $('projector').hidden = false;
    $('close-projector').focus();
    try { if (document.documentElement.requestFullscreen) document.documentElement.requestFullscreen().catch(function () {}); } catch (e) {}
  }

  function closeProjector() {
    if ($('projector').hidden) return;
    $('projector').hidden = true;
    try { if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(function () {}); } catch (e) {}
    if (lastFocus) lastFocus.focus();
  }

  /* ---------- Event ---------- */

  $('f-training').addEventListener('change', function () {
    state.training = this.value;
    App.local.set(KEY_TRAINING, this.value);
    $('u-training').dataset.touched = '';
    render();
  });

  function pickTraining(id) {
    state.training = id;
    App.local.set(KEY_TRAINING, id);
    $('u-training').dataset.touched = '';
    if (data) render();
  }
  $('f-date').addEventListener('change', function () {
    state.date = this.value && this.value !== data.today ? this.value : '';
    load();
  });
  $('logout').addEventListener('click', function () { logout(''); });
  $('open-projector').addEventListener('click', openProjector);
  $('close-projector').addEventListener('click', closeProjector);
  document.addEventListener('keydown', function (ev) {
    if (ev.key !== 'Escape') return;
    if (!$('drawer').hidden) closeDrawer();
    else if (!$('projector').hidden) closeProjector();
    else closeRail();
  });

  $('copy-link').addEventListener('click', async function () {
    var input = $('share-link');
    if (!input.value) return;
    try {
      await navigator.clipboard.writeText(input.value);
      toast('Link peserta disalin.');
    } catch (e) {
      input.select();
      var ok = false;
      try { ok = document.execCommand('copy'); } catch (e2) {}
      toast(ok ? 'Link peserta disalin.' : 'Link sudah dipilih. Tekan Ctrl+C untuk menyalin.');
    }
  });

  $('require-code').addEventListener('change', async function () {
    var cb = this;
    cb.disabled = true;
    try {
      await call('setRequireCode', { on: cb.checked });
      data.requireCode = cb.checked;
      toast(cb.checked ? 'Peserta wajib memasukkan kode harian.' : 'Kode harian dimatikan. Peserta bisa absen tanpa kode.');
    } catch (e) {
      cb.checked = !cb.checked;
      toast(e.message, true);
    } finally { cb.disabled = false; }
  });

  $('hadir-search').addEventListener('input', function () { state.hadirSearch = this.value; if (data) render(); });
  $('kontak-search').addEventListener('input', function () { state.search = this.value; if (data) renderKontak(); });
  $('materi-search').addEventListener('input', function () { state.matSearch = this.value; if (data) renderMateri(); });

  $('u-training').addEventListener('change', function () { this.dataset.touched = '1'; if (data) renderFolderList(); });
  $('materi-folder').addEventListener('change', function () { state.matFolder = this.value; state.matPick = {}; if (data) renderMateri(); });
  $('mat-move').addEventListener('click', moveToFolder);
  $('u-category').addEventListener('change', function () {
    var internal = this.value === 'Dokumen internal';
    $('u-visible').disabled = internal;
    if (internal) $('u-visible').checked = false;
  });
  $('u-files').addEventListener('change', function () { if (this.files.length) queueFiles(this.files); });
  var dz = $('dropzone');
  ['dragenter', 'dragover'].forEach(function (ev) { dz.addEventListener(ev, function (e) { e.preventDefault(); dz.classList.add('is-over'); }); });
  ['dragleave', 'drop'].forEach(function (ev) { dz.addEventListener(ev, function (e) { e.preventDefault(); dz.classList.remove('is-over'); }); });
  dz.addEventListener('drop', function (e) { if (e.dataTransfer && e.dataTransfer.files.length) queueFiles(e.dataTransfer.files); });

  $('link-form').addEventListener('submit', async function (ev) {
    ev.preventDefault();
    var title = $('l-title').value.trim();
    var url = $('l-url').value.trim();
    if (!title || !url) { toast('Isi judul dan alamat link.', true); (title ? $('l-url') : $('l-title')).focus(); return; }
    $('l-submit').disabled = true;
    try {
      await call('addLink', Object.assign({ title: title, url: url }, uploadMeta()));
      this.reset();
      toast('Link "' + title + '" ditambahkan.');
      await load(true);
    } catch (e) {
      toast(e.message, true);
    } finally { $('l-submit').disabled = false; }
  });

  $('sync-drive').addEventListener('click', async function () {
    var b = this;
    b.disabled = true;
    b.textContent = 'Memeriksa folder…';
    try {
      var res = await call('syncDrive');
      toast(res.added
        ? res.added + ' file baru ditambahkan. Statusnya "Hanya trainer"; centang kalau peserta boleh mengunduh.'
        : 'Tidak ada file baru di folder Drive.');
      if (res.added) await load(true);
    } catch (e) {
      toast(e.message, true);
    } finally {
      b.disabled = false;
      b.textContent = 'Ambil dari folder Drive';
    }
  });

  $('add-training').addEventListener('submit', async function (ev) {
    ev.preventDefault();
    var form = { name: $('t-name').value, start: $('t-start').value, end: $('t-end').value };
    if (form.name.trim().length < 3) { toast('Isi nama training minimal 3 huruf.', true); $('t-name').focus(); return; }
    $('t-submit').disabled = true;
    try {
      var t = await call('addTraining', { form: form });
      this.reset();
      state.training = t.id;
      App.local.set(KEY_TRAINING, t.id);
      toast(t.name + ' ditambahkan dan langsung dibuka untuk peserta.');
      await load(true);
    } catch (e) {
      toast(e.message, true);
    } finally { $('t-submit').disabled = false; }
  });

  /* ---------- Report ---------- */

  async function loadReport() {
    var id = state.training;
    var hint = $('report-hint');
    var pick = $('report-pick');
    pick.textContent = '';
    if (!id) {
      report = null;
      $('report').hidden = true;
      $('report-actions').hidden = true;
      $('report-edit').hidden = true;
      App.setMsg(hint, data.trainings.length ? 'Pilih training yang mau dibuatkan report:' : 'Belum ada training. Tambahkan dulu di menu Training.');
      data.trainings.slice().sort(function (a, b) { return a.active - b.active; }).forEach(function (t) {
        pick.appendChild(el('button', { type: 'button', className: 'chip', on: { click: function () { pickTraining(t.id); } } }, [
          el('span', { className: 'led' + (t.active ? ' on' : ''), 'aria-hidden': 'true' }), t.name + ' ', el('b', { text: t.active ? 'Berjalan' : 'Selesai' })
        ]));
      });
      return;
    }
    App.setMsg(hint, 'Menyusun report…');
    try {
      var r = await call('report', { trainingId: id });
      if (state.training !== id) return;
      report = r;
      renderReport();
    } catch (e) {
      App.setMsg(hint, e.message);
    }
  }

  function renderReport() {
    var r = report, t = r.training;
    App.setMsg($('report-hint'), t.status === 'Selesai'
      ? 'Training ini sudah selesai. Lengkapi catatan dan foto, lalu cetak atau simpan sebagai PDF.'
      : 'Training ini masih berjalan. Report-nya terus bertambah setiap hari.');
    var editable = canEdit(t.id);
    $('report-actions').hidden = false;
    $('report-doc').hidden = !editable;
    $('report-edit').hidden = !editable;
    var link = $('report-doc-link');
    var docUrl = App.safeUrl(t.reportUrl);
    link.hidden = !docUrl;
    if (docUrl) link.href = docUrl;
    if (document.activeElement !== $('report-notes')) $('report-notes').value = t.notes || '';

    var box = $('report');
    box.textContent = '';
    box.hidden = false;
    var sum = r.summary;
    box.appendChild(el('header', { className: 'r-head' }, [
      el('p', { className: 'r-kicker', text: (window.ABSENSI_CONFIG && window.ABSENSI_CONFIG.appName) || 'Report training' }),
      el('h2', { text: t.name }),
      el('p', { className: 'r-meta' }, [
        el('span', { text: periodLong(t) }),
        el('span', { className: 'pill' + (t.status === 'Berjalan' ? ' is-run' : '') }, [el('span', { className: 'led' + (t.status === 'Berjalan' ? ' on' : ''), 'aria-hidden': 'true' }), t.status])
      ])
    ]));
    box.appendChild(el('dl', { className: 'r-facts' }, [
      fact('Peserta', String(sum.participants)),
      fact('Hari training', sum.elapsedDays < sum.days ? sum.elapsedDays + '/' + sum.days : String(sum.days)),
      fact('Rata-rata hadir', String(sum.attendanceRate).replace('.', ',') + '%'),
      fact('Hadir penuh', String(sum.fullAttendance))
    ]));

    if (t.notes) {
      box.appendChild(el('section', { className: 'r-section r-notes' }, [el('h3', { text: 'Catatan trainer' })]
        .concat(t.notes.split('\n').filter(Boolean).map(function (line) { return el('p', { text: line }); }))));
    }

    var sec = el('section', { className: 'r-section' }, [el('h3', { text: 'Rekap kehadiran' })]);
    if (!r.rows.length) sec.appendChild(el('p', { className: 'muted', text: 'Belum ada peserta terdaftar di training ini.' }));
    else sec.appendChild(el('div', { className: 'r-table-wrap' }, [attendanceTable(r)]));
    box.appendChild(sec);

    if (r.quiz) box.appendChild(quizSection(r.quiz));
    if (r.evaluation) box.appendChild(evalSection(r.evaluation));

    var ph = el('section', { className: 'r-section' }, [el('h3', { text: 'Foto kegiatan' })]);
    if (!r.photos.length) {
      ph.appendChild(el('p', { className: 'muted', text: 'Belum ada foto. Tambahkan lewat kotak Foto kegiatan di atas.' }));
    } else {
      var grid = el('div', { className: 'r-photos' });
      r.photos.forEach(function (p) {
        var holder = el('div', { className: 'r-img', text: 'Memuat foto…' });
        grid.appendChild(el('figure', { className: 'r-photo' }, [holder, el('figcaption', { text: p.title + (p.description ? ': ' + p.description : '') })]));
        loadPhoto(p.id, holder, p.title);
      });
      ph.appendChild(grid);
    }
    box.appendChild(ph);

    if (r.materials.length) {
      box.appendChild(el('section', { className: 'r-section' }, [
        el('h3', { text: 'Materi yang dibagikan' }),
        el('ul', { className: 'r-mats' }, r.materials.map(function (m) {
          return el('li', { text: m.title + ' (' + m.category + (m.kind === 'Link' ? ', link' : '') + (m.visible ? '' : ', hanya trainer') + ')' });
        }))
      ]));
    }
    box.appendChild(el('p', { className: 'r-foot', text: 'Dibuat dari dashboard oleh ' + (me ? me.name : 'trainer') + ' pada ' + r.generatedAt.replace(' ', ' pukul ') + '.' }));
  }

  function fact(label, value) { return el('div', null, [el('dt', { text: label }), el('dd', { text: value })]); }

  function num(n) { return n === null || n === undefined ? '–' : String(n).replace('.', ','); }

  /** Pre-test vs post-test: angka ringkas, lalu per peserta dengan garis perubahan nilai 0–100. */
  function quizSection(q) {
    var sec = el('section', { className: 'r-section r-quiz' }, [el('h3', { text: 'Pre-test dan post-test' })]);
    var line = [q.pre ? 'Pre-test memakai set ' + q.pre.set + ' (' + q.pre.count + ' soal, ' + shortDate(q.pre.date) + ').' : 'Pre-test belum dilaksanakan.',
      q.post ? 'Post-test memakai set ' + q.post.set + ' (' + q.post.count + ' soal, ' + shortDate(q.post.date) + ').' : 'Post-test belum dilaksanakan.'];
    sec.appendChild(el('p', { className: 'muted', text: line.join(' ') }));
    sec.appendChild(el('dl', { className: 'r-facts' }, [
      fact('Rata-rata pre-test', q.pre ? num(q.pre.avg) : '–'),
      fact('Rata-rata post-test', q.post ? num(q.post.avg) : '–'),
      fact('Kenaikan rata-rata', q.both ? (q.gain > 0 ? '+' : '') + num(q.gain) : '–'),
      fact('Nilai naik', q.both ? q.improved + '/' + q.both : '–')
    ]));
    var body = el('tbody');
    q.rows.forEach(function (row, i) {
      var d = row.delta;
      body.appendChild(el('tr', null, [
        el('td', { text: String(i + 1) }),
        el('td', { className: 'r-name', text: row.name }),
        el('td', { className: 'r-office', text: row.office }),
        el('td', { text: num(row.pre) }),
        el('td', { text: num(row.post) }),
        el('td', { className: d === null ? '' : d > 0 ? 'r-up' : d < 0 ? 'r-down' : '', text: d === null ? '–' : (d > 0 ? '+' : '') + d }),
        el('td', { className: 'r-track-cell' }, [scoreTrack(row.pre, row.post)])
      ]));
    });
    sec.appendChild(el('div', { className: 'r-table-wrap' }, [el('table', { className: 'r-table r-quiz-table' }, [
      el('thead', null, [el('tr', null, ['No', 'Nama', 'Kantor asal', 'Pre', 'Post', 'Selisih', 'Perubahan 0–100'].map(function (h) { return el('th', { text: h }); }))]),
      body
    ])]));
    return sec;
  }

  /** Evaluasi di report: angka per bagian, rata-rata per pertanyaan dengan sebaran, lalu komentar. */
  function evalSection(ev) {
    var f2 = function (n) { return n === null || n === undefined ? '–' : n.toFixed(2).replace('.', ','); };
    var sec = el('section', { className: 'r-section r-eval' }, [el('h3', { text: 'Evaluasi pelatihan' })]);
    var certs = report && report.certificates && report.certificates.issued;
    sec.appendChild(el('p', { className: 'muted', text: 'Diisi oleh ' + ev.respondents + ' dari ' + ev.participants + ' peserta. Skala 1 (sangat tidak setuju) sampai 5 (sangat setuju).' + (certs ? ' Sertifikat sudah terbit untuk ' + certs + ' peserta.' : '') }));
    var facts = [fact('Rata-rata keseluruhan', f2(ev.overall))];
    ev.sections.forEach(function (s) { facts.push(fact(s.section, f2(s.avg))); });
    sec.appendChild(el('dl', { className: 'r-facts' }, facts));
    var body = el('tbody');
    ev.questions.forEach(function (q) {
      if (q.avg === null) return;
      body.appendChild(el('tr', null, [
        el('td', { className: 'r-office', text: q.section }),
        el('td', { className: 'r-name', text: q.text }),
        el('td', { text: f2(q.avg) }),
        el('td', { className: 'r-track-cell' }, [App.likertBar(q.dist, ev.scale, true)])
      ]));
    });
    sec.appendChild(el('div', { className: 'r-table-wrap' }, [el('table', { className: 'r-table r-eval-table' }, [
      el('thead', null, [el('tr', null, ['Bagian', 'Pertanyaan', 'Rata-rata', 'Sebaran 1–5'].map(function (h) { return el('th', { text: h }); }))]),
      body
    ])]));
    ev.questions.forEach(function (q) {
      if (q.choices.length) {
        sec.appendChild(el('h4', { text: q.text }));
        sec.appendChild(el('ul', { className: 'r-comments' }, q.choices.map(function (c) { return el('li', { text: c.option + ': ' + c.count + ' orang' }); })));
      }
      if (q.texts.length) {
        sec.appendChild(el('h4', { text: q.text }));
        sec.appendChild(el('ul', { className: 'r-comments' }, q.texts.map(function (x) {
          return el('li', null, [el('q', { text: x.text }), el('span', { className: 'muted', text: ' ' + x.name })]);
        })));
      }
    });
    return sec;
  }

  function scoreTrack(pre, post) {
    var track = el('span', { className: 'r-track', 'aria-hidden': 'true' });
    if (pre !== null && post !== null) {
      var lo = Math.min(pre, post), hi = Math.max(pre, post);
      track.appendChild(el('span', { className: 'r-span' + (post < pre ? ' is-down' : ''), style: 'left:' + lo + '%;width:' + (hi - lo) + '%' }));
    }
    if (pre !== null) track.appendChild(el('span', { className: 'r-dot is-pre', style: 'left:' + pre + '%' }));
    if (post !== null) track.appendChild(el('span', { className: 'r-dot is-post', style: 'left:' + post + '%' }));
    return track;
  }

  function periodLong(t) {
    if (t.start && t.end) return shortDate(t.start) + ' – ' + shortDate(t.end);
    return t.start ? 'Mulai ' + shortDate(t.start) : 'Tanpa tanggal';
  }

  function attendanceTable(r) {
    var head = el('tr', null, [el('th', { text: 'No' }), el('th', { text: 'Nama' })]
      .concat(r.days.map(function (d) { return el('th', { title: d.dateLabel }, [d.label, el('small', { text: shortDate(d.date).replace(/ \d{4}$/, '') })]); }))
      .concat([el('th', { text: 'Hadir' })]));
    var rows = r.rows.map(function (row, i) {
      return el('tr', null, [el('td', { text: String(i + 1) }), el('td', { className: 'r-name' }, [row.name, el('small', { text: row.office })])]
        .concat(row.days.map(function (c, j) {
          if (c) return el('td', { className: 'r-yes', title: r.days[j].dateLabel }, ['✓', el('small', { text: c.in + (c.out ? '–' + c.out : '') })]);
          return el('td', { className: 'r-no', text: r.days[j].date > r.today ? '' : '–' });
        }))
        .concat([el('td', { text: row.present + '/' + r.summary.elapsedDays })]));
    });
    var foot = el('tr', null, [el('td', { colspan: '2', text: 'Jumlah hadir' })]
      .concat(r.perDay.map(function (n, j) { return el('td', { text: r.days[j].date > r.today ? '' : String(n) }); }))
      .concat([el('td', { text: '' })]));
    return el('table', { className: 'r-table' }, [el('thead', null, [head]), el('tbody', null, rows), el('tfoot', null, [foot])]);
  }

  async function loadPhoto(id, holder, title) {
    try {
      if (!photoCache[id]) {
        var res = await call('photo', { id: id });
        photoCache[id] = 'data:' + res.mimeType + ';base64,' + res.data;
      }
      holder.textContent = '';
      holder.appendChild(el('img', { src: photoCache[id], alt: title }));
    } catch (e) {
      holder.textContent = e.message;
    }
  }

  $('report-print').addEventListener('click', function () { window.print(); });

  $('report-doc').addEventListener('click', async function () {
    if (!report) return;
    var b = this;
    b.disabled = true;
    b.textContent = 'Membuat dokumen…';
    try {
      var res = await call('reportDoc', { trainingId: report.training.id });
      report.training.reportUrl = res.url;
      var link = $('report-doc-link');
      link.href = res.url;
      link.hidden = false;
      toast('Google Docs "' + res.name + '" dibuat di folder training di Google Drive.');
    } catch (e) {
      toast(e.message, true);
    } finally {
      b.disabled = false;
      b.textContent = 'Buat Google Docs';
    }
  });

  $('notes-save').addEventListener('click', async function () {
    if (!report) return;
    var b = this;
    b.disabled = true;
    try {
      var res = await call('saveTrainingNotes', { id: report.training.id, notes: $('report-notes').value });
      report.training.notes = res.notes;
      renderReport();
      toast('Catatan trainer disimpan.');
    } catch (e) {
      toast(e.message, true);
    } finally { b.disabled = false; }
  });

  /** Memperkecil foto di browser (maks 1600 px, JPEG) supaya unggah cepat dan hemat Drive. */
  function compressImage(file) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () {
        var max = 1600, w = img.naturalWidth, h = img.naturalHeight;
        var k = Math.min(1, max / Math.max(w, h));
        var c = document.createElement('canvas');
        c.width = Math.round(w * k);
        c.height = Math.round(h * k);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        resolve(c.toDataURL('image/jpeg', 0.82).split(',')[1]);
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('File ini bukan foto yang bisa dibaca.')); };
      img.src = url;
    });
  }

  $('photo-files').addEventListener('change', async function () {
    var input = this;
    var files = Array.prototype.slice.call(input.files);
    if (!files.length || !report) return;
    var tid = report.training.id;
    var list = $('photo-queue');
    list.textContent = '';
    var done = 0;
    for (var i = 0; i < files.length; i++) {
      var f = files[i];
      var item = el('li', null, [el('span', { className: 'q-name', text: f.name }), el('span', { className: 'q-state', text: 'Memperkecil…' })]);
      list.appendChild(item);
      try {
        var b64 = await compressImage(f);
        setQueueState(item, '', 'Mengunggah…');
        var name = f.name.replace(/\.[^.]+$/, '') + '.jpg';
        await call('upload', { fileName: name, mimeType: 'image/jpeg', data: b64, trainingId: tid, category: 'Foto kegiatan', title: f.name.replace(/\.[^.]+$/, ''), visible: false });
        setQueueState(item, 'done', 'Selesai, ' + App.fileSize(Math.round(b64.length * 3 / 4)));
        done++;
      } catch (e) {
        setQueueState(item, 'error', e.message);
      }
    }
    input.value = '';
    if (done) {
      toast(done + ' foto ditambahkan ke report.');
      await load(true);
      if (state.training === tid) loadReport();
    }
  });

  /* ---------- Akun ---------- */

  async function renderAkun() {
    if (!me) return;
    $('me-line').textContent = 'Masuk sebagai ' + me.name + ' (' + me.username + '), peran ' + me.role + '.';
    var isAdmin = me.role === 'Admin';
    $('acc-add-card').hidden = !isAdmin;
    $('acc-table').hidden = !isAdmin;
    if (!isAdmin) { $('n-akun').textContent = ''; return; }
    try {
      var list = await call('accounts');
      $('n-akun').textContent = String(list.length);
      var body = $('acc-body');
      body.textContent = '';
      list.forEach(function (a) {
        var self = a.username === me.username;
        body.appendChild(el('tr', null, [
          el('td', null, [el('strong', { text: a.username })]),
          el('td', { text: a.name + (self ? ' (kamu)' : '') }),
          el('td', { text: a.role }),
          el('td', { className: a.role === 'Admin' ? 'muted' : '', text: a.role === 'Admin' ? 'Semua training'
            : (a.trainings && a.trainings.length ? a.trainings.map(function (t) { return t.name; }).join(', ') : 'Belum ditugaskan') }),
          el('td', { className: 'muted', text: a.created || '' }),
          el('td', null, [el('div', { className: 'actions' }, [
            el('button', { className: 'btn btn-ghost btn-small', type: 'button', text: 'Reset password', 'aria-label': 'Reset password ' + a.username,
              on: { click: function () { resetPassword(a); } } }),
            self ? null : el('button', { className: 'btn btn-ghost btn-small btn-danger-text', type: 'button', text: 'Hapus', 'aria-label': 'Hapus akun ' + a.username,
              on: { click: function () { removeAccount(a); } } })
          ])])
        ]));
      });
    } catch (e) {
      toast(e.message, true);
    }
  }

  async function resetPassword(a) {
    var pw = window.prompt('Password baru untuk ' + a.username + ' (minimal 8 karakter):');
    if (pw === null) return;
    try {
      await call('resetAccountPassword', { username: a.username, password: pw });
      toast('Password ' + a.username + ' diganti. Sesi lama akun itu otomatis berakhir.');
      if (a.username === me.username) logout('Password-mu diganti. Masuk lagi dengan password baru.');
    } catch (e) { toast(e.message, true); }
  }

  async function removeAccount(a) {
    if (!window.confirm('Hapus akun ' + a.username + ' (' + a.name + ')? Orang ini tidak bisa login lagi.')) return;
    try {
      await call('deleteAccount', { username: a.username });
      toast('Akun ' + a.username + ' dihapus.');
      renderAkun();
    } catch (e) { toast(e.message, true); }
  }

  $('acc-form').addEventListener('submit', async function (ev) {
    ev.preventDefault();
    var form = { username: $('acc-user').value, name: $('acc-name').value, role: $('acc-role').value, password: $('acc-pw').value };
    $('acc-submit').disabled = true;
    try {
      var a = await call('addAccount', { form: form });
      this.reset();
      toast('Akun ' + a.username + ' dibuat. Berikan username dan password awalnya ke ' + a.name + '.');
      renderAkun();
    } catch (e) {
      toast(e.message, true);
    } finally { $('acc-submit').disabled = false; }
  });

  $('pw-form').addEventListener('submit', async function (ev) {
    ev.preventDefault();
    $('pw-submit').disabled = true;
    try {
      var res = await call('changeMyPassword', { oldPassword: $('pw-old').value, newPassword: $('pw-new').value });
      token = res.token;
      App.session.set(KEY_TOKEN, token);
      this.reset();
      toast('Password diganti. Sesi di perangkat lain otomatis berakhir.');
    } catch (e) {
      toast(e.message, true);
    } finally { $('pw-submit').disabled = false; }
  });

  /* ---------- Jembatan untuk modul kuis ---------- */

  window.AdminApp = {
    call: call,
    toast: toast,
    state: state,
    data: function () { return data; },
    me: function () { return me; },
    trainingById: trainingById,
    canEdit: canEdit,
    isAdmin: isAdmin,
    staffName: staffName,
    pickTraining: pickTraining,
    participantUrl: participantUrl,
    qrSvg: qrSvg,
    readBase64: readBase64,
    closeRail: closeRail,
    shortDate: shortDate,
    reload: function () { return load(true); },
    isOpen: function () { return !!token && !$('app').hidden; },
  };

  (function boot() {
    $('username').value = App.local.get(KEY_USER) || '';
    var saved = App.session.get(KEY_TOKEN);
    if (saved) { token = saved; startApp(); }
    else { showLogin(); ($('username').value ? $('password') : $('username')).focus(); }
  })();
})();

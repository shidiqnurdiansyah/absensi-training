/* Dashboard trainer: sidebar, kelas (kursi/port), daftar hadir, materi, kontak, training. */
(function () {
  var api = App.api, $ = App.$, el = App.el;
  var KEY_TOKEN = 'absensiTraining.adminToken';
  var KEY_TRAINING = 'absensiTraining.adminTraining';
  var POLL_MS = 30000;
  var VIEWS = {
    kelas: 'Kelas hari ini',
    hadir: 'Daftar hadir',
    materi: 'Materi & file',
    kontak: 'Buku kontak',
    training: 'Training'
  };

  var token = '';
  var data = null;
  var state = { training: null, date: '', view: 'kelas', hadirFilter: 'all', hadirSearch: '', search: '', matSearch: '', drawerPid: null };
  var loading = false;
  var pollTimer = null;
  var lastQrUrl = '';
  var toastTimer = null;
  var lastFocus = null;
  var uploading = false;
  var pendingFiles = [];

  App.applyAppName();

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
    var pw = $('password').value;
    var err = $('login-error');
    App.setMsg(err, '');
    if (!pw) { App.setMsg(err, 'Isi password admin.'); return; }
    $('login-submit').disabled = true;
    $('login-submit').textContent = 'Memeriksa…';
    try {
      var res = await api('adminLogin', { password: pw });
      token = res.token;
      App.session.set(KEY_TOKEN, token);
      $('password').value = '';
      startApp();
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
    $('app').hidden = true;
    $('login').hidden = false;
    App.setMsg($('login-error'), message || '');
    $('password').focus();
  }

  function startApp() {
    $('login').hidden = true;
    $('app').hidden = false;
    showView(viewFromHash());
    load();
    clearInterval(pollTimer);
    pollTimer = setInterval(function () {
      if (document.visibilityState === 'visible' && !uploading) load(true);
    }, POLL_MS);
  }

  /* ---------- Navigasi ---------- */

  function viewFromHash() {
    var v = (window.location.hash || '').replace('#', '');
    return VIEWS[v] ? v : 'kelas';
  }

  function showView(name) {
    state.view = name;
    Object.keys(VIEWS).forEach(function (v) { $('view-' + v).hidden = v !== name; });
    document.querySelectorAll('.rail-link').forEach(function (a) {
      var on = a.dataset.view === name;
      a.classList.toggle('is-active', on);
      if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    $('view-title').textContent = VIEWS[name];
    $('date-control').hidden = !(name === 'kelas' || name === 'hadir');
    closeRail();
    window.scrollTo(0, 0);
  }

  window.addEventListener('hashchange', function () { if (token) showView(viewFromHash()); });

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

  async function load(quiet) {
    if (loading || !token) return;
    loading = true;
    try {
      data = await call('dashboard', { date: state.date });
      render();
    } catch (e) {
      if (!quiet && token) toast(e.message, true);
    } finally {
      loading = false;
    }
  }

  function trainingById(id) { return data.trainings.filter(function (t) { return t.id === id; })[0] || null; }
  function participantById(id) { return data.participants.filter(function (p) { return p.id === id; })[0] || null; }

  function chooseTraining() {
    if (state.training === null) {
      var saved = App.local.get(KEY_TRAINING);
      var active = data.trainings.filter(function (t) { return t.active; });
      if (saved !== null && (saved === '' || trainingById(saved))) state.training = saved;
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
    chooseTraining();
    var isToday = data.date === data.today;
    $('bar-date').textContent = data.todayLabel + (isToday ? '' : '. Menampilkan data ' + data.dateLabel + '.');
    $('f-date').value = data.date;
    $('f-date').max = data.today;
    $('sheet-link').href = data.sheetUrl;
    if (data.driveFolderUrl) $('drive-link').href = data.driveFolderUrl;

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
  }

  function renderRail(people, counts) {
    var present = counts.in + counts.out;
    $('n-kelas').textContent = present + '/' + people.length;
    $('rl-kelas').className = 'led' + (counts.in ? ' on' : present ? ' out' : '');
    $('n-hadir').textContent = String(people.length);
    $('n-materi').textContent = String(data.materials.length);
    $('n-kontak').textContent = String(data.participants.length);
    $('n-training').textContent = String(data.trainings.filter(function (t) { return t.active; }).length);
  }

  function renderTrainingSelect() {
    var sel = $('f-training');
    sel.textContent = '';
    sel.appendChild(el('option', { value: '', text: 'Semua training yang dibuka' }));
    var active = data.trainings.filter(function (t) { return t.active; });
    var closed = data.trainings.filter(function (t) { return !t.active; });
    active.forEach(function (t) { sel.appendChild(el('option', { value: t.id, text: t.name })); });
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

    $('hadir-note').textContent = isToday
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
    if (st === 'none' && t && t.active) return [markButton(p, 'in', 'Check-in')];
    if (st === 'in') return [markButton(p, 'out', 'Check-out')];
    if (st === 'out') return [el('span', { className: 'muted', text: 'Selesai' })];
    return [el('span', { className: 'muted', text: 'Training ditutup' })];
  }

  function timeCell(time, by) {
    if (!time) return el('td', { className: 'muted', text: '–' });
    return el('td', { className: 'time' }, [time, by === 'Trainer' ? el('small', { text: 'manual' }) : null]);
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
    if (!data.trainings.length) {
      body.appendChild(el('tr', { className: 'empty-row' }, [el('td', { colspan: '5', text: 'Belum ada training. Tambahkan lewat form di atas.' })]));
      return;
    }
    var counts = {};
    data.participants.forEach(function (p) { counts[p.trainingId] = (counts[p.trainingId] || 0) + 1; });
    data.trainings.forEach(function (t) {
      var box = el('input', {
        type: 'checkbox', 'aria-label': 'Buka ' + t.name + ' untuk peserta',
        on: { change: async function () {
          var cb = this;
          cb.disabled = true;
          try {
            await call('setTrainingActive', { id: t.id, active: cb.checked });
            toast(t.name + (cb.checked ? ' dibuka untuk peserta.' : ' ditutup. Peserta tidak bisa daftar atau absen lagi.'));
            await load(true);
          } catch (e) {
            cb.checked = !cb.checked;
            toast(e.message, true);
          } finally { cb.disabled = false; }
        } }
      });
      box.checked = t.active;
      body.appendChild(el('tr', null, [
        el('td', { className: 'muted', text: t.id }),
        el('td', null, [el('strong', { text: t.name })]),
        el('td', { className: 'muted', text: period(t) }),
        el('td', { text: String(counts[t.id] || 0) }),
        el('td', null, [el('label', { className: 'check' }, [box, t.active ? 'Dibuka' : 'Ditutup'])])
      ]));
    });
  }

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
    data.trainings.forEach(function (t) { sel.appendChild(el('option', { value: t.id, text: t.name + (t.active ? '' : ' (ditutup)') })); });
    sel.value = trainingById(keep) ? keep : '';
    var cat = $('u-category');
    if (!cat.options.length) data.categories.forEach(function (c) { cat.appendChild(el('option', { value: c, text: c })); });
    $('u-limit').textContent = 'Maksimal ' + data.maxUploadMb + ' MB per file. Bisa beberapa file sekaligus.';
  }

  function renderMateri() {
    var body = $('materi-body');
    body.textContent = '';
    var sel = state.training;
    var all = data.materials.filter(function (m) { return !sel || m.trainingId === sel || m.trainingId === ''; });
    var q = state.matSearch.trim().toLowerCase();
    var rows = all.filter(function (m) { return !q || (m.title + ' ' + m.fileName + ' ' + m.category).toLowerCase().indexOf(q) > -1; });
    var shared = all.filter(function (m) { return m.visible; }).length;
    $('materi-note').textContent = q
      ? rows.length + ' dari ' + all.length + ' materi cocok dengan pencarian.'
      : all.length + ' materi' + (sel ? ' untuk training ini dan materi umum' : '') + ', ' + shared + ' bisa diunduh peserta.';
    if (!rows.length) {
      body.appendChild(el('tr', { className: 'empty-row' }, [el('td', { colspan: '6', text: q ? 'Tidak ada materi yang cocok.' : 'Belum ada materi. Tarik file ke kotak di atas untuk mulai.' })]));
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
      var open = App.safeUrl(m.viewUrl);
      var sub = [m.kind === 'Link' ? m.viewUrl : m.fileName, App.fileSize(m.size)].filter(Boolean).join(', ');
      body.appendChild(el('tr', null, [
        el('td', null, [el('div', { className: 'mat-cell' }, [
          el('span', { className: 'ftag' + (m.kind === 'Link' ? ' is-link' : ''), text: App.fileTag(m), 'aria-hidden': 'true' }),
          el('div', null, [el('strong', { text: m.title }), el('span', { className: 'sub', text: sub }), m.description ? el('span', { className: 'sub', text: m.description }) : null])
        ])]),
        el('td', { className: 'muted', text: trainingLabel(m.trainingId) }),
        el('td', { text: m.category }),
        el('td', { className: 'muted', text: shortDate(m.uploadedAt) }),
        el('td', null, [el('label', { className: 'check' }, [box, m.visible ? 'Ya' : 'Hanya trainer'])]),
        el('td', null, [el('div', { className: 'actions' }, [
          open ? el('a', { className: 'btn btn-ghost btn-small', href: open, target: '_blank', rel: 'noopener', text: 'Buka', 'aria-label': 'Buka ' + m.title }) : null,
          el('button', { className: 'btn btn-ghost btn-small btn-danger-text', type: 'button', text: 'Hapus', 'aria-label': 'Hapus ' + m.title, on: { click: function () { removeMaterial(m, this); } } })
        ])])
      ]));
    });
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

  $('u-training').addEventListener('change', function () { this.dataset.touched = '1'; });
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

  (function boot() {
    var saved = App.session.get(KEY_TOKEN);
    if (saved) { token = saved; startApp(); }
    else $('password').focus();
  })();
})();

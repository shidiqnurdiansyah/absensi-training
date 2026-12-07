/* Dashboard trainer: kehadiran, QR, materi & file, buku kontak, training. */
(function () {
  var api = App.api, $ = App.$, el = App.el;
  var KEY_TOKEN = 'absensiTraining.adminToken';
  var KEY_TRAINING = 'absensiTraining.adminTraining';
  var POLL_MS = 30000;
  var TABS = ['hadir', 'materi', 'kontak', 'training'];

  var token = '';
  var data = null;
  var state = { training: null, date: '', tab: 'hadir', search: '', matSearch: '' };
  var loading = false;
  var pollTimer = null;
  var lastQrUrl = '';
  var toastTimer = null;
  var lastFocus = null;
  var uploading = false;
  var pendingFiles = [];

  App.applyAppName();

  /** Panggilan API dashboard: token ikut terkirim, sesi habis → kembali ke login. */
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
    closeProjector();
    $('app').hidden = true;
    $('login').hidden = false;
    App.setMsg($('login-error'), message || '');
    $('password').focus();
  }

  function startApp() {
    $('login').hidden = true;
    $('app').hidden = false;
    load();
    clearInterval(pollTimer);
    pollTimer = setInterval(function () {
      if (document.visibilityState === 'visible' && !uploading) load(true);
    }, POLL_MS);
  }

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

  function trainingById(id) {
    return data.trainings.filter(function (t) { return t.id === id; })[0] || null;
  }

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

  /* ---------- Render ---------- */

  function render() {
    chooseTraining();
    var isToday = data.date === data.today;
    $('bar-date').textContent = data.todayLabel;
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
    $('face-foot').textContent = 'Diperbarui pukul ' + data.serverTime + '. Halaman ini menyegarkan diri setiap 30 detik.';

    renderPorts(people, att);
    renderHadir(people, att, isToday);
    renderUploaderOptions();
    renderMateri();
    renderKontak();
    renderTrainings();
    renderQr();
    updateProjector(people, counts);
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
        : 'Belum ada training. Buka tab Training di bawah untuk menambahkan training pertama.');
      return;
    }
    empty.hidden = true;
    people.forEach(function (p, i) {
      var a = att[p.id];
      var st = statusOf(a);
      var time = st === 'none' ? 'Belum hadir' : a.checkIn + (a.checkOut ? ' – ' + a.checkOut : '');
      var label = p.name + ': ' + (st === 'in' ? 'hadir sejak ' + a.checkIn : st === 'out' ? 'hadir ' + a.checkIn + ' sampai ' + a.checkOut : 'belum hadir');
      list.appendChild(el('li', { className: 'port is-' + st, 'aria-label': label }, [
        el('div', { className: 'port-top', 'aria-hidden': 'true' }, [
          el('span', { className: 'port-num', text: String(i + 1).padStart(2, '0') }),
          el('span', { className: 'jack' }),
          el('span', { className: ledClass(st) })
        ]),
        el('span', { className: 'port-name', text: p.name, 'aria-hidden': 'true' }),
        el('span', { className: 'port-office', text: p.office, title: p.office, 'aria-hidden': 'true' }),
        el('span', { className: 'port-time', text: time, 'aria-hidden': 'true' })
      ]));
    });
  }

  function renderHadir(people, att, isToday) {
    var body = $('hadir-body');
    body.textContent = '';
    $('hadir-note').textContent = isToday
      ? 'Peserta yang lupa absen bisa kamu check-in atau check-out manual dari sini.'
      : 'Menampilkan data ' + data.dateLabel + '. Absen manual hanya bisa untuk hari ini.';
    if (!people.length) {
      body.appendChild(el('tr', { className: 'empty-row' }, [el('td', { colspan: '6', text: 'Belum ada peserta untuk pilihan ini.' })]));
      return;
    }
    people.forEach(function (p, i) {
      var a = att[p.id];
      var st = statusOf(a);
      var t = trainingById(p.trainingId);
      var actions = el('div', { className: 'actions' });
      if (!isToday) actions.appendChild(el('span', { className: 'muted', text: '–' }));
      else if (st === 'none' && t && t.active) actions.appendChild(markButton(p, 'in', 'Check-in'));
      else if (st === 'in') actions.appendChild(markButton(p, 'out', 'Check-out'));
      else if (st === 'out') actions.appendChild(el('span', { className: 'muted', text: 'Selesai' }));
      body.appendChild(el('tr', null, [
        el('td', { className: 'num', text: String(i + 1) }),
        el('td', null, [el('span', { className: 'name' }, [el('span', { className: ledClass(st), 'aria-hidden': 'true' }), p.name])]),
        el('td', { className: 'muted', text: p.office }),
        timeCell(a && a.checkIn, a && a.inBy),
        timeCell(a && a.checkOut, a && a.outBy),
        el('td', null, [actions])
      ]));
    });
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
    $('count-kontak').textContent = '(' + all.length + ')';
    $('kontak-note').textContent = q
      ? rows.length + ' dari ' + all.length + ' peserta cocok dengan pencarian.'
      : all.length + ' peserta' + (sel ? ' di training ini.' : ' di semua training.');
    if (!rows.length) {
      body.appendChild(el('tr', { className: 'empty-row' }, [el('td', { colspan: '6', text: q ? 'Tidak ada peserta yang cocok. Coba kata kunci lain.' : 'Belum ada peserta terdaftar.' })]));
      return;
    }
    rows.forEach(function (p) {
      body.appendChild(el('tr', null, [
        el('td', null, [el('strong', { text: p.name })]),
        el('td', { text: p.office }),
        el('td', { className: 'muted', text: p.trainingName }),
        el('td', null, [el('a', { href: 'mailto:' + p.email, text: p.email })]),
        el('td', { style: 'white-space:nowrap' }, [el('a', { href: 'tel:' + p.phone, text: p.phone }), waLink(p.phone)]),
        el('td', { className: 'muted', text: p.registeredAt })
      ]));
    });
  }

  function waLink(phone) {
    var d = String(phone || '').replace(/\D/g, '');
    if (d.indexOf('0') === 0) d = '62' + d.slice(1);
    if (d.length < 9) return null;
    return el('a', { className: 'wa', href: 'https://wa.me/' + d, target: '_blank', rel: 'noopener', text: 'WhatsApp' });
  }

  function renderTrainings() {
    var body = $('training-body');
    body.textContent = '';
    $('count-training').textContent = '(' + data.trainings.length + ')';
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
    if (!cat.options.length) {
      data.categories.forEach(function (c) { cat.appendChild(el('option', { value: c, text: c })); });
    }
    $('u-limit').textContent = 'Maksimal ' + data.maxUploadMb + ' MB per file. Bisa beberapa file sekaligus.';
  }

  function renderMateri() {
    var body = $('materi-body');
    body.textContent = '';
    var sel = state.training;
    var all = data.materials.filter(function (m) { return !sel || m.trainingId === sel || m.trainingId === ''; });
    var q = state.matSearch.trim().toLowerCase();
    var rows = all.filter(function (m) { return !q || (m.title + ' ' + m.fileName + ' ' + m.category).toLowerCase().indexOf(q) > -1; });
    $('count-materi').textContent = '(' + data.materials.length + ')';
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
        var res = await call('upload', Object.assign({
          fileName: job.file.name, mimeType: job.file.type || 'application/octet-stream', data: b64
        }, job.meta));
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

  /* ---------- QR ---------- */

  function participantUrl() {
    var base = new URL('./', window.location.href).href;
    return base + '?k=' + encodeURIComponent(data.code);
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
    var svg = qrSvg(url);   // SVG dibangun dari angka saja, bukan dari data pengguna
    $('qr').innerHTML = svg;
    $('pj-qr').innerHTML = svg;
  }

  /* ---------- Proyektor ---------- */

  function updateProjector(people, counts) {
    var t = state.training ? trainingById(state.training) : null;
    $('pj-training').textContent = t ? t.name : 'Semua training yang dibuka';
    $('pj-count').textContent = data.date === data.today
      ? (counts.in + counts.out) + ' dari ' + people.length + ' peserta sudah check-in'
      : 'Pilih tanggal hari ini untuk melihat jumlah yang hadir';
  }

  function openProjector() {
    if (!data) return;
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
  document.addEventListener('keydown', function (ev) { if (ev.key === 'Escape') closeProjector(); });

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

  function selectTab(name) {
    state.tab = name;
    TABS.forEach(function (n) {
      $('tab-' + n).setAttribute('aria-selected', n === name ? 'true' : 'false');
      $('tab-' + n).tabIndex = n === name ? 0 : -1;
      $('panel-' + n).hidden = n !== name;
    });
  }
  TABS.forEach(function (name) { $('tab-' + name).addEventListener('click', function () { selectTab(name); }); });
  $('tab-hadir').parentNode.addEventListener('keydown', function (ev) {
    var i = TABS.indexOf(state.tab);
    if (ev.key === 'ArrowRight') { selectTab(TABS[(i + 1) % TABS.length]); $('tab-' + state.tab).focus(); }
    if (ev.key === 'ArrowLeft') { selectTab(TABS[(i + TABS.length - 1) % TABS.length]); $('tab-' + state.tab).focus(); }
  });
  selectTab('hadir');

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
  ['dragenter', 'dragover'].forEach(function (ev) {
    dz.addEventListener(ev, function (e) { e.preventDefault(); dz.classList.add('is-over'); });
  });
  ['dragleave', 'drop'].forEach(function (ev) {
    dz.addEventListener(ev, function (e) { e.preventDefault(); dz.classList.remove('is-over'); });
  });
  dz.addEventListener('drop', function (e) {
    if (e.dataTransfer && e.dataTransfer.files.length) queueFiles(e.dataTransfer.files);
  });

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

  // Lanjutkan sesi yang masih tersimpan di tab ini.
  (function boot() {
    var saved = App.session.get(KEY_TOKEN);
    if (saved) { token = saved; startApp(); }
    else $('password').focus();
  })();
})();

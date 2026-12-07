/* Halaman peserta: daftar, check-in/check-out, dan unduh materi. */
(function () {
  var api = App.api, $ = App.$, el = App.el, setMsg = App.setMsg, store = App.local;
  var KEY_PID = 'absensiTraining.pid';
  var KEY_CODE = 'absensiTraining.code';

  var cfg = null;      // konfigurasi publik dari server
  var me = null;       // { participant, checkIn, checkOut }
  var validCode = '';  // kode hari ini yang sudah terbukti benar
  var busy = false;

  App.applyAppName();

  function show(view) {
    ['loading', 'error', 'register', 'login', 'me'].forEach(function (v) { $('view-' + v).hidden = v !== view; });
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
    if (window.location.search && window.history.replaceState) {
      window.history.replaceState(null, '', window.location.pathname);
    }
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
      renderMe(false);
      show('me');
      loadMaterials();
    } catch (e) {
      setMsg($('fatal'), e.message);
      show('error');
    }
  }

  /* ---------- Absensi ---------- */

  function renderMe(flash) {
    var p = me.participant;
    $('me-name').textContent = p.name;
    $('me-training').textContent = p.trainingName;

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
  }

  function setTime(node, t) {
    node.textContent = t || '–';
    node.classList.toggle('empty', !t);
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
    var note = $('mat-note');
    var box = $('mat-groups');
    box.textContent = '';
    setMsg(note, 'Memuat materi…');
    try {
      var list = await api('materials', { pid: me.participant.id });
      renderMaterials(list);
    } catch (e) {
      setMsg(note, 'Materi belum bisa dimuat: ' + e.message);
    }
  }

  function renderMaterials(list) {
    var note = $('mat-note');
    var box = $('mat-groups');
    box.textContent = '';
    if (!list.length) {
      setMsg(note, 'Belum ada materi untuk training ini. File dari trainer akan muncul di sini.');
      return;
    }
    setMsg(note, list.length + ' file dan link dari trainer. File tersimpan di Google Drive, jadi unduhan dibuka di tab baru.');
    var groups = {};
    var order = [];
    list.forEach(function (m) {
      if (!groups[m.category]) { groups[m.category] = []; order.push(m.category); }
      groups[m.category].push(m);
    });
    order.forEach(function (cat) {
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
    if (!m) return s || '';
    var bln = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
    return (+m[3]) + ' ' + bln[+m[2] - 1];
  }

  /* ---------- Event ---------- */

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
    setMsg($('me-ok'), '');
    setMsg($('me-error'), '');
    show('login');
  });
  $('retry').addEventListener('click', init);

  init();
})();

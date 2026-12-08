/* Dashboard trainer: sertifikat otomatis (kartu ringkas, daftar peserta, template).
   Dipasang ke menu Evaluasi & sertifikat lewat EvalAdmin.certHook. */
(function () {
  var A = window.AdminApp, E = window.EvalAdmin;
  if (!A || !E) return;
  var $ = App.$, el = App.el;
  var TERBIT = 'Terbit', PROSES = 'Diproses';
  var CHUNK = 3; // peserta per permintaan, supaya progres terlihat bergerak

  var settings = null;   // certSettings
  var list = null;       // certList untuk training terpilih
  var listFor = null;
  var loadingList = false;
  var selected = {};
  var busy = false;
  var lastFocus = null;
  var checked = null;    // hasil Periksa terakhir di drawer

  function currentTraining() { var id = A.state.training; return id && A.data() ? A.trainingById(id) : null; }
  function pick(cond) { selected = {}; (list ? list.rows : []).forEach(function (r) { if (cond(r)) selected[r.pid] = true; }); renderList(); }
  function selectedIds() { return (list ? list.rows : []).filter(function (r) { return selected[r.pid]; }).map(function (r) { return r.pid; }); }
  function issuedRow(r) { return r.cert && r.cert.status === TERBIT; }

  /* ---------- Muat data ---------- */

  async function loadSettings() {
    try { settings = await A.call('certSettings'); } catch (e) { settings = null; }
    renderCard();
  }

  async function loadList(force) {
    var t = currentTraining();
    if (!t) { list = null; listFor = null; renderCard(); renderList(); return; }
    if (loadingList || (busy && !force)) return;
    loadingList = true;
    var tid = t.id;
    try {
      var r = await A.call('certList', { trainingId: tid });
      if (!currentTraining() || currentTraining().id !== tid) return;
      if (listFor !== tid) selected = {};
      list = r; listFor = tid;
      if (settings) { settings.template = r.template; settings.canEdit = r.canEdit; }
      renderCard();
      renderList();
    } catch (e) {
      App.setMsg($('cert-error'), 'Daftar sertifikat belum bisa dimuat: ' + e.message);
    } finally {
      loadingList = false;
    }
  }

  /* ---------- Kartu ringkas ---------- */

  function renderCard() {
    var box = $('cert-card');
    box.textContent = '';
    var t = currentTraining();
    var tpl = list ? list.template : settings && settings.template;
    var canEdit = list ? list.canEdit : settings && settings.canEdit;
    box.classList.toggle('is-empty', !tpl);
    var head = function (on, title, line) {
      return el('div', { className: 'qz-live-head' }, [
        el('span', { className: 'led' + (on ? ' on' : ''), 'aria-hidden': 'true' }),
        el('div', null, [el('p', { className: 'qz-kicker', text: 'Sertifikat' }), el('h3', { text: title }), line ? el('p', { className: 'muted', text: line }) : null])
      ]);
    };
    if (!tpl) {
      box.appendChild(head(false, 'Pasang template dulu', canEdit
        ? 'Siapkan sertifikat di Google Slides, ketik {{NAMA}} di tempat nama peserta, lalu tempel link-nya di sini.'
        : 'Admin perlu memasang template Google Slides sebelum sertifikat bisa diterbitkan.'));
      if (canEdit) box.appendChild(el('div', { className: 'qz-actions' }, [
        el('button', { type: 'button', className: 'btn btn-primary', id: 'cert-setup', text: 'Atur template', on: { click: openEditor } })
      ]));
      return;
    }
    var L = list && t && listFor === t.id ? list : null;
    var waiting = L ? L.rows.filter(function (r) { return issuedRow(r) && !r.evalDone; }).length : null;
    box.appendChild(head(true, L ? L.counts.issued + ' dari ' + L.counts.participants + ' terbit' : t ? 'Memuat…' : 'Pilih training dulu',
      null));
    var src = el('p', { className: 'cert-src' }, ['Template: ']);
    var url = App.safeUrl(tpl.url);
    src.appendChild(url ? el('a', { className: 'link', href: url, target: '_blank', rel: 'noopener', text: tpl.name || 'Google Slides' }) : document.createTextNode(tpl.name));
    if (tpl.kind) src.appendChild(document.createTextNode(' (' + tpl.kind + ')'));
    box.appendChild(src);
    box.appendChild(el('dl', { className: 'qz-nums' }, [
      el('div', null, [el('dt', { text: 'Terbit' }), el('dd', { id: 'cert-n-issued', text: L ? String(L.counts.issued) : '–' })]),
      el('div', null, [el('dt', { text: 'Bisa diunduh' }), el('dd', { text: L ? String(L.counts.ready) : '–' })]),
      el('div', null, [el('dt', { text: 'Tunggu evaluasi' }), el('dd', { text: waiting === null ? '–' : String(waiting) })])
    ]));
    box.appendChild(el('div', { className: 'qz-actions' }, [
      el('button', { type: 'button', className: 'btn btn-ghost btn-small', id: 'cert-preview', text: 'Lihat contoh PDF', on: { click: function () { preview(this); } } }),
      canEdit ? el('button', { type: 'button', className: 'btn btn-ghost btn-small', id: 'cert-setup', text: 'Atur template', on: { click: openEditor } }) : null
    ]));
    box.appendChild(el('p', { className: 'hint', text: 'Peserta bisa mengunduh setelah sertifikatnya terbit dan evaluasinya terisi.' }));
  }

  /* ---------- Daftar peserta ---------- */

  function renderList() {
    var card = $('cert-list');
    var t = currentTraining();
    var L = list && t && listFor === t.id ? list : null;
    card.hidden = !L;
    if (!L) return;
    var rows = $('cert-rows');
    rows.textContent = '';
    var hasTpl = !!L.template;
    var mine = L.training.canEdit !== false;
    card.classList.toggle('is-ro', !mine);
    var dayText = function (r) { return L.days ? 'Hadir ' + r.present + ' dari ' + (L.elapsed || L.days) + ' hari' : r.present ? 'Hadir ' + r.present + ' hari' : 'Belum absen'; };
    $('cert-list-note').textContent = !L.rows.length ? 'Belum ada peserta terdaftar di training ini.'
      : mine ? 'Centang peserta, lalu terbitkan. Membuat satu sertifikat butuh beberapa detik.'
      : 'Sertifikat training ini diterbitkan oleh trainer-nya. Kamu bisa melihat dan mengunduhnya.';
    L.rows.forEach(function (r) {
      var issued = issuedRow(r), failed = r.cert && r.cert.status === PROSES;
      var box = el('input', { type: 'checkbox', 'aria-label': 'Pilih ' + r.name, disabled: busy || !hasTpl || !mine });
      box.checked = !!selected[r.pid];
      box.addEventListener('change', function () { if (this.checked) selected[r.pid] = true; else delete selected[r.pid]; updateBar(); li.classList.toggle('is-selected', this.checked); });
      var li = el('li', { className: 'cert-row' + (selected[r.pid] ? ' is-selected' : '') + (issued ? ' is-issued' : '') }, [
        el('label', { className: 'cert-pick' }, [box]),
        el('div', { className: 'cert-who' }, [el('b', { text: r.name }), el('span', { className: 'muted', text: r.office || '–' })]),
        el('div', { className: 'cert-att', text: dayText(r) }),
        el('div', { className: 'cert-ev' }, [el('span', { className: 'led' + (r.evalDone ? ' on' : ''), 'aria-hidden': 'true' }), r.evalDone ? 'Evaluasi terisi' : 'Belum evaluasi']),
        el('div', { className: 'cert-no' + (issued ? '' : failed ? ' is-failed' : ' is-none') }, [
          issued ? el('span', { className: 'cert-num', text: r.cert.number }) : el('span', { text: failed ? 'Gagal dibuat, terbitkan lagi' : 'Belum terbit' }),
          issued && r.cert.issuedAt ? el('span', { className: 'muted', text: A.shortDate(r.cert.issuedAt.slice(0, 10)) + (r.cert.by ? ', ' + r.cert.by : '') }) : null
        ]),
        el('div', { className: 'cert-act' }, issued ? [
          el('button', { type: 'button', className: 'btn btn-ghost btn-small', text: 'Unduh', disabled: busy, on: { click: function () { downloadOne(r, this); } } }),
          mine ? el('button', { type: 'button', className: 'btn btn-ghost btn-small btn-danger-text', text: 'Tarik', disabled: busy, on: { click: function () { revoke(r, this); } } }) : null
        ] : [])
      ]);
      rows.appendChild(li);
    });
    $('cert-pick-new').disabled = busy || !hasTpl;
    $('cert-pick-new').hidden = !mine;
    document.querySelector('#cert-list .cert-bar').hidden = !mine;
    $('cert-reload').disabled = busy;
    updateBar();
  }

  function updateBar() {
    var ids = selectedIds();
    var all = list ? list.rows.length : 0;
    var hasTpl = !!(list && list.template);
    $('cert-all').checked = all > 0 && ids.length === all;
    $('cert-all').indeterminate = ids.length > 0 && ids.length < all;
    $('cert-all').disabled = busy || !all || !hasTpl;
    var btn = $('cert-issue');
    btn.disabled = busy || !ids.length || !hasTpl;
    btn.textContent = busy ? 'Sedang menerbitkan…' : ids.length ? 'Terbitkan untuk ' + ids.length + ' peserta' : 'Terbitkan sertifikat';
  }

  $('cert-all').addEventListener('change', function () { var on = this.checked; pick(function () { return on; }); });
  $('cert-pick-new').addEventListener('click', function () { pick(function (r) { return !issuedRow(r); }); });
  $('cert-reload').addEventListener('click', function () { App.setMsg($('cert-error'), ''); loadList(); });

  $('cert-issue').addEventListener('click', function () {
    var ids = selectedIds();
    if (!ids.length) return;
    var again = list.rows.filter(function (r) { return selected[r.pid] && issuedRow(r); }).length;
    if (again && !window.confirm(again + ' peserta yang dipilih sudah punya sertifikat. Buat ulang dengan nomor yang sama? Nama dan kantor terbaru yang dipakai, file lama dibuang.')) return;
    issue(ids);
  });

  function setProgress(done, total, note) {
    $('cert-prog').hidden = false;
    $('cert-prog-fill').style.width = (total ? Math.round(done * 100 / total) : 0) + '%';
    $('cert-prog-text').textContent = note;
  }

  function guardLeave(ev) { ev.preventDefault(); ev.returnValue = ''; }

  async function issue(ids) {
    var t = currentTraining();
    if (!t || busy) return;
    busy = true;
    window.addEventListener('beforeunload', guardLeave);
    App.setMsg($('cert-error'), '');
    renderList();
    var total = ids.length, done = 0, errors = [], issued = 0;
    var queue = ids.slice();
    setProgress(0, total, 'Menyiapkan ' + total + ' sertifikat. Biarkan halaman ini terbuka sampai selesai.');
    try {
      while (queue.length) {
        var batch = queue.slice(0, CHUNK);
        var r = await A.call('certIssue', { trainingId: t.id, pids: batch });
        var handled = r.issued.length + r.errors.length;
        issued += r.issued.length;
        errors = errors.concat(r.errors);
        done += handled;
        queue = r.remaining.concat(queue.slice(batch.length));
        var lastName = r.issued.length ? r.issued[r.issued.length - 1].name : '';
        setProgress(done, total, done + ' dari ' + total + ' selesai' + (lastName ? ', terakhir ' + lastName : '') + (queue.length ? '. Lanjut…' : '.'));
        if (!handled) break;
      }
    } catch (e) {
      errors.push({ name: '', error: e.message });
    } finally {
      busy = false;
      window.removeEventListener('beforeunload', guardLeave);
    }
    selected = {};
    if (errors.length) {
      App.setMsg($('cert-error'), (issued ? issued + ' sertifikat terbit, tapi ' : '') + errors.length + ' gagal: ' +
        errors.slice(0, 4).map(function (x) { return (x.name ? x.name + ' (' : '') + x.error + (x.name ? ')' : ''); }).join('; ') + (errors.length > 4 ? '; …' : ''));
    } else {
      A.toast(issued + ' sertifikat terbit.');
    }
    setTimeout(function () { if (!busy) $('cert-prog').hidden = true; }, errors.length ? 0 : 2500);
    await loadList(true);
  }

  async function revoke(r, btn) {
    if (!window.confirm('Tarik sertifikat ' + r.name + '? File PDF-nya dibuang dan peserta tidak bisa mengunduhnya lagi. Nomornya tetap dicatat, dan dipakai lagi kalau diterbitkan ulang.')) return;
    btn.disabled = true;
    try {
      await A.call('certRevoke', { trainingId: listFor, pid: r.pid });
      A.toast('Sertifikat ' + r.name + ' ditarik.');
      loadList();
    } catch (e) { btn.disabled = false; A.toast(e.message, true); }
  }

  /** Buka tab kosong saat klik (supaya tidak diblokir), lalu isi dengan PDF setelah siap. */
  async function openPdf(btn, action, params, busyText) {
    var old = btn.textContent;
    var win = null;
    try { win = window.open('', '_blank'); } catch (e) { win = null; }
    if (win) { try { win.document.title = 'Menyiapkan PDF…'; win.document.body.textContent = 'Menyiapkan PDF…'; } catch (e) { /* abaikan */ } }
    btn.disabled = true;
    btn.textContent = busyText;
    try {
      var r = await A.call(action, params);
      App.saveFile(r.data, r.mimeType, r.fileName, win);
    } catch (e) {
      if (win) win.close();
      A.toast(e.message, true);
    } finally {
      btn.disabled = false;
      btn.textContent = old;
    }
  }

  function downloadOne(r, btn) { openPdf(btn, 'certFile', { trainingId: listFor, pid: r.pid }, 'Memuat…'); }
  function preview(btn) {
    var t = currentTraining();
    openPdf(btn, 'certPreview', { trainingId: t ? t.id : '' }, 'Membuat contoh…');
  }

  /* ---------- Drawer template ---------- */

  var TOKEN_HELP = { URUT: 'nomor urut', BULAN: 'bulan romawi', BULAN_ANGKA: 'bulan angka', TAHUN: 'tahun', KODE: 'ID training' };
  var ROMAWI = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];

  function exampleNumber(fmt) {
    var d = new Date(), mo = d.getMonth() + 1, t = currentTraining();
    return String(fmt || '')
      .replace(/\{URUT\}/g, String((settings && settings.next) || 1).padStart(3, '0'))
      .replace(/\{BULAN_ANGKA\}/g, String(mo).padStart(2, '0'))
      .replace(/\{BULAN\}/g, ROMAWI[mo - 1])
      .replace(/\{TAHUN\}/g, String(d.getFullYear()))
      .replace(/\{KODE\}/g, t ? t.id : 'TR001');
  }

  function renderExample() {
    var f = $('cte-format').value.trim();
    var ex = $('cte-example');
    ex.classList.remove('is-bad');
    if (!f) { ex.textContent = 'Kosong berarti memakai format bawaan.'; return; }
    if (f.indexOf('{URUT}') < 0) { ex.textContent = 'Tambahkan {URUT} supaya setiap sertifikat punya nomor berbeda.'; ex.classList.add('is-bad'); return; }
    ex.textContent = 'Nomor berikutnya: ' + exampleNumber(f);
  }

  function insertToken(tok) {
    var inp = $('cte-format');
    var s = inp.selectionStart == null ? inp.value.length : inp.selectionStart, e = inp.selectionEnd == null ? s : inp.selectionEnd;
    inp.value = inp.value.slice(0, s) + '{' + tok + '}' + inp.value.slice(e);
    inp.focus();
    var c = s + tok.length + 2;
    inp.setSelectionRange(c, c);
    renderExample();
  }

  function copyTag(tag, btn) {
    var done = function () { btn.textContent = 'Tersalin'; setTimeout(function () { btn.textContent = 'Salin'; }, 1500); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(tag).then(done, function () { A.toast('Tidak bisa menyalin otomatis. Ketik ' + tag + ' di template.', true); });
    else A.toast('Tidak bisa menyalin otomatis. Ketik ' + tag + ' di template.', true);
  }

  function renderTags(found) {
    var ul = $('cte-taglist');
    ul.textContent = '';
    (settings ? settings.tags : []).forEach(function (t) {
      var used = found && found.indexOf(t.tag) > -1;
      var btn = el('button', { type: 'button', className: 'btn btn-ghost btn-small', text: 'Salin', 'aria-label': 'Salin ' + t.tag });
      btn.addEventListener('click', function () { copyTag(t.tag, btn); });
      ul.appendChild(el('li', { className: used ? 'is-used' : '' }, [
        el('code', { className: 'cte-tag', text: t.tag }),
        el('span', { className: 'cte-tag-desc', text: t.desc + (used ? '. Ada di template.' : '') }),
        btn
      ]));
    });
  }

  function renderCheck(info) {
    var box = $('cte-result');
    box.textContent = '';
    box.hidden = !info;
    if (!info) return;
    box.className = 'cte-result' + (info.hasName ? ' is-ok' : ' is-bad');
    var head = el('div', { className: 'cte-file' }, [
      el('span', { className: 'led' + (info.hasName ? ' on' : ' out'), 'aria-hidden': 'true' }),
      el('div', null, [
        el('b', { text: info.name }),
        el('span', { className: 'muted', text: info.kind + (info.pages ? ', ' + info.pages + ' halaman' : '') })
      ])
    ]);
    box.appendChild(head);
    if (info.found) {
      box.appendChild(el('p', { className: 'cte-found' }, [info.found.length ? 'Tag yang ditemukan: ' : 'Belum ada tag yang dikenali.']
        .concat(info.found.map(function (t) { return el('code', { className: 'cte-tag is-ok', text: t }); }))));
    }
    if (!info.hasName && info.found) box.appendChild(el('p', { className: 'cte-warn', text: 'Belum ada {{NAMA}}. Ketik {{NAMA}} di tempat nama peserta, simpan di Google Slides, lalu periksa lagi.' }));
    if (info.unknown && info.unknown.length) {
      box.appendChild(el('p', { className: 'cte-warn' }, ['Tidak dikenal, akan tercetak apa adanya: ']
        .concat(info.unknown.map(function (t) { return el('code', { className: 'cte-tag is-warn', text: t }); }))
        .concat([' Periksa ejaannya: huruf besar, tanpa spasi.'])));
    }
  }

  function openEditor() {
    if (!settings) { loadSettings().then(function () { if (settings) openEditor(); }); return; }
    lastFocus = document.activeElement;
    checked = null;
    $('cte-link').value = settings.template ? settings.template.url : '';
    $('cte-format').value = settings.format || '';
    var tokens = $('cte-tokens');
    tokens.textContent = '';
    settings.tokens.forEach(function (tok) {
      tokens.appendChild(el('button', { type: 'button', className: 'chip', on: { click: function () { insertToken(tok); } } }, ['{' + tok + '}', el('span', { className: 'muted', text: ' ' + (TOKEN_HELP[tok] || '') })]));
    });
    renderExample();
    renderTags(null);
    renderCheck(settings.template ? { name: settings.template.name, kind: settings.template.kind, hasName: true } : null);
    $('cte-preview').hidden = !settings.template;
    App.setMsg($('cte-error'), '');
    A.closeRail();
    $('qe-scrim').hidden = false;
    $('cert-editor').hidden = false;
    requestAnimationFrame(function () { $('cert-editor').classList.add('is-open'); });
    $('cte-link').focus();
  }

  function closeEditor() {
    if ($('cert-editor').hidden) return;
    $('cert-editor').classList.remove('is-open');
    $('cert-editor').hidden = true;
    if ($('q-editor').hidden && $('q-import').hidden && $('ev-editor').hidden) $('qe-scrim').hidden = true;
    if (lastFocus && document.body.contains(lastFocus)) lastFocus.focus();
  }

  $('cte-close').addEventListener('click', closeEditor);
  $('qe-scrim').addEventListener('click', closeEditor);
  document.addEventListener('keydown', function (ev) { if (ev.key === 'Escape') closeEditor(); });
  $('cte-format').addEventListener('input', renderExample);
  $('cte-link').addEventListener('input', function () { checked = null; });

  $('cte-check').addEventListener('click', async function () {
    var link = $('cte-link').value.trim();
    App.setMsg($('cte-error'), '');
    if (!link) { App.setMsg($('cte-error'), 'Tempel link template Google Slides dulu.'); $('cte-link').focus(); return; }
    var btn = this;
    btn.disabled = true; btn.textContent = 'Memeriksa…';
    try {
      checked = await A.call('certCheck', { template: link });
      checked.link = link;
      renderCheck(checked);
      renderTags(checked.found);
    } catch (e) {
      renderCheck(null);
      App.setMsg($('cte-error'), e.message);
    } finally {
      btn.disabled = false; btn.textContent = 'Periksa';
    }
  });

  $('cte-form').addEventListener('submit', async function (ev) {
    ev.preventDefault();
    var link = $('cte-link').value.trim();
    App.setMsg($('cte-error'), '');
    if (!link) { App.setMsg($('cte-error'), 'Tempel link template Google Slides dulu.'); $('cte-link').focus(); return; }
    var same = settings.template && link === settings.template.url;
    var btn = $('cte-save');
    btn.disabled = true; btn.textContent = 'Menyimpan…';
    try {
      var r = await A.call('saveCertSettings', { template: same ? null : link, format: $('cte-format').value.trim() });
      settings = r;
      if (r.info) { renderCheck(r.info); renderTags(r.info.found); }
      if (list) list.template = r.template;
      $('cte-preview').hidden = false;
      A.toast('Pengaturan sertifikat disimpan.');
      renderCard();
      renderList();
      if (!list || listFor !== (currentTraining() || {}).id) loadList();
    } catch (e) {
      App.setMsg($('cte-error'), e.message);
    } finally {
      btn.disabled = false; btn.textContent = 'Simpan pengaturan';
    }
  });

  $('cte-preview').addEventListener('click', function () {
    var link = $('cte-link').value.trim();
    if (settings.template && link !== settings.template.url) { App.setMsg($('cte-error'), 'Simpan pengaturan dulu, lalu lihat contohnya.'); return; }
    preview(this);
  });

  /* ---------- Sambungan ke menu Evaluasi ---------- */

  E.certHook = {
    show: function () {
      if (!settings) loadSettings();
      var t = currentTraining();
      if (!t || t.id !== listFor) loadList(); else { renderCard(); renderList(); }
    },
    render: function () {
      var t = currentTraining();
      if ((t ? t.id : null) !== listFor) loadList();
      else { renderCard(); renderList(); }
    },
    reset: function () {
      closeEditor();
      settings = null; list = null; listFor = null; selected = {}; checked = null;
      $('cert-card').textContent = '';
      $('cert-list').hidden = true;
      $('cert-prog').hidden = true;
    },
  };

  if (A.isOpen() && A.state.view === 'evaluasi') E.certHook.show();
})();

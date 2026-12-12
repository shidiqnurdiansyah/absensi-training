/* Penghubung ke backend Apps Script + utilitas kecil yang dipakai kedua halaman. */
(function () {
  var cfg = window.ABSENSI_CONFIG || {};

  /**
   * Memanggil API. Body dikirim sebagai teks biasa (tanpa header tambahan)
   * supaya browser tidak mengirim preflight CORS yang tidak didukung Apps Script.
   */
  function api(action, params) {
    var url = cfg.apiUrl || '';
    if (!/^https:\/\/script\.google(usercontent)?\.com\/.+\/exec/.test(url) && !/^http:\/\/(127\.0\.0\.1|localhost)/.test(url)) {
      return Promise.reject(new Error('Alamat server belum diatur. Isi apiUrl di assets/config.js dengan URL web app Apps Script (berakhiran /exec).'));
    }
    var body = JSON.stringify(Object.assign({ action: action }, params || {}));
    return fetch(url, { method: 'POST', body: body, redirect: 'follow' })
      .catch(function () { throw new Error('Koneksi ke server gagal. Periksa internet lalu coba lagi.'); })
      .then(function (res) {
        return res.text().then(function (text) {
          var data;
          try { data = JSON.parse(text); } catch (e) {
            throw new Error('Server membalas dengan format yang tidak dikenal. Pastikan web app Apps Script di-deploy dengan akses "Anyone".');
          }
          if (data && data.ok) return data.data;
          throw new Error((data && data.error) || 'Server tidak membalas. Coba lagi.');
        });
      });
  }

  /** Cek cepat apakah backend Apps Script bisa dijangkau (GET ringan, tanpa data). */
  function serverStatus() {
    var url = cfg.apiUrl || '';
    if (!/^https:\/\/script\.google(usercontent)?\.com\/.+\/exec/.test(url) && !/^http:\/\/(127\.0\.0\.1|localhost)/.test(url)) {
      return Promise.reject(new Error('Alamat server belum diatur'));
    }
    return fetch(url, { redirect: 'follow' })
      .then(function (r) { return r.json(); })
      .then(function (d) { if (d && d.ok) return d.data; throw new Error('Server tidak membalas'); });
  }

  function $(id) { return document.getElementById(id); }

  /** Membuat elemen tanpa innerHTML: isi dari data selalu dipasang sebagai teks. */
  function el(tag, attrs, children) {
    var node = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      var v = attrs[k];
      if (k === 'text') node.textContent = v;
      else if (k === 'className') node.className = v;
      else if (k === 'on') Object.keys(v).forEach(function (ev) { node.addEventListener(ev, v[ev]); });
      else if (v !== null && v !== undefined && v !== false) node.setAttribute(k, v === true ? '' : v);
    });
    (children || []).forEach(function (c) {
      if (c === null || c === undefined || c === false) return;
      node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    });
    return node;
  }

  /**
   * Teks soal: baris yang tampak seperti CLI (prompt R1# / Switch(config)#, kolom berspasi ganda,
   * baris menjorok) atau yang diapit ``` ditampilkan sebagai blok kode monospace.
   */
  function richText(text) {
    var frag = document.createDocumentFragment();
    var buf = [], code = [], fence = false;
    function flushText() {
      while (buf.length && !buf[buf.length - 1].trim()) buf.pop();
      if (buf.length) frag.appendChild(el('p', { className: 'rt-p', text: buf.join('\n') }));
      buf = [];
    }
    function flushCode() { if (code.length) frag.appendChild(el('pre', { className: 'rt-code', text: code.join('\n') })); code = []; }
    String(text || '').split('\n').forEach(function (line) {
      if (/^\s*```/.test(line)) { if (fence) { flushCode(); fence = false; } else { flushText(); fence = true; } return; }
      if (fence) { code.push(line); return; }
      var cli = /^\s*[\w.\-\/]+(\([\w\-]+\))?[#>]\s?\S/.test(line) || /\S {2,}\S/.test(line) || /^\s{2,}\S/.test(line);
      if (cli) { flushText(); code.push(line); }
      else if (!line.trim() && code.length) { flushCode(); }
      else { flushCode(); buf.push(line); }
    });
    flushText();
    flushCode();
    return frag;
  }

  /**
   * Batang sebaran skala 1–5: merah (tidak setuju) ke biru (setuju), tengah abu-abu, celah 2px.
   * Persentase ditulis di segmen yang cukup lebar; detail ada di tooltip dan label pembaca layar.
   */
  function likertBar(dist, labels, compact) {
    var total = dist.reduce(function (a, b) { return a + b; }, 0);
    var bar = el('span', {
      className: 'lk' + (compact ? ' lk-compact' : ''), role: 'img',
      'aria-label': total ? labels.map(function (l, i) { return l + ' ' + dist[i]; }).join(', ') : 'Belum ada jawaban'
    });
    if (!total) { bar.classList.add('is-empty'); return bar; }
    dist.forEach(function (n, i) {
      if (!n) return;
      var pct = n * 100 / total;
      var seg = el('span', { className: 'lk-s lk-' + (i + 1), style: 'flex-grow:' + n, title: labels[i] + ': ' + n + ' orang (' + Math.round(pct) + '%)' });
      if (!compact && pct >= 14) seg.textContent = Math.round(pct) + '%';
      bar.appendChild(seg);
    });
    return bar;
  }

  function storage(kind) {
    return {
      get: function (k) { try { return window[kind].getItem(k); } catch (e) { return null; } },
      set: function (k, v) { try { window[kind].setItem(k, v); } catch (e) {} },
      del: function (k) { try { window[kind].removeItem(k); } catch (e) {} }
    };
  }

  function setMsg(node, text) {
    node.textContent = text || '';
    node.hidden = !text;
  }

  function fileSize(bytes) {
    var b = Number(bytes) || 0;
    if (!b) return '';
    if (b < 1024) return b + ' B';
    if (b < 1024 * 1024) return Math.round(b / 1024) + ' KB';
    return (b / 1024 / 1024).toFixed(b < 10 * 1024 * 1024 ? 1 : 0).replace('.', ',') + ' MB';
  }

  /** Label pendek untuk jenis file: PDF, PPTX, PKT, LINK… */
  function fileTag(m) {
    if (m.kind === 'Link') return 'LINK';
    var ext = /\.([a-z0-9]{1,5})$/i.exec(m.fileName || '');
    if (ext) return ext[1].toUpperCase();
    if (/google-apps\.presentation/.test(m.mimeType)) return 'SLIDE';
    if (/google-apps\.document/.test(m.mimeType)) return 'DOC';
    if (/google-apps\.spreadsheet/.test(m.mimeType)) return 'SHEET';
    return 'FILE';
  }

  /**
   * File dari API (base64) → unduhan. Kalau win diisi (tab yang dibuka sinkron saat klik),
   * PDF ditampilkan di tab itu; kalau tidak, browser menyimpannya sebagai file.
   */
  function saveFile(b64, mime, fileName, win) {
    var bin = atob(b64), bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    var url = URL.createObjectURL(new Blob([bytes], { type: mime || 'application/octet-stream' }));
    if (win && !win.closed) { win.location.href = url; }
    else {
      var a = el('a', { href: url, download: fileName || 'file' });
      document.body.appendChild(a); a.click(); a.remove();
    }
    setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
  }

  /** Urutan alami: "Hari 2" sebelum "Hari 10", tanpa peduli huruf besar/kecil. */
  function naturalCompare(a, b) {
    return String(a || '').localeCompare(String(b || ''), 'id', { numeric: true, sensitivity: 'base' });
  }

  /**
   * Kelompokkan materi per folder. Folder diurutkan alami; materi tanpa folder
   * masuk kelompok terakhir (name ''). Isi tiap folder diurutkan menurut judul.
   */
  function groupByFolder(list) {
    var map = {}, names = [];
    list.forEach(function (m) {
      var f = String(m.folder || '').trim();
      if (!map[f]) { map[f] = []; names.push(f); }
      map[f].push(m);
    });
    names.sort(function (x, y) {
      if (!x) return 1;
      if (!y) return -1;
      return naturalCompare(x, y);
    });
    return names.map(function (n) {
      return { name: n, items: map[n].slice().sort(function (x, y) { return naturalCompare(x.title, y.title); }) };
    });
  }

  function safeUrl(u) { return /^https?:\/\//i.test(String(u || '')) ? u : null; }

  function applyAppName() {
    var name = cfg.appName || 'Absensi Training';
    document.querySelectorAll('[data-app-name]').forEach(function (n) { n.textContent = name; });
    if (document.title.indexOf('Absensi Training') > -1) document.title = document.title.replace('Absensi Training', name);
  }

  window.App = {
    api: api, serverStatus: serverStatus, $: $, el: el, setMsg: setMsg, fileSize: fileSize, fileTag: fileTag, safeUrl: safeUrl,
    naturalCompare: naturalCompare, groupByFolder: groupByFolder,
    local: storage('localStorage'), session: storage('sessionStorage'), applyAppName: applyAppName, richText: richText, likertBar: likertBar, saveFile: saveFile
  };
})();

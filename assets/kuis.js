/* Halaman peserta: kuis pre-test / post-test live.
   Kartu kuis di tab Absen, ruang tunggu, hitung mundur, soal dengan timer, umpan balik per jawaban,
   dan hasil akhir. Kunci jawaban tidak pernah dikirim sebelum peserta menjawab. */
(function () {
  var api = App.api, $ = App.$, el = App.el;
  var motionOk = !(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  var BS = 'Benar/Salah', MULTI = 'Pilihan jamak';
  var POLL_IDLE = 8000, POLL_LOBBY = 2500;

  var me = null;          // peserta yang sedang masuk
  var st = null;          // jawaban quizState terakhir
  var pane = 'absen';
  var pollTimer = 0;
  var unsupported = false; // backend lama tanpa fitur kuis
  var Q = null;           // permainan yang sedang berjalan
  var raf = 0;
  var advanceTimer = 0;
  var lastFocus = null;
  var early = null;       // quizState yang diminta lebih awal saat halaman dibuka

  /* ---------- Status & polling ---------- */

  function schedule(ms) {
    clearTimeout(pollTimer);
    if (!me || unsupported) return;
    pollTimer = setTimeout(refresh, ms);
  }

  async function refresh() {
    if (!me || unsupported) return;
    if (document.visibilityState !== 'visible') { schedule(POLL_IDLE); return; }
    try {
      if (early && early.pid === me.id) { var p0 = early.promise; early = null; st = await p0; }
      else st = await api('quizState', { pid: me.id });
    } catch (e) {
      if (/Aksi tidak dikenal/.test(e.message)) { unsupported = true; return; }
      schedule(POLL_IDLE * 2);
      return;
    }
    render();
    if (Q && Q.screen === 'lobby') {
      if (st.session && st.session.id === Q.sid && st.session.status === 'Berjalan') beginPlay(true);
      else if (!st.session || st.session.id !== Q.sid) { closeQuiz(); return; }
      else $('pq-lobby-count').textContent = st.joined + ' peserta sudah gabung';
    }
    schedule(Q && Q.screen === 'lobby' ? POLL_LOBBY : POLL_IDLE);
  }

  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible' && me && !Q) refresh(); });

  /* ---------- Kartu di tab Absen ---------- */

  function render() {
    var card = $('pq-card');
    card.textContent = '';
    var s = st && st.session;
    var my = st && st.me;
    card.hidden = !s;
    card.className = 'pq-card' + (s && s.status === 'Berjalan' ? ' is-run' : '');
    if (s) {
      var lobby = s.status === 'Lobi';
      var done = my && my.done;
      var title, line, action = null;
      if (done) {
        title = s.kind + ' selesai';
        line = 'Nilaimu ' + my.score + ', ' + my.correct + ' dari ' + my.total + ' benar. Nilai akhir muncul setelah trainer menutup sesi.';
      } else if (lobby) {
        title = s.kind + ' dibuka';
        line = my ? 'Kamu sudah gabung. Tunggu trainer memulai kuis.' : s.count + ' soal, ' + s.time + ' detik per soal. Gabung dulu, lalu tunggu aba-aba trainer.';
        action = my ? 'Buka ruang tunggu' : 'Gabung ' + s.kind.toLowerCase();
      } else {
        title = s.kind + ' sedang berjalan';
        line = s.count + ' soal, ' + s.time + ' detik per soal.' + (my && my.answered ? ' Kamu sudah menjawab ' + my.answered + ' soal.' : '');
        action = my && my.answered ? 'Lanjutkan mengerjakan' : 'Mulai mengerjakan';
      }
      card.appendChild(el('div', { className: 'pq-card-head' }, [
        el('span', { className: 'led ' + (done ? 'out' : lobby ? 'out is-pulse' : 'on'), 'aria-hidden': 'true' }),
        el('div', null, [el('p', { className: 'pq-kicker', text: title }), el('h2', { text: s.set })])
      ]));
      card.appendChild(el('p', { className: 'pq-card-line', text: line }));
      if (action) card.appendChild(el('button', { type: 'button', className: 'btn btn-primary btn-block pq-join', id: 'pq-join', text: action, on: { click: join } }));
    }
    renderScores();
    renderPill();
    if (window.EvalPeserta) EvalPeserta.update(me, st && st.evaluation, st && st.certificate);
  }

  function renderScores() {
    var box = $('pq-scores'), list = $('pq-score-list');
    var res = (st && st.results) || [];
    box.hidden = !res.length;
    list.textContent = '';
    res.forEach(function (r) {
      list.appendChild(el('div', { className: 'pq-score' }, [
        el('span', { className: 'pq-score-kind', text: r.kind }),
        el('b', { text: String(r.score) }),
        el('span', { className: 'pq-score-meta', text: r.correct + '/' + r.total + ' benar' })
      ]));
    });
    var pre = res.filter(function (r) { return r.kind === 'Pre-test'; })[0];
    var post = res.filter(function (r) { return r.kind === 'Post-test'; })[0];
    $('pq-score-note').textContent = pre && post
      ? (post.score > pre.score ? 'Nilaimu naik ' + (post.score - pre.score) + ' poin dari pre-test.' : post.score === pre.score ? 'Nilaimu sama dengan pre-test.' : 'Nilai post-test ' + (pre.score - post.score) + ' poin di bawah pre-test.')
      : '';
  }

  function renderPill() {
    var pill = $('pq-pill');
    var s = st && st.session;
    var show = !!s && !(st.me && st.me.done) && pane !== 'absen' && !Q;
    pill.hidden = !show;
    if (show) $('pq-pill-text').textContent = s.kind + (s.status === 'Lobi' ? ' dibuka, ketuk untuk gabung' : ' berjalan, ketuk untuk mengerjakan');
  }

  $('pq-pill').addEventListener('click', join);

  async function join() {
    var s = st && st.session;
    if (!s || !me) return;
    var btn = $('pq-join');
    if (btn) { btn.disabled = true; btn.textContent = 'Menghubungkan…'; }
    try {
      if (!st.me) {
        var j = await api('quizJoin', { pid: me.id, sid: s.id });
        st.me = j.me;
        st.joined = j.joined;
      }
      openQuiz(s);
      if (s.status === 'Lobi') showLobby(s);
      else beginPlay(!st.me.answered);
    } catch (e) {
      if (btn) { btn.disabled = false; btn.textContent = 'Coba lagi'; }
      App.setMsg($('me-error'), e.message);
    }
  }

  /* ---------- Layar kuis ---------- */

  function openQuiz(s) {
    lastFocus = document.activeElement;
    Q = { sid: s.id, kind: s.kind, set: s.set, screen: null, questions: [], index: 0, points: (st.me && st.me.points) || 0 };
    $('pq-kind').textContent = s.kind;
    $('pq-points').textContent = fmt(Q.points) + ' poin';
    $('pq').hidden = false;
    document.body.classList.add('pq-open');
    renderPill();
    $('pq-close').focus();
  }

  function closeQuiz(quiet) {
    cancelAnimationFrame(raf);
    clearTimeout(advanceTimer);
    Q = null;
    $('pq').hidden = true;
    document.body.classList.remove('pq-open');
    if (lastFocus && document.body.contains(lastFocus)) lastFocus.focus();
    if (!quiet) refresh();
  }

  function screen(name) {
    Q.screen = name;
    ['lobby', 'count', 'play', 'done'].forEach(function (x) { $('pq-' + x).hidden = x !== name; });
    $('pq-feedback').hidden = true;
    $('pq').classList.remove('has-fb');
  }

  function showLobby(s) {
    screen('lobby');
    $('pq-lobby-set').textContent = s.set;
    $('pq-lobby-meta').textContent = s.count + ' soal, ' + s.time + ' detik per soal. Jawab secepat mungkin: makin cepat benar, makin besar poinnya.';
    $('pq-lobby-count').textContent = (st.joined || 1) + ' peserta sudah gabung';
    schedule(POLL_LOBBY);
  }

  $('pq-close').addEventListener('click', function () {
    if (Q && Q.screen === 'play' && !Q.locked && !window.confirm('Keluar dulu? Kamu bisa melanjutkan selama kuis masih dibuka. Soal yang sedang tampil belum terjawab.')) return;
    closeQuiz();
  });

  async function beginPlay(withCountdown) {
    if (!Q) return;
    clearTimeout(pollTimer);
    var data;
    try {
      data = await api('quizPlay', { pid: me.id, sid: Q.sid });
    } catch (e) {
      showDone({ error: e.message });
      return;
    }
    if (!Q) return;
    if (data.status === 'Lobi') { showLobby(st.session); return; }
    if (data.status === 'Selesai') { showDone({ me: data.me, rank: data.rank, ended: true }); return; }
    Q.questions = data.questions;
    Q.showKey = data.session.showKey;
    var answered = {};
    data.answered.forEach(function (id) { answered[id] = true; });
    Q.index = 0;
    while (Q.index < Q.questions.length && answered[Q.questions[Q.index].id]) Q.index++;
    Q.me = data.me;
    Q.points = data.me.points;
    $('pq-points').textContent = fmt(Q.points) + ' poin';
    if (Q.index >= Q.questions.length) { showDone({ me: data.me }); return; }
    if (withCountdown && motionOk) countdown(function () { showQuestion(); });
    else showQuestion();
  }

  /** Satu momen pembuka: 3, 2, 1 seperti port yang menyala bergantian. */
  function countdown(next) {
    screen('count');
    var n = 3;
    var num = $('pq-count-num');
    (function tick() {
      if (!Q) return;
      num.textContent = String(n);
      num.classList.toggle('is-go', n === 0);
      num.classList.remove('is-tick');
      void num.offsetWidth;
      num.classList.add('is-tick');
      if (n === 0) { num.textContent = 'Mulai'; setTimeout(next, 450); return; }
      n--;
      setTimeout(tick, 750);
    })();
  }

  function showQuestion() {
    if (!Q) return;
    var q = Q.questions[Q.index];
    screen('play');
    Q.locked = false;
    Q.selected = [];
    $('pq-qno').textContent = 'Soal ' + (Q.index + 1) + ' dari ' + Q.questions.length;
    var body = $('pq-question');
    body.textContent = '';
    body.appendChild(App.richText(q.text));
    $('pq-pick').hidden = false;
    $('pq-pick').textContent = q.type === MULTI
      ? 'Pilih ' + q.pick + ' jawaban yang benar, lalu tekan Kirim.'
      : 'Pilih jawaban, lalu tekan Kirim. Sebelum dikirim, pilihan masih bisa diganti.';
    var opts = $('pq-options');
    opts.textContent = '';
    opts.className = 'pq-options' + (q.type === BS ? ' is-bs' : '');
    q.options.forEach(function (o, i) {
      var b = el('button', {
        type: 'button', className: 'pq-opt pq-c' + (q.type === BS ? (o.key === 'A' ? 'T' : 'F') : i),
        'data-key': o.key, 'aria-pressed': 'false',
        on: { click: function () { choose(o.key, b); } }
      }, [
        el('span', { className: 'pq-letter', 'aria-hidden': 'true', text: q.type === BS ? (o.key === 'A' ? '✓' : '✕') : String.fromCharCode(65 + i) }),
        el('span', { className: 'pq-opt-text', text: o.text })
      ]);
      opts.appendChild(b);
    });
    $('pq-submit').hidden = false;
    $('pq-submit').disabled = true;
    $('pq-submit').textContent = q.type === MULTI ? 'Kirim jawaban' : 'Pilih jawaban dulu';
    App.setMsg($('pq-error'), '');
    $('pq-retry').hidden = true;
    if (motionOk) { opts.classList.remove('is-in'); void opts.offsetWidth; opts.classList.add('is-in'); }
    window.scrollTo(0, 0);
    $('pq-play').scrollTop = 0;
    loadImage(q, function () { startTimer(q); });
    var next = Q.questions[Q.index + 1];
    if (next && next.image) { var pre = new Image(); pre.src = next.image.src; }
  }

  /** Waktu mulai dihitung setelah gambar soal tampil (maks 5 detik menunggu), supaya adil di sinyal lemah. */
  function loadImage(q, ready) {
    var fig = $('pq-figure'), img = $('pq-img');
    var started = false;
    function go() { if (!started) { started = true; ready(); } }
    img.onload = img.onerror = null;
    if (!q.image) { fig.hidden = true; img.removeAttribute('src'); go(); return; }
    fig.hidden = false;
    fig.classList.remove('is-zoom');
    img.alt = 'Gambar untuk soal ' + (Q.index + 1);
    var wait = setTimeout(go, 5000);
    img.onload = function () { clearTimeout(wait); go(); };
    img.onerror = function () {
      img.onerror = null;
      api('quizImage', { pid: me.id, sid: Q.sid, qid: q.id }).then(function (r) {
        img.src = 'data:' + r.mimeType + ';base64,' + r.data;
      }, function () { clearTimeout(wait); fig.hidden = true; go(); });
    };
    img.src = q.image.src;
  }

  $('pq-figure').addEventListener('click', function () { this.classList.toggle('is-zoom'); });

  function startTimer(q) {
    if (!Q) return;
    var limit = q.time * 1000;
    var t0 = performance.now();
    Q.t0 = t0;
    var fill = $('pq-timefill'), sec = $('pq-sec');
    cancelAnimationFrame(raf);
    (function frame(now) {
      if (!Q || Q.locked || Q.questions[Q.index] !== q) return;
      var left = Math.max(0, limit - (now - t0));
      fill.style.transform = 'scaleX(' + (left / limit).toFixed(4) + ')';
      fill.classList.toggle('is-low', left < Math.min(5000, limit * 0.25));
      sec.textContent = String(Math.ceil(left / 1000));
      // Waktu habis: pilihan yang belum sempat dikirim tetap ikut dinilai.
      if (left <= 0) { submit(Q.selected.slice(), limit, true); return; }
      raf = requestAnimationFrame(frame);
    })(t0);
  }

  function choose(key, btn) {
    if (!Q || Q.locked) return;
    var q = Q.questions[Q.index];
    if (q.type === MULTI) {
      var at = Q.selected.indexOf(key);
      if (at > -1) Q.selected.splice(at, 1); else Q.selected.push(key);
      btn.classList.toggle('is-picked', at < 0);
      btn.setAttribute('aria-pressed', at < 0 ? 'true' : 'false');
      $('pq-submit').disabled = !Q.selected.length;
      $('pq-submit').textContent = Q.selected.length ? 'Kirim jawaban (' + Q.selected.length + ' dipilih)' : 'Kirim jawaban';
      return;
    }
    // Satu jawaban: ketukan hanya memilih, jawaban baru terkirim lewat tombol Kirim.
    Array.prototype.forEach.call($('pq-options').children, function (b) {
      var on = b === btn;
      b.classList.toggle('is-picked', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    $('pq-options').classList.add('has-pick');
    Q.selected = [key];
    $('pq-submit').disabled = false;
    $('pq-submit').textContent = 'Kirim jawaban ' + keyLetter(q, key);
  }

  function keyLetter(q, key) {
    if (q.type === BS) return key === 'A' ? '(Benar)' : '(Salah)';
    for (var i = 0; i < q.options.length; i++) if (q.options[i].key === key) return String.fromCharCode(65 + i);
    return '';
  }

  $('pq-submit').addEventListener('click', function () {
    if (!Q || Q.locked || !Q.selected.length) return;
    submit(Q.selected.slice(), performance.now() - Q.t0);
  });

  async function submit(choice, ms, timedOut) {
    var q = Q.questions[Q.index];
    Q.locked = true;
    Q.pending = { choice: choice, ms: ms };
    cancelAnimationFrame(raf);
    var opts = $('pq-options');
    opts.classList.add('is-locked');
    $('pq-submit').disabled = true;
    $('pq-submit').textContent = timedOut ? (choice.length ? 'Waktu habis, pilihanmu dikirim…' : 'Waktu habis') : 'Mengirim…';
    if (timedOut) {
      $('pq-sec').textContent = '0';
      $('pq-timefill').style.transform = 'scaleX(0)';
    }
    var res;
    try {
      res = await api('quizAnswer', { pid: me.id, sid: Q.sid, qid: q.id, choice: choice, ms: Math.round(ms) });
    } catch (e) {
      App.setMsg($('pq-error'), 'Jawaban belum terkirim: ' + e.message);
      $('pq-retry').hidden = false;
      return;
    }
    if (!Q) return;
    if (res.ended) { showDone({ me: res.me, rank: res.rank, ended: true }); return; }
    if (res.already) { Q.me = res.me; next(); return; }
    Q.me = res.me;
    Q.rank = res.rank;
    Q.points = res.me.points;
    $('pq-points').textContent = fmt(Q.points) + ' poin';
    feedback(q, res);
  }

  $('pq-retry').addEventListener('click', function () {
    if (!Q || !Q.pending) return;
    $('pq-retry').hidden = true;
    App.setMsg($('pq-error'), '');
    submit(Q.pending.choice, Q.pending.ms);
  });

  function feedback(q, res) {
    var tiles = $('pq-options').children;
    Array.prototype.forEach.call(tiles, function (b) {
      var k = b.getAttribute('data-key');
      var chosen = res.picked.indexOf(k) > -1;
      if (res.key) {
        if (res.key.indexOf(k) > -1) b.classList.add('is-right');
        else if (chosen) b.classList.add('is-wrong');
        else b.classList.add('is-dim');
      } else if (chosen) {
        b.classList.add(res.right ? 'is-right' : 'is-wrong');
      } else {
        b.classList.add('is-dim');
      }
    });
    var fb = $('pq-feedback');
    fb.className = 'pq-feedback ' + (res.right ? 'is-right' : 'is-wrong');
    $('pq-fb-title').textContent = res.right ? 'Benar!' : res.timeout ? 'Waktu habis' : 'Belum tepat';
    var pts = res.right ? '+' + fmt(res.gained) + ' poin' + (res.bonus ? ', termasuk bonus runtun ' + fmt(res.bonus) : '') : 'Tidak ada poin untuk soal ini';
    $('pq-fb-points').textContent = pts;
    $('pq-fb-streak').hidden = !(res.right && res.me.streak >= 2);
    $('pq-fb-streak').textContent = res.me.streak + ' jawaban benar berturut-turut';
    var keyLine = !res.right && res.key ? 'Jawaban yang benar: ' + keyLabel(q, res.key) + '.' : '';
    var expl = [keyLine, res.explanation || ''].filter(Boolean).join(' ');
    $('pq-fb-expl').hidden = !expl;
    $('pq-fb-expl').textContent = expl;
    var last = Q.index >= Q.questions.length - 1;
    $('pq-next').textContent = last ? 'Lihat hasil' : 'Soal berikutnya';
    fb.hidden = false;
    $('pq').classList.add('has-fb');
    $('pq-next').focus({ preventScroll: true });
    clearTimeout(advanceTimer);
    var auto = !expl && motionOk;
    fb.classList.toggle('is-auto', auto);
    if (auto) advanceTimer = setTimeout(next, 2600);
  }

  function keyLabel(q, key) {
    if (q.type === BS) return key[0] === 'A' ? 'Benar' : 'Salah';
    return q.options.map(function (o, i) { return key.indexOf(o.key) > -1 ? String.fromCharCode(65 + i) + ' (' + o.text + ')' : null; }).filter(Boolean).join(', ');
  }

  $('pq-next').addEventListener('click', function () { clearTimeout(advanceTimer); next(); });

  function next() {
    if (!Q) return;
    clearTimeout(advanceTimer);
    Q.index++;
    if (Q.index >= Q.questions.length) showDone({ me: Q.me, rank: Q.rank });
    else showQuestion();
  }

  function showDone(r) {
    if (!Q) return;
    screen('done');
    cancelAnimationFrame(raf);
    var m = r.me;
    $('pq-done-title').textContent = r.error ? 'Kuis belum bisa dibuka' : r.ended ? 'Kuis sudah ditutup trainer' : 'Selesai!';
    $('pq-done-score').hidden = !m;
    if (m) {
      $('pq-done-num').textContent = String(m.score);
      $('pq-done-score').style.setProperty('--p', String(Math.max(0, Math.min(100, m.score))));
      $('pq-done-correct').textContent = m.correct + ' dari ' + m.total + ' benar';
      $('pq-done-points').textContent = fmt(m.points) + ' poin';
    }
    $('pq-done-rank').hidden = !(r.rank && r.rank.of > 1);
    if (r.rank) $('pq-done-rank').textContent = 'Peringkat ' + r.rank.rank + ' dari ' + r.rank.of + ' peserta' + (r.ended ? '' : ' sejauh ini');
    $('pq-done-note').textContent = r.error
      ? r.error
      : r.ended && m && m.answered < m.total
        ? 'Soal yang belum terjawab dihitung salah.'
        : 'Nilaimu sudah tersimpan dan masuk ke report training.';
    if (st) { st.me = m; }
    $('pq-back').focus();
  }

  $('pq-back').addEventListener('click', function () { closeQuiz(); });

  document.addEventListener('keydown', function (ev) {
    if (!Q || Q.screen !== 'play' || Q.locked) return;
    var q = Q.questions[Q.index];
    var i = '12345'.indexOf(ev.key);
    if (i < 0) i = 'abcde'.indexOf(String(ev.key).toLowerCase());
    var tiles = $('pq-options').children;
    if (i > -1 && tiles[i]) { ev.preventDefault(); choose(tiles[i].getAttribute('data-key'), tiles[i]); }
    else if (ev.key === 'Enter' && Q.selected.length && document.activeElement !== $('pq-submit')) { ev.preventDefault(); $('pq-submit').click(); }
  });

  function fmt(n) { return String(Math.round(n || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, '.'); }

  /* ---------- Dipanggil dari peserta.js ---------- */

  window.KuisPeserta = {
    start: function (participant) {
      if (me && me.id === participant.id) { refresh(); return; }
      me = participant;
      st = null;
      unsupported = false;
      refresh();
    },
    stop: function () {
      clearTimeout(pollTimer);
      me = null;
      if (Q) closeQuiz(true);
      if (window.EvalPeserta) EvalPeserta.reset();
      st = null;
      $('pq-card').hidden = true;
      $('pq-scores').hidden = true;
      $('pq-pill').hidden = true;
    },
    onPane: function (name) { pane = name; renderPill(); },
    prefetch: function (pid) { early = { pid: pid, promise: api('quizState', { pid: pid }) }; early.promise.catch(function () {}); },
  };
})();

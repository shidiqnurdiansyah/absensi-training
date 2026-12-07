/*
 * Latar topologi jaringan untuk layar login: router inti, switch, dan host
 * saling terhubung, paket data berjalan antar-node, kursor ikut menjadi node,
 * dan klik di area kosong mengirim "ping" yang menyebar hop demi hop.
 * Berhenti sendiri saat tab tidak terlihat; diam kalau perangkat meminta
 * animasi dikurangi. Mode tenang (setCalm) dipakai di balik dashboard peserta.
 */
(function () {
  var LINK_RGB = '33,196,232';     // aqua fiber
  var PACKET_RGB = '47,210,123';   // LED link hijau
  var CORE = '#21C4E8', SWITCH = '#5B8FD6', HOST = '#8CA3BF';

  function mount(canvas, opts) {
    opts = opts || {};
    var ctx = canvas.getContext('2d');
    var target = opts.target || canvas.parentNode;
    var reduce = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var W = 1, H = 1, LINK = 150, REACH = 170;
    var nodes = [], packets = [], ripples = [], scheduled = [];
    var pointer = { x: 0, y: 0, active: false };
    var running = false, wanted = false, raf = 0, last = 0, spawnIn = 0, clock = 0;
    var calm = false, acc = 0; // mode tenang: ~30 fps dan paket lebih jarang, untuk latar di dalam dashboard

    function makeNode(x, y) {
      var r = Math.random();
      var type = r < 0.08 ? 'core' : r < 0.36 ? 'switch' : 'host';
      var speed = type === 'core' ? 0.05 : type === 'switch' ? 0.09 : 0.13;
      var a = Math.random() * Math.PI * 2;
      var vx = Math.cos(a) * speed, vy = Math.sin(a) * speed;
      return { x: x === undefined ? Math.random() * W : x, y: y === undefined ? Math.random() * H : y,
        vx: vx, vy: vy, bx: vx, by: vy, type: type, flash: 0 };
    }

    function resize() {
      var rect = canvas.getBoundingClientRect();
      if (rect.width < 2 || rect.height < 2) return; // kanvas sedang tersembunyi
      var oldW = W, oldH = H;
      W = rect.width;
      H = rect.height;
      if (oldW > 10 && oldH > 10) {
        nodes.forEach(function (n) { n.x = n.x / oldW * W; n.y = n.y / oldH * H; });
      } else {
        nodes.forEach(function (n) { n.x = Math.random() * W; n.y = Math.random() * H; });
      }
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      LINK = Math.max(95, Math.min(165, Math.sqrt(W * H) / 7));
      REACH = LINK * 1.15;
      var want = Math.round(Math.min(opts.maxNodes || 85, Math.max(40, (W * H) / 13000)));
      while (nodes.length < want) nodes.push(makeNode());
      if (nodes.length > want) nodes.length = want;
      if (!running) draw();
    }

    function neighbors(i) {
      var a = nodes[i], out = [];
      for (var j = 0; j < nodes.length; j++) {
        if (j === i) continue;
        var dx = nodes[j].x - a.x, dy = nodes[j].y - a.y;
        if (dx * dx + dy * dy < LINK * LINK) out.push(j);
      }
      return out;
    }

    function spawnPacket() {
      if (packets.length > 26 || nodes.length < 2) return;
      for (var tries = 0; tries < 6; tries++) {
        var a = Math.floor(Math.random() * nodes.length);
        var nb = neighbors(a);
        if (nb.length) {
          packets.push({ a: a, b: nb[Math.floor(Math.random() * nb.length)], t: 0, dur: 700 + Math.random() * 600, hops: 2 + Math.floor(Math.random() * 3), delay: 0 });
          return;
        }
      }
    }

    /** Ping dari titik (x, y): node terdekat menyala, lalu tetangganya, dan seterusnya. */
    function ping(x, y) {
      ripples.push({ x: x, y: y, t: 0 });
      if (!nodes.length) return;
      var start = 0, best = Infinity;
      nodes.forEach(function (n, i) { var d = (n.x - x) * (n.x - x) + (n.y - y) * (n.y - y); if (d < best) { best = d; start = i; } });
      var depth = {}, queue = [start];
      depth[start] = 0;
      while (queue.length) {
        var i = queue.shift();
        if (depth[i] >= 7) continue;
        neighbors(i).forEach(function (j) {
          if (depth[j] !== undefined) return;
          depth[j] = depth[i] + 1;
          queue.push(j);
          packets.push({ a: i, b: j, t: 0, dur: 140, hops: 0, delay: depth[i] * 140, ping: true });
        });
      }
      scheduled.push({ at: clock, node: start });
      if (!running) draw();
    }

    function step(dt) {
      clock += dt;
      nodes.forEach(function (n) {
        if (pointer.active) {
          var dx = pointer.x - n.x, dy = pointer.y - n.y, d = Math.sqrt(dx * dx + dy * dy) || 1;
          if (d < REACH) {
            var pull = d < 60 ? -0.004 : 0.0016 * (1 - d / REACH); // dekat: menyingkir, agak jauh: mendekat
            n.vx += (dx / d) * pull * dt;
            n.vy += (dy / d) * pull * dt;
          }
        }
        n.vx += (n.bx - n.vx) * 0.012;
        n.vy += (n.by - n.vy) * 0.012;
        n.x += n.vx * dt * 0.06;
        n.y += n.vy * dt * 0.06;
        if (n.x < -20) n.x = W + 20; else if (n.x > W + 20) n.x = -20;
        if (n.y < -20) n.y = H + 20; else if (n.y > H + 20) n.y = -20;
        n.flash = Math.max(0, n.flash - dt / 650);
      });
      scheduled = scheduled.filter(function (s) { if (clock >= s.at) { nodes[s.node] && (nodes[s.node].flash = 1); return false; } return true; });

      spawnIn -= dt;
      if (spawnIn <= 0) { spawnPacket(); spawnIn = (260 + Math.random() * 320) * (calm ? 2.4 : 1); }

      packets = packets.filter(function (p) {
        if (p.delay > 0) { p.delay -= dt; return true; }
        p.t += dt / p.dur;
        if (p.t < 1) return true;
        var b = nodes[p.b];
        if (b) b.flash = Math.max(b.flash, p.ping ? 1 : 0.7);
        if (p.hops > 0) {
          var nb = neighbors(p.b).filter(function (j) { return j !== p.a; });
          if (nb.length) {
            p.a = p.b; p.b = nb[Math.floor(Math.random() * nb.length)]; p.t = 0; p.hops--;
            return true;
          }
        }
        return false;
      });
      ripples = ripples.filter(function (r) { r.t += dt / 900; return r.t < 1; });
    }

    function draw() {
      ctx.clearRect(0, 0, W, H);
      var i, j, a, b, dx, dy, d2, L2 = LINK * LINK;
      ctx.lineWidth = 1;
      for (i = 0; i < nodes.length; i++) {
        a = nodes[i];
        for (j = i + 1; j < nodes.length; j++) {
          b = nodes[j];
          dx = a.x - b.x; dy = a.y - b.y; d2 = dx * dx + dy * dy;
          if (d2 > L2) continue;
          var k = 1 - Math.sqrt(d2) / LINK;
          var glow = Math.max(a.flash, b.flash);
          ctx.strokeStyle = 'rgba(' + LINK_RGB + ',' + (k * 0.32 + glow * 0.35).toFixed(3) + ')';
          ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
        }
      }
      if (pointer.active) {
        ctx.lineWidth = 1.2;
        nodes.forEach(function (n) {
          var ddx = n.x - pointer.x, ddy = n.y - pointer.y, d = Math.sqrt(ddx * ddx + ddy * ddy);
          if (d > REACH) return;
          ctx.strokeStyle = 'rgba(' + LINK_RGB + ',' + ((1 - d / REACH) * 0.75).toFixed(3) + ')';
          ctx.beginPath(); ctx.moveTo(pointer.x, pointer.y); ctx.lineTo(n.x, n.y); ctx.stroke();
        });
        ctx.fillStyle = 'rgba(' + LINK_RGB + ',0.9)';
        ctx.beginPath(); ctx.arc(pointer.x, pointer.y, 2.4, 0, Math.PI * 2); ctx.fill();
      }
      ripples.forEach(function (r) {
        ctx.strokeStyle = 'rgba(' + LINK_RGB + ',' + (0.55 * (1 - r.t)).toFixed(3) + ')';
        ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.arc(r.x, r.y, 12 + r.t * Math.max(W, H) * 0.35, 0, Math.PI * 2); ctx.stroke();
      });
      nodes.forEach(function (n) {
        if (n.flash > 0.02) {
          ctx.fillStyle = 'rgba(' + PACKET_RGB + ',' + (0.28 * n.flash).toFixed(3) + ')';
          ctx.beginPath(); ctx.arc(n.x, n.y, 6 + 9 * n.flash, 0, Math.PI * 2); ctx.fill();
        }
        if (n.type === 'core') {
          ctx.strokeStyle = CORE; ctx.lineWidth = 1.5;
          ctx.beginPath(); ctx.arc(n.x, n.y, 5.5, 0, Math.PI * 2); ctx.stroke();
          ctx.fillStyle = CORE;
          ctx.beginPath(); ctx.arc(n.x, n.y, 2, 0, Math.PI * 2); ctx.fill();
        } else if (n.type === 'switch') {
          ctx.fillStyle = SWITCH;
          ctx.fillRect(n.x - 3, n.y - 2.2, 6, 4.4);
        } else {
          ctx.fillStyle = HOST;
          ctx.beginPath(); ctx.arc(n.x, n.y, 1.7, 0, Math.PI * 2); ctx.fill();
        }
      });
      packets.forEach(function (p) {
        if (p.delay > 0) return;
        var A = nodes[p.a], B = nodes[p.b];
        if (!A || !B) return;
        var x = A.x + (B.x - A.x) * p.t, y = A.y + (B.y - A.y) * p.t;
        var tx = A.x + (B.x - A.x) * Math.max(0, p.t - 0.18), ty = A.y + (B.y - A.y) * Math.max(0, p.t - 0.18);
        ctx.strokeStyle = 'rgba(' + PACKET_RGB + ',0.45)'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(x, y); ctx.stroke();
        ctx.fillStyle = 'rgb(' + PACKET_RGB + ')';
        ctx.beginPath(); ctx.arc(x, y, p.ping ? 2.6 : 2.1, 0, Math.PI * 2); ctx.fill();
      });
    }

    function frame(now) {
      if (!running) return;
      var dt = Math.min(50, now - (last || now));
      last = now;
      if (calm) {
        acc += dt;
        if (acc < 32) { raf = requestAnimationFrame(frame); return; }
        dt = Math.min(64, acc);
        acc = 0;
      }
      step(dt);
      draw();
      raf = requestAnimationFrame(frame);
    }

    function start() {
      if (running || reduce || document.hidden || !wanted) return;
      running = true;
      last = 0;
      raf = requestAnimationFrame(frame);
    }
    function stop() { running = false; cancelAnimationFrame(raf); }

    function localPoint(e) {
      var rect = canvas.getBoundingClientRect();
      return { x: e.clientX - rect.left, y: e.clientY - rect.top };
    }
    function onMove(e) {
      var p = localPoint(e);
      pointer.x = p.x; pointer.y = p.y; pointer.active = true;
      if (!running) draw();
    }
    function onLeave() { pointer.active = false; if (!running) draw(); }
    function onDown(e) {
      if (e.target.closest && e.target.closest('input, button, a, select, textarea, label, form, .no-ping, .view, .strip, .tabbar, .login-card')) return;
      var p = localPoint(e);
      ping(p.x, p.y);
    }
    function onVisibility() { if (document.hidden) stop(); else start(); }

    target.addEventListener('pointermove', onMove);
    target.addEventListener('pointerleave', onLeave);
    target.addEventListener('pointerdown', onDown);
    window.addEventListener('resize', resize);
    document.addEventListener('visibilitychange', onVisibility);

    resize();

    return {
      resume: function () { wanted = true; resize(); start(); },
      pause: function () { wanted = false; stop(); },
      setCalm: function (v) { calm = !!v; acc = 0; },
      ping: ping,
      isRunning: function () { return running; },
      reducedMotion: reduce,
      destroy: function () {
        stop();
        target.removeEventListener('pointermove', onMove);
        target.removeEventListener('pointerleave', onLeave);
        target.removeEventListener('pointerdown', onDown);
        window.removeEventListener('resize', resize);
        document.removeEventListener('visibilitychange', onVisibility);
      }
    };
  }

  window.Topology = { mount: mount };
})();

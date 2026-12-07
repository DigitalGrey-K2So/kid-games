/* lv2kit.js: shared toolkit for the Level II games.

   Each Level II game loads this file and gets the same building blocks,
   so a fix here fixes every game that uses it.

   What is in here:
     L2.math     small helpers: clamp, random numbers, distance, easing
     L2.draw     drawing helpers: rounded boxes, ovals, shadows
     L2.screen   sizes the canvas for sharp drawing on any iPad screen
     L2.loop     runs update and draw about 60 times a second, with pause
     L2.stick    a floating joystick: touch anywhere, drag to move
     L2.sound    beeps and tunes made in code (no sound files), with on and off
     L2.floats   little words that float up and fade ("+$5", "Hop!")
     L2.toast    a short message that pops up and fades
     L2.store    saving and loading with localStorage, safely
     L2.playLog  adds play time to the same log the kid games use (playtime.html)
     L2.card     shows and hides the big pop up card (start, pause, win)

   Games should only talk to the toolkit through window.L2. */
(function () {
  'use strict';

  var L2 = {};

  /* ---------- math ---------- */
  L2.math = {
    clamp: function (v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; },
    rnd: function (a, b) { return a + Math.random() * (b - a); },
    rndInt: function (a, b) { return Math.floor(a + Math.random() * (b - a + 1)); },
    pick: function (list) { return list[Math.floor(Math.random() * list.length)]; },
    dist: function (ax, ay, bx, by) { return Math.hypot(ax - bx, ay - by); },
    lerp: function (a, b, t) { return a + (b - a) * t; },
    easeOut: function (t) { return 1 - Math.pow(1 - t, 3); },
    /* move a number toward a target by at most step */
    approach: function (v, target, step) {
      if (v < target) return Math.min(target, v + step);
      return Math.max(target, v - step);
    }
  };

  /* ---------- drawing ---------- */
  L2.draw = {
    INK: '#2A2238',
    ell: function (ctx, x, y, rx, ry) {
      ctx.beginPath();
      ctx.ellipse(x, y, Math.max(0.1, rx), Math.max(0.1, ry), 0, 0, Math.PI * 2);
    },
    rrect: function (ctx, x, y, w, h, r) {
      r = Math.min(r, w / 2, h / 2);
      ctx.beginPath();
      ctx.moveTo(x + r, y);
      ctx.arcTo(x + w, y, x + w, y + h, r);
      ctx.arcTo(x + w, y + h, x, y + h, r);
      ctx.arcTo(x, y + h, x, y, r);
      ctx.arcTo(x, y, x + w, y, r);
      ctx.closePath();
    },
    /* soft oval shadow under things so they look like they stand on the ground */
    shadow: function (ctx, x, y, rx, ry) {
      ctx.fillStyle = 'rgba(40,30,60,.18)';
      L2.draw.ell(ctx, x, y, rx, ry);
      ctx.fill();
    }
  };

  /* ---------- screen ---------- */
  /* Makes the canvas fill its box and stay sharp on Retina screens.
     The game draws in normal CSS pixels; the toolkit handles the scaling. */
  L2.screen = function (canvas, onResize) {
    var ctx = canvas.getContext('2d');
    var s = { canvas: canvas, ctx: ctx, w: 0, h: 0, dpr: 1 };
    function resize() {
      var box = canvas.getBoundingClientRect();
      s.dpr = Math.min(2, window.devicePixelRatio || 1);
      s.w = Math.max(1, Math.round(box.width));
      s.h = Math.max(1, Math.round(box.height));
      canvas.width = Math.round(s.w * s.dpr);
      canvas.height = Math.round(s.h * s.dpr);
      if (onResize) onResize(s);
    }
    /* call this at the start of each draw */
    s.begin = function () { ctx.setTransform(s.dpr, 0, 0, s.dpr, 0, 0); };
    window.addEventListener('resize', resize);
    window.addEventListener('orientationchange', function () { setTimeout(resize, 200); });
    resize();
    return s;
  };

  /* ---------- game loop ---------- */
  /* update(dt) gets seconds since the last frame (capped so a hiccup can't
     teleport anything). draw() runs after. While paused, only draw runs. */
  L2.loop = function (update, draw) {
    var last = 0;
    var loop = { paused: false, time: 0 };
    function frame(now) {
      var dt = last ? Math.min(0.05, (now - last) / 1000) : 0;
      last = now;
      if (!loop.paused && !document.hidden) {
        loop.time += dt;
        update(dt);
      }
      draw();
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
    return loop;
  };

  /* ---------- floating joystick ---------- */
  /* Put your finger down anywhere on the element and drag. The joystick
     appears under your finger, so it never hides the character (the
     character stays in the middle of the screen). Arrow keys and WASD also
     work, which makes testing on a computer easy.
     Read stick.x and stick.y: each from -1 to 1. */
  L2.stick = function (el, opts) {
    opts = opts || {};
    var R = opts.radius || 60;
    var st = { x: 0, y: 0, active: false, bx: 0, by: 0, kx: 0, ky: 0, id: null, lastUse: 0 };
    var keys = {};

    function setFrom(px, py) {
      var dx = px - st.bx, dy = py - st.by;
      var len = Math.hypot(dx, dy);
      if (len > R) {
        /* drag past the edge and the base follows your finger */
        st.bx = px - dx / len * R;
        st.by = py - dy / len * R;
        dx = px - st.bx; dy = py - st.by; len = R;
      }
      st.kx = dx; st.ky = dy;
      var dead = 6;
      if (len < dead) { st.x = 0; st.y = 0; return; }
      st.x = dx / R; st.y = dy / R;
    }
    function local(e) {
      var b = el.getBoundingClientRect();
      return { x: e.clientX - b.left, y: e.clientY - b.top };
    }
    el.addEventListener('pointerdown', function (e) {
      if (st.id !== null) return;
      if (opts.onDown) opts.onDown();
      var p = local(e);
      st.id = e.pointerId; st.active = true;
      st.bx = p.x; st.by = p.y; st.kx = 0; st.ky = 0; st.x = 0; st.y = 0;
      st.lastUse = Date.now();
      try { el.setPointerCapture(e.pointerId); } catch (err) {}
      e.preventDefault();
    });
    el.addEventListener('pointermove', function (e) {
      if (e.pointerId !== st.id) return;
      var p = local(e);
      setFrom(p.x, p.y);
      st.lastUse = Date.now();
      e.preventDefault();
    });
    function up(e) {
      if (e.pointerId !== st.id) return;
      st.id = null; st.active = false; st.x = 0; st.y = 0;
    }
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);

    window.addEventListener('keydown', function (e) { keys[e.key.toLowerCase()] = true; st.lastUse = Date.now(); });
    window.addEventListener('keyup', function (e) { keys[e.key.toLowerCase()] = false; });

    /* the direction to move this frame, joystick first, then keys */
    st.read = function () {
      if (st.active) return { x: st.x, y: st.y };
      var x = (keys.arrowright || keys.d ? 1 : 0) - (keys.arrowleft || keys.a ? 1 : 0);
      var y = (keys.arrowdown || keys.s ? 1 : 0) - (keys.arrowup || keys.w ? 1 : 0);
      var len = Math.hypot(x, y) || 1;
      return { x: x / len, y: y / len };
    };
    /* draw the joystick in screen space (call after resetting the camera) */
    st.draw = function (ctx) {
      if (!st.active) return;
      ctx.globalAlpha = 0.35;
      ctx.fillStyle = '#FFFFFF';
      L2.draw.ell(ctx, st.bx, st.by, R, R); ctx.fill();
      ctx.globalAlpha = 0.6;
      ctx.lineWidth = 3; ctx.strokeStyle = L2.draw.INK; ctx.stroke();
      ctx.globalAlpha = 0.85;
      ctx.fillStyle = '#FFFFFF';
      L2.draw.ell(ctx, st.bx + st.kx, st.by + st.ky, R * 0.42, R * 0.42); ctx.fill(); ctx.stroke();
      ctx.globalAlpha = 1;
    };
    st.release = function () { st.id = null; st.active = false; st.x = 0; st.y = 0; keys = {}; };
    return st;
  };

  /* ---------- sound ---------- */
  /* Sounds are made from tones, so there are no files to load.
     Audio can only start after a tap, so call L2.sound.wake() from a tap. */
  var ac = null;
  L2.sound = {
    on: true,
    wake: function () {
      try {
        if (!ac) {
          var AC = window.AudioContext || window.webkitAudioContext;
          if (AC) ac = new AC();
        }
        if (ac && ac.state === 'suspended') ac.resume();
      } catch (e) { ac = null; }
    },
    /* f: start pitch, d: length in seconds, type: wave shape, v: volume,
       when: delay in seconds, f2: pitch to slide to */
    tone: function (f, d, type, v, when, f2) {
      if (!ac || !L2.sound.on) return;
      try {
        var o = ac.createOscillator(), g = ac.createGain();
        var t = ac.currentTime + (when || 0);
        o.type = type || 'sine';
        o.frequency.setValueAtTime(f, t);
        if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + d);
        g.gain.setValueAtTime(v || 0.08, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + d);
        o.connect(g); g.connect(ac.destination);
        o.start(t); o.stop(t + d + 0.02);
      } catch (e) {}
    },
    /* a short tune: list of pitches played one after another */
    tune: function (notes, gap, type, v) {
      notes.forEach(function (f, i) { L2.sound.tone(f, gap * 1.6, type || 'triangle', v || 0.1, i * gap); });
    }
  };

  /* ---------- floating words ---------- */
  L2.floats = function () {
    var list = [];
    return {
      add: function (x, y, text, color, size) {
        list.push({ x: x, y: y, text: text, color: color || '#FFFFFF', size: size || 22, life: 1 });
      },
      update: function (dt) {
        list.forEach(function (f) { f.life -= dt; f.y -= 40 * dt; });
        list = list.filter(function (f) { return f.life > 0; });
      },
      draw: function (ctx, font) {
        list.forEach(function (f) {
          ctx.globalAlpha = Math.min(1, f.life * 2);
          ctx.font = '700 ' + f.size + 'px ' + (font || 'Fredoka, sans-serif');
          ctx.textAlign = 'center';
          ctx.lineWidth = 5; ctx.lineJoin = 'round'; ctx.strokeStyle = L2.draw.INK; ctx.strokeText(f.text, f.x, f.y);
          ctx.fillStyle = f.color; ctx.fillText(f.text, f.x, f.y);
        });
        ctx.globalAlpha = 1;
      }
    };
  };

  /* ---------- toast ---------- */
  var toastTimer = null;
  L2.toast = function (msg) {
    var el = document.getElementById('l2toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'l2toast';
      el.setAttribute('role', 'status');
      document.body.appendChild(el);
    }
    el.textContent = msg;
    el.classList.remove('show'); void el.offsetWidth; el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('show'); }, 1800);
  };

  /* ---------- saving ---------- */
  L2.store = {
    load: function (key, fallback) {
      try {
        var v = JSON.parse(localStorage.getItem(key) || 'null');
        return v === null ? fallback : v;
      } catch (e) { return fallback; }
    },
    save: function (key, value) {
      try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) {}
    },
    clear: function (key) { try { localStorage.removeItem(key); } catch (e) {} }
  };

  /* ---------- play time log ---------- */
  /* Uses the same kgLog format as kidkit.js so playtime.html can show it:
     {"2026-12-06": {"frost-camp": 312, ...}}
     isPlaying() should return true only while the game is really running.
     Time stops counting after 90 seconds with no touches. */
  L2.playLog = function (game, isPlaying, lastTouch) {
    var pending = 0;
    function today() {
      var d = new Date();
      return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    }
    function flush() {
      if (!pending) return;
      try {
        var log = JSON.parse(localStorage.getItem('kgLog') || '{}'), d = today();
        log[d] = log[d] || {};
        log[d][game] = (log[d][game] || 0) + pending;
        pending = 0;
        localStorage.setItem('kgLog', JSON.stringify(log));
      } catch (e) {}
    }
    setInterval(function () {
      var ok = false;
      try { ok = isPlaying() && Date.now() - lastTouch() < 90000; } catch (e) {}
      if (ok && !document.hidden) pending++;
      if (pending >= 15) flush();
    }, 1000);
    document.addEventListener('visibilitychange', function () { if (document.hidden) flush(); });
    window.addEventListener('pagehide', flush);
  };

  /* ---------- pop up card ---------- */
  /* The page has <div id="cardWrap"><div id="card">...</div></div>.
     L2.card.show(html) fills the card and shows it; L2.card.hide() hides it. */
  L2.card = {
    show: function (html) {
      var wrap = document.getElementById('cardWrap');
      document.getElementById('card').innerHTML = html;
      wrap.hidden = false;
    },
    hide: function () { document.getElementById('cardWrap').hidden = true; },
    open: function () { return !document.getElementById('cardWrap').hidden; }
  };

  window.L2 = L2;
})();

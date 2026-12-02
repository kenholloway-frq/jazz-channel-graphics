/*
 * HTML overlay runtime for Frequency Studio (Dynamic Overlay, HTML, 1920 x 1080). Brand-neutral.
 *
 * One clock drives everything: draw(t) sets the whole graphic from the time t in seconds, so playback, freezing on a
 * frame and frame-accurate capture all show exactly the same thing.
 *
 * On load the page reads its copy (data.json next to the page, or ?data=), waits for its fonts, plays in -> hold -> out
 * once and ends fully clear. If the copy can't be read within 2.5 s it uses the built-in copy, so it never airs blank.
 *
 * Address options (all optional):
 *   ?data=<url>   read the copy from elsewhere (JSON)
 *   ?item=<n>     always show entry n of the list (counting from 0). Default: a different one every minute
 *   ?dur=<s>      total length in seconds (the hold stretches; entrance and exit keep their timing)
 *   ?loop=1       repeat, picking the next entry each time (for testing and demos)
 *   ?at=<s>       freeze at that moment (for screenshots)
 * Nothing is stored or sent anywhere.
 */
(function () {
  'use strict';
  const Q = new URLSearchParams(location.search);
  const NS = 'http://www.w3.org/2000/svg';

  // Easing: cubic-bezier curves, the same set as the Lottie kit.
  const E = {
    linear: [0, 0, 1, 1], outQuint: [0.22, 1, 0.36, 1], outExpo: [0.16, 1, 0.3, 1], outQuart: [0.25, 1, 0.5, 1],
    outCubic: [0.33, 1, 0.68, 1], outBack: [0.34, 1.45, 0.64, 1], inQuint: [0.64, 0, 0.78, 0], inExpo: [0.7, 0, 0.84, 0],
    inQuart: [0.5, 0, 0.75, 0], inCubic: [0.32, 0, 0.67, 0], inOutCubic: [0.65, 0, 0.35, 1], exit: [0.55, 0, 1, 0.45],
  };
  const bez = (p1x, p1y, p2x, p2y) => {
    const cx = 3 * p1x, bx = 3 * (p2x - p1x) - cx, ax = 1 - cx - bx, cy = 3 * p1y, by = 3 * (p2y - p1y) - cy, ay = 1 - cy - by;
    const sx = (t) => ((ax * t + bx) * t + cx) * t, sy = (t) => ((ay * t + by) * t + cy) * t, dx = (t) => (3 * ax * t + 2 * bx) * t + cx;
    return (x) => {
      if (x <= 0) return 0; if (x >= 1) return 1;
      let t = x;
      for (let i = 0; i < 8; i++) { const d = dx(t); if (Math.abs(d) < 1e-6) break; t -= (sx(t) - x) / d; }
      if (t < 0 || t > 1) { let lo = 0, hi = 1; t = x; for (let i = 0; i < 30; i++) { const v = sx(t); if (Math.abs(v - x) < 1e-6) break; if (v < x) lo = t; else hi = t; t = (lo + hi) / 2; } }
      return sy(t);
    };
  };
  const EF = {}; for (const k in E) EF[k] = bez(...E[k]);
  const ease = (name, x) => (EF[name] || EF.linear)(x);
  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const lerp = (a, b, p) => Array.isArray(a) ? a.map((v, i) => v + (b[i] - v) * p) : a + (b - a) * p;
  /** 0..1 progress of t through [a, a + d], eased. */
  const prog = (t, a, d, e = 'linear') => ease(e, clamp((t - a) / d));
  /** kf(t, [[t0, v0, 'outExpo'], [t1, v1, 'hold'], [t2, v2]]): the ease on a key shapes the segment that starts there. */
  function kf(t, keys) {
    if (t <= keys[0][0]) return keys[0][1];
    for (let i = 0; i < keys.length - 1; i++) {
      const [t0, v0, e] = keys[i], [t1, v1] = keys[i + 1];
      if (t < t1) return e === 'hold' ? v0 : lerp(v0, v1, ease(e || 'linear', (t - t0) / (t1 - t0)));
    }
    return keys[keys.length - 1][1];
  }
  /** In -> hold -> out envelope, 0..1. */
  const env = (t, inAt, inDur, outAt, outDur, ein = 'outCubic', eout = 'inCubic') =>
    t < outAt ? prog(t, inAt, inDur, ein) : 1 - prog(t, outAt, outDur, eout);

  const el = (tag, attrs = {}, parent) => {
    const n = tag.startsWith('svg:') ? document.createElementNS(NS, tag.slice(4)) : document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'text') n.textContent = v; else if (k === 'style' && typeof v === 'object') Object.assign(n.style, v); else n.setAttribute(k, v);
    }
    if (parent) parent.appendChild(n);
    return n;
  };
  /** Split a node's text into spans by 'chars' or 'words'. Words never break across lines. */
  function split(node, unit = 'chars') {
    const text = node.textContent; node.textContent = '';
    const spans = [];
    for (const p of text.split(/(\s+)/)) {
      if (!p) continue;
      if (/^\s+$/.test(p)) { node.appendChild(document.createTextNode(' ')); continue; }
      const word = el('span', { style: { display: 'inline-block', whiteSpace: 'nowrap' } }, node);
      if (unit === 'words') { spans.push(word); word.textContent = p; continue; }
      for (const ch of [...p]) spans.push(el('span', { text: ch, style: { display: 'inline-block', whiteSpace: 'pre' } }, word));
    }
    return spans;
  }
  /** Staggered sweep: each span eases over `band` of the duration, in order. fn(span, p) gets 0..1. */
  function sweep(spans, t, at, dur, fn, { band = 0.35, e = 'outQuart' } = {}) {
    const n = spans.length; if (!n) return;
    const each = dur * band, step = n > 1 ? (dur - each) / (n - 1) : 0;
    spans.forEach((s, i) => fn(s, ease(e, clamp((t - at - i * step) / each))));
  }
  /** Shrink a box's font size until its text fits (one line: width; more: height). Returns the size used. */
  function fit(node, max, min, { lines = 1 } = {}) {
    let size = max;
    node.style.fontSize = size + 'px';
    const over = () => lines === 1 ? node.scrollWidth > node.clientWidth + 1 : node.scrollHeight > node.clientHeight + 1;
    while (over() && size > min) { size -= 1; node.style.fontSize = size + 'px'; }
    return size;
  }

  // ---------------- data ----------------
  const merge = (a, b) => {
    if (!b || typeof b !== 'object' || Array.isArray(b)) return b === undefined ? a : b;
    const o = { ...(a || {}) }; for (const k of Object.keys(b)) o[k] = merge(o[k], b[k]); return o;
  };
  async function loadData(defaults) {
    try {
      const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), 2500);
      const r = await fetch(Q.get('data') || 'data.json', { cache: 'no-store', signal: ctl.signal }); clearTimeout(timer);
      if (!r.ok) throw new Error(r.status);
      return { data: merge(defaults, await r.json()), from: 'file' };
    } catch (e) {
      console.warn('copy not readable, using the built-in copy:', e);
      return { data: defaults, from: 'built-in' };
    }
  }
  let turn = 0; // advances on each loop so ?loop=1 walks through the list
  /** One entry from a list: ?item=n, else a different one every minute (so each play differs). */
  const pick = (L) => {
    if (!Array.isArray(L) || !L.length) return null;
    const i = (Q.has('item') ? +Q.get('item') : Math.floor(Date.now() / 60000)) + turn;
    return L[((i % L.length) + L.length) % L.length];
  };

  // ---------------- the stage ----------------
  /** FQ.stage({ id, duration, markers: { hold, out }, fonts: [css font strings], defaults, setup(data, root) -> { draw(t, T) } }) */
  function stage(cfg) {
    const root = el('div', { id: 'stage', style: { position: 'absolute', left: '0', top: '0', width: '1920px', height: '1080px', overflow: 'hidden', transformOrigin: '0 0', visibility: 'hidden' } }, document.body);
    const fitWindow = () => { const s = Math.min(innerWidth / 1920, innerHeight / 1080) || 1; root.style.transform = s === 1 ? '' : `scale(${s})`; };
    fitWindow(); addEventListener('resize', fitWindow);

    let draw = null, T = null, data = null;
    function build() {
      root.innerHTML = '';
      draw = (cfg.setup(data, root) || {}).draw;
      const END = +Q.get('dur') || cfg.duration;
      const tail = cfg.duration - cfg.markers.out;
      T = { IN: 0, HOLD: cfg.markers.hold, OUT: Math.max(cfg.markers.hold + 0.5, END - tail), END };
    }
    const show = (t) => { draw(clamp(t, 0, T.END), T); root.style.visibility = 'visible'; };

    const fontsReady = document.fonts ? Promise.race([
      Promise.all((cfg.fonts || []).map((f) => document.fonts.load(f))),
      new Promise((r) => setTimeout(r, 2500)),
    ]) : Promise.resolve();

    (async () => {
      const loaded = await loadData(cfg.defaults || {});
      data = loaded.data;
      await fontsReady;
      build();
      window.__info = { id: cfg.id, copy: loaded.from, duration: T.END, markers: { in: [0, T.HOLD], hold: [T.HOLD, T.OUT], out: [T.OUT, T.END] } };
      window.__seek = (t) => show(t);
      if (Q.has('at')) { show(+Q.get('at')); window.__ready = true; return; }
      const loop = Q.get('loop') === '1';
      let start = performance.now();
      const frame = (now) => {
        let t = (now - start) / 1000;
        if (loop && t >= T.END + 1) { turn += 1; build(); start = now; t = 0; } // one clear second between plays
        show(t);
        if (loop || t < T.END) requestAnimationFrame(frame);
      };
      requestAnimationFrame(frame);
      window.__ready = true;
    })();
  }

  window.FQ = { stage, ease, prog, kf, env, clamp, lerp, el, split, sweep, fit, pick, merge, NS };
})();

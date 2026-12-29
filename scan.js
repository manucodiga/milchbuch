/* Scan – fotografierte Dokumente zuschneiden, entzerren und wie einen Scan aufbereiten.
 * Läuft vollständig lokal im Browser, ohne Bibliothek und ohne Server.
 * Gemeinsames Modul von Milchbuch und Briefpost. MIT-Lizenz.
 *
 * Scan.edit(bild) -> Promise:
 *   Canvas mit dem bearbeiteten Dokument,
 *   das unveränderte Bild (wenn «Original-Foto» gewählt wurde) oder
 *   null (wenn abgebrochen wurde).
 */
(function () {
  'use strict';
  var WORK = 2400;   // maximale Kantenlänge für die Bearbeitung
  var DET = 360;     // Kantenlänge für die Eckenerkennung
  var OUT = 2000;    // maximale Kantenlänge des Ergebnisses
  var MODES = [['scan', 'Scan'], ['gray', 'Graustufen'], ['color', 'Farbe']];

  function el(tag, cls, html) { var e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; }
  function sizeOf(s) { return { w: s.naturalWidth || s.width, h: s.naturalHeight || s.height }; }
  function canvasOf(src, max) {
    var z = sizeOf(src), s = Math.min(1, max / Math.max(z.w, z.h));
    var c = document.createElement('canvas'); c.width = Math.max(1, Math.round(z.w * s)); c.height = Math.max(1, Math.round(z.h * s));
    var x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(src, 0, 0, c.width, c.height);
    return c;
  }
  function getPref() { try { return localStorage.getItem('scanMode') || 'scan'; } catch (e) { return 'scan'; } }
  function setPref(m) { try { localStorage.setItem('scanMode', m); } catch (e) { /* egal */ } }

  // ---------------------------------------------------------------- Eckenerkennung
  function grayOf(d, n) {
    var g = new Float32Array(n);
    for (var i = 0, j = 0; i < n; i++, j += 4) g[i] = 0.299 * d[j] + 0.587 * d[j + 1] + 0.114 * d[j + 2];
    return g;
  }
  function boxBlur(g, w, h, r) {
    var t = new Float32Array(w * h), o = new Float32Array(w * h), x, y, s, k;
    for (y = 0; y < h; y++) {
      s = 0; k = 0;
      for (x = -r; x < w + r; x++) {
        if (x + r < w && x + r >= 0) { s += g[y * w + x + r]; k++; }
        if (x - r - 1 >= 0) { s -= g[y * w + x - r - 1]; k--; }
        if (x >= 0 && x < w) t[y * w + x] = s / k;
      }
    }
    for (x = 0; x < w; x++) {
      s = 0; k = 0;
      for (y = -r; y < h + r; y++) {
        if (y + r < h && y + r >= 0) { s += t[(y + r) * w + x]; k++; }
        if (y - r - 1 >= 0) { s -= t[(y - r - 1) * w + x]; k--; }
        if (y >= 0 && y < h) o[y * w + x] = s / k;
      }
    }
    return o;
  }
  function otsu(g) {
    var hist = new Float64Array(256), n = g.length, i, t;
    for (i = 0; i < n; i++) hist[Math.min(255, Math.max(0, g[i] | 0))]++;
    var sum = 0; for (i = 0; i < 256; i++) sum += i * hist[i];
    var sumB = 0, wB = 0, best = 0, th = 128;
    for (t = 0; t < 256; t++) {
      wB += hist[t]; if (!wB) continue;
      var wF = n - wB; if (!wF) break;
      sumB += t * hist[t];
      var mB = sumB / wB, mF = (sum - sumB) / wF, v = wB * wF * (mB - mF) * (mB - mF);
      if (v > best) { best = v; th = t; }
    }
    return th;
  }
  function quadArea(q) {
    var a = 0;
    for (var i = 0; i < 4; i++) { var p = q[i], r = q[(i + 1) % 4]; a += p.x * r.y - r.x * p.y; }
    return Math.abs(a) / 2;
  }
  // Liefert die vier Ecken (oben links, oben rechts, unten rechts, unten links) in Anteilen 0..1 oder null.
  function detect(src) {
    var c = canvasOf(src, DET), w = c.width, h = c.height, n = w * h;
    var g = boxBlur(grayOf(c.getContext('2d').getImageData(0, 0, w, h).data, n), w, h, 2);
    var th = otsu(g);
    // Das Blatt ist die grösste zusammenhängende helle Fläche
    var lab = new Int32Array(n), q = new Int32Array(n), best = -1, bestSize = 0, id = 0, i;
    for (i = 0; i < n; i++) {
      if (lab[i] || g[i] <= th) continue;
      id++; var head = 0, tail = 0, size = 0; q[tail++] = i; lab[i] = id;
      while (head < tail) {
        var p = q[head++], px = p % w, py = (p - px) / w; size++;
        if (px > 0 && !lab[p - 1] && g[p - 1] > th) { lab[p - 1] = id; q[tail++] = p - 1; }
        if (px < w - 1 && !lab[p + 1] && g[p + 1] > th) { lab[p + 1] = id; q[tail++] = p + 1; }
        if (py > 0 && !lab[p - w] && g[p - w] > th) { lab[p - w] = id; q[tail++] = p - w; }
        if (py < h - 1 && !lab[p + w] && g[p + w] > th) { lab[p + w] = id; q[tail++] = p + w; }
      }
      if (size > bestSize) { bestSize = size; best = id; }
    }
    if (best < 0 || bestSize < n * 0.15) return null;
    // Extrempunkte entlang der Diagonalen
    var tl = null, tr = null, br = null, bl = null, s1 = Infinity, s2 = -Infinity, d1 = -Infinity, d2 = Infinity;
    for (i = 0; i < n; i++) {
      if (lab[i] !== best) continue;
      var x = i % w, y = (i - x) / w, s = x + y, d = x - y;
      if (s < s1) { s1 = s; tl = { x: x, y: y }; }
      if (s > s2) { s2 = s; br = { x: x, y: y }; }
      if (d > d1) { d1 = d; tr = { x: x, y: y }; }
      if (d < d2) { d2 = d; bl = { x: x, y: y }; }
    }
    var quad = [tl, tr, br, bl].map(function (p) { return { x: (p.x + 0.5) / w, y: (p.y + 0.5) / h }; });
    var a = quadArea(quad);
    if (a < 0.15 || a > 0.995) return null;
    return quad;
  }
  function defaultQuad() { return [{ x: 0.04, y: 0.04 }, { x: 0.96, y: 0.04 }, { x: 0.96, y: 0.96 }, { x: 0.04, y: 0.96 }]; }
  function fullQuad() { return [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }]; }

  // ---------------------------------------------------------------- Entzerrung
  // Homographie, die das Rechteck (0,0)-(W,H) auf die Ecken q abbildet
  function homography(W, H, q) {
    var src = [[0, 0], [W, 0], [W, H], [0, H]], A = [], b = [], i, j, k;
    for (i = 0; i < 4; i++) {
      var x = src[i][0], y = src[i][1], u = q[i].x, v = q[i].y;
      A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u);
      A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v);
    }
    for (i = 0; i < 8; i++) {
      var m = i; for (j = i + 1; j < 8; j++) if (Math.abs(A[j][i]) > Math.abs(A[m][i])) m = j;
      var t = A[i]; A[i] = A[m]; A[m] = t; t = b[i]; b[i] = b[m]; b[m] = t;
      for (j = i + 1; j < 8; j++) {
        var f = A[j][i] / A[i][i];
        for (k = i; k < 8; k++) A[j][k] -= f * A[i][k];
        b[j] -= f * b[i];
      }
    }
    var hh = new Array(8);
    for (i = 7; i >= 0; i--) { var s = b[i]; for (j = i + 1; j < 8; j++) s -= A[i][j] * hh[j]; hh[i] = s / A[i][i]; }
    return hh;
  }
  function dist(a, b) { return Math.sqrt((a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y)); }
  // Höhe/Breite des echten Blatts aus den Bildecken, unter Annahme einer Lochkamera mit Bildmitte als Hauptpunkt.
  function trueRatio(q, sw, sh) {
    var u0 = sw / 2, v0 = sh / 2;
    function m(p) { return [p.x - u0, p.y - v0, 1]; }
    function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
    function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
    var m1 = m(q[0]), m2 = m(q[1]), m4 = m(q[2]), m3 = m(q[3]);
    var c14 = cross(m1, m4), a = dot(cross(m2, m4), m3), b = dot(cross(m3, m4), m2);
    if (!a || !b) return null;
    var k2 = dot(c14, m3) / a, k3 = dot(c14, m2) / b;
    var n2 = [k2 * m2[0] - m1[0], k2 * m2[1] - m1[1], k2 * m2[2] - m1[2]];
    var n3 = [k3 * m3[0] - m1[0], k3 * m3[1] - m1[1], k3 * m3[2] - m1[2]];
    var diag = Math.sqrt(sw * sw + sh * sh), w2, h2;
    if (Math.abs(n2[2]) < 1e-9 || Math.abs(n3[2]) < 1e-9) return null;
    var f2 = -(n2[0] * n3[0] + n2[1] * n3[1]) / (n2[2] * n3[2]);
    if (!(f2 > 0)) return null;
    var f = Math.sqrt(f2);
    if (f < 0.3 * diag || f > 4 * diag) return null; // unplausible Brennweite: Perspektive zu schwach für eine Schätzung
    w2 = (n2[0] * n2[0] + n2[1] * n2[1]) / f2 + n2[2] * n2[2];
    h2 = (n3[0] * n3[0] + n3[1] * n3[1]) / f2 + n3[2] * n3[2];
    var r = Math.sqrt(h2 / w2);
    return r > 0.2 && r < 5 ? r : null;
  }
  function warp(work, quadN) {
    var sw = work.width, sh = work.height;
    var q = quadN.map(function (p) { return { x: p.x * sw, y: p.y * sh }; });
    var W = Math.max(dist(q[0], q[1]), dist(q[3], q[2])), H = Math.max(dist(q[0], q[3]), dist(q[1], q[2]));
    // Wahres Seitenverhältnis aus der Perspektive schätzen (Zhang & He), sonst gemessenes verwenden
    var r = trueRatio(q, sw, sh) || H / W, a4 = Math.SQRT2;
    if (Math.abs(r - a4) < 0.12) r = a4; else if (Math.abs(1 / r - a4) < 0.12) r = 1 / a4; // A4 hoch/quer
    if (r >= 1) { H = Math.max(H, W * r); W = H / r; } else { W = Math.max(W, H / r); H = W * r; }
    var s = Math.min(1, OUT / Math.max(W, H)); W = Math.max(8, Math.round(W * s)); H = Math.max(8, Math.round(H * s));
    var hm = homography(W, H, q);
    var sd = work.getContext('2d').getImageData(0, 0, sw, sh).data;
    var out = document.createElement('canvas'); out.width = W; out.height = H;
    var ox = out.getContext('2d'), od = ox.createImageData(W, H), o = od.data;
    for (var y = 0, k = 0; y < H; y++) {
      for (var x = 0; x < W; x++, k += 4) {
        var den = hm[6] * x + hm[7] * y + 1;
        var u = (hm[0] * x + hm[1] * y + hm[2]) / den, v = (hm[3] * x + hm[4] * y + hm[5]) / den;
        if (u < 0) u = 0; else if (u > sw - 1.001) u = sw - 1.001;
        if (v < 0) v = 0; else if (v > sh - 1.001) v = sh - 1.001;
        var x0 = u | 0, y0 = v | 0, fx = u - x0, fy = v - y0;
        var i00 = (y0 * sw + x0) * 4, i10 = i00 + 4, i01 = i00 + sw * 4, i11 = i01 + 4;
        for (var c = 0; c < 3; c++) {
          var t0 = sd[i00 + c] + (sd[i10 + c] - sd[i00 + c]) * fx, t1 = sd[i01 + c] + (sd[i11 + c] - sd[i01 + c]) * fx;
          o[k + c] = t0 + (t1 - t0) * fy;
        }
        o[k + 3] = 255;
      }
    }
    ox.putImageData(od, 0, 0);
    return out;
  }

  // ---------------------------------------------------------------- Filter
  // Hintergrund (Papierhelligkeit) blockweise schätzen, damit Schatten und Farbstiche verschwinden
  function background(g, w, h) {
    var B = Math.max(12, Math.round(Math.max(w, h) / 48)), gw = Math.ceil(w / B), gh = Math.ceil(h / B);
    var m = new Float32Array(gw * gh), i, j, x, y;
    for (j = 0; j < gh; j++) for (i = 0; i < gw; i++) {
      // 90%-Wert statt Maximum: robust gegen einzelne helle Pixel
      var vals = [], x1 = Math.min(w, (i + 1) * B), y1 = Math.min(h, (j + 1) * B);
      for (y = j * B; y < y1; y += 2) for (x = i * B; x < x1; x += 2) vals.push(g[y * w + x]);
      vals.sort(function (a, b) { return a - b; });
      m[j * gw + i] = vals[Math.floor(vals.length * 0.9)] || 255;
    }
    // Blöcke mit viel Schrift (dunkler als ihre Nachbarn) anheben, dann glätten
    var d = new Float32Array(gw * gh);
    for (j = 0; j < gh; j++) for (i = 0; i < gw; i++) {
      var mx = 0;
      for (y = Math.max(0, j - 1); y <= Math.min(gh - 1, j + 1); y++) for (x = Math.max(0, i - 1); x <= Math.min(gw - 1, i + 1); x++) mx = Math.max(mx, m[y * gw + x]);
      d[j * gw + i] = mx;
    }
    d = boxBlur(d, gw, gh, 1);
    return { d: d, gw: gw, gh: gh, B: B };
  }
  function bgAt(bg, x, y) {
    var fx = x / bg.B - 0.5, fy = y / bg.B - 0.5;
    if (fx < 0) fx = 0; if (fy < 0) fy = 0;
    var x0 = Math.min(bg.gw - 1, fx | 0), y0 = Math.min(bg.gh - 1, fy | 0), x1 = Math.min(bg.gw - 1, x0 + 1), y1 = Math.min(bg.gh - 1, y0 + 1);
    var ax = Math.min(1, fx - x0), ay = Math.min(1, fy - y0), d = bg.d, gw = bg.gw;
    var t0 = d[y0 * gw + x0] + (d[y0 * gw + x1] - d[y0 * gw + x0]) * ax, t1 = d[y1 * gw + x0] + (d[y1 * gw + x1] - d[y1 * gw + x0]) * ax;
    return t0 + (t1 - t0) * ay;
  }
  function applyFilter(src, mode) {
    var w = src.width, h = src.height, out = document.createElement('canvas'); out.width = w; out.height = h;
    var ox = out.getContext('2d');
    ox.drawImage(src, 0, 0);
    if (mode === 'color') return out;
    var id = ox.getImageData(0, 0, w, h), p = id.data, n = w * h;
    var g = grayOf(p, n), bg = background(g, w, h);
    var lo = mode === 'scan' ? 0.5 : 0.15, hi = mode === 'scan' ? 0.9 : 0.96;
    for (var y = 0, i = 0; y < h; y++) {
      for (var x = 0; x < w; x++, i++) {
        var b = bgAt(bg, x, y); if (b < 40) b = 40;
        var v = g[i] / b; v = (v - lo) / (hi - lo);
        if (v < 0) v = 0; else if (v > 1) v = 1;
        if (mode === 'scan') v = v * v * (3 - 2 * v); // weiche S-Kurve: Schrift satt, Papier weiss
        var c = v * 255, k = i * 4;
        p[k] = p[k + 1] = p[k + 2] = c;
      }
    }
    ox.putImageData(id, 0, 0);
    return out;
  }
  function rotate(c, turns) {
    turns = ((turns % 4) + 4) % 4;
    if (!turns) return c;
    var o = document.createElement('canvas'), x = o.getContext('2d');
    o.width = turns % 2 ? c.height : c.width; o.height = turns % 2 ? c.width : c.height;
    x.translate(o.width / 2, o.height / 2); x.rotate(turns * Math.PI / 2); x.drawImage(c, -c.width / 2, -c.height / 2);
    return o;
  }

  // ---------------------------------------------------------------- Oberfläche
  var CSS = '' +
    '.scan-ed{position:fixed;top:0;left:0;right:0;bottom:0;z-index:70;background:#111;color:#fff;display:flex;flex-direction:column;' +
    'padding:env(safe-area-inset-top) 0 env(safe-area-inset-bottom);font:16px/1.3 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;' +
    '-webkit-user-select:none;user-select:none}' +
    '.scan-top{display:flex;align-items:center;justify-content:space-between;padding:10px 12px}' +
    '.scan-top b{font-size:17px}' +
    '.scan-ed button{font:inherit;color:#fff;background:transparent;border:0;padding:8px 6px;cursor:pointer}' +
    '.scan-top .go{font-weight:600;color:#7fc4ff}' +
    '.scan-stage{flex:1;position:relative;overflow:hidden;touch-action:none;margin:0 12px}' +
    '.scan-stage canvas,.scan-stage svg,.scan-stage img{position:absolute}' +
    '.scan-stage img{box-shadow:0 2px 12px rgba(0,0,0,.6);background:#fff}' +
    '.scan-loupe{position:absolute;top:8px;width:116px;height:116px;border-radius:50%;border:3px solid #fff;box-shadow:0 2px 10px rgba(0,0,0,.6);display:none;pointer-events:none;overflow:hidden}' +
    '.scan-bar{display:flex;gap:8px;padding:10px 12px;flex-wrap:wrap;justify-content:center}' +
    '.scan-bar button{background:#2a2a2a;border-radius:10px;padding:10px 12px;flex:1;min-width:0;font-size:15px;white-space:nowrap}' +
    '.scan-bar button.on{background:#fff;color:#111;font-weight:600}' +
    '.scan-hint{text-align:center;color:#aaa;font-size:13px;margin:0 12px 6px;min-height:17px}' +
    '.scan-busy{position:absolute;top:0;left:0;right:0;bottom:0;display:flex;align-items:center;justify-content:center;color:#ddd;background:rgba(17,17,17,.6)}';

  function injectCss() {
    if (document.getElementById('scan-css')) return;
    var s = el('style'); s.id = 'scan-css'; s.textContent = CSS; document.head.appendChild(s);
  }
  function later(fn) { return new Promise(function (res, rej) { setTimeout(function () { try { res(fn()); } catch (e) { rej(e); } }, 30); }); }

  function edit(img) {
    injectCss();
    return new Promise(function (resolve) {
      var work = canvasOf(img, WORK);
      var quad = detect(work), found = !!quad;
      if (!quad) quad = defaultQuad();
      var mode = getPref(), turns = 0, warped = null, result = null;

      var root = el('div', 'scan-ed');
      var top = el('div', 'scan-top'), stage = el('div', 'scan-stage'), hint = el('p', 'scan-hint'), bar = el('div', 'scan-bar');
      root.appendChild(top); root.appendChild(stage); root.appendChild(hint); root.appendChild(bar);
      document.body.appendChild(root);

      function finish(v) { window.removeEventListener('resize', relayout); root.parentNode.removeChild(root); resolve(v); }

      // ---------- Schritt 1: Ecken
      var view, svg, poly, dots, loupe, lc, fit;
      function step1() {
        top.innerHTML = '';
        var cancel = el('button', '', 'Abbrechen'), title = el('b', '', 'Zuschneiden'), next = el('button', 'go', 'Weiter');
        top.appendChild(cancel); top.appendChild(title); top.appendChild(next);
        cancel.onclick = function () { finish(null); };
        next.onclick = function () { step2(); };
        bar.innerHTML = '';
        var bAuto = el('button', '', 'Automatisch'), bFull = el('button', '', 'Ganzes Bild'), bOrig = el('button', '', 'Original-Foto');
        bar.appendChild(bAuto); bar.appendChild(bFull); bar.appendChild(bOrig);
        bAuto.onclick = function () { var d = detect(work); quad = d || defaultQuad(); found = !!d; drawQuad(); setHint(); };
        bFull.onclick = function () { quad = fullQuad(); drawQuad(); hint.textContent = 'Ganzes Bild ausgewählt.'; };
        bOrig.onclick = function () { finish(img); };
        stage.innerHTML = '';
        view = el('canvas'); stage.appendChild(view);
        svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); stage.appendChild(svg);
        poly = document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
        poly.setAttribute('fill', 'rgba(127,196,255,.18)'); poly.setAttribute('stroke', '#7fc4ff'); poly.setAttribute('stroke-width', '2');
        svg.appendChild(poly);
        dots = [0, 1, 2, 3].map(function (i) {
          var c = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
          c.setAttribute('r', '13'); c.setAttribute('fill', 'rgba(255,255,255,.25)'); c.setAttribute('stroke', '#fff'); c.setAttribute('stroke-width', '3');
          c.style.cursor = 'grab'; svg.appendChild(c); return c;
        });
        loupe = el('div', 'scan-loupe'); lc = el('canvas'); lc.width = lc.height = 232; lc.style.width = lc.style.height = '116px';
        loupe.appendChild(lc); stage.appendChild(loupe);
        relayout(); setHint(); bindDrag();
      }
      function setHint() {
        hint.textContent = found ? 'Blatt erkannt. Ziehe die Punkte auf die Ecken, falls nötig.' : 'Ecken nicht sicher erkannt – ziehe die Punkte auf die Ecken des Blatts.';
      }
      function relayout() {
        if (!view || !view.parentNode) { if (result) showResult(); return; }
        var sw = stage.clientWidth, sh = stage.clientHeight, s = Math.min(sw / work.width, sh / work.height);
        var w = Math.round(work.width * s), h = Math.round(work.height * s), dpr = Math.min(2, window.devicePixelRatio || 1);
        fit = { x: Math.round((sw - w) / 2), y: Math.round((sh - h) / 2), w: w, h: h };
        view.width = Math.round(w * dpr); view.height = Math.round(h * dpr);
        view.style.left = fit.x + 'px'; view.style.top = fit.y + 'px'; view.style.width = w + 'px'; view.style.height = h + 'px';
        view.getContext('2d').drawImage(work, 0, 0, view.width, view.height);
        svg.setAttribute('width', sw); svg.setAttribute('height', sh); svg.style.left = '0px'; svg.style.top = '0px';
        drawQuad();
      }
      function toScreen(p) { return { x: fit.x + p.x * fit.w, y: fit.y + p.y * fit.h }; }
      function drawQuad() {
        var pts = quad.map(toScreen);
        poly.setAttribute('points', pts.map(function (p) { return p.x + ',' + p.y; }).join(' '));
        dots.forEach(function (c, i) { c.setAttribute('cx', pts[i].x); c.setAttribute('cy', pts[i].y); });
      }
      function showLoupe(p) {
        var s = toScreen(p), x = lc.getContext('2d'), z = 3, r = lc.width / 2;
        loupe.style.display = 'block';
        loupe.style.left = (s.x < stage.clientWidth / 2 ? stage.clientWidth - 124 : 8) + 'px';
        x.fillStyle = '#000'; x.fillRect(0, 0, lc.width, lc.height);
        var cx = p.x * work.width, cy = p.y * work.height, span = lc.width / z * (work.width / (fit.w * 2));
        x.drawImage(work, cx - span / 2, cy - span / 2, span, span, 0, 0, lc.width, lc.height);
        x.strokeStyle = '#7fc4ff'; x.lineWidth = 3;
        x.beginPath(); x.moveTo(r, r - 26); x.lineTo(r, r + 26); x.moveTo(r - 26, r); x.lineTo(r + 26, r); x.stroke();
      }
      function bindDrag() {
        var active = -1, off = null;
        function pos(ev) { var b = stage.getBoundingClientRect(); return { x: ev.clientX - b.left, y: ev.clientY - b.top }; }
        function nearest(pt) {
          var best = -1, bd = 1e9;
          quad.forEach(function (q, i) { var s = toScreen(q), d = Math.hypot(s.x - pt.x, s.y - pt.y); if (d < bd) { bd = d; best = i; } });
          return bd < 60 ? best : -1;
        }
        stage.onpointerdown = function (ev) {
          var pt = pos(ev); active = nearest(pt); if (active < 0) return;
          var s = toScreen(quad[active]); off = { x: s.x - pt.x, y: s.y - pt.y };
          try { stage.setPointerCapture(ev.pointerId); } catch (e) { /* egal */ }
          showLoupe(quad[active]); ev.preventDefault();
        };
        stage.onpointermove = function (ev) {
          if (active < 0) return;
          var pt = pos(ev), x = (pt.x + off.x - fit.x) / fit.w, y = (pt.y + off.y - fit.y) / fit.h;
          quad[active] = { x: Math.max(0, Math.min(1, x)), y: Math.max(0, Math.min(1, y)) };
          drawQuad(); showLoupe(quad[active]); ev.preventDefault();
        };
        stage.onpointerup = stage.onpointercancel = function () { active = -1; loupe.style.display = 'none'; };
      }

      // ---------- Schritt 2: Ergebnis
      var resImg = null;
      function showResult() {
        if (!resImg) return;
        var sw = stage.clientWidth, sh = stage.clientHeight, s = Math.min(sw / result.width, sh / result.height);
        var w = Math.round(result.width * s), h = Math.round(result.height * s);
        resImg.style.width = w + 'px'; resImg.style.height = h + 'px';
        resImg.style.left = Math.round((sw - w) / 2) + 'px'; resImg.style.top = Math.round((sh - h) / 2) + 'px';
      }
      function render() {
        var busy = el('div', 'scan-busy', 'Wird bearbeitet …'); stage.appendChild(busy);
        return later(function () {
          if (!warped) warped = warp(work, quad);
          result = applyFilter(rotate(warped, turns), mode);
          // kleine Vorschau statt Vollbild, schont den Speicher auf alten iPhones
          var pv = canvasOf(result, 1200);
          stage.innerHTML = ''; resImg = el('img'); resImg.alt = ''; resImg.src = pv.toDataURL('image/jpeg', 0.8);
          stage.appendChild(resImg); showResult();
        });
      }
      function step2() {
        view = null; warped = null; stage.onpointerdown = stage.onpointermove = null;
        top.innerHTML = '';
        var back = el('button', '', 'Zurück'), title = el('b', '', 'Ergebnis'), ok = el('button', 'go', 'Übernehmen');
        top.appendChild(back); top.appendChild(title); top.appendChild(ok);
        back.onclick = function () { result = null; resImg = null; step1(); };
        ok.onclick = function () { if (result) { setPref(mode); finish(result); } };
        bar.innerHTML = '';
        MODES.forEach(function (m) {
          var b = el('button', m[0] === mode ? 'on' : '', m[1]);
          b.onclick = function () {
            mode = m[0]; $btns().forEach(function (x) { x.classList.toggle('on', x === b); });
            render().catch(fail);
          };
          b.setAttribute('data-m', m[0]); bar.appendChild(b);
        });
        var rot = el('button', '', '↻'); rot.style.flex = '0 0 52px'; rot.setAttribute('aria-label', 'Drehen');
        rot.onclick = function () { turns++; render().catch(fail); };
        bar.appendChild(rot);
        hint.textContent = 'Scan: weisser Hintergrund, kräftige Schrift. Farbe: z.B. für farbige Belege.';
        render().catch(fail);
      }
      function $btns() { return Array.prototype.slice.call(bar.querySelectorAll('button[data-m]')); }
      function fail(e) { hint.textContent = 'Bearbeitung fehlgeschlagen: ' + (e && e.message ? e.message : e) + ' – nimm das Original-Foto.'; }

      window.addEventListener('resize', relayout);
      step1();
    });
  }

  window.Scan = { edit: edit, detect: detect, warp: warp, applyFilter: applyFilter, trueRatio: trueRatio };
})();

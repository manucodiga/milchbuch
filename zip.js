/* zip.js – kleines ZIP-Modul ohne Bibliothek (für Milchbuch und Briefpost).
   Schreiben: unkomprimiert («stored»), weil Fotos und PDFs ohnehin schon komprimiert sind.
   Lesen: «stored» und «deflate» (z.B. wenn das ZIP in der Dateien-App neu gepackt wurde).
   API:
     var w = Zip.writer(); w.add('ordner/datei.jpg', uint8array | string, date); var blob = w.finish('application/zip');
     var z = await Zip.read(blobOrFile);   // null, wenn es kein ZIP ist
     z.entries  -> [{ name, size, blob(type) -> Promise<Blob>, text() -> Promise<string> }]
     z.find('daten.json') -> Eintrag (auch wenn alles in einem Unterordner liegt)                       */
(function () {
  'use strict';
  var TABLE = null;
  function crc32(u) {
    if (!TABLE) {
      TABLE = new Uint32Array(256);
      for (var n = 0; n < 256; n++) { var c = n; for (var k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; TABLE[n] = c >>> 0; }
    }
    var crc = 0xFFFFFFFF;
    for (var i = 0; i < u.length; i++) crc = TABLE[(crc ^ u[i]) & 255] ^ (crc >>> 8);
    return (crc ^ 0xFFFFFFFF) >>> 0;
  }
  function utf8(s) { return new TextEncoder().encode(s); }

  function Writer() { this.parts = []; this.cd = []; this.cdSize = 0; this.off = 0; this.n = 0; this.names = {}; }
  Writer.prototype.add = function (name, data, date) {
    // Doppelte Namen vermeiden
    var base = name, k = 2;
    while (this.names[name]) { name = base.replace(/(\.[^./]*)?$/, function (ext) { return '_' + k + (ext || ''); }); k++; }
    this.names[name] = true;
    var u = typeof data === 'string' ? utf8(data) : data, nb = utf8(name), crc = crc32(u), d = date || new Date();
    var time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
    var day = (Math.max(d.getFullYear(), 1980) - 1980 << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
    var h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true);
    h.setUint16(10, time, true); h.setUint16(12, day, true); h.setUint32(14, crc, true);
    h.setUint32(18, u.length, true); h.setUint32(22, u.length, true); h.setUint16(26, nb.length, true); h.setUint16(28, 0, true);
    var c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(10, 0, true);
    c.setUint16(12, time, true); c.setUint16(14, day, true); c.setUint32(16, crc, true);
    c.setUint32(20, u.length, true); c.setUint32(24, u.length, true); c.setUint16(28, nb.length, true);
    c.setUint32(42, this.off, true);
    this.parts.push(new Uint8Array(h.buffer), nb, u);
    this.cd.push(new Uint8Array(c.buffer), nb);
    this.cdSize += 46 + nb.length;
    this.off += 30 + nb.length + u.length; this.n++;
    if (this.off > 0xFFFFFFF0 || this.n > 65000) throw new Error('Das Backup ist zu gross für eine ZIP-Datei (über 4 GB).');
    return name;
  };
  Writer.prototype.finish = function (type) {
    var e = new DataView(new ArrayBuffer(22));
    e.setUint32(0, 0x06054b50, true); e.setUint16(8, this.n, true); e.setUint16(10, this.n, true);
    e.setUint32(12, this.cdSize, true); e.setUint32(16, this.off, true);
    return new Blob(this.parts.concat(this.cd, [new Uint8Array(e.buffer)]), { type: type || 'application/zip' });
  };

  function bytes(blob, a, b) {
    var s = blob.slice(a, b);
    if (s.arrayBuffer) return s.arrayBuffer().then(function (x) { return new Uint8Array(x); });
    return new Promise(function (res, rej) { var r = new FileReader(); r.onload = function () { res(new Uint8Array(r.result)); }; r.onerror = function () { rej(r.error); }; r.readAsArrayBuffer(s); });
  }

  async function read(blob) {
    var len = blob.size;
    if (len < 22) return null;
    var head = await bytes(blob, 0, 4);
    if (!(head[0] === 0x50 && head[1] === 0x4b)) return null;
    var start = Math.max(0, len - 65557), tail = await bytes(blob, start, len), i;
    for (i = tail.length - 22; i >= 0; i--) if (tail[i] === 0x50 && tail[i + 1] === 0x4b && tail[i + 2] === 5 && tail[i + 3] === 6) break;
    if (i < 0) throw new Error('Die ZIP-Datei ist beschädigt (Inhaltsverzeichnis fehlt).');
    var ev = new DataView(tail.buffer, tail.byteOffset + i);
    var n = ev.getUint16(10, true), cdSize = ev.getUint32(12, true), cdOff = ev.getUint32(16, true);
    if (cdOff === 0xFFFFFFFF || n === 0xFFFF) throw new Error('Dieses ZIP-Format (ZIP64) wird nicht unterstützt.');
    var cd = await bytes(blob, cdOff, cdOff + cdSize), v = new DataView(cd.buffer, cd.byteOffset), p = 0, entries = [];
    var dec = new TextDecoder('utf-8');
    for (var k = 0; k < n; k++) {
      if (v.getUint32(p, true) !== 0x02014b50) throw new Error('Die ZIP-Datei ist beschädigt.');
      var method = v.getUint16(p + 10, true), csize = v.getUint32(p + 20, true), size = v.getUint32(p + 24, true);
      var nl = v.getUint16(p + 28, true), el = v.getUint16(p + 30, true), cl = v.getUint16(p + 32, true), lho = v.getUint32(p + 42, true);
      var name = dec.decode(cd.subarray(p + 46, p + 46 + nl));
      p += 46 + nl + el + cl;
      if (/\/$/.test(name) || /(^|\/)__MACOSX\//.test(name) || /(^|\/)\._/.test(name)) continue;
      entries.push(makeEntry(blob, name, method, csize, size, lho));
    }
    return {
      entries: entries,
      find: function (base) {
        var best = null;
        entries.forEach(function (e) { if ((e.name === base || e.name.slice(-base.length - 1) === '/' + base) && (!best || e.name.length < best.name.length)) best = e; });
        return best;
      },
      get: function (name) { for (var j = 0; j < entries.length; j++) if (entries[j].name === name) return entries[j]; return null; }
    };
  }
  function makeEntry(blob, name, method, csize, size, lho) {
    async function raw() {
      var h = await bytes(blob, lho, lho + 30), hv = new DataView(h.buffer, h.byteOffset);
      if (hv.getUint32(0, true) !== 0x04034b50) throw new Error('Die ZIP-Datei ist beschädigt (' + name + ').');
      var s = lho + 30 + hv.getUint16(26, true) + hv.getUint16(28, true);
      return blob.slice(s, s + csize);
    }
    return {
      name: name, size: size,
      blob: async function (type) {
        var r = await raw();
        if (method === 0) return new Blob([r], { type: type || '' });
        if (method === 8) {
          if (!window.DecompressionStream) throw new Error('Dieses Gerät kann komprimierte ZIP-Dateien nicht entpacken.');
          var buf = await new Response(r.stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer();
          return new Blob([buf], { type: type || '' });
        }
        throw new Error('Unbekannte ZIP-Komprimierung in ' + name + '.');
      },
      text: async function () {
        var b = await this.blob('text/plain');
        return b.text ? b.text() : new Promise(function (res) { var fr = new FileReader(); fr.onload = function () { res(fr.result); }; fr.readAsText(b); });
      }
    };
  }

  // Hilfsfunktionen für Dateinamen
  function safe(s, max) {
    s = String(s || '').normalize ? String(s || '').normalize('NFC') : String(s || '');
    s = s.replace(/[\/\\:*?"<>|#%&{}$!'@+`=\u0000-\u001f]+/g, ' ').replace(/\s+/g, '_').replace(/^[._]+|[._]+$/g, '');
    return s.slice(0, max || 40).replace(/[._]+$/, '');
  }
  function extOf(dataUrl) {
    var m = /^data:([^;,]+)/.exec(dataUrl || '');
    var t = m ? m[1] : 'application/octet-stream';
    return { type: t, ext: t === 'application/pdf' ? 'pdf' : t === 'image/png' ? 'png' : t === 'image/jpeg' ? 'jpg' : t.indexOf('image/') === 0 ? t.slice(6) : 'bin' };
  }
  function blobToDataURL(b) {
    return new Promise(function (res, rej) { var r = new FileReader(); r.onload = function () { res(r.result); }; r.onerror = function () { rej(r.error); }; r.readAsDataURL(b); });
  }

  window.Zip = { writer: function () { return new Writer(); }, read: read, crc32: crc32, safe: safe, extOf: extOf, blobToDataURL: blobToDataURL };
})();

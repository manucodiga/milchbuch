/* Milchbuch – einfache Einnahmen-/Ausgabenrechnung (Art. 957 Abs. 2 OR)
 * Alle Daten bleiben lokal im Browser (IndexedDB). Kein Server.
 * Bewusst ohne neuere JS-Syntax (kein ?. / ??), damit es auch auf alten iPhones läuft.
 */
'use strict';

// ---------------------------------------------------------------- Konstanten
var TYPES = {
  A:  { label: 'Ausgabe',       sign: -1, biz: true,  hint: 'Geschäftliche Ausgabe (bezahlt).' },
  E:  { label: 'Einnahme',      sign:  1, biz: true,  hint: 'Geschäftliche Einnahme (Zahlung erhalten).' },
  PE: { label: 'Privateinlage', sign:  1, biz: false, hint: 'Privates Geld ins Geschäft eingelegt (z.B. vom Privatkonto aufs Geschäftskonto). Zählt nicht als Einnahme.' },
  PB: { label: 'Privatbezug',   sign: -1, biz: false, hint: 'Geld fürs Private aus dem Geschäft genommen. Zählt nicht als Ausgabe.' }
};
var CATS = {
  E: ['Verkäufe / Dienstleistungen', 'Übrige Erträge'],
  A: ['Holzeinkauf: Liegendholz (frisch ab Wald)', 'Holzeinkauf: Brennholz getrocknet & gespalten',
      'Treibstoff Diesel', 'Treibstoff Benzin',
      'Material / Waren / Fremdleistungen', 'Löhne / Personal', 'Miete / Raumkosten',
      'Unterhalt / Reparaturen', 'Fahrzeug / Transport (ohne Treibstoff)', 'Versicherungen / Gebühren', 'Energie',
      'Büro / Telefon / Internet', 'Software / IT', 'Werbung / Marketing', 'Reisen / Spesen',
      'Weiterbildung / Fachliteratur', 'Anschaffungen (Geräte, Mobiliar)',
      'AHV/IV/EO (eigene Beiträge)', 'Bankspesen / Zinsen', 'Übriger Aufwand'],
  PE: ['Privateinlage'],
  PB: ['Privatbezug']
};
var BAL = [
  ['kasse', 'Kasse (Bargeld)', 'A'],
  ['bank', 'Bank / Post', 'A'],
  ['debitoren', 'Offene Kundenrechnungen', 'A'],
  ['vorraete', 'Vorräte / angefangene Arbeiten', 'A'],
  ['anlagen', 'Geräte, Mobiliar, Fahrzeuge (Restwert)', 'A'],
  ['kreditoren', 'Offene Rechnungen von Lieferanten', 'P'],
  ['darlehen', 'Darlehen / Kredite', 'P']
];
var IMG_MAX = 1800, IMG_Q = 0.72, THUMB_MAX = 220, THUMB_Q = 0.6;

// ---------------------------------------------------------------- Helfer
function $(s, r) { return (r || document).querySelector(s); }
function $all(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
function pad(n) { return (n < 10 ? '0' : '') + n; }
function todayISO() { var d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
function nowISO() { return new Date().toISOString(); }
function fmtDate(iso) { if (!iso) return ''; var p = iso.slice(0, 10).split('-'); return p[2] + '.' + p[1] + '.' + p[0]; }
function fmtDateTime(iso) { var d = new Date(iso); return pad(d.getDate()) + '.' + pad(d.getMonth() + 1) + '.' + d.getFullYear() + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()); }
function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 10); }
function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
function nrStr(e) { return e.n ? e.year + '-' + ('00' + e.n).slice(-3) : 'offen'; }

// Beträge werden als ganze Rappen gespeichert (keine Rundungsfehler).
function parseCHF(s) {
  if (s == null) return NaN;
  s = String(s).replace(/['’\s]/g, '').replace(',', '.').replace(/^CHF/i, '');
  if (s === '' || s === '.' || !/^\d*(\.\d{0,2})?$/.test(s)) return NaN;
  return Math.round(parseFloat(s) * 100);
}
function fmt(r) {
  r = r || 0;
  var neg = r < 0; r = Math.abs(r);
  var fr = ('0' + (r % 100)).slice(-2);
  var int = String(Math.floor(r / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, "'");
  return (neg ? '-' : '') + int + '.' + fr;
}

function toast(msg, ms) {
  var t = $('#toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toast._t); toast._t = setTimeout(function () { t.hidden = true; }, ms || 2500);
}
function modal(html, buttons) {
  // buttons: [{label, cls, value}] -> Promise<value>
  return new Promise(function (resolve) {
    var box = $('#modalBox');
    box.innerHTML = html;
    (buttons || [{ label: 'OK', value: true, cls: 'primary' }]).forEach(function (b) {
      var el = document.createElement('button');
      el.className = 'btn ' + (b.cls || '');
      el.textContent = b.label;
      el.onclick = function () {
        if (b.onClick) { b.onClick(function (v) { $('#modal').hidden = true; resolve(v); }); return; }
        $('#modal').hidden = true; resolve(b.value);
      };
      box.appendChild(el);
    });
    $('#modal').hidden = false;
  });
}
function closeModal() { $('#modal').hidden = true; }
function confirmBox(text, yes, danger) {
  return modal('<p>' + esc(text) + '</p>', [
    { label: yes || 'OK', value: true, cls: danger ? 'danger' : 'primary' },
    { label: 'Abbrechen', value: false }
  ]);
}
function busy(text) { return modal('<p>' + esc(text) + '</p>', []); }
function errBox(e) { closeModal(); modal('<p><b>Fehler</b></p><p>' + esc(e && e.message ? e.message : e) + '</p>'); }

// ---------------------------------------------------------------- Datenbank
var db;
function openDB() {
  return new Promise(function (res, rej) {
    var r = indexedDB.open('milchbuch', 3);
    r.onupgradeneeded = function (ev) {
      var d = r.result, old = ev.oldVersion;
      if (old < 1) {
        var s = d.createObjectStore('entries', { keyPath: 'id' });
        s.createIndex('year', 'year');
        d.createObjectStore('images', { keyPath: 'id' });
        d.createObjectStore('years', { keyPath: 'year' });
        d.createObjectStore('meta', { keyPath: 'key' });
      }
      // v2: offene Rechnungen (status 'open', ohne Jahr/Belegnummer bis zur Zahlung)
      if (old < 2) r.transaction.objectStore('entries').createIndex('status', 'status');
      // v3: Kundenliste für Rechnungen
      if (old < 3) d.createObjectStore('customers', { keyPath: 'id' });
    };
    r.onsuccess = function () { res(r.result); };
    r.onerror = function () { rej(r.error); };
  });
}
function p(req) { return new Promise(function (res, rej) { req.onsuccess = function () { res(req.result); }; req.onerror = function () { rej(req.error); }; }); }
function os(name) { return db.transaction(name, 'readonly').objectStore(name); }
var DB = {
  get: function (s, k) { return p(os(s).get(k)); },
  all: function (s) { return p(os(s).getAll()); },
  byYear: function (y) { return p(os('entries').index('year').getAll(y)); },
  openItems: function () { return p(os('entries').index('status').getAll('open')); },
  // mehrere Schreibvorgänge atomar; resolved erst wenn wirklich gespeichert
  write: function (stores, fn) {
    return new Promise(function (res, rej) {
      var t = db.transaction(stores, 'readwrite');
      fn(function (s) { return t.objectStore(s); });
      t.oncomplete = function () { res(); };
      t.onerror = function () { rej(t.error); };
      t.onabort = function () { rej(t.error || new Error('Speichern abgebrochen (Speicher voll?)')); };
    });
  }
};
function getMeta(k) { return DB.get('meta', k).then(function (r) { return r ? r.value : null; }); }
function setMeta(k, v) { return DB.write(['meta'], function (o) { o('meta').put({ key: k, value: v }); }); }

// ---------------------------------------------------------------- Zustand
var S = {
  year: new Date().getFullYear(),
  years: {},        // year -> {year, closed, closedAt, bal:{}, log:[]}
  entries: [],      // Buchungen des gewählten Jahres
  open: [],         // offene (unbezahlte) Rechnungen, alle Jahre
  customers: [],    // Kundenliste
  settings: {},
  filter: '',
  // Formular
  edit: null, fType: 'A', fStatus: 'paid', fPay: 'bank', fImgs: [], fRemoved: [], fCatTouched: false
};

function yearRec(y) {
  if (!S.years[y]) S.years[y] = { year: y, closed: false, bal: {}, log: [] };
  return S.years[y];
}
function isClosed(y) { return !!(S.years[y] && S.years[y].closed); }

async function loadYears() {
  var ys = await DB.all('years');
  S.years = {};
  ys.forEach(function (y) { S.years[y.year] = y; });
}
async function loadEntries() {
  S.open = await DB.openItems();
  S.open.sort(function (a, b) { var x = a.inv.due || a.inv.date, y = b.inv.due || b.inv.date; return x < y ? -1 : x > y ? 1 : 0; });
  S.entries = await DB.byYear(S.year);
  S.entries.sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : b.n - a.n; });
}

// ---------------------------------------------------------------- Berechnungen
function compute(entries) {
  var sum = { E: 0, A: 0, PE: 0, PB: 0 }, cat = { E: {}, A: {} }, active = [], noBeleg = 0;
  entries.forEach(function (e) {
    if (e.status === 'storno') return;
    active.push(e);
    sum[e.type] += e.amount;
    if (cat[e.type]) cat[e.type][e.category] = (cat[e.type][e.category] || 0) + e.amount;
    if ((!e.images || !e.images.length) && !e.invoice && !e.invDoc) noBeleg++;
  });
  function ordered(t) {
    var known = CATS[t].filter(function (c) { return cat[t][c]; });
    var other = Object.keys(cat[t]).filter(function (c) { return CATS[t].indexOf(c) < 0; });
    return known.concat(other).map(function (c) { return [c, cat[t][c]]; });
  }
  return { sum: sum, catE: ordered('E'), catA: ordered('A'), result: sum.E - sum.A, active: active, noBeleg: noBeleg };
}
function balTotals(bal) {
  var a = 0, pz = 0, any = false;
  BAL.forEach(function (b) { var v = bal && bal[b[0]]; if (v) { any = true; if (b[2] === 'A') a += v; else pz += v; } });
  return { a: a, p: pz, ek: a - pz, any: any };
}

// Bereinigter Gewinn: Ergebnis nach Zahlungen, korrigiert um die Veränderung von
// Vorräten (Holzlager), offenen Kundenrechnungen und offenen Lieferantenrechnungen
function adjusted(result, bal, prev) {
  bal = bal || {};
  function d(k) { return (bal[k] || 0) - ((prev && prev[k]) || 0); }
  var dv = d('vorraete'), dd = d('debitoren'), dk = d('kreditoren');
  return { dv: dv, dd: dd, dk: dk, total: result + dv + dd - dk, prevMissing: !prev, any: !!(dv || dd || dk) };
}

// ---------------------------------------------------------------- Rendering: Liste
function renderYearSel() {
  var ys = Object.keys(S.years).map(Number);
  var cur = new Date().getFullYear();
  // Vorjahr immer anbieten, damit man im Januar noch den Vermögensstand per 31.12. erfassen kann
  [cur, cur - 1, S.year].forEach(function (y) { if (ys.indexOf(y) < 0) ys.push(y); });
  ys.sort(function (a, b) { return b - a; });
  $('#yearSel').innerHTML = ys.map(function (y) {
    return '<option value="' + y + '"' + (y === S.year ? ' selected' : '') + '>' + y + (isClosed(y) ? ' 🔒' : '') + '</option>';
  }).join('');
}

function renderList() {
  var c = compute(S.entries);
  $all('.yNum').forEach(function (x) { x.textContent = S.year; });
  $('#sumE').textContent = fmt(c.sum.E);
  $('#sumA').textContent = fmt(c.sum.A);
  $('#sumR').textContent = fmt(c.result);
  $('#sumR').className = c.result < 0 ? 'neg' : 'pos';
  $('#resLabel').textContent = c.result < 0 ? 'Verlust' : 'Gewinn';

  var f = S.filter.toLowerCase().trim();
  var rows = S.entries.filter(function (e) {
    if (!f) return true;
    return (e.title + ' ' + e.desc + ' ' + nrStr(e) + ' ' + fmt(e.amount) + ' ' + e.category + ' ' + fmtDate(e.date)).toLowerCase().indexOf(f) >= 0;
  });
  $('#emptyMsg').hidden = S.entries.length > 0;
  $('#list').innerHTML = rows.map(function (e) {
    var t = TYPES[e.type];
    var th = e.thumb ? '<img class="th" src="' + e.thumb + '" alt="">' : (e.invoice || e.invDoc) ? '<div class="th">' + (isQ(e.invoice) ? 'Qu.' : 'Rg.') + '</div>' : '<div class="th">kein<br>Beleg</div>';
    return '<li data-id="' + e.id + '" class="' + (e.status === 'storno' ? 'storno' : '') + '">' + th +
      '<div class="mid"><div class="t">' + esc(e.title) + '</div>' +
      '<div class="s">' + nrStr(e) + ' · ' + fmtDate(e.date) + ' · ' + esc(t.biz ? e.category : t.label) + (e.status === 'storno' ? ' · storniert' : '') + '</div></div>' +
      '<div class="amt ' + (t.sign > 0 ? 'pos' : 'neg') + '">' + (t.sign > 0 ? '+' : '−') + fmt(e.amount) + '</div></li>';
  }).join('');
  renderOpen();
  renderBackupBanner();
}

function renderOpen() {
  var today = todayISO(), sum = { A: 0, E: 0 };
  $('#openBox').hidden = !S.open.length;
  $('#openList').innerHTML = S.open.map(function (e) {
    sum[e.type] += e.amount;
    var over = e.inv.due && e.inv.due < today;
    var th = e.thumb ? '<img class="th" src="' + e.thumb + '" alt="">' : (e.invoice || e.invDoc) ? '<div class="th">' + (isQ(e.invoice) ? 'Qu.' : 'Rg.') + '</div>' : '<div class="th">kein<br>Beleg</div>';
    var paidPart = (e.inv.payments || []).length ? ' · Teilzahlung(en)' : '';
    return '<li data-id="' + e.id + '">' + th + '<div class="mid"><div class="t">' + esc(e.title) + '</div>' +
      '<div class="s' + (over ? ' due' : '') + '">' + (e.type === 'E' ? 'Kunde · ' : '') + 'Rg. ' + fmtDate(e.inv.date) +
      (e.inv.due ? (over ? ' · überfällig seit ' : ' · fällig ') + fmtDate(e.inv.due) : '') + paidPart + '</div></div>' +
      '<div class="amt ' + (e.type === 'E' ? 'pos' : 'neg') + '">' + fmt(e.amount) + '</div>' +
      '<button class="paybtn" data-pay="' + e.id + '">' + (e.type === 'E' ? 'Erhalten' : 'Bezahlt') + '</button></li>';
  }).join('');
  var parts = [];
  if (sum.A) parts.push('Zu bezahlen: <b>' + fmt(sum.A) + '</b>');
  if (sum.E) parts.push('Von Kunden ausstehend: <b>' + fmt(sum.E) + '</b>');
  $('#openSum').innerHTML = parts.join(' · ') + '<br>Zählen erst als Ausgabe/Einnahme, wenn bezahlt.';
}

async function renderBackupBanner() {
  var el = $('#backupBanner'), st = await backupStatus();
  if (st.due) {
    el.innerHTML = '⚠️ ' + esc(bkText(st)) + ' Die Daten sind nur auf diesem iPhone gespeichert.<button class="btn" id="bannerBackup">Jetzt Backup erstellen</button>';
    el.hidden = false;
    $('#bannerBackup').onclick = makeBackup;
  } else el.hidden = true;
}

// ---------------------------------------------------------------- Backup-Erinnerung
function bkCfg() {
  var s = S.settings || {};
  return { days: s.bkDays || 7, count: s.bkCount === undefined ? 10 : s.bkCount };
}
async function backupStatus() {
  var last = await getMeta('lastBackup'), lastChange = await getMeta('lastChange');
  var n = 0;
  (await DB.all('entries')).forEach(function (x) {
    var t = [x.modified, x.created, x.doneAt].filter(Boolean).sort().pop();
    if (!last || (t && t > last)) n++;
  });
  var days = last ? Math.floor((Date.now() - new Date(last).getTime()) / 864e5) : null;
  var c = bkCfg();
  var changed = (!!lastChange || n > 0) && (!last || (lastChange && lastChange > last) || n > 0);
  var due = changed && (days === null || days >= c.days || (c.count > 0 && n >= c.count));
  return { last: last, days: days, n: n, due: due };
}
function bkText(st) {
  var n = st.n + (st.n === 1 ? ' Eintrag' : ' Einträge');
  if (!st.last) return 'Noch kein Backup erstellt' + (st.n ? ' (' + n + ').' : '.');
  return 'Letztes Backup vor ' + st.days + (st.days === 1 ? ' Tag' : ' Tagen') + (st.n ? ', seither ' + n + ' neu oder geändert.' : '.');
}
function sheetOpen() { return !!document.querySelector('.sheet:not([hidden])') || !$('#modal').hidden; }
// Fragt beim Öffnen der App (höchstens einmal pro Tag) nach einem Backup, wenn eines fällig ist.
async function maybeBackupPrompt(force, intro) {
  try {
    var st = await backupStatus();
    if (!force && (!st.due || sheetOpen() || (await getMeta('backupSnooze')) === todayISO())) return;
    if (force && sheetOpen()) return;
    var go = await modal('<p><b>💾 ' + esc(intro || 'Backup fällig') + '</b></p><p>' + esc(bkText(st)) +
      ' Deine Daten sind nur auf diesem iPhone gespeichert.</p><p class="small muted">Tippe auf «Jetzt sichern», dann «Teilen / Sichern» → «In Dateien sichern» → Proton Drive.</p>',
      [{ label: 'Jetzt sichern', value: true, cls: 'primary' }, { label: 'Später', value: false }]);
    if (go) await makeBackup();
    else await setMeta('backupSnooze', todayISO());
  } catch (e) { /* Erinnerung darf die App nie blockieren */ }
}
async function renderBackupInfo() {
  var st = await backupStatus(), c = bkCfg();
  $('#backupInfo').textContent = (st.last ? 'Letztes Backup: ' + fmtDateTime(st.last) + '.' : 'Noch kein Backup erstellt.') +
    (st.n ? ' Seither ' + st.n + (st.n === 1 ? ' Eintrag' : ' Einträge') + ' neu oder geändert.' : '');
  $('#sBkDays').value = String(c.days); $('#sBkCount').value = String(c.count);
}

// ---------------------------------------------------------------- Rendering: Abschluss
function sumTable(c, withPriv) {
  var h = '<table class="sum">';
  h += '<tr class="hd"><td>Einnahmen</td><td></td></tr>';
  c.catE.forEach(function (r) { h += '<tr><td>' + esc(r[0]) + '</td><td class="n">' + fmt(r[1]) + '</td></tr>'; });
  h += '<tr class="tot"><td>Total Einnahmen</td><td class="n">' + fmt(c.sum.E) + '</td></tr>';
  h += '<tr class="hd"><td>Ausgaben</td><td></td></tr>';
  c.catA.forEach(function (r) { h += '<tr><td>' + esc(r[0]) + '</td><td class="n">' + fmt(r[1]) + '</td></tr>'; });
  h += '<tr class="tot"><td>Total Ausgaben</td><td class="n">' + fmt(c.sum.A) + '</td></tr>';
  h += '<tr class="tot"><td>' + (c.result < 0 ? 'Verlust' : 'Gewinn') + '</td><td class="n">' + fmt(c.result) + '</td></tr>';
  if (withPriv) {
    h += '<tr class="hd"><td>Privat</td><td></td></tr>';
    h += '<tr><td>Privateinlagen</td><td class="n">' + fmt(c.sum.PE) + '</td></tr>';
    h += '<tr><td>Privatbezüge</td><td class="n">' + fmt(c.sum.PB) + '</td></tr>';
  }
  return h + '</table>';
}

function renderYear() {
  var y = S.year, rec = yearRec(y), closed = rec.closed;
  $('#yTitle').textContent = y;
  $all('.yNum').forEach(function (e) { e.textContent = y; });
  $('#yStatus').textContent = closed ? '🔒 Abgeschlossen am ' + fmtDateTime(rec.closedAt) : 'Offen – Buchungen können noch geändert werden.';
  var c = compute(S.entries);
  var warn = c.noBeleg ? '<p class="banner">' + c.noBeleg + ' Buchung(en) ohne Beleg. Grundsätzlich braucht jede Buchung einen Beleg (Art. 957a Abs. 3 OR).</p>' : '';
  var prevB = S.years[y - 1] && S.years[y - 1].bal, adj = adjusted(c.result, rec.bal, prevB);
  var adjH = '<table class="sum"><tr class="hd"><td>Bereinigter Gewinn (für die Steuererklärung)</td><td></td></tr>' +
    '<tr><td>' + (c.result < 0 ? 'Verlust' : 'Gewinn') + ' nach Zahlungen</td><td class="n">' + fmt(c.result) + '</td></tr>' +
    '<tr><td>Veränderung Vorräte / Holzlager</td><td class="n">' + fmt(adj.dv) + '</td></tr>' +
    '<tr><td>Veränderung offene Kundenrechnungen</td><td class="n">' + fmt(adj.dd) + '</td></tr>' +
    '<tr><td>Veränderung offene Lieferantenrechnungen</td><td class="n">' + fmt(-adj.dk) + '</td></tr>' +
    '<tr class="tot"><td>Bereinigter ' + (adj.total < 0 ? 'Verlust' : 'Gewinn') + '</td><td class="n">' + fmt(adj.total) + '</td></tr></table>' +
    '<p class="small muted">Berechnet aus dem gespeicherten Vermögensstand 31.12.' + (y - 1) + ' und 31.12.' + y + '.' +
    (adj.prevMissing ? ' <b>Vermögensstand ' + (y - 1) + ' fehlt – Anfangsbestände gelten als 0.</b> Wähle oben das Jahr ' + (y - 1) + ', um ihn zu erfassen.' : '') + '</p>';
  $('#ySummary').innerHTML = warn + '<h3>Übersicht ' + y + ' (' + c.active.length + ' Buchungen)</h3>' + sumTable(c, true) + adjH;

  var prev = S.years[y - 1] && S.years[y - 1].bal;
  var bal = rec.bal || {};
  $('#balForm').innerHTML = BAL.map(function (b, i) {
    var head = (i === 0 ? '<div class="lbl"><b>Aktiven (Guthaben, Werte)</b></div>' : b[2] === 'P' && BAL[i - 1][2] === 'A' ? '<div class="lbl"><b>Passiven (Schulden)</b></div>' : '');
    return head + '<div class="balrow"><span>' + esc(b[1]) +
      (prev && prev[b[0]] ? '<small>Vorjahr: ' + fmt(prev[b[0]]) + '</small>' : '') + '</span>' +
      '<input inputmode="decimal" data-k="' + b[0] + '" value="' + (bal[b[0]] ? fmt(bal[b[0]]) : '') + '" placeholder="0.00"' + (closed ? ' disabled' : '') + '></div>';
  }).join('') + '<p class="small"><b>Eigenkapital: <span id="ekOut">' + fmt(balTotals(bal).ek) + '</span></b></p>';
  $('#balSave').disabled = closed;
  fillOpenBal(y, closed).catch(function () {});

  $('#closeYear').textContent = closed ? 'Jahr ' + y + ' wieder öffnen' : 'Jahr ' + y + ' abschliessen';
  $('#closeYear').className = 'btn' + (closed ? ' danger' : '');
  $('#yLog').innerHTML = (rec.log && rec.log.length) ? '<p>Protokoll:</p><ul class="hist">' + rec.log.map(function (l) { return '<li>' + fmtDateTime(l.at) + ': ' + esc(l.action) + '</li>'; }).join('') + '</ul>' : '';
}

// Offene Rechnungen per 31.12. als Vorschlag für Kreditoren/Debitoren
async function fillOpenBal(y, closed) {
  var oa = openAt(await DB.all('entries'), y + '-12-31');
  [['kreditoren', oa.A], ['debitoren', oa.E]].forEach(function (x) {
    var inp = $('#balForm input[data-k=' + x[0] + ']'); if (!inp) return;
    var span = inp.parentNode.querySelector('span');
    var old = span.querySelector('.auto'); if (old) old.remove();
    if (!x[1]) return;
    var sm = document.createElement('small'); sm.className = 'auto';
    sm.textContent = 'Laut offenen Rechnungen: ' + fmt(x[1]);
    span.appendChild(sm);
    if (!closed && !inp.value.trim()) { inp.value = fmt(x[1]); sm.textContent += ' (eingesetzt – speichern nicht vergessen)'; }
  });
  try { $('#ekOut').textContent = fmt(balTotals(readBal()).ek); } catch (e) { /* egal */ }
}

function readBal() {
  var bal = {}, bad = null;
  $all('#balForm input').forEach(function (i) {
    if (!i.value.trim()) return;
    var v = parseCHF(i.value);
    if (isNaN(v)) bad = i; else if (v) bal[i.getAttribute('data-k')] = v;
  });
  if (bad) { bad.focus(); throw new Error('Ungültiger Betrag: ' + bad.value); }
  return bal;
}

// ---------------------------------------------------------------- Rendering: Einstellungen
async function renderSettings() {
  var s = S.settings;
  $('#sName').value = s.name || ''; $('#sFirma').value = s.firma || ''; $('#sAddr').value = s.addr || ''; $('#sUid').value = s.uid || '';
  $('#sPhone').value = s.phone || ''; $('#sMail').value = s.mail || ''; $('#sIban').value = fmtIban(s.iban); $('#sHolder').value = s.holder || '';
  renderBackupInfo();
  if (navigator.storage && navigator.storage.estimate) {
    try {
      var est = await navigator.storage.estimate();
      var pers = navigator.storage.persisted ? await navigator.storage.persisted() : false;
      $('#storageInfo').textContent = 'Belegt: ' + (est.usage / 1048576).toFixed(1) + ' MB' + (pers ? ' · Speicher geschützt' : '');
    } catch (e) { /* egal */ }
  }
}

// ---------------------------------------------------------------- Navigation
function show(view) {
  $all('.view').forEach(function (v) { v.hidden = v.id !== view; });
  $all('.tabs button').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-view') === view); });
  if (view === 'v-year') renderYear();
  if (view === 'v-settings') renderSettings();
  if (view === 'v-inv') renderInv().catch(errBox);
  window.scrollTo(0, 0);
}
async function refresh() {
  await loadEntries();
  renderYearSel();
  renderList();
  if (!$('#v-year').hidden) renderYear();
  if (!$('#v-inv').hidden) renderInv().catch(errBox);
}

// ---------------------------------------------------------------- Bilder
function loadImage(file) {
  return new Promise(function (res, rej) {
    var url = URL.createObjectURL(file), img = new Image();
    img.onload = function () { res(img); setTimeout(function () { URL.revokeObjectURL(url); }, 1000); };
    img.onerror = function () { URL.revokeObjectURL(url); rej(new Error('Das Bild konnte nicht gelesen werden. Bitte als Foto/JPG wählen.')); };
    img.src = url;
  });
}
function scaled(img, max, q) {
  var w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
  var s = Math.min(1, max / Math.max(w, h));
  w = Math.round(w * s); h = Math.round(h * s);
  var c = document.createElement('canvas'); c.width = w; c.height = h;
  var x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, w, h); x.drawImage(img, 0, 0, w, h);
  return c.toDataURL('image/jpeg', q);
}
function isPdfFile(f) { return f.type === 'application/pdf' || /\.pdf$/i.test(f.name || ''); }
function isPdfData(d) { return typeof d === 'string' && d.indexOf('data:application/pdf') === 0; }
function readAs(file, how) {
  return new Promise(function (res, rej) {
    var r = new FileReader();
    r.onload = function () { res(r.result); };
    r.onerror = function () { rej(new Error('Die Datei konnte nicht gelesen werden.')); };
    if (how === 'url') r.readAsDataURL(file); else r.readAsArrayBuffer(file);
  });
}
function dataToBytes(d) {
  var b = atob(d.slice(d.indexOf(',') + 1)), u = new Uint8Array(b.length);
  for (var i = 0; i < b.length; i++) u[i] = b.charCodeAt(i);
  return u;
}
function loadPdfLib() {
  if (window.PDFLib) return Promise.resolve(window.PDFLib);
  return new Promise(function (res, rej) {
    var s = document.createElement('script'); s.src = 'vendor/pdf-lib.min.js';
    s.onload = function () { res(window.PDFLib); };
    s.onerror = function () { rej(new Error('PDF-Bibliothek konnte nicht geladen werden.')); };
    document.head.appendChild(s);
  });
}
// Seitenzahl eines PDFs; null wenn es nicht gelesen werden kann (z.B. passwortgeschützt)
async function pdfPages(bytes) {
  try {
    var L = await loadPdfLib();
    var d = await L.PDFDocument.load(bytes, { ignoreEncryption: true });
    return d.isEncrypted ? null : d.getPageCount();
  } catch (e) { return null; }
}
// Vorschaubild für PDF-Belege: Symbol mit Dateiname
function pdfThumb(name, pages) {
  var w = 160, h = 220, c = document.createElement('canvas'); c.width = w; c.height = h;
  var x = c.getContext('2d');
  x.fillStyle = '#fff'; x.fillRect(0, 0, w, h); x.strokeStyle = '#999'; x.lineWidth = 2; x.strokeRect(1, 1, w - 2, h - 2);
  x.fillStyle = '#c0392b'; x.fillRect(0, 30, w, 50);
  x.fillStyle = '#fff'; x.font = 'bold 34px sans-serif'; x.textAlign = 'center'; x.fillText('PDF', w / 2, 68);
  x.fillStyle = '#333'; x.font = '15px sans-serif';
  var n = String(name || '').replace(/\.pdf$/i, ''), lines = [];
  while (n && lines.length < 3) { lines.push(n.slice(0, 16)); n = n.slice(16); }
  lines.forEach(function (l, i) { x.fillText(l, w / 2, 112 + i * 20); });
  if (pages) { x.fillStyle = '#777'; x.fillText(pages + (pages === 1 ? ' Seite' : ' Seiten'), w / 2, 196); }
  return c.toDataURL('image/jpeg', 0.7);
}
var PDF_MAX = 15 * 1024 * 1024;
async function addPdf(file) {
  if (file.size > PDF_MAX) throw new Error('Das PDF «' + file.name + '» ist grösser als 15 MB. Bitte verkleinern oder als Foto erfassen.');
  var bytes = new Uint8Array(await readAs(file, 'buf'));
  if (String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]) !== '%PDF') throw new Error('«' + file.name + '» ist kein gültiges PDF.');
  var pages = await pdfPages(bytes);
  var data = await readAs(file, 'url');
  data = 'data:application/pdf;base64,' + data.slice(data.indexOf(',') + 1);
  S.fImgs.push({ id: uid(), data: data, thumb: pdfThumb(file.name, pages), isNew: true, pdf: true });
  if (pages === null) toast('Hinweis: PDF ist geschützt oder ungewöhnlich – es wird gespeichert, erscheint aber evtl. nicht im Archiv-PDF.');
}
async function addFiles(files) {
  for (var i = 0; i < files.length; i++) {
    if (isPdfFile(files[i])) { await addPdf(files[i]); continue; }
    var img = await loadImage(files[i]);
    var doc = window.Scan ? await Scan.edit(img) : img; // Zuschneiden & Scan-Filter
    if (!doc) continue;
    S.fImgs.push({ id: uid(), data: scaled(doc, IMG_MAX, IMG_Q), thumb: scaled(doc, THUMB_MAX, THUMB_Q), isNew: true });
  }
  renderFormImgs();
}
async function viewImage(im) {
  var data = im.data;
  if (!data) { var r = await DB.get('images', im.id); data = r && r.data; }
  if (!data) return;
  if (isPdfData(data)) {
    var blob = new Blob([dataToBytes(data)], { type: 'application/pdf' });
    await deliverFile(blob, 'Beleg' + (S.edit && S.edit.n ? '_' + nrStr(S.edit) : '') + '.pdf', 'PDF-Beleg');
    return;
  }
  $('#viewerImg').src = data; $('#viewer').hidden = false;
}

// ---------------------------------------------------------------- Formular
function locked() { return !!S.edit && (S.edit.status === 'storno' || (S.edit.status !== 'open' && isClosed(S.edit.year))); }
function isOpenForm() { return S.fStatus === 'open' && TYPES[S.fType].biz; }

function setSeg(sel, val) { $all(sel + ' button').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-v') === val); }); }
function fillCats(type, selected) {
  var list = CATS[type].slice();
  if (selected && list.indexOf(selected) < 0) list.push(selected);
  $('#fCat').innerHTML = list.map(function (c) { return '<option' + (c === selected ? ' selected' : '') + '>' + esc(c) + '</option>'; }).join('');
}
function setType(t, keepCat) {
  S.fType = t; setSeg('#fType', t);
  if (!TYPES[t].biz) S.fStatus = 'paid';
  if (!keepCat) fillCats(t, CATS[t][0]);
  updateStatusUI();
}
function setStatus(st) { S.fStatus = st; updateStatusUI(); }
// Zeigt/versteckt die Felder je nach «bezahlt» oder «noch offen»
function updateStatusUI() {
  var open = isOpenForm(), e = S.edit, isNew = !e;
  setSeg('#fStatus', S.fStatus);
  // Status wählbar nur bei neuen Geschäftsbuchungen; offene Rechnungen werden über «Als bezahlt markieren» bezahlt
  $('#fStatusWrap').hidden = !isNew || !TYPES[S.fType].biz;
  $('#fPayNow').hidden = !(e && e.status === 'open');
  $('#fPayNow').textContent = S.fType === 'E' ? 'Zahlung erhalten …' : 'Als bezahlt markieren …';
  $('#fDateLbl').textContent = open ? 'Rechnungsdatum' : 'Datum (Zahlung)';
  $('#fDueWrap').hidden = !open;
  $('#fPayLbl').hidden = open; $('#fPay').hidden = open;
  var hint = TYPES[S.fType].hint;
  if (open) hint = S.fType === 'E'
    ? 'Rechnung an einen Kunden gestellt, Geld aber noch nicht erhalten. Zählt erst als Einnahme, wenn du die Zahlung erfasst.'
    : 'Rechnung erhalten, aber noch nicht bezahlt. Zählt erst als Ausgabe, wenn du sie als bezahlt markierst. Teilzahlungen sind möglich.';
  $('#fTypeHint').textContent = hint;
  $('#fHead').textContent = e ? (e.status === 'open' ? 'Offene Rechnung' : 'Beleg ' + nrStr(e)) : (open ? 'Offene Rechnung erfassen' : 'Neue Buchung');
}
function renderFormImgs() {
  var lk = locked();
  var h = S.fImgs.map(function (im, i) {
    return '<div class="im"><img src="' + im.thumb + '" data-i="' + i + '" alt="Beleg">' + (lk ? '' : '<button class="x" data-i="' + i + '" aria-label="Entfernen">✕</button>') + '</div>';
  }).join('');
  $('#fImgs').innerHTML = h || '<div class="nobel">Noch kein Beleg – Foto aufnehmen oder Bild wählen.</div>';
}

async function fillTitles() {
  var seen = {}, opts = [];
  S.entries.concat(S.open).forEach(function (e) { if (!seen[e.title]) { seen[e.title] = 1; opts.push(e.title); } });
  $('#titles').innerHTML = opts.slice(0, 200).map(function (t) { return '<option value="' + esc(t) + '">'; }).join('');
}

function invInfo(e) {
  if (!e.inv) return '';
  var s = 'Rechnung vom ' + fmtDate(e.inv.date) + ' über ' + fmt(e.inv.amount) + (e.inv.due ? ', zahlbar bis ' + fmtDate(e.inv.due) : '');
  var pays = e.inv.payments || [];
  if (pays.length) s += '. Zahlungen: ' + pays.map(function (p) { return fmtDate(p.date) + ' ' + fmt(p.amount) + ' (' + p.nr + ')'; }).join(', ');
  return s + '.';
}

function openForm(entry, type, status) {
  S.edit = entry || null; S.fImgs = []; S.fRemoved = []; S.fCatTouched = !!entry;
  var lk = locked();
  if (entry) {
    S.fStatus = entry.status === 'open' ? 'open' : 'paid';
    setType(entry.type, true); fillCats(entry.type, entry.category);
    $('#fAmount').value = fmt(entry.amount);
    $('#fDate').value = entry.status === 'open' ? entry.inv.date : entry.date;
    $('#fDue').value = (entry.inv && entry.inv.due) || '';
    $('#fTitle').value = entry.title; $('#fDesc').value = entry.desc || '';
    S.fPay = entry.pay || 'bank';
    S.fImgs = (entry.images || []).map(function (id, i) { return { id: id, thumb: (entry.thumbs && entry.thumbs[i]) || entry.thumb, isNew: false }; });
    $('#fMeta').textContent = 'Erfasst ' + fmtDateTime(entry.created) + (entry.modified ? ' · zuletzt geändert ' + fmtDateTime(entry.modified) : '') +
      (entry.inv ? ' · ' + invInfo(entry) : '');
    var hist = entry.history || [];
    $('#fHist').innerHTML = hist.length ? 'Änderungsprotokoll:<ul class="hist">' + hist.map(function (h) {
      return '<li>' + fmtDateTime(h.at) + ': ' + esc(h.changes.join('; ')) + '</li>';
    }).join('') + '</ul>' : '';
  } else {
    S.fStatus = status || 'paid';
    setType(type || 'A');
    $('#fAmount').value = ''; $('#fDate').value = todayISO(); $('#fDue').value = ''; $('#fTitle').value = ''; $('#fDesc').value = '';
    S.fPay = 'bank'; $('#fMeta').textContent = ''; $('#fHist').innerHTML = '';
  }
  setSeg('#fPay', S.fPay);
  ['#fAmount', '#fDate', '#fDue', '#fTitle', '#fDesc', '#fCat'].forEach(function (s) { $(s).disabled = lk; });
  $('#fType').classList.toggle('disabled', lk || (!!entry && entry.status === 'open'));
  $('#fPay').classList.toggle('disabled', lk);
  $('#fCam').hidden = lk; $('#fLib').hidden = lk; $('#fPdf').hidden = lk; $('#fSave').hidden = lk;
  $('#fStorno').hidden = !entry || lk;
  $('#fRepeat').hidden = !entry || entry.status === 'open' || !!entry.invoice;
  $('#fLocked').hidden = !lk;
  if (lk) $('#fLocked').textContent = entry.status === 'storno' ? 'Diese Buchung wurde am ' + fmtDateTime(entry.stornoAt) + ' storniert.' : 'Das Jahr ' + entry.year + ' ist abgeschlossen – nur Ansicht.';
  $('#fCancel').textContent = lk ? 'Schliessen' : 'Abbrechen';
  if (lk) $('#fPayNow').hidden = true;
  renderFormImgs(); fillTitles();
  $('#sheet').hidden = false;
  $('.sheet-body').scrollTop = 0;
}
function closeForm() { $('#sheet').hidden = true; S.edit = null; S.fImgs = []; }

// Wiederkehrende Zahlungen (Miete, Versicherung, Abo): neue Buchung mit gleichen Angaben, Datum heute, ohne Beleg
function repeatEntry() {
  var src = S.edit; if (!src) return;
  closeForm();
  openForm(null, src.type, 'paid');
  $('#fAmount').value = fmt(src.amount);
  $('#fTitle').value = src.title.replace(/ \(Teilzahlung\)$/, '');
  $('#fDesc').value = src.desc || '';
  fillCats(src.type, src.category); S.fCatTouched = true;
  S.fPay = src.pay || 'bank'; setSeg('#fPay', S.fPay);
  toast('Kopie erstellt – Datum, Titel prüfen und Beleg anhängen');
}

async function nextNr(year) {
  var all = await DB.byYear(year), max = 0;
  all.forEach(function (e) { if (e.n > max) max = e.n; });
  return max + 1;
}

async function saveForm() {
  var amount = parseCHF($('#fAmount').value);
  var date = $('#fDate').value, due = $('#fDue').value, title = $('#fTitle').value.trim(), desc = $('#fDesc').value.trim(), cat = $('#fCat').value;
  var open = isOpenForm(), old0 = S.edit;
  if (isNaN(amount) || amount <= 0) { toast('Bitte einen gültigen Betrag eingeben'); $('#fAmount').focus(); return; }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) { toast('Bitte ein Datum wählen'); return; }
  if (!title) { toast('Bitte einen Titel eingeben'); $('#fTitle').focus(); return; }
  var year = open ? null : +date.slice(0, 4);
  if (!open && isClosed(year)) { toast('Das Jahr ' + year + ' ist abgeschlossen'); return; }
  if (!S.fImgs.length && !(old0 && old0.invoice) && !(await confirmBox('Ohne Beleg speichern? Jede Buchung sollte einen Beleg haben – du kannst ihn später ergänzen.', 'Trotzdem speichern'))) return;

  var now = nowISO(), old = S.edit, e;
  if (old) {
    e = JSON.parse(JSON.stringify(old));
    var ch = [], oldDate = old.status === 'open' ? old.inv.date : old.date;
    if (old.type !== S.fType) ch.push('Art: ' + TYPES[old.type].label + ' → ' + TYPES[S.fType].label);
    if (old.amount !== amount) ch.push((open ? 'Offener Betrag: ' : 'Betrag: ') + fmt(old.amount) + ' → ' + fmt(amount));
    if (oldDate !== date) ch.push((open ? 'Rechnungsdatum: ' : 'Datum: ') + fmtDate(oldDate) + ' → ' + fmtDate(date));
    if (open && ((old.inv.due || '') !== due)) ch.push('Zahlbar bis: ' + (old.inv.due ? fmtDate(old.inv.due) : '–') + ' → ' + (due ? fmtDate(due) : '–'));
    if (old.title !== title) ch.push('Titel: «' + old.title + '» → «' + title + '»');
    if ((old.desc || '') !== desc) ch.push('Beschreibung geändert (vorher: «' + (old.desc || '') + '»)');
    if (old.category !== cat) ch.push('Kategorie: ' + old.category + ' → ' + cat);
    if (!open && (old.pay || 'bank') !== S.fPay) ch.push('Zahlung: ' + (old.pay === 'kasse' ? 'Bar' : 'Bank') + ' → ' + (S.fPay === 'kasse' ? 'Bar' : 'Bank'));
    var added = S.fImgs.filter(function (i) { return i.isNew; }).length;
    if (added) ch.push(added + ' Beleg-Bild(er) hinzugefügt');
    if (S.fRemoved.length) ch.push(S.fRemoved.length + ' Beleg-Bild(er) entfernt');
    if (!open && year !== old.year) {
      e.year = year; e.n = await nextNr(year);
      ch.push('Belegnummer: ' + nrStr(old) + ' → ' + nrStr(e));
    }
    if (!ch.length) { closeForm(); return; }
    if (open) { e.inv.amount += amount - old.amount; e.inv.date = date; e.inv.due = due || null; }
    e.history = (old.history || []).concat([{ at: now, changes: ch }]);
    e.modified = now;
  } else if (open) {
    e = { id: uid(), created: now, history: [], status: 'open', inv: { date: date, due: due || null, amount: amount, payments: [] } };
  } else {
    e = { id: uid(), year: year, n: await nextNr(year), created: now, history: [], status: 'ok' };
  }
  e.type = S.fType; e.amount = amount; e.date = date; e.title = title; e.desc = desc; e.category = cat;
  if (!open) e.pay = S.fPay;
  e.images = S.fImgs.map(function (i) { return i.id; });
  e.thumbs = S.fImgs.map(function (i) { return i.thumb; });
  e.thumb = e.thumbs[0] || null;

  var newImgs = S.fImgs.filter(function (i) { return i.isNew; }), removed = S.fRemoved.slice(), rec = open ? null : yearRec(year);
  try {
    await DB.write(['entries', 'images', 'years', 'meta'], function (o) {
      newImgs.forEach(function (i) { o('images').put({ id: i.id, entryId: e.id, data: i.data }); });
      removed.forEach(function (id) { o('images').delete(id); });
      o('entries').put(e);
      if (rec) o('years').put(rec);
      o('meta').put({ key: 'lastChange', value: now });
    });
  } catch (err) { errBox(err); return; }
  closeForm();
  toast(open ? 'Offene Rechnung gespeichert · ' + fmt(amount) : 'Gespeichert: ' + nrStr(e) + ' · ' + fmt(amount));
  if (!open && year !== S.year) { S.year = year; }
  await refresh();
}

async function stornoEntry() {
  var e = S.edit, isOpen = e.status === 'open';
  var txt = isOpen ? 'Offene Rechnung «' + e.title + '» stornieren (z. B. annulliert oder gutgeschrieben)? Bereits erfasste Teilzahlungen bleiben bestehen.'
    : 'Buchung ' + nrStr(e) + ' stornieren? Sie bleibt zur Nachvollziehbarkeit sichtbar, zählt aber nicht mehr.';
  if (!(await confirmBox(txt, 'Stornieren', true))) return;
  var n = JSON.parse(JSON.stringify(e)), now = nowISO();
  n.status = 'storno'; n.stornoAt = now; n.modified = now;
  n.history = (n.history || []).concat([{ at: now, changes: ['Storniert'] }]);
  await DB.write(['entries', 'meta'], function (o) { o('entries').put(n); o('meta').put({ key: 'lastChange', value: now }); });
  closeForm(); toast('Storniert'); await refresh();
}

// ---------------------------------------------------------------- Offene Rechnungen bezahlen
async function payOpen(e) {
  var isE = e.type === 'E';
  var p = modal('<p><b>' + (isE ? 'Zahlung erhalten' : 'Rechnung bezahlt') + '</b><br><span class="small muted">' + esc(e.title) + ' · offen CHF ' + fmt(e.amount) + '</span></p>' +
    '<label>' + (isE ? 'Erhalten am' : 'Bezahlt am') + '<input id="pDate" type="date" value="' + todayISO() + '"></label>' +
    '<label>Betrag CHF <span class="small">(weniger = Teilzahlung)</span><input id="pAmt" inputmode="decimal" value="' + fmt(e.amount) + '"></label>' +
    '<div class="lbl">' + (isE ? 'Erhalten über' : 'Bezahlt über') + '</div><div class="seg" id="pPay"><button data-v="bank" class="on">Bank / Karte / Twint</button><button data-v="kasse">Bar</button></div><p></p>',
    [{ label: 'Speichern', value: true, cls: 'primary' }, { label: 'Abbrechen', value: false }]);
  var pay = 'bank';
  $('#pPay').onclick = function (ev) { var b = ev.target.closest('button'); if (!b) return; pay = b.getAttribute('data-v'); setSeg('#pPay', pay); };
  if (!(await p)) return;
  var date = $('#pDate').value, amt = parseCHF($('#pAmt').value);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) { toast('Bitte ein Datum wählen'); return; }
  if (isNaN(amt) || amt <= 0) { toast('Ungültiger Betrag'); return; }
  if (amt > e.amount) { toast('Betrag ist höher als der offene Betrag (' + fmt(e.amount) + ')'); return; }
  var year = +date.slice(0, 4);
  if (isClosed(year)) { toast('Das Jahr ' + year + ' ist abgeschlossen'); return; }

  var now = nowISO(), n = JSON.parse(JSON.stringify(e)), rec = yearRec(year), nr = await nextNr(year), full = amt === e.amount;
  var copies = [], child = null;
  if (full) {
    // Die offene Rechnung wird selbst zur Buchung
    n.status = 'ok'; n.year = year; n.n = nr; n.date = date; n.amount = amt; n.pay = pay;
    n.inv.payments = (n.inv.payments || []).concat([{ date: date, amount: amt, nr: nrStr(n) }]);
    n.history = (n.history || []).concat([{ at: now, changes: [(isE ? 'Zahlung erhalten' : 'Bezahlt') + ' am ' + fmtDate(date) + ': ' + fmt(amt) + ' → Beleg ' + nrStr(n)] }]);
    n.modified = now;
  } else {
    // Teilzahlung: eigene Buchung mit Kopie der Belegbilder, Rest bleibt offen
    child = { id: uid(), year: year, n: nr, created: now, status: 'ok', type: e.type, amount: amt, date: date, pay: pay,
      title: e.title + ' (Teilzahlung)', desc: e.desc, category: e.category, ref: e.id, invDoc: e.invoice || undefined, images: [], thumbs: e.thumbs || [], thumb: e.thumb,
      history: [{ at: now, changes: ['Teilzahlung zur offenen Rechnung vom ' + fmtDate(e.inv.date) + ' über ' + fmt(e.inv.amount)] }] };
    for (var i = 0; i < (e.images || []).length; i++) {
      var im = await DB.get('images', e.images[i]);
      if (im) { var nid = uid(); copies.push({ id: nid, entryId: child.id, data: im.data }); child.images.push(nid); }
    }
    n.amount = e.amount - amt; n.modified = now;
    n.inv.payments = (n.inv.payments || []).concat([{ date: date, amount: amt, nr: nrStr(child) }]);
    n.history = (n.history || []).concat([{ at: now, changes: ['Teilzahlung am ' + fmtDate(date) + ': ' + fmt(amt) + ' → Beleg ' + nrStr(child) + ', noch offen ' + fmt(n.amount)] }]);
  }
  await DB.write(['entries', 'images', 'years', 'meta'], function (o) {
    copies.forEach(function (c) { o('images').put(c); });
    o('entries').put(n); if (child) o('entries').put(child);
    o('years').put(rec); o('meta').put({ key: 'lastChange', value: now });
  });
  closeForm();
  toast(full ? 'Erledigt – Beleg ' + nrStr(n) : 'Teilzahlung erfasst – noch offen ' + fmt(n.amount));
  if (year !== S.year) S.year = year;
  await refresh();
}

// Offener Betrag aller Rechnungen an einem Stichtag (für den Vermögensstand)
function openAt(all, day) {
  var res = { A: 0, E: 0, items: [] };
  all.forEach(function (e) {
    if (!e.inv || e.status === 'storno' || e.inv.date > day) return;
    var paid = 0;
    (e.inv.payments || []).forEach(function (p) { if (p.date <= day) paid += p.amount; });
    var rest = e.inv.amount - paid;
    if (rest > 0) { res[e.type] += rest; res.items.push({ e: e, rest: rest }); }
  });
  res.items.sort(function (a, b) { return a.e.inv.date < b.e.inv.date ? -1 : 1; });
  return res;
}

// ---------------------------------------------------------------- Rechnungen & Kunden
function fmtQty(q) { return String(Math.round(q * 100) / 100); }
function parseQty(s) {
  s = String(s == null ? '' : s).replace(/['’\s]/g, '').replace(',', '.');
  if (!/^\d*(\.\d+)?$/.test(s) || s === '' || s === '.') return NaN;
  return parseFloat(s);
}
function addDays(iso, d) { var t = new Date(iso + 'T12:00:00'); t.setDate(t.getDate() + d); return t.getFullYear() + '-' + pad(t.getMonth() + 1) + '-' + pad(t.getDate()); }
function isQ(iv) { return !!iv && iv.kind === 'Q'; }
function invNoStr(inv) { return (isQ(inv) ? 'Q-' : 'R-') + inv.year + '-' + ('00' + inv.n).slice(-3); }
function fmtIban(s) { return String(s || '').replace(/\s/g, '').toUpperCase().replace(/(.{4})/g, '$1 ').trim(); }

async function loadCustomers() {
  S.customers = await DB.all('customers');
  S.customers.sort(function (a, b) { return a.name.localeCompare(b.name, 'de'); });
}
async function allInvoices() {
  return (await DB.all('entries')).filter(function (e) { return !!e.invoice; });
}

async function renderInv() {
  var st = S.settings;
  $('#invHint').hidden = !!st.iban && !!st.name;
  $('#invHint').textContent = 'Tipp: Unter Einstellungen Name, Adresse und IBAN eintragen – sie erscheinen auf jeder Rechnung.';
  var list = (await allInvoices()).filter(function (e) { return e.invoice.year === S.year || e.status === 'open'; });
  list.sort(function (a, b) { return b.invoice.n - a.invoice.n; });
  $('#invEmpty').hidden = list.length > 0;
  var today = todayISO();
  $('#invList').innerHTML = list.map(function (e) {
    var iv = e.invoice, stat;
    if (e.status === 'storno') stat = 'storniert';
    else if (isQ(iv)) stat = 'Quittung · bar bezahlt';
    else if (e.status === 'open') stat = ((e.inv.payments || []).length ? 'teilweise bezahlt' : 'offen') + (iv.due < today ? ' · überfällig' : ' · fällig ' + fmtDate(iv.due));
    else stat = 'bezahlt ' + fmtDate(e.date);
    return '<li data-id="' + e.id + '" class="' + (e.status === 'storno' ? 'storno' : '') + '"><div class="th">' + (isQ(iv) ? 'Qu.' : 'Rg.') + '</div>' +
      '<div class="mid"><div class="t">' + esc(iv.customer.name || 'Barverkauf') + '</div><div class="s' + (e.status === 'open' && iv.due < today ? ' due' : '') + '">' +
      invNoStr(iv) + ' · ' + fmtDate(iv.date) + ' · ' + stat + '</div></div>' +
      '<div class="amt pos">' + fmt(iv.total) + '</div></li>';
  }).join('');
  $('#custList').innerHTML = S.customers.map(function (c) {
    return '<li data-cid="' + c.id + '"><div class="mid"><div class="t">' + esc(c.name) + '</div><div class="s">' + esc((c.addr || '').replace(/\n/g, ', ')) + '</div></div></li>';
  }).join('');
}

async function editCustomer(c) {
  var isNew = !c; c = c || { id: uid(), name: '', addr: '' };
  var p = modal('<p><b>' + (isNew ? 'Neuer Kunde' : 'Kunde bearbeiten') + '</b></p>' +
    '<label>Name / Firma<input id="cName" value="' + esc(c.name) + '"></label>' +
    '<label>Adresse<textarea id="cAddr" rows="3" placeholder="Strasse Nr.&#10;PLZ Ort">' + esc(c.addr) + '</textarea></label><p></p>',
    [{ label: 'Speichern', value: 'save', cls: 'primary' }].concat(isNew ? [] : [{ label: 'Kunde löschen', value: 'del', cls: 'danger' }]).concat([{ label: 'Abbrechen', value: null }]));
  var act = await p;
  if (act === 'save') {
    var name = $('#cName').value.trim(), addr = $('#cAddr').value.trim();
    if (!name) { toast('Bitte einen Namen eingeben'); return; }
    c.name = name; c.addr = addr; c.modified = nowISO();
    await DB.write(['customers', 'meta'], function (o) { o('customers').put(c); o('meta').put({ key: 'lastChange', value: c.modified }); });
  } else if (act === 'del') {
    if (!(await confirmBox('Kunde «' + c.name + '» aus der Liste löschen? Bestehende Rechnungen bleiben unverändert.', 'Löschen', true))) return;
    await DB.write(['customers'], function (o) { o('customers').delete(c.id); });
  } else return;
  await loadCustomers(); renderInv();
}

// --- Formular
function invItemHtml(it) {
  it = it || { text: '', qty: '1', price: '' };
  return '<div class="item"><input class="it-text" placeholder="Beschreibung, z.B. Arbeitsstunden" value="' + esc(it.text) + '">' +
    '<div class="it-row"><input class="it-qty" inputmode="decimal" placeholder="Menge" value="' + esc(it.qty) + '"><span>×</span>' +
    '<input class="it-price" inputmode="decimal" placeholder="Preis" value="' + esc(it.price) + '"><span class="it-sum">0.00</span>' +
    '<button class="x" aria-label="Position entfernen">✕</button></div></div>';
}
function readItems(strict) {
  var items = [], err = null;
  $all('#iItems .item').forEach(function (row) {
    var text = row.querySelector('.it-text').value.trim(), qs = row.querySelector('.it-qty').value, ps = row.querySelector('.it-price').value;
    var qty = parseQty(qs === '' ? '1' : qs), price = parseCHF(ps), sum = (!isNaN(qty) && !isNaN(price)) ? Math.round(qty * price) : NaN;
    row.querySelector('.it-sum').textContent = isNaN(sum) ? '–' : fmt(sum);
    if (!text && !ps.trim()) return; // leere Zeile ignorieren
    if (strict && !err) {
      if (!text) err = 'Bitte bei jeder Position eine Beschreibung eingeben';
      else if (isNaN(qty) || qty <= 0) err = 'Ungültige Menge bei «' + text + '»';
      else if (isNaN(price)) err = 'Ungültiger Preis bei «' + text + '»';
    }
    items.push({ text: text, qty: qty, price: price, sum: sum });
  });
  var total = items.reduce(function (a, i) { return a + (isNaN(i.sum) ? 0 : i.sum); }, 0);
  $('#iTotal').textContent = fmt(total);
  return { items: items, total: total, err: err };
}
function fillCustSelect(selId) {
  var q = S.invMode === 'Q';
  $('#iCust').innerHTML = (q ? '<option value="__none">– ohne Kunde –</option>' : '<option value="">– Kunde wählen –</option>') + S.customers.map(function (c) {
    return '<option value="' + c.id + '"' + (c.id === selId ? ' selected' : '') + '>' + esc(c.name) + '</option>';
  }).join('') + '<option value="__new">+ Neuer Kunde …</option>';
  if (!S.customers.length && !q) $('#iCust').value = '__new';
  $('#iNewCust').hidden = $('#iCust').value !== '__new';
}
function openInvoiceForm(mode) {
  S.invMode = mode === 'Q' ? 'Q' : 'R';
  var q = S.invMode === 'Q';
  $('#iHead').textContent = q ? 'Barverkauf / Quittung' : 'Neue Rechnung';
  $('#iSave').textContent = q ? 'Buchen' : 'Erstellen';
  $('#iDateLbl').textContent = q ? 'Datum' : 'Rechnungsdatum';
  $('#iDaysWrap').hidden = q;
  $('#iNote').placeholder = q ? 'z.B. abgeholt ab Hof' : 'z.B. Gartenarbeiten vom 3.–5. März 2027';
  $('#iFoot').textContent = q ? 'Wird sofort als Einnahme «Bar» gebucht. Die Quittung ist der Beleg, ein Foto braucht es nicht. Bei einem Fehler: stornieren und neu erfassen.'
    : 'Die Rechnung wird nach dem Erstellen nicht mehr verändert. Bei einem Fehler: stornieren und neu erstellen.';
  fillCustSelect(null);
  $('#iCName').value = ''; $('#iCAddr').value = ''; $('#iCSave').checked = true;
  $('#iDate').value = todayISO(); $('#iDays').value = String(S.settings.days || 30); $('#iNote').value = '';
  $('#iItems').innerHTML = invItemHtml(q ? { text: '', qty: '1', price: '' } : null); readItems(false);
  $all('#iItems .it-text')[0].placeholder = q ? 'z.B. Ster Buche 33 cm' : 'Beschreibung, z.B. Arbeitsstunden';
  $('#isheet').hidden = false; $('#isheet .sheet-body').scrollTop = 0;
}
function closeInvoiceForm() { $('#isheet').hidden = true; }

async function nextInvNo(year, kind) {
  var max = 0;
  (await allInvoices()).forEach(function (e) { if (e.invoice.year === year && (e.invoice.kind || 'R') === kind && e.invoice.n > max) max = e.invoice.n; });
  // Erste Nummer im Jahr: zufällig zwischen 100 und 899, danach fortlaufend.
  // So sehen Kunden nicht, wie viele Rechnungen/Quittungen es schon gibt.
  if (!max) return 100 + Math.floor(Math.random() * 800);
  return max + 1;
}

async function saveInvoice() {
  var q = S.invMode === 'Q', sel = $('#iCust').value, cust, newCust = null;
  if (sel === '__none') {
    cust = { name: '', addr: '' };
  } else if (sel === '__new') {
    var name = $('#iCName').value.trim(), addr = $('#iCAddr').value.trim();
    if (!name) { toast('Bitte den Namen des Kunden eingeben'); $('#iCName').focus(); return; }
    if (!addr && !q) { toast('Bitte die Adresse des Kunden eingeben'); $('#iCAddr').focus(); return; }
    cust = { name: name, addr: addr };
    if ($('#iCSave').checked) newCust = { id: uid(), name: name, addr: addr, modified: nowISO() };
  } else {
    var c = S.customers.filter(function (x) { return x.id === sel; })[0];
    if (!c) { toast('Bitte einen Kunden wählen'); return; }
    cust = { name: c.name, addr: c.addr || '' };
  }
  var date = $('#iDate').value, days = +$('#iDays').value;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) { toast('Bitte ein Rechnungsdatum wählen'); return; }
  var r = readItems(true);
  if (r.err) { toast(r.err); return; }
  if (!r.items.length || r.total <= 0) { toast('Bitte mindestens eine Position mit Betrag eingeben'); return; }
  var year = +date.slice(0, 4);
  if (q && isClosed(year)) { toast('Das Jahr ' + year + ' ist abgeschlossen'); return; }
  var n = await nextInvNo(year, q ? 'Q' : 'R'), due = q ? date : addDays(date, days), now = nowISO(), note = $('#iNote').value.trim();
  var iv = { kind: q ? 'Q' : 'R', year: year, n: n, date: date, due: due, days: q ? 0 : days, customer: cust, note: note, total: r.total,
    items: r.items.map(function (i) { return { text: i.text, qty: i.qty, price: i.price, sum: i.sum }; }) };
  var e;
  if (q) {
    var first = r.items[0].text + (r.items.length > 1 ? ' u.a.' : '');
    e = { id: uid(), created: now, status: 'ok', type: 'E', category: CATS.E[0], year: year, n: await nextNr(year),
      title: 'Barverkauf ' + first + (cust.name ? ' – ' + cust.name : ''), desc: note, amount: r.total, date: date, pay: 'kasse',
      images: [], thumbs: [], thumb: null, invoice: iv,
      history: [{ at: now, changes: ['Quittung ' + invNoStr(iv) + ' erstellt, bar erhalten'] }] };
  } else {
    e = { id: uid(), created: now, status: 'open', type: 'E', category: CATS.E[0],
      title: cust.name + ' (Rechnung ' + invNoStr(iv) + ')', desc: note, amount: r.total, date: date, pay: 'bank',
      images: [], thumbs: [], thumb: null, invoice: iv,
      inv: { date: date, due: due, amount: r.total, payments: [] },
      history: [{ at: now, changes: ['Rechnung ' + invNoStr(iv) + ' erstellt'] }] };
  }
  var rec = q ? yearRec(year) : null;
  await DB.write(['entries', 'customers', 'meta', 'years'], function (o) {
    o('entries').put(e); if (newCust) o('customers').put(newCust);
    if (rec) o('years').put(rec);
    o('meta').put({ key: 'lastChange', value: now });
  });
  if (!q && S.settings.days !== days) { S.settings.days = days; await setMeta('settings', S.settings); }
  closeInvoiceForm();
  if (q && year !== S.year) S.year = year;
  await loadCustomers(); await refresh();
  if (q) {
    var act = await modal('<p><b>Gebucht: ' + nrStr(e) + ' · CHF ' + fmt(e.amount) + ' bar</b><br><span class="small muted">Quittung ' + invNoStr(iv) +
      '. Braucht der Kunde eine Quittung, kannst du sie jetzt schicken oder zeigen – sonst einfach «Fertig».</span></p>',
      [{ label: 'Quittung teilen / zeigen', value: 'pdf', cls: 'primary' }, { label: 'Fertig', value: null }]);
    if (act === 'pdf') sharePdf(e);
  } else sharePdf(e);
}

async function sharePdf(e) {
  busy((isQ(e.invoice) ? 'Quittung' : 'Rechnung') + ' wird erstellt …');
  try {
    var blob = await buildInvoicePdf(e);
    closeModal();
    await deliverFile(blob, (isQ(e.invoice) ? 'Quittung_' : 'Rechnung_') + invNoStr(e.invoice) + (e.invoice.customer.name ? '_' + e.invoice.customer.name.replace(/[^\wäöüÄÖÜéèà-]+/g, '_') : '') + '.pdf', (isQ(e.invoice) ? 'Quittung ' : 'Rechnung ') + invNoStr(e.invoice));
  } catch (err) { errBox(err); }
}

async function invoiceView(e) {
  var iv = e.invoice, open = e.status === 'open', paid = (e.inv && e.inv.payments) || [];
  var stat = e.status === 'storno' ? 'Storniert' : isQ(iv) ? 'Bar erhalten · gebucht als ' + nrStr(e) : open ? (paid.length ? 'Teilweise bezahlt – noch offen ' + fmt(e.amount) : 'Offen, zahlbar bis ' + fmtDate(iv.due)) : 'Bezahlt';
  var html = '<p><b>' + (isQ(iv) ? 'Quittung ' : 'Rechnung ') + invNoStr(iv) + '</b><br>' + esc(iv.customer.name || 'Barverkauf ohne Kunde') + '<br><span class="small muted">' +
    fmtDate(iv.date) + ' · Total CHF ' + fmt(iv.total) + '</span></p><p class="small">' + esc(stat) +
    (paid.length ? '<br>Zahlungen: ' + paid.map(function (p) { return fmtDate(p.date) + ' ' + fmt(p.amount); }).join(', ') : '') + '</p>';
  var btns = [{ label: 'PDF teilen / sichern', value: 'pdf', cls: 'primary' }];
  if (open) btns.push({ label: 'Zahlung erhalten …', value: 'pay' });
  if (e.status === 'ok' || e.status === 'storno') btns.push({ label: 'Buchung ansehen', value: 'entry' });
  if (open && !paid.length) btns.push({ label: 'Rechnung stornieren', value: 'storno', cls: 'danger' });
  if (isQ(iv) && e.status === 'ok' && !isClosed(e.year)) btns.push({ label: 'Quittung stornieren', value: 'storno', cls: 'danger' });
  btns.push({ label: 'Schliessen', value: null });
  var act = await modal(html, btns);
  if (act === 'pdf') sharePdf(e);
  else if (act === 'pay') payOpen(e).catch(errBox);
  else if (act === 'entry') openForm(e);
  else if (act === 'storno') { S.edit = e; stornoEntry().catch(errBox); }
}

// --- PDF
function drawInvoice(doc, e) {
  var iv = e.invoice || e.invDoc, st = S.settings, M = 20, R = 190, y = 20;
  function font(sz, b) { doc.setFont('helvetica', b ? 'bold' : 'normal'); doc.setFontSize(sz); }
  function txt(s, x, yy, o) { doc.text(pdfSafe(s), x, yy, o); }
  // Absender
  font(12, true); txt(st.firma || st.name || '', M, y); y += 5.5;
  font(9.5);
  if (st.firma && st.name) { txt(st.name, M, y); y += 4.5; }
  (st.addr || '').split(/\n/).forEach(function (l) { if (l.trim()) { txt(l, M, y); y += 4.5; } });
  if (st.phone) { txt('Tel. ' + st.phone, M, y); y += 4.5; }
  if (st.mail) { txt(st.mail, M, y); y += 4.5; }
  var q = isQ(iv);
  // Empfänger (Fenster rechts)
  var ry = 52; font(11);
  [iv.customer.name].concat((iv.customer.addr || '').split(/\n/)).forEach(function (l) { if (l.trim()) { txt(l, 118, ry); ry += 5.2; } });
  // Titel
  y = Math.max(y, ry) + 18;
  if (q && !iv.customer.name) y = Math.max(y + 10, 52);
  font(16, true); txt(q ? 'Quittung' : 'Rechnung', M, y); y += 7;
  font(10);
  txt((q ? 'Quittungs-Nr.: ' : 'Rechnungs-Nr.: ') + invNoStr(iv), M, y); txt('Datum: ' + fmtDate(iv.date), R, y, { align: 'right' }); y += 5;
  if (!q) { txt('Zahlbar bis: ' + fmtDate(iv.due) + ' (' + iv.days + ' Tage)', M, y); y += 5; }
  y += 3;
  if (iv.note) { doc.splitTextToSize(pdfSafe(iv.note), R - M).forEach(function (l) { doc.text(l, M, y); y += 5; }); y += 3; }
  // Positionen
  var cQ = 138, cP = 162;
  function head() {
    font(9, true); txt('Beschreibung', M, y); txt('Menge', cQ, y, { align: 'right' }); txt('Preis', cP, y, { align: 'right' }); txt('Betrag CHF', R, y, { align: 'right' });
    y += 2; doc.setDrawColor(120); doc.setLineWidth(0.3); doc.line(M, y, R, y); y += 5;
  }
  head();
  iv.items.forEach(function (it) {
    var lines = doc.splitTextToSize(pdfSafe(it.text), cQ - 18 - M);
    if (y + lines.length * 4.6 > 270) { doc.addPage(); y = 20; head(); }
    font(10); doc.text(lines, M, y);
    txt(fmtQty(it.qty), cQ, y, { align: 'right' }); txt(fmt(it.price), cP, y, { align: 'right' }); txt(fmt(it.sum), R, y, { align: 'right' });
    y += lines.length * 4.6 + 1.5;
  });
  if (y > 230) { doc.addPage(); y = 20; }
  doc.setLineWidth(0.3); doc.line(M, y - 1, R, y - 1); y += 5;
  font(11, true); txt('Total CHF', cP - 30, y); txt(fmt(iv.total), R, y, { align: 'right' }); y += 1.5;
  doc.setLineWidth(0.6); doc.line(cP - 30, y, R, y); y += 6;
  font(8.5); doc.setTextColor(100); txt('Nicht mehrwertsteuerpflichtig.', M, y); doc.setTextColor(0); y += 10;
  // Zahlungsangaben
  font(10);
  if (q) {
    font(11, true); txt('Betrag von CHF ' + fmt(iv.total) + ' bar erhalten.', M, y); y += 14;
    font(10); txt(fmtDate(iv.date) + (st.addr ? ', ' + st.addr.split(/\n/).pop().replace(/^\d{4}\s*/, '') : ''), M, y);
    doc.setLineWidth(0.3); doc.line(110, y + 1, R, y + 1); y += 5;
    font(8.5); doc.setTextColor(100); txt('Ort, Datum', M, y); txt(st.name || '', 110, y); doc.setTextColor(0); y += 10;
    font(10); txt('Vielen Dank für Ihren Einkauf.', M, y);
    return;
  }
  if (st.iban) {
    txt('Bitte überweisen Sie den Betrag bis ' + fmtDate(iv.due) + ' auf folgendes Konto:', M, y); y += 6;
    var holder = st.holder || st.name || '';
    [['IBAN', fmtIban(st.iban)], ['Kontoinhaber', holder + (st.addr ? ', ' + st.addr.replace(/\n/g, ', ') : '')], ['Mitteilung', invNoStr(iv)]].forEach(function (r) {
      font(10, true); txt(r[0], M, y); font(10); doc.text(doc.splitTextToSize(pdfSafe(r[1]), R - M - 30), M + 30, y); y += 5.2;
    });
  } else { txt('Zahlbar bis ' + fmtDate(iv.due) + '.', M, y); y += 5; }
  y += 6; txt('Vielen Dank für Ihren Auftrag.', M, y);
}

async function buildInvoicePdf(e) {
  var jsPDF = await loadJsPDF();
  var doc = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
  drawInvoice(doc, e);
  var n = doc.getNumberOfPages();
  for (var pg = 1; pg <= n; pg++) {
    doc.setPage(pg); doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(120);
    doc.text(pdfSafe((isQ(e.invoice) ? 'Quittung ' : 'Rechnung ') + invNoStr(e.invoice) + (n > 1 ? ' · Seite ' + pg + ' / ' + n : '')), 105, 288, { align: 'center' });
  }
  doc.setTextColor(0);
  return doc.output('blob');
}

// ---------------------------------------------------------------- Dateien teilen/speichern
async function deliverFile(blob, name, label) {
  // navigator.share braucht einen frischen Tipp → eigener Button nach dem Erzeugen
  var file = null;
  try { file = new File([blob], name, { type: blob.type }); } catch (e) { /* alte Browser */ }
  var canShare = file && navigator.canShare && navigator.canShare({ files: [file] });
  var url = URL.createObjectURL(blob);
  var size = blob.size > 1048576 ? (blob.size / 1048576).toFixed(1) + ' MB' : Math.ceil(blob.size / 1024) + ' KB';
  await modal('<p><b>' + esc(label) + ' ist bereit</b><br><span class="small muted">' + esc(name) + ' · ' + size + '</span></p>' +
    '<p class="small muted">Nach dem Tippen auf «Teilen / Sichern»: <b>«In Dateien sichern»</b> → unter <i>Orte</i> <b>Proton Drive</b> → Ordner <i>Milchbuch</i> → Sichern. Beim nächsten Mal schlägt iOS denselben Ordner vor.</p>', [
    canShare ? { label: 'Teilen / Sichern …', cls: 'primary', onClick: function (done) {
      navigator.share({ files: [file] }).then(function () { done(true); }).catch(function (err) { if (err && err.name !== 'AbortError') toast('Teilen fehlgeschlagen: ' + err.message); });
    } } : { label: 'Öffnen / Herunterladen', cls: 'primary', onClick: function () {
      var a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
    } },
    { label: 'Schliessen', value: true }
  ]);
  setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
}

// ---------------------------------------------------------------- Backup
async function makeBackup() {
  busy('Backup wird erstellt …');
  try {
    var entries = await DB.all('entries'), years = await DB.all('years'), settings = await getMeta('settings');
    // ZIP: daten.json (alle Angaben) + belege/JAHR/… als echte JPG- und PDF-Dateien
    var byImg = {};
    entries.forEach(function (e) { (e.images || []).forEach(function (id, k) { byImg[id] = { e: e, k: k + 1 }; }); });
    var z = Zip.writer(), list = [];
    var ids = await p(os('images').getAllKeys());
    for (var i = 0; i < ids.length; i++) {
      var im = await DB.get('images', ids[i]);
      if (!im || !im.data) continue;
      var x = Zip.extOf(im.data), ref = byImg[im.id], path;
      if (ref) path = 'belege/' + (ref.e.year || String(ref.e.date || '').slice(0, 4) || 'ohne-jahr') + '/' +
        (ref.e.n ? nrStr(ref.e) : 'offen_' + (ref.e.date || '')) + '_' + (Zip.safe(ref.e.title) || 'Beleg') + '_' + ref.k + '.' + x.ext;
      else path = 'belege/ohne-buchung/' + im.id + '.' + x.ext;
      path = z.add(path, dataToBytes(im.data), ref && ref.e.date ? new Date(ref.e.date + 'T12:00:00') : null);
      var meta = {};
      for (var key in im) if (key !== 'data') meta[key] = im[key];
      meta.file = path; meta.type = x.type;
      list.push(meta);
    }
    var data = { app: 'milchbuch', version: 2, format: 'zip', exportedAt: nowISO(), settings: settings || {}, years: years,
      customers: await DB.all('customers'), entries: entries, images: list };
    z.add('daten.json', JSON.stringify(data));
    z.add('LIESMICH.txt', 'Milchbuch-Backup vom ' + fmtDateTime(data.exportedAt) + '\r\n\r\n' +
      'daten.json  – alle Buchungen, Rechnungen, Kunden, Jahresabschlüsse und Einstellungen\r\n' +
      'belege/     – alle Belege als Bilder und PDFs, nach Jahr geordnet (Belegnummer_Titel_Seite)\r\n\r\n' +
      'Zum Wiederherstellen: Milchbuch → Einstellungen → Backup einlesen → diese ZIP-Datei wählen.\r\n');
    var blob = z.finish('application/zip');
    var now = nowISO();
    await setMeta('lastBackup', now);
    closeModal();
    await deliverFile(blob, 'milchbuch-backup-' + todayISO() + '.zip', 'Backup (' + entries.length + ' Buchungen, ' + list.length + ' Belegdateien)');
    await setMeta('backupSnooze', null);
    renderBackupBanner(); if (!$('#v-settings').hidden) renderSettings();
  } catch (e) { errBox(e); }
}
function readFileText(file) {
  return new Promise(function (res, rej) { var r = new FileReader(); r.onload = function () { res(r.result); }; r.onerror = function () { rej(r.error); }; r.readAsText(file); });
}
// Bilder aus dem ZIP einzeln in die Datenbank schreiben (nie alles auf einmal im Speicher)
async function importZipImages(zip, prefix, metas) {
  var missing = 0;
  for (var i = 0; i < metas.length; i++) {
    var m = metas[i], en = zip.get(prefix + m.file);
    if (!en) { missing++; continue; }
    var rec = {};
    for (var k in m) if (k !== 'file' && k !== 'type') rec[k] = m[k];
    rec.data = await Zip.blobToDataURL(await en.blob(m.type));
    await DB.write(['images'], function (o) { o('images').put(rec); });
  }
  return missing;
}
async function importBackup(file) {
  try {
    var zip = await Zip.read(file), data, prefix = '';
    if (zip) {
      var dj = zip.find('daten.json');
      if (!dj) throw new Error('In der ZIP-Datei fehlt «daten.json». Ist das ein Milchbuch-Backup?');
      prefix = dj.name.slice(0, dj.name.length - 'daten.json'.length);
      data = JSON.parse(await dj.text());
    } else {
      try { data = JSON.parse(await readFileText(file)); } catch (_) { throw new Error('Diese Datei ist kein Backup (weder ZIP- noch JSON-Backup).'); }
    }
    if (data.app !== 'milchbuch') throw new Error('Das ist keine Milchbuch-Backupdatei.');
    var ok = await confirmBox('Backup vom ' + fmtDateTime(data.exportedAt) + ' einlesen? ' + data.entries.length + ' Buchungen, ' + data.images.length +
      ' Belegdateien. Buchungen mit gleicher ID werden durch die Version aus dem Backup ersetzt, alles andere bleibt.', 'Einlesen');
    if (!ok) return;
    busy('Backup wird eingelesen … Bei vielen Belegen kann das eine Weile dauern.');
    var missing = zip ? await importZipImages(zip, prefix, data.images) : 0;
    await DB.write(['entries', 'images', 'years', 'meta', 'customers'], function (o) {
      (data.customers || []).forEach(function (x) { o('customers').put(x); });
      if (!zip) data.images.forEach(function (x) { o('images').put(x); });
      data.entries.forEach(function (x) { o('entries').put(x); });
      data.years.forEach(function (x) { o('years').put(x); });
      if (data.settings && !S.settings.name) o('meta').put({ key: 'settings', value: data.settings });
    });
    S.settings = (await getMeta('settings')) || {};
    await loadYears(); await loadCustomers(); await refresh(); closeModal();
    if (missing) modal('<p><b>Backup eingelesen</b></p><p>' + missing + ' Belegdatei(en) fehlten in der ZIP-Datei und konnten nicht wiederhergestellt werden.</p>');
    else toast('Backup eingelesen');
    renderSettings();
  } catch (e) { errBox(e); }
}

// ---------------------------------------------------------------- CSV
function csvExport() {
  var rows = [['Belegnr', 'Datum', 'Art', 'Kategorie', 'Titel', 'Beschreibung', 'Betrag CHF', 'Zahlung', 'Status', 'Anzahl Belegbilder']];
  S.entries.slice().reverse().forEach(function (e) {
    rows.push([nrStr(e), fmtDate(e.date), TYPES[e.type].label, e.category, e.title, e.desc || '', (TYPES[e.type].sign < 0 ? '-' : '') + (e.amount / 100).toFixed(2),
      e.pay === 'kasse' ? 'Bar' : 'Bank', e.status === 'storno' ? 'storniert' : '', (e.images || []).length]);
  });
  var csv = '\ufeff' + rows.map(function (r) { return r.map(function (c) { c = String(c); return /[;"\n]/.test(c) ? '"' + c.replace(/"/g, '""') + '"' : c; }).join(';'); }).join('\r\n');
  deliverFile(new Blob([csv], { type: 'text/csv' }), 'Buchungen_' + S.year + '.csv', 'CSV-Tabelle');
}

// ---------------------------------------------------------------- PDF
function loadJsPDF() {
  if (window.jspdf) return Promise.resolve(window.jspdf.jsPDF);
  return new Promise(function (res, rej) {
    var s = document.createElement('script'); s.src = 'vendor/jspdf.umd.min.js';
    s.onload = function () { res(window.jspdf.jsPDF); };
    s.onerror = function () { rej(new Error('PDF-Bibliothek konnte nicht geladen werden.')); };
    document.head.appendChild(s);
  });
}
// jsPDF-Standardschrift kennt nur WinAnsi-Zeichen → Unbekanntes ersetzen
function pdfSafe(s) {
  return String(s == null ? '' : s).replace(/[→]/g, '->').replace(/[«»]/g, '"').replace(/[’‘]/g, "'").replace(/[“”]/g, '"').replace(/−/g, '-')
    .replace(/[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF€–—…•]/g, '?');
}

// Fügt die Original-PDF-Belege an den vorgemerkten Stellen ins Archiv-PDF ein und beschriftet die Seiten unten
async function mergePdfs(base, ins, total, label) {
  var L = await loadPdfLib();
  var out = await L.PDFDocument.load(base), font = await out.embedFont(L.StandardFonts.Helvetica), added = 0;
  for (var i = 0; i < ins.length; i++) {
    $('#modalBox p').textContent = 'PDF-Belege werden eingefügt … ' + (i + 1) + ' / ' + ins.length;
    var src = await L.PDFDocument.load(ins[i].bytes, { ignoreEncryption: true });
    var pages = await out.copyPages(src, src.getPageIndices());
    for (var k = 0; k < pages.length; k++) {
      var pos = ins[i].after + added, p = pages[k];
      out.insertPage(pos, p); added++;
      var t = pdfSafe(label + ' · Beleg ' + ins[i].nr + ' · PDF-Seite ' + (k + 1) + '/' + pages.length + ' · Seite ' + (pos + 1) + ' / ' + total);
      var sz = p.getSize(), w = font.widthOfTextAtSize(t, 7);
      p.drawRectangle({ x: 0, y: 0, width: sz.width, height: 13, color: L.rgb(1, 1, 1), opacity: 0.85 });
      p.drawText(t, { x: Math.max(4, sz.width - w - 12), y: 4, size: 7, font: font, color: L.rgb(0.4, 0.4, 0.4) });
    }
  }
  var bytes = await out.save();
  return new Blob([bytes], { type: 'application/pdf' });
}

async function buildPdf(archive) {
  var jsPDF = await loadJsPDF();
  var y0 = S.year, rec = yearRec(y0), entries = S.entries.slice().reverse(); // chronologisch
  var c = compute(entries), st = S.settings;
  var doc = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
  var M = 15, W = 210, H = 297, R = W - M, y = M;
  var who = [st.name, st.firma].filter(Boolean).join(' · ');
  var ins = []; // PDF-Belege, die nach einer bestimmten Seite eingefügt werden

  function font(size, bold) { doc.setFont('helvetica', bold ? 'bold' : 'normal'); doc.setFontSize(size); }
  function txt(s, x, yy, opt) { doc.text(pdfSafe(s), x, yy, opt); }
  function newPage() { doc.addPage(); y = M; }
  function need(h, onNew) { if (y + h > H - 16) { newPage(); if (onNew) onNew(); } }
  function hline(yy, x1, x2) { doc.setDrawColor(150); doc.setLineWidth(0.2); doc.line(x1 || M, yy, x2 || R, yy); }
  function row(label, amount, o) {
    o = o || {}; need(6);
    font(10, o.bold);
    if (o.lineAbove) { hline(y - 3.8, o.indent ? M + 5 : M); }
    txt(label, M + (o.indent ? 5 : 0), y);
    if (amount != null) txt(fmt(amount), R, y, { align: 'right' });
    y += 5.2;
  }
  function h2(s) { need(14); y += 3; font(13, true); txt(s, M, y); y += 2; hline(y); y += 5; }

  // --- Kopf
  font(18, true); txt('Jahresrechnung ' + y0, M, y + 4); y += 11;
  font(10);
  txt('Einnahmen-/Ausgabenrechnung mit Vermögensstand (Art. 957 Abs. 2 OR)', M, y); y += 5;
  txt('Geschäftsjahr 01.01.' + y0 + ' – 31.12.' + y0, M, y); y += 5;
  if (who) { font(10, true); txt(who, M, y); y += 5; font(10); }
  if (st.addr) { st.addr.split(/\n/).forEach(function (l) { txt(l, M, y); y += 4.6; }); }
  if (st.uid) { txt('UID/MWST: ' + st.uid, M, y); y += 5; }
  font(9); doc.setTextColor(90);
  txt('Erstellt am ' + fmtDateTime(nowISO()) + (archive ? ' · Archivfassung mit Belegen' : ' · Fassung für die Steuererklärung'), M, y); y += 4;
  if (!rec.closed) { doc.setTextColor(180, 0, 0); font(10, true); txt('ENTWURF – Jahr noch nicht abgeschlossen', M, y + 1); y += 5; }
  else txt('Jahr abgeschlossen am ' + fmtDateTime(rec.closedAt), M, y), y += 4;
  doc.setTextColor(0);

  // --- Erfolgsrechnung
  h2('Erfolgsrechnung');
  font(10, true); row('Einnahmen', null, { bold: true });
  if (!c.catE.length) row('keine', 0, { indent: true });
  c.catE.forEach(function (r) { row(r[0], r[1], { indent: true }); });
  row('Total Einnahmen', c.sum.E, { bold: true, lineAbove: true });
  y += 2;
  row('Ausgaben', null, { bold: true });
  if (!c.catA.length) row('keine', 0, { indent: true });
  c.catA.forEach(function (r) { row(r[0], r[1], { indent: true }); });
  row('Total Ausgaben', c.sum.A, { bold: true, lineAbove: true });
  y += 3;
  font(11, true); need(8);
  doc.setLineWidth(0.5); doc.line(M, y - 4, R, y - 4);
  txt(c.result < 0 ? 'Verlust ' + y0 : 'Gewinn ' + y0, M, y); txt(fmt(c.result), R, y, { align: 'right' }); y += 7;

  // --- Privat
  h2('Privatverkehr');
  row('Privateinlagen (privates Geld ins Geschäft)', c.sum.PE);
  row('Privatbezüge (Geld aus dem Geschäft fürs Private)', c.sum.PB);

  // --- Vermögensstand
  h2('Vermögensstand');
  var prevRec = S.years[y0 - 1], prev = prevRec && prevRec.bal, bal = rec.bal || {};
  var tb = balTotals(bal), tp = balTotals(prev || {});
  if (!tb.any && !tp.any) { font(10); txt('Kein Vermögensstand erfasst (alle Positionen 0).', M, y); y += 6; }
  else {
    var cx1 = R - 35, cx2 = R;
    font(9, true); txt('Position', M, y); txt('31.12.' + (y0 - 1), cx1, y, { align: 'right' }); txt('31.12.' + y0, cx2, y, { align: 'right' }); y += 5;
    var brow = function (label, a, b, bold, line) {
      need(6); font(10, bold); if (line) hline(y - 3.8);
      txt(label, M, y); txt(prev ? fmt(a) : '–', cx1, y, { align: 'right' }); txt(fmt(b), cx2, y, { align: 'right' }); y += 5.2;
    };
    BAL.forEach(function (b, i) {
      if (i === 0) { font(10, true); txt('Aktiven', M, y); y += 5; }
      if (b[2] === 'P' && BAL[i - 1][2] === 'A') { brow('Total Aktiven', tp.a, tb.a, true, true); y += 2; font(10, true); txt('Passiven (Schulden)', M, y); y += 5; }
      brow('   ' + b[1], (prev && prev[b[0]]) || 0, bal[b[0]] || 0);
    });
    brow('Total Passiven', tp.p, tb.p, true, true); y += 2;
    brow('Eigenkapital (Aktiven – Passiven)', tp.ek, tb.ek, true, true);
  }

  // --- Bereinigter Gewinn
  var adj = adjusted(c.result, bal, prev);
  h2('Bereinigter Gewinn (für die Steuererklärung)');
  row((c.result < 0 ? 'Verlust' : 'Gewinn') + ' nach Zahlungen (Erfolgsrechnung oben)', c.result);
  row('+ Zunahme / - Abnahme Vorräte (Holzlager)', adj.dv);
  row('+ Zunahme / - Abnahme offene Kundenrechnungen', adj.dd);
  row('- Zunahme / + Abnahme offene Lieferantenrechnungen', -adj.dk);
  y += 1; font(11, true); need(8);
  doc.setLineWidth(0.5); doc.line(M, y - 4, R, y - 4);
  txt('Bereinigter ' + (adj.total < 0 ? 'Verlust ' : 'Gewinn ') + y0, M, y); txt(fmt(adj.total), R, y, { align: 'right' }); y += 6;
  font(8); doc.setTextColor(100);
  [ 'Veränderung = Stand 31.12.' + y0 + ' minus Stand 31.12.' + (y0 - 1) + ' gemäss Vermögensstand. Vorräte zum Einkaufspreis bewertet.',
    'Anschaffungen (Geräte, Fahrzeuge) sind als Ausgabe enthalten; allfällige Abschreibungen regelt die Steuererklärung.' ]
    .concat(adj.prevMissing ? ['ACHTUNG: Vermögensstand per 31.12.' + (y0 - 1) + ' nicht erfasst - Anfangsbestände als 0 angenommen.'] : [])
    .forEach(function (l) { need(5); if (l.indexOf('ACHTUNG') === 0) doc.setTextColor(180, 0, 0); txt(l, M, y); y += 4; });
  doc.setTextColor(0); y += 2;

  // --- Offene Rechnungen per 31.12.
  var oa = openAt(await DB.all('entries'), y0 + '-12-31');
  if (oa.items.length) {
    h2('Offene Rechnungen per 31.12.' + y0);
    [['A', 'Offene Rechnungen von Lieferanten (Kreditoren)'], ['E', 'Offene Kundenrechnungen (Debitoren)']].forEach(function (g) {
      var it = oa.items.filter(function (x) { return x.e.type === g[0]; });
      if (!it.length) return;
      need(10); font(10, true); txt(g[1], M, y); y += 5;
      it.forEach(function (x) {
        need(6); font(9);
        txt(fmtDate(x.e.inv.date), M, y);
        txt(doc.splitTextToSize(pdfSafe(x.e.title), R - M - 60)[0], M + 22, y);
        txt(fmt(x.rest), R, y, { align: 'right' }); y += 4.8;
      });
      row('Total', g[0] === 'A' ? oa.A : oa.E, { bold: true, lineAbove: true });
      y += 2;
    });
    font(8); doc.setTextColor(100);
    txt('Diese Beträge sind noch nicht in der Erfolgsrechnung enthalten (Ist-Methode).', M, y); y += 5; doc.setTextColor(0);
  }

  // --- Hinweise + Unterschrift
  h2('Angaben');
  font(9);
  var notes = [
    'Buchungsmethode: Einnahmen und Ausgaben nach Zahlungseingang/-ausgang (Ist-Methode).',
    c.active.length + ' gültige Buchungen' + (c.noBeleg ? ', davon ' + c.noBeleg + ' ohne Beleg.' : ', alle mit Beleg.'),
    'Belege werden gemäss Art. 958f OR während 10 Jahren aufbewahrt.'
  ];
  notes.forEach(function (n) { need(5); txt(n, M, y); y += 4.6; });
  y += 10; need(20);
  hline(y, M, M + 70); hline(y, R - 70, R); y += 4;
  txt('Ort, Datum', M, y); txt('Unterschrift', R - 70, y); y += 6;

  // --- Journal
  newPage();
  font(13, true); txt('Buchungsjournal ' + y0, M, y); y += 7;
  var C = { nr: M, d: M + 19, t: M + 39, e: R - 26, a: R };
  function jHead() {
    font(8, true); txt('Beleg', C.nr, y); txt('Datum', C.d, y); txt('Titel / Kategorie', C.t, y);
    txt('Einnahme', C.e, y, { align: 'right' }); txt('Ausgabe', C.a, y, { align: 'right' }); y += 1.5; hline(y); y += 4;
  }
  jHead();
  var biz = entries.filter(function (e) { return TYPES[e.type].biz && (archive || e.status !== 'storno'); });
  biz.forEach(function (e) {
    var title = doc.splitTextToSize(pdfSafe(e.title), C.e - 30 - C.t);
    need(4.2 * title.length + 5, jHead);
    var sto = e.status === 'storno';
    if (sto) doc.setTextColor(150);
    font(9); txt(nrStr(e), C.nr, y); txt(fmtDate(e.date), C.d, y);
    font(9, true); doc.text(title, C.t, y);
    font(9); var am = fmt(e.amount) + (sto ? ' (storniert)' : '');
    txt(am, e.type === 'E' ? C.e : C.a, y, { align: 'right' });
    y += 4.2 * title.length - 0.6;
    font(7.5); doc.setTextColor(sto ? 150 : 100); txt(e.category + ((e.images && e.images.length) || e.invoice || e.invDoc ? '' : ' · OHNE BELEG'), C.t, y); doc.setTextColor(0);
    y += 4.4;
  });
  need(8); hline(y - 3); font(9, true);
  txt('Total', C.t, y); txt(fmt(c.sum.E), C.e, y, { align: 'right' }); txt(fmt(c.sum.A), C.a, y, { align: 'right' }); y += 8;

  var priv = entries.filter(function (e) { return !TYPES[e.type].biz && (archive || e.status !== 'storno'); });
  if (priv.length) {
    need(16); font(11, true); txt('Privatverkehr', M, y); y += 6;
    font(8, true); txt('Beleg', C.nr, y); txt('Datum', C.d, y); txt('Titel', C.t, y); txt('Einlage', C.e, y, { align: 'right' }); txt('Bezug', C.a, y, { align: 'right' }); y += 1.5; hline(y); y += 4;
    priv.forEach(function (e) {
      need(6); var sto = e.status === 'storno'; if (sto) doc.setTextColor(150);
      font(9); txt(nrStr(e), C.nr, y); txt(fmtDate(e.date), C.d, y);
      txt(doc.splitTextToSize(pdfSafe(e.title), C.e - 30 - C.t)[0], C.t, y);
      txt(fmt(e.amount) + (sto ? ' (storniert)' : ''), e.type === 'PE' ? C.e : C.a, y, { align: 'right' }); doc.setTextColor(0); y += 5;
    });
  }

  // --- Belege (nur Archiv)
  if (archive) {
    for (var i = 0; i < entries.length; i++) {
      var e = entries[i], imgs = e.images || [];
      $('#modalBox p').textContent = 'Belege werden eingefügt … ' + (i + 1) + ' / ' + entries.length;
      newPage();
      var t = TYPES[e.type];
      font(14, true); txt('Beleg ' + nrStr(e) + (e.status === 'storno' ? '  (STORNIERT)' : ''), M, y);
      txt((t.sign > 0 ? '+ ' : '- ') + 'CHF ' + fmt(e.amount), R, y, { align: 'right' }); y += 7;
      font(10, true); doc.splitTextToSize(pdfSafe(e.title), R - M).forEach(function (l) { doc.text(l, M, y); y += 5; });
      font(9);
      txt(t.label + ' · ' + e.category + ' · ' + fmtDate(e.date) + ' · ' + (e.pay === 'kasse' ? 'bar' : 'Bank/Karte'), M, y); y += 4.6;
      if (e.inv) doc.splitTextToSize(pdfSafe(invInfo(e)), R - M).forEach(function (l) { doc.text(l, M, y); y += 4.4; });
      if (e.desc) doc.splitTextToSize(pdfSafe(e.desc), R - M).forEach(function (l) { doc.text(l, M, y); y += 4.4; });
      doc.setTextColor(100); font(8);
      txt('Erfasst ' + fmtDateTime(e.created) + (e.modified ? ' · geändert ' + fmtDateTime(e.modified) : ''), M, y); y += 4;
      (e.history || []).forEach(function (h) {
        doc.splitTextToSize(pdfSafe(fmtDateTime(h.at) + ': ' + h.changes.join('; ')), R - M).forEach(function (l) { if (y < 80) { doc.text(l, M, y); y += 3.6; } });
      });
      doc.setTextColor(0); y += 2; hline(y); y += 4;
      var ivd = e.invoice || e.invDoc;
      if (ivd) { font(9); txt('Beleg: eigene ' + (isQ(ivd) ? 'Quittung ' : 'Rechnung ') + invNoStr(ivd) + ' (Kopie auf der nächsten Seite)', M, y + 2); newPage(); drawInvoice(doc, e); }
      if (!imgs.length) { if (!ivd) { font(11, true); doc.setTextColor(180, 0, 0); txt('Kein Beleg vorhanden.', M, y + 4); doc.setTextColor(0); } continue; }
      var recs = [];
      for (var k = 0; k < imgs.length; k++) { var rr = await DB.get('images', imgs[k]); if (rr) recs.push(rr); }
      var pdfs = recs.filter(function (r) { return isPdfData(r.data); });
      recs = recs.filter(function (r) { return !isPdfData(r.data); });
      for (var q = 0; q < pdfs.length; q++) {
        var pb = dataToBytes(pdfs[q].data), pc = await pdfPages(pb);
        font(9);
        if (pc) { txt('PDF-Beleg ' + (pdfs.length > 1 ? (q + 1) + ' ' : '') + '(' + pc + (pc === 1 ? ' Seite' : ' Seiten') + ') folgt nach dieser Seite.', M, y + 2); ins.push({ after: doc.getNumberOfPages(), bytes: pb, count: pc, nr: nrStr(e) }); }
        else { doc.setTextColor(180, 0, 0); txt('PDF-Beleg konnte nicht eingefügt werden (geschützt?) – Original in der App bzw. im Backup.', M, y + 2); doc.setTextColor(0); }
        y += 5;
      }
      if (pdfs.length) y += 2;
      imgs = recs.map(function (r) { return r.id; });
      for (var k = 0; k < recs.length; k++) {
        var rimg = recs[k];
        if (k > 0 || ivd) { newPage(); font(10, true); txt('Beleg ' + nrStr(e) + ' – Bild ' + (k + 1) + ' von ' + imgs.length, M, y); y += 6; }
        var pr = doc.getImageProperties(rimg.data);
        var aw = R - M, ah = H - 14 - y, s = Math.min(aw / pr.width, ah / pr.height);
        var w = pr.width * s, h = pr.height * s;
        doc.addImage(rimg.data, 'JPEG', M + (aw - w) / 2, y, w, h, 'img' + imgs[k], 'NONE');
      }
    }
  }

  // --- Fusszeile (Seitenzahlen inkl. eingefügter PDF-Seiten)
  var n = doc.getNumberOfPages(), extra = ins.reduce(function (a, x) { return a + x.count; }, 0);
  for (var pg = 1; pg <= n; pg++) {
    var off = ins.reduce(function (a, x) { return a + (x.after < pg ? x.count : 0); }, 0);
    doc.setPage(pg); font(8); doc.setTextColor(120);
    txt((who ? who + ' · ' : '') + 'Jahresrechnung ' + y0 + (rec.closed ? '' : ' (Entwurf)'), M, H - 8);
    txt('Seite ' + (pg + off) + ' / ' + (n + extra), R, H - 8, { align: 'right' });
    doc.setTextColor(0);
  }
  if (ins.length) return mergePdfs(doc.output('arraybuffer'), ins, n + extra, (who ? who + ' · ' : '') + 'Jahresrechnung ' + y0);
  return doc.output('blob');
}

async function exportPdf(archive) {
  busy(archive ? 'Archiv-PDF wird erstellt …' : 'PDF wird erstellt …');
  try {
    var blob = await buildPdf(archive);
    closeModal();
    await deliverFile(blob, 'Jahresrechnung_' + S.year + (archive ? '_Archiv' : '_Steuer') + '.pdf', archive ? 'Archiv-PDF' : 'Steuer-PDF');
  } catch (e) { errBox(e); }
}

// ---------------------------------------------------------------- Jahr abschliessen
async function toggleClose() {
  var y = S.year, rec = yearRec(y), now = nowISO();
  if (!rec.closed) {
    if (!(await confirmBox('Jahr ' + y + ' abschliessen? Danach können Buchungen und Vermögensstand nicht mehr geändert werden. Erstelle danach das Archiv-PDF und ein Backup.', 'Abschliessen'))) return;
    try { rec.bal = readBal(); } catch (e) { errBox(e); return; }
    rec.closed = true; rec.closedAt = now;
    rec.log = (rec.log || []).concat([{ at: now, action: 'Jahr abgeschlossen' }]);
  } else {
    var why = window.prompt('Grund für das Wiedereröffnen (wird protokolliert):');
    if (!why) return;
    rec.closed = false;
    rec.log = (rec.log || []).concat([{ at: now, action: 'Wieder geöffnet – Grund: ' + why }]);
  }
  await DB.write(['years', 'meta'], function (o) { o('years').put(rec); o('meta').put({ key: 'lastChange', value: now }); });
  renderYearSel(); renderYear();
  if (rec.closed) maybeBackupPrompt(true, 'Jahr ' + y + ' abgeschlossen – jetzt sichern?');
}

// ---------------------------------------------------------------- Events
function bind() {
  $all('.tabs button').forEach(function (b) { b.onclick = function () { show(b.getAttribute('data-view')); }; });
  $('#yearSel').onchange = function () { S.year = +this.value; refresh(); };
  $('#search').oninput = function () { S.filter = this.value; renderList(); };
  $('#list').onclick = function (ev) {
    var li = ev.target.closest('li'); if (!li) return;
    var e = S.entries.filter(function (x) { return x.id === li.getAttribute('data-id'); })[0];
    if (e && e.invoice) invoiceView(e).catch(errBox); else if (e) openForm(e);
  };
  $('#newA').onclick = function () { openForm(null, 'A'); };
  $('#newE').onclick = function () { openForm(null, 'E'); };
  // Schnellerfassung: Kamera sofort öffnen, danach Formular
  $('#quickPhoto').onclick = function () { S.quick = 'paid'; $('#camInput').click(); };
  $('#quickOpen').onclick = function () { S.quick = 'open'; $('#camInput').click(); };
  $('#openList').onclick = function (ev) {
    var id = ev.target.getAttribute('data-pay');
    var li = ev.target.closest('li'); if (!li) return;
    var e = S.open.filter(function (x) { return x.id === (id || li.getAttribute('data-id')); })[0];
    if (!e) return;
    if (id) payOpen(e).catch(errBox); else if (e.invoice) invoiceView(e).catch(errBox); else openForm(e);
  };
  $('#fStatus').onclick = function (ev) {
    var b = ev.target.closest('button'); if (!b || locked()) return;
    setStatus(b.getAttribute('data-v'));
  };
  $('#fPayNow').onclick = function () { payOpen(S.edit).catch(errBox); };

  $('#fType').onclick = function (ev) {
    var b = ev.target.closest('button'); if (!b || locked()) return;
    setType(b.getAttribute('data-v'));
  };
  $('#fPay').onclick = function (ev) {
    var b = ev.target.closest('button'); if (!b || locked()) return;
    S.fPay = b.getAttribute('data-v'); setSeg('#fPay', S.fPay);
  };
  $('#fCat').onchange = function () { S.fCatTouched = true; };
  // Bekannter Titel → Kategorie & Zahlungsart vom letzten Mal übernehmen
  $('#fTitle').onchange = function () {
    if (S.fCatTouched) return;
    var t = this.value.trim().toLowerCase();
    var prev = S.entries.filter(function (e) { return e.title.toLowerCase() === t && e.status !== 'storno'; })[0];
    if (!prev) prev = S.open.filter(function (e) { return e.title.toLowerCase() === t; })[0];
    if (prev) { setType(prev.type, true); fillCats(prev.type, prev.category); S.fPay = prev.pay || 'bank'; setSeg('#fPay', S.fPay); }
  };
  $('#fCam').onclick = function () { $('#camInput').click(); };
  $('#fLib').onclick = function () { $('#libInput').click(); };
  function onFiles() {
    var files = Array.prototype.slice.call(this.files || []); this.value = '';
    if (!files.length) { S.quick = false; return; }
    if (S.quick) { var st = S.quick; S.quick = false; openForm(null, 'A', st); }
    addFiles(files).catch(errBox);
  }
  $('#camInput').onchange = onFiles;
  $('#libInput').onchange = onFiles;
  $('#pdfInput').onchange = onFiles;
  $('#fPdf').onclick = function () { $('#pdfInput').click(); };
  $('#quickPdf').onclick = function () { S.quick = 'paid'; $('#pdfInput').click(); };
  $('#fImgs').onclick = function (ev) {
    var i = ev.target.getAttribute('data-i'); if (i == null) return;
    var im = S.fImgs[+i];
    if (ev.target.classList.contains('x')) {
      if (!im.isNew) S.fRemoved.push(im.id);
      S.fImgs.splice(+i, 1); renderFormImgs();
    } else viewImage(im);
  };
  $('#viewer').onclick = function () { $('#viewer').hidden = true; $('#viewerImg').src = ''; };
  $('#fCancel').onclick = closeForm;
  $('#fSave').onclick = function () { saveForm().catch(errBox); };
  $('#fStorno').onclick = function () { stornoEntry().catch(errBox); };

  $('#balForm').oninput = function () { try { $('#ekOut').textContent = fmt(balTotals(readBal()).ek); } catch (e) { /* tippt noch */ } };
  $('#balSave').onclick = async function () {
    try {
      var rec = yearRec(S.year); rec.bal = readBal();
      await DB.write(['years', 'meta'], function (o) { o('years').put(rec); o('meta').put({ key: 'lastChange', value: nowISO() }); });
      toast('Vermögensstand gespeichert'); renderYear();
    } catch (e) { errBox(e); }
  };
  $('#pdfTax').onclick = function () { exportPdf(false); };
  $('#pdfArchive').onclick = function () { exportPdf(true); };
  $('#csvExport').onclick = csvExport;
  $('#closeYear').onclick = function () { toggleClose().catch(errBox); };

  $('#sSave').onclick = async function () {
    var iban = $('#sIban').value.replace(/\s/g, '').toUpperCase();
    if (iban && !/^(CH|LI)\d{7}[0-9A-Z]{12}$/.test(iban) && !(await confirmBox('Die IBAN «' + fmtIban(iban) + '» sieht nicht wie eine Schweizer IBAN aus (CH + 19 Zeichen). Trotzdem speichern?', 'Speichern'))) return;
    S.settings = Object.assign({}, S.settings, { name: $('#sName').value.trim(), firma: $('#sFirma').value.trim(), addr: $('#sAddr').value.trim(), uid: $('#sUid').value.trim(),
      phone: $('#sPhone').value.trim(), mail: $('#sMail').value.trim(), iban: iban, holder: $('#sHolder').value.trim() });
    await setMeta('settings', S.settings); toast('Gespeichert'); $('#sIban').value = fmtIban(iban);
  };
  $('#backupBtn').onclick = makeBackup;
  $('#sBkDays').onchange = $('#sBkCount').onchange = async function () {
    S.settings.bkDays = +$('#sBkDays').value; S.settings.bkCount = +$('#sBkCount').value;
    await setMeta('settings', S.settings); toast('Erinnerung gespeichert'); renderBackupBanner(); renderBackupInfo();
  };
  document.addEventListener('visibilitychange', function () { if (!document.hidden) setTimeout(function () { maybeBackupPrompt(); }, 600); });
  $('#fRepeat').onclick = repeatEntry;
  $('#invNew').onclick = function () { openInvoiceForm('R'); };
  $('#cashNew').onclick = function () { openInvoiceForm('Q'); };
  $('#quickCash').onclick = function () { openInvoiceForm('Q'); };
  $('#iCancel').onclick = closeInvoiceForm;
  $('#iSave').onclick = function () { saveInvoice().catch(errBox); };
  $('#iAddItem').onclick = function () {
    $('#iItems').insertAdjacentHTML('beforeend', invItemHtml());
    var rows = $all('#iItems .item'); rows[rows.length - 1].querySelector('.it-text').focus();
  };
  $('#iItems').oninput = function () { readItems(false); };
  $('#iItems').onclick = function (ev) {
    if (!ev.target.classList.contains('x')) return;
    ev.target.closest('.item').remove();
    if (!$all('#iItems .item').length) $('#iItems').innerHTML = invItemHtml();
    readItems(false);
  };
  $('#iCust').onchange = function () { $('#iNewCust').hidden = this.value !== '__new'; };
  $('#custNew').onclick = function () { editCustomer(null).catch(errBox); };
  $('#custList').onclick = function (ev) {
    var li = ev.target.closest('li'); if (!li) return;
    var c = S.customers.filter(function (x) { return x.id === li.getAttribute('data-cid'); })[0];
    if (c) editCustomer(c).catch(errBox);
  };
  $('#invList').onclick = async function (ev) {
    var li = ev.target.closest('li'); if (!li) return;
    var e = await DB.get('entries', li.getAttribute('data-id'));
    if (e) invoiceView(e).catch(errBox);
  };
  $('#importBtn').onclick = function () { $('#importFile').click(); };
  $('#importFile').onchange = function () { var f = this.files[0]; this.value = ''; if (f) importBackup(f); };
}

// ---------------------------------------------------------------- Start
(async function init() {
  try {
    if (!window.indexedDB) throw new Error('Dieser Browser unterstützt keine lokale Datenbank.');
    db = await openDB();
    S.settings = (await getMeta('settings')) || {};
    await loadYears();
    await loadCustomers();
    bind();
    await refresh();
    // Safari: Speicher als «dauerhaft» markieren, damit er nicht automatisch gelöscht wird
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(function () {});
    if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(function () {});
    setTimeout(function () { maybeBackupPrompt(); }, 800);
  } catch (e) { errBox(e); }
})();

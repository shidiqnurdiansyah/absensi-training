/*
 * Memuat apps-script/Code.gs di Node supaya fungsinya bisa dites tanpa Google.
 * Layanan Google (Utilities, PropertiesService, dll.) diganti tiruan sederhana.
 * Hanya fungsi yang tidak menyentuh Sheet/Drive yang aman dites di sini.
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');

const CODE_PATH = path.join(__dirname, '..', 'apps-script', 'Code.gs');

/** Tiruan Utilities.formatDate untuk pola yang dipakai Code.gs (yyyy, MM, dd, HH, mm, ss). */
function formatDate(date, tz, pattern) {
  const parts = {};
  new Intl.DateTimeFormat('en-GB', {
    timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
  }).formatToParts(date).forEach(function (p) { parts[p.type] = p.value; });
  if (parts.hour === '24') parts.hour = '00';
  return pattern
    .replace(/yyyy/g, parts.year)
    .replace(/MM/g, parts.month)
    .replace(/dd/g, parts.day)
    .replace(/HH/g, parts.hour)
    .replace(/mm/g, parts.minute)
    .replace(/ss/g, parts.second);
}

function makeProps(initial) {
  const store = Object.assign({}, initial);
  return {
    getProperty: function (k) { return k in store ? store[k] : null; },
    setProperty: function (k, v) { store[k] = String(v); return this; },
    getProperties: function () { return Object.assign({}, store); },
    deleteProperty: function (k) { delete store[k]; return this; },
  };
}

function makeCache() {
  const store = {};
  return {
    get: function (k) { return k in store ? store[k] : null; },
    getAll: function (keys) { const o = {}; keys.forEach(function (k) { if (k in store) o[k] = store[k]; }); return o; },
    put: function (k, v) { store[k] = v; },
    putAll: function (obj) { Object.assign(store, obj); },
    remove: function (k) { delete store[k]; },
    removeAll: function (keys) { keys.forEach(function (k) { delete store[k]; }); },
  };
}

/**
 * Jalankan Code.gs di sandbox, lalu kembalikan nama-nama yang diminta
 * (fungsi atau konstanta tingkat atas).
 */
function loadCode(names, opts) {
  opts = opts || {};
  const props = makeProps(opts.props || {});
  const cache = makeCache();
  const sandbox = {
    console: console,
    Utilities: {
      formatDate: formatDate,
      getUuid: function () { return crypto.randomUUID(); },
      computeDigest: function (_alg, s) {
        // Apps Script mengembalikan byte bertanda (-128..127).
        return Array.from(crypto.createHash('sha256').update(String(s), 'utf8').digest()).map(function (b) { return b > 127 ? b - 256 : b; });
      },
      DigestAlgorithm: { SHA_256: 'SHA_256' },
      Charset: { UTF_8: 'UTF_8' },
    },
    PropertiesService: { getScriptProperties: function () { return props; } },
    CacheService: { getScriptCache: function () { return cache; } },
    LockService: { getScriptLock: function () { return { waitLock: function () {}, tryLock: function () { return true; }, releaseLock: function () {} }; } },
    SpreadsheetApp: {},
    DriveApp: {},
    ContentService: {},
    HtmlService: {},
    Session: {},
  };
  vm.createContext(sandbox);
  const src = fs.readFileSync(CODE_PATH, 'utf8');
  const exportExpr = '\n;({' + names.map(function (n) { return JSON.stringify(n) + ': typeof ' + n + " === 'undefined' ? undefined : " + n; }).join(', ') + '});';
  const out = vm.runInContext(src + exportExpr, sandbox, { filename: 'Code.gs' });
  names.forEach(function (n) {
    if (out[n] === undefined) throw new Error('Tidak ditemukan di Code.gs: ' + n);
  });
  return out;
}

module.exports = { loadCode: loadCode, CODE_PATH: CODE_PATH };

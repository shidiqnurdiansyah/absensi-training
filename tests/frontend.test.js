/*
 * Pemeriksaan dasar halaman web: semua file JS bisa dibaca browser (tidak ada
 * salah ketik sintaks) dan semua file yang dipanggil di HTML benar-benar ada.
 * Jalankan: npm test
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const ASSETS = path.join(ROOT, 'assets');

const jsFiles = fs.readdirSync(ASSETS).filter((f) => f.endsWith('.js'));

for (const f of jsFiles) {
  test('sintaks assets/' + f + ' valid', () => {
    const src = fs.readFileSync(path.join(ASSETS, f), 'utf8');
    assert.doesNotThrow(() => new vm.Script(src, { filename: f }));
  });
}

test('sintaks apps-script/Code.gs valid', () => {
  const src = fs.readFileSync(path.join(ROOT, 'apps-script', 'Code.gs'), 'utf8');
  assert.doesNotThrow(() => new vm.Script(src, { filename: 'Code.gs' }));
});

for (const page of ['index.html', 'admin.html']) {
  test(page + ' hanya memanggil file yang ada', () => {
    const html = fs.readFileSync(path.join(ROOT, page), 'utf8');
    const refs = [...html.matchAll(/(?:src|href)="([^"#:?]+\.(?:js|css))"/g)].map((m) => m[1]);
    assert.ok(refs.length > 0, 'tidak ada file JS/CSS yang terbaca dari ' + page);
    const missing = refs.filter((r) => !fs.existsSync(path.join(ROOT, r)));
    assert.deepEqual(missing, [], 'file tidak ditemukan: ' + missing.join(', '));
  });

  test(page + ' memuat config.js dan api.js sebelum script lain', () => {
    const html = fs.readFileSync(path.join(ROOT, page), 'utf8');
    const scripts = [...html.matchAll(/<script src="([^"]+)"/g)].map((m) => m[1]);
    assert.equal(scripts[0], 'assets/config.js');
    assert.equal(scripts[1], 'assets/api.js');
  });
}

test('config.js berisi URL Apps Script', () => {
  const sandbox = { window: {} };
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(ASSETS, 'config.js'), 'utf8'), sandbox);
  const url = sandbox.window.ABSENSI_CONFIG && sandbox.window.ABSENSI_CONFIG.apiUrl;
  assert.match(String(url), /^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/);
});

test('App.groupByFolder mengurutkan folder secara alami, tanpa folder di akhir', () => {
  const src = fs.readFileSync(path.join(ASSETS, 'api.js'), 'utf8');
  const ctx = { window: {}, document: {} };
  vm.runInNewContext(src, ctx);
  const App = ctx.window.App;
  const groups = JSON.parse(JSON.stringify(App.groupByFolder([
    { title: 'Lab 2.10', folder: 'Hari 2' },
    { title: 'Panduan', folder: '' },
    { title: 'Lab 10.1', folder: 'Hari 10' },
    { title: 'Lab 2.2', folder: 'Hari 2' },
    { title: 'PPT', folder: 'Hari 1' },
  ])));
  assert.deepEqual(groups.map((g) => g.name), ['Hari 1', 'Hari 2', 'Hari 10', '']);
  assert.deepEqual(groups[1].items.map((m) => m.title), ['Lab 2.2', 'Lab 2.10']);
});

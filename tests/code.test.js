/*
 * Test fungsi-fungsi backend (apps-script/Code.gs) yang tidak butuh Google Sheet/Drive.
 * Jalankan: npm test
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadCode } = require('./load-code');

const G = loadCode([
  'clean_', 'cleanText_', 'normPhone_', 'validateRegistration_', 'cellValue_',
  'parseKey_', 'keyText_', 'normType_', 'imageRef_', 'num_',
  'certNumber_', 'certPeriod_', 'certDuration_', 'reportDays_', 'dateLabel_',
  'cleanFolder_', 'maskEmail_', 'maskPhone_', 'validUsername_', 'normUsername_', 'bool_', 'isDate_',
  'hash_', 'seeded_', 'shuffled_',
  'Q_PG', 'Q_BS', 'Q_MULTI',
]);

// Objek dari sandbox punya prototype lain; samakan dulu sebelum dibandingkan.
const plain = (x) => JSON.parse(JSON.stringify(x));

test('clean_ membuang karakter kontrol, merapikan spasi, dan memotong panjang', () => {
  assert.equal(G.clean_('  Budi\t\n  Santoso \u0007 '), 'Budi Santoso');
  assert.equal(G.clean_(null, 10), '');
  assert.equal(G.clean_('abcdefghij', 4), 'abcd');
});

test('cleanText_ mempertahankan baris baru tapi merapikan baris kosong berlebih', () => {
  assert.equal(G.cleanText_('a\r\nb\n\n\n\nc  \n', 100), 'a\nb\n\nc');
});

test('normPhone_ menyamakan format no HP Indonesia', () => {
  assert.equal(G.normPhone_('+62 812-3456-7890'), '081234567890');
  assert.equal(G.normPhone_('6281234567890'), '081234567890');
  assert.equal(G.normPhone_('81234567890'), '081234567890');
  assert.equal(G.normPhone_('081234567890'), '081234567890');
});

test('validateRegistration_ menerima data benar dan merapikannya', () => {
  const r = G.validateRegistration_({
    name: '  Siti   Aminah ', email: 'Siti@Kantor.CO.ID', phone: '+62 812 3456 7890',
    office: 'Kantor Pusat', trainingId: 'T1',
  });
  assert.deepEqual(plain(r), {
    name: 'Siti Aminah', email: 'siti@kantor.co.id', phone: '081234567890',
    office: 'Kantor Pusat', trainingId: 'T1',
  });
});

test('validateRegistration_ menolak data yang salah', () => {
  const ok = { name: 'Siti', email: 'a@b.co', phone: '081234567890', office: 'HQ', trainingId: 'T1' };
  assert.throws(() => G.validateRegistration_({ ...ok, name: 'Si' }), /Nama lengkap/);
  assert.throws(() => G.validateRegistration_({ ...ok, email: 'bukan-email' }), /email/);
  assert.throws(() => G.validateRegistration_({ ...ok, phone: '12345' }), /No HP/);
  assert.throws(() => G.validateRegistration_({ ...ok, office: '' }), /Kantor/);
  assert.throws(() => G.validateRegistration_({ ...ok, trainingId: '' }), /training/);
});

test('cellValue_ mencegah isian dijalankan sebagai rumus di Sheet', () => {
  assert.equal(G.cellValue_('=HYPERLINK("x")'), '\'=HYPERLINK("x")');
  assert.equal(G.cellValue_(''), '');
  assert.equal(G.cellValue_(42), 42);
});

test('parseKey_ membaca kunci jawaban dari berbagai bentuk tulisan', () => {
  assert.deepEqual(plain(G.parseKey_('B', G.Q_PG)), ['B']);
  assert.deepEqual(plain(G.parseKey_('c, a', G.Q_MULTI)), ['A', 'C']);
  assert.deepEqual(plain(G.parseKey_('CA', G.Q_MULTI)), ['A', 'C']);
  assert.deepEqual(plain(G.parseKey_(['A', 'A', 'F'], G.Q_MULTI)), ['A']);
  assert.deepEqual(plain(G.parseKey_('', G.Q_PG)), []);
  assert.deepEqual(plain(G.parseKey_('Benar', G.Q_BS)), ['A']);
  assert.deepEqual(plain(G.parseKey_('salah', G.Q_BS)), ['B']);
  assert.deepEqual(plain(G.parseKey_('mungkin', G.Q_BS)), []);
});

test('keyText_ menulis ulang kunci untuk ditampilkan', () => {
  assert.equal(G.keyText_(['A'], G.Q_BS), 'Benar');
  assert.equal(G.keyText_(['B'], G.Q_BS), 'Salah');
  assert.equal(G.keyText_(['A', 'C'], G.Q_MULTI), 'A, C');
});

test('normType_ mengenali jenis soal', () => {
  assert.equal(G.normType_('Benar/Salah'), G.Q_BS);
  assert.equal(G.normType_('true/false'), G.Q_BS);
  assert.equal(G.normType_('Pilihan jamak'), G.Q_MULTI);
  assert.equal(G.normType_('Pilihan ganda'), G.Q_PG);
  assert.equal(G.normType_(''), G.Q_PG);
});

test('imageRef_ membaca link gambar soal', () => {
  const id = '1AbCdEfGhIjKlMnOpQrStUvWx';
  assert.deepEqual(plain(G.imageRef_('https://drive.google.com/file/d/' + id + '/view')), { driveId: id });
  assert.deepEqual(plain(G.imageRef_('https://drive.google.com/open?id=' + id)), { driveId: id });
  assert.deepEqual(plain(G.imageRef_(id)), { driveId: id });
  assert.deepEqual(plain(G.imageRef_('https://contoh.com/topologi.png')), { url: 'https://contoh.com/topologi.png' });
  assert.equal(G.imageRef_('http://tidak-aman.com/a.png'), null);
  assert.equal(G.imageRef_(''), null);
});

test('num_ memakai nilai bawaan untuk isian kosong atau bukan angka', () => {
  assert.equal(G.num_('15', 30), 15);
  assert.equal(G.num_('', 30), 30);
  assert.equal(G.num_('abc', 30), 30);
});

test('certNumber_ menyusun nomor sertifikat sesuai format', () => {
  const date = new Date('2026-12-12T05:00:00Z');
  assert.equal(G.certNumber_('', 1, date, 'T1'), '001/SERT/XII/2026');
  assert.equal(G.certNumber_('{KODE}-{URUT}/{BULAN_ANGKA}/{TAHUN}', 27, date, 'CCNA01'), 'CCNA01-027/12/2026');
});

test('certPeriod_ menulis tanggal pelaksanaan dalam bahasa Indonesia', () => {
  assert.equal(G.certPeriod_({ start: '2026-12-07', end: '2026-12-11' }), '7–11 Desember 2026');
  assert.equal(G.certPeriod_({ start: '2026-12-07', end: '2026-12-07' }), '7 Desember 2026');
  assert.equal(G.certPeriod_({ start: '2026-11-30', end: '2026-12-02' }), '30 November – 2 Desember 2026');
  assert.equal(G.certPeriod_({ start: '2026-12-30', end: '2027-01-02' }), '30 Desember 2026 – 2 Januari 2027');
  assert.equal(G.certPeriod_({ start: '' }), '');
});

test('reportDays_ melewati Sabtu/Minggu kecuali ada yang hadir', () => {
  // 11 Des 2026 Jumat, 12 Sabtu, 13 Minggu, 14 Senin
  assert.deepEqual(plain(G.reportDays_({ start: '2026-12-11', end: '2026-12-14' }, [])), ['2026-12-11', '2026-12-14']);
  assert.deepEqual(
    plain(G.reportDays_({ start: '2026-12-11', end: '2026-12-14' }, [{ date: '2026-12-12' }])),
    ['2026-12-11', '2026-12-12', '2026-12-14']
  );
});

test('certDuration_ menghitung hari kerja training', () => {
  assert.equal(G.certDuration_({ start: '2026-12-07', end: '2026-12-11' }), '5 hari');
  assert.equal(G.certDuration_({ start: '2026-12-11', end: '2026-12-14' }), '2 hari');
  assert.equal(G.certDuration_({ start: '' }), '');
});

test('dateLabel_ menulis nama hari dan bulan', () => {
  assert.equal(G.dateLabel_('2026-12-12'), 'Sabtu, 12 Desember 2026');
  assert.equal(G.dateLabel_('bukan-tanggal'), 'bukan-tanggal');
});

test('maskEmail_ dan maskPhone_ menyamarkan data pribadi', () => {
  assert.equal(G.maskEmail_('budi@kantor.id'), 'bu•••@kantor.id');
  assert.equal(G.maskEmail_('tanpa-at'), '');
  assert.equal(G.maskPhone_('081234567890'), '0812•••890');
});

test('validUsername_ dan normUsername_ untuk akun trainer', () => {
  assert.equal(G.normUsername_('  Admin.Satu '), 'admin.satu');
  assert.equal(G.validUsername_('admin.satu'), true);
  assert.equal(G.validUsername_('ab'), false);
  assert.equal(G.validUsername_('pakai spasi'), false);
});

test('bool_ dan isDate_', () => {
  assert.equal(G.bool_('Ya'), true);
  assert.equal(G.bool_('aktif'), true);
  assert.equal(G.bool_('tidak'), false);
  assert.equal(G.isDate_('2026-12-12'), true);
  assert.equal(G.isDate_('12/12/2026'), false);
});

test('hash_ menghasilkan SHA-256 hex', () => {
  assert.equal(G.hash_('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
});

test('seeded_ + shuffled_ mengacak soal dengan urutan yang sama untuk peserta yang sama', () => {
  const soal = ['q1', 'q2', 'q3', 'q4', 'q5', 'q6'];
  const a = plain(G.shuffled_(soal, G.seeded_('sesi1:pesertaA')));
  const b = plain(G.shuffled_(soal, G.seeded_('sesi1:pesertaA')));
  assert.deepEqual(a, b);
  assert.deepEqual([...a].sort(), soal);
});

test('cleanFolder_ merapikan nama folder materi', () => {
  assert.equal(G.cleanFolder_('  Hari   1 '), 'Hari 1');
  assert.equal(G.cleanFolder_('Hari 1/Lab'), 'Hari 1 Lab');
  assert.equal(G.cleanFolder_('a\\b'), 'a b');
  assert.equal(G.cleanFolder_(null), '');
  assert.equal(G.cleanFolder_('x'.repeat(80)).length, 60);
});

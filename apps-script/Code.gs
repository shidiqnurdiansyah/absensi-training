/**
 * ABSENSI TRAINING — backend (Google Apps Script)
 * ------------------------------------------------------------------
 * File ini adalah API untuk halaman di GitHub Pages. Data disimpan di
 * Google Sheet tempat script ini menempel, dan file materi disimpan di
 * Google Drive milikmu.
 *
 * Cara pasang singkat (lengkapnya di README.md):
 *   1. Buat Google Sheet baru → Extensions → Apps Script.
 *   2. Tempel file ini ke Code.gs, simpan.
 *   3. Muat ulang Google Sheet → menu "Absensi Training" → "Setup awal",
 *      lalu buat akun admin (username + password). Setup juga menaruh Sheet
 *      ini dan folder "File Training" dalam satu folder "Absensi Training".
 *   4. Deploy → New deployment → Web app
 *      Execute as: Me, Who has access: Anyone.
 *   5. Salin URL web app (berakhiran /exec) ke assets/config.js di repo GitHub.
 * ------------------------------------------------------------------
 */

const TZ = 'Asia/Jakarta';
const API_VERSION = 9;
const MAX_PHOTO_MB = 4;
const MAX_UPLOAD_MB = 20;
const SESSION_SECONDS = 6 * 60 * 60;

const SHEET = { PESERTA: 'Peserta', ABSENSI: 'Absensi', TRAINING: 'Training', MATERI: 'Materi' };

const HEADERS = {
  Peserta: ['ID Peserta', 'Waktu Daftar', 'Nama Lengkap', 'Email', 'No HP', 'Kantor Asal', 'ID Training', 'Nama Training'],
  Absensi: ['Tanggal', 'ID Peserta', 'Nama Lengkap', 'ID Training', 'Nama Training', 'Check-in', 'Check-out', 'Check-in oleh', 'Check-out oleh'],
  Training: ['ID Training', 'Nama Training', 'Tanggal Mulai', 'Tanggal Selesai', 'Aktif', 'Status', 'Catatan', 'Link Report'],
  Materi: ['ID Materi', 'Waktu Upload', 'ID Training', 'Judul', 'Kategori', 'Keterangan', 'Jenis', 'Nama File', 'Tipe File', 'Ukuran (byte)', 'ID File Drive', 'Link', 'Bisa Diunduh Peserta'],
  // Kuis (versi 5)
  Soal: ['ID Soal', 'Set', 'No', 'Tipe', 'Pertanyaan', 'Pilihan A', 'Pilihan B', 'Pilihan C', 'Pilihan D', 'Pilihan E', 'Kunci', 'Gambar', 'Waktu (detik)', 'Pembahasan', 'Diubah'],
  Kuis: ['ID Sesi', 'ID Training', 'Nama Training', 'Jenis', 'Set', 'Status', 'Waktu per soal', 'Tampilkan kunci', 'Acak soal', 'Acak pilihan', 'Jumlah soal', 'Dibuka', 'Dimulai', 'Selesai', 'Dibuka oleh'],
  'Hasil Kuis': ['ID Sesi', 'ID Peserta', 'Nama Lengkap', 'Kantor Asal', 'ID Training', 'Jenis', 'Set', 'Gabung', 'Selesai', 'Dijawab', 'Benar', 'Jumlah soal', 'Nilai', 'Poin', 'Runtun', 'Total waktu (detik)', 'Soal terjawab'],
  'Jawaban Kuis': ['Waktu', 'ID Sesi', 'ID Peserta', 'Nama Lengkap', 'ID Soal', 'No', 'Jawaban', 'Kunci', 'Benar', 'Waktu (detik)', 'Poin'],
  // Evaluasi pelatihan (versi 6)
  'Evaluasi Pertanyaan': ['ID Pertanyaan', 'No', 'Bagian', 'Pertanyaan', 'Tipe', 'Pilihan', 'Wajib', 'Aktif'],
  'Evaluasi Peserta': ['Waktu', 'ID Training', 'Nama Training', 'ID Peserta', 'Nama Lengkap', 'Kantor Asal', 'Rata-rata skala'],
  Evaluasi: ['Waktu', 'ID Training', 'Nama Training', 'ID Peserta', 'Nama Lengkap', 'Kantor Asal', 'ID Pertanyaan', 'Bagian', 'Pertanyaan', 'Jawaban', 'Nilai'],
  // Sertifikat (versi 6)
  Sertifikat: ['Nomor', 'ID Training', 'Nama Training', 'ID Peserta', 'Nama Lengkap', 'Kantor Asal', 'Status', 'Diterbitkan', 'Oleh', 'ID File', 'Link'],
};

const KATEGORI = ['Materi', 'Modul lab', 'Tugas', 'Referensi', 'Foto kegiatan', 'Dokumen internal'];
const FOTO = 'Foto kegiatan';

// Kolom yang ditambahkan di versi baru: dibuat otomatis di sheet lama.
const OPTIONAL_HEADERS = { Training: ['Status', 'Catatan', 'Link Report', 'Evaluasi', 'Trainer'], Materi: ['Oleh', 'Folder'], Soal: ['Pemilik'] };

const STATUS_BERJALAN = 'Berjalan';
const STATUS_SELESAI = 'Selesai';
const ROLE_ADMIN = 'Admin';
const ROLE_TRAINER = 'Trainer';

const HARI = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
const BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];

const BY_PARTICIPANT = 'Peserta (QR)';
const BY_TRAINER = 'Trainer';
const SESSION_EXPIRED = 'Sesi admin berakhir. Masuk lagi dengan username dan password.';
const NOT_YOURS = 'Kamu hanya bisa melihat training ini. Perubahan dilakukan trainer yang ditugaskan atau Admin.';
const DRIVE_ROOT_NAME = 'Absensi Training - File Training'; // nama lama, diganti saat dirapikan
const HOME_FOLDER_NAME = 'Absensi Training';
const FILES_FOLDER_NAME = 'File Training';
const UMUM_FOLDER_NAME = 'Umum (semua training)';

// Kuis
const QZ = { SOAL: 'Soal', SESI: 'Kuis', HASIL: 'Hasil Kuis', JAWABAN: 'Jawaban Kuis' };
const Q_PG = 'Pilihan ganda';
const Q_BS = 'Benar/Salah';
const Q_MULTI = 'Pilihan jamak';
const Q_TYPES = [Q_PG, Q_BS, Q_MULTI];
const QUIZ_KINDS = ['Pre-test', 'Post-test'];
const QZ_LOBI = 'Lobi';
const QZ_JALAN = 'Berjalan';
const QZ_SELESAI = 'Selesai';
const LETTERS = ['A', 'B', 'C', 'D', 'E'];
const QUIZ_DEFAULT_TIME = 30;
const QUIZ_IMAGE_FOLDER = 'Gambar soal';
const NO_SET = 'Tanpa set';

// Evaluasi pelatihan
const EV = { Q: 'Evaluasi Pertanyaan', P: 'Evaluasi Peserta', A: 'Evaluasi' };
const EV_SKALA = 'Skala 1-5';
const EV_PILIHAN = 'Pilihan';
const EV_TEKS = 'Teks';
const EV_TYPES = [EV_SKALA, EV_PILIHAN, EV_TEKS];
const EV_SCALE = ['Sangat tidak setuju', 'Tidak setuju', 'Netral', 'Setuju', 'Sangat setuju'];
const EV_OPEN = 'Dibuka';
const EV_CLOSED = 'Ditutup';
/** Template standar: [bagian, pertanyaan, tipe, wajib]. */
// Sertifikat
const CERT_SHEET = 'Sertifikat';
const CERT_TERBIT = 'Terbit';
const CERT_PROSES = 'Diproses';
const CERT_DITARIK = 'Ditarik';
const CERT_FOLDER = 'Sertifikat';
const CERT_DEFAULT_FORMAT = '{URUT}/SERT/{BULAN}/{TAHUN}';
const CERT_MAX_MB = 8;
const CERT_BUDGET_MS = 20000; // satu permintaan menerbitkan sebanyak yang muat dalam 20 detik
const MIME_SLIDES = 'application/vnd.google-apps.presentation';
const MIME_DOCS = 'application/vnd.google-apps.document';
const ROMAWI = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];
// Tag yang bisa ditulis di template. Urutan ini juga urutan tampilan di dashboard.
const CERT_TAGS = [
  ['NAMA', 'Nama lengkap peserta'],
  ['INSTANSI', 'Kantor asal peserta'],
  ['TRAINING', 'Nama training'],
  ['TANGGAL', 'Tanggal pelaksanaan, misal 8–10 Desember 2026'],
  ['DURASI', 'Lama training dalam hari kerja, misal 3 hari'],
  ['NOMOR', 'Nomor sertifikat'],
  ['TANGGAL_TERBIT', 'Tanggal sertifikat diterbitkan'],
  ['NILAI_PRE', 'Nilai pre-test peserta'],
  ['NILAI_POST', 'Nilai post-test peserta'],
];
const CERT_FORMAT_TOKENS = ['URUT', 'BULAN', 'BULAN_ANGKA', 'TAHUN', 'KODE'];

const EV_DEFAULT = [
  ['Materi', 'Materi sesuai dengan kebutuhan pekerjaan saya.', EV_SKALA, true],
  ['Materi', 'Materi tersusun runtut dan mudah diikuti.', EV_SKALA, true],
  ['Materi', 'Porsi praktik dan lab sudah cukup.', EV_SKALA, true],
  ['Trainer', 'Trainer menguasai materi yang diajarkan.', EV_SKALA, true],
  ['Trainer', 'Trainer menjelaskan dengan jelas dan mudah dipahami.', EV_SKALA, true],
  ['Trainer', 'Trainer menanggapi pertanyaan peserta dengan baik.', EV_SKALA, true],
  ['Fasilitas', 'Ruang kelas dan perangkat lab mendukung pembelajaran.', EV_SKALA, true],
  ['Fasilitas', 'Modul dan materi yang dibagikan bermanfaat.', EV_SKALA, true],
  ['Umum', 'Secara keseluruhan, saya puas dengan pelatihan ini.', EV_SKALA, true],
  ['Umum', 'Saya akan merekomendasikan pelatihan ini ke rekan kerja.', EV_SKALA, true],
  ['Umum', 'Apa yang paling bermanfaat dari pelatihan ini?', EV_TEKS, false],
  ['Umum', 'Apa saran perbaikan untuk pelatihan berikutnya?', EV_TEKS, false],
  ['Umum', 'Topik pelatihan lanjutan apa yang Anda minati?', EV_TEKS, false],
];


/* =================================================================
 * Pintu masuk API
 * Semua permintaan: POST body JSON { action: "...", ...parameter }.
 * Semua jawaban: { ok: true, data } atau { ok: false, error }.
 * ================================================================= */

const ROUTES = {
  // Halaman peserta (tanpa login)
  config:      function (r) { return publicConfig_(r.code); },
  register:    function (r) { return register_(r.form); },
  find:        function (r) { return findParticipant_(r.identifier); },
  status:      function (r) { return myStatus_(r.pid); },
  checkIn:     function (r) { return selfAttendance_(r.pid, r.code, 'in'); },
  checkOut:    function (r) { return selfAttendance_(r.pid, r.code, 'out'); },
  materials:   function (r) { return myMaterials_(r.pid); },
  quizState:   function (r) { return quizState_(r.pid); },
  quizJoin:    function (r) { return quizJoin_(r.pid, r.sid); },
  quizPlay:    function (r) { return quizPlay_(r.pid, r.sid); },
  quizAnswer:  function (r) { return quizAnswer_(r.pid, r.sid, r.qid, r.choice, r.ms); },
  quizImage:   function (r) { return quizImage_(r.pid, r.sid, r.qid); },
  evalForm:    function (r) { return evalForm_(r.pid); },
  evalSubmit:  function (r) { return evalSubmit_(r.pid, r.answers); },
  certDownload: function (r) { return certDownload_(r.pid); },

  // Dashboard trainer
  adminLogin:  function (r) { return adminLogin_(r.username, r.password); },
  adminLogout: function (r) { return adminLogout_(r.token); },
  dashboard:   function (r) { return dashboard_(r.date, requireAdmin_(r.token)); },
  addTraining: function (r) { requireRole_(requireAdmin_(r.token), ROLE_ADMIN); return addTraining_(r.form); },
  setTrainingTrainers: function (r) { requireRole_(requireAdmin_(r.token), ROLE_ADMIN); return setTrainingTrainers_(r.id, r.trainers); },
  setTrainingActive: function (r) { requireTraining_(requireAdmin_(r.token), r.id); return setTrainingStatus_(r.id, r.active ? STATUS_BERJALAN : STATUS_SELESAI); },
  setTrainingStatus: function (r) { requireTraining_(requireAdmin_(r.token), r.id); return setTrainingStatus_(r.id, r.status); },
  saveTrainingNotes: function (r) { requireTraining_(requireAdmin_(r.token), r.id); return saveTrainingNotes_(r.id, r.notes); },
  setRequireCode:    function (r) { requireRole_(requireAdmin_(r.token), ROLE_ADMIN); return setRequireCode_(r.on); },
  mark:        function (r) { return adminMark_(r.pid, r.type, requireAdmin_(r.token)); },
  upload:      function (r) { return upload_(r, requireAdmin_(r.token)); },
  addLink:     function (r) { return addLink_(r, requireAdmin_(r.token)); },
  setMaterialVisible: function (r) { return setMaterialVisible_(r.id, r.visible, requireAdmin_(r.token)); },
  deleteMaterial:     function (r) { return deleteMaterial_(r.id, requireAdmin_(r.token)); },
  setMaterialFolder:  function (r) { return setMaterialFolder_(r.ids || [r.id], r.folder, requireAdmin_(r.token)); },
  syncDrive:   function (r) { requireRole_(requireAdmin_(r.token), ROLE_ADMIN); return syncDrive_(); },
  report:      function (r) { requireAdmin_(r.token); return report_(r.trainingId); },
  photo:       function (r) { requireAdmin_(r.token); return photo_(r.id); },
  reportDoc:   function (r) { return reportDoc_(r.trainingId, requireAdmin_(r.token)); },

  // Akun trainer
  accounts:    function (r) { requireRole_(requireAdmin_(r.token), ROLE_ADMIN); return listAccounts_(); },
  addAccount:  function (r) { requireRole_(requireAdmin_(r.token), ROLE_ADMIN); return addAccount_(r.form); },
  resetAccountPassword: function (r) { requireRole_(requireAdmin_(r.token), ROLE_ADMIN); return resetAccountPassword_(r.username, r.password); },
  deleteAccount: function (r) { return deleteAccount_(r.username, requireRole_(requireAdmin_(r.token), ROLE_ADMIN)); },
  changeMyPassword: function (r) { return changeMyPassword_(requireAdmin_(r.token), r.oldPassword, r.newPassword); },

  // Kuis: bank soal dan sesi live
  quizBank:        function (r) { return quizBank_(requireAdmin_(r.token)); },
  saveQuestion:    function (r) { return saveQuestion_(r.question, requireAdmin_(r.token)); },
  deleteQuestion:  function (r) { return deleteQuestion_(r.id, requireAdmin_(r.token)); },
  importQuestions: function (r) { return importQuestions_(r.set, r.questions, requireAdmin_(r.token)); },
  renameSet:       function (r) { return renameSet_(r.from, r.to, requireAdmin_(r.token)); },
  deleteSet:       function (r) { return deleteSet_(r.set, requireAdmin_(r.token)); },
  setSetOwner:     function (r) { requireRole_(requireAdmin_(r.token), ROLE_ADMIN); return setSetOwner_(r.set, r.owner); },
  quizUpload:      function (r) { requireAdmin_(r.token); return quizUpload_(r); },
  quizAdminImage:  function (r) { return quizAdminImage_(r.id, requireAdmin_(r.token)); },
  quizSessions:    function (r) { requireAdmin_(r.token); return quizSessions_(r.trainingId); },
  openQuiz:        function (r) { return openQuiz_(r.form, requireAdmin_(r.token)); },
  startQuiz:       function (r) { requireQuizSession_(requireAdmin_(r.token), r.sid); return startQuiz_(r.sid); },
  endQuiz:         function (r) { requireQuizSession_(requireAdmin_(r.token), r.sid); return endQuiz_(r.sid); },
  deleteQuiz:      function (r) { requireQuizSession_(requireAdmin_(r.token), r.sid); return deleteQuiz_(r.sid); },
  quizLive:        function (r) { requireAdmin_(r.token); return quizLive_(r.sid); },

  // Evaluasi pelatihan
  evalQuestions:      function (r) { return evalQuestionsAdmin_(requireAdmin_(r.token)); },
  saveEvalQuestion:   function (r) { requireRole_(requireAdmin_(r.token), ROLE_ADMIN); return saveEvalQuestion_(r.question); },
  deleteEvalQuestion: function (r) { requireRole_(requireAdmin_(r.token), ROLE_ADMIN); return deleteEvalQuestion_(r.id); },
  setEvalOpen:        function (r) { requireTraining_(requireAdmin_(r.token), r.trainingId); return setEvalOpen_(r.trainingId, r.open); },
  evalResults:        function (r) { requireAdmin_(r.token); return evalResults_(r.trainingId); },

  // Sertifikat
  certSettings:     function (r) { return certSettings_(requireAdmin_(r.token)); },
  certCheck:        function (r) { requireRole_(requireAdmin_(r.token), ROLE_ADMIN); return certTemplateInfo_(certFileId_(r.template)); },
  saveCertSettings: function (r) { return saveCertSettings_(r.template, r.format, requireRole_(requireAdmin_(r.token), ROLE_ADMIN)); },
  certPreview:      function (r) { requireAdmin_(r.token); return certPreview_(r.trainingId); },
  certList:         function (r) { return certList_(r.trainingId, requireAdmin_(r.token)); },
  certIssue:        function (r) { const s = requireAdmin_(r.token); requireTraining_(s, r.trainingId); return certIssue_(r.trainingId, r.pids, s); },
  certRevoke:       function (r) { requireTraining_(requireAdmin_(r.token), r.trainingId); return certRevoke_(r.trainingId, r.pid); },
  certFile:         function (r) { requireAdmin_(r.token); return certFileData_(r.trainingId, r.pid); },
};

function doPost(e) {
  resetRequest_();
  let req;
  try {
    req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
  } catch (err) {
    return json_({ ok: false, error: 'Permintaan tidak bisa dibaca.' });
  }
  const route = ROUTES[req && req.action];
  if (!route) return json_({ ok: false, error: 'Aksi tidak dikenal.' });
  return json_(api_(function () { return route(req); }));
}

function doGet() {
  resetRequest_();
  return json_({ ok: true, data: { app: 'Absensi Training API', version: API_VERSION, time: Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH:mm') } });
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}


/* =================================================================
 * Menu di Google Sheet (hanya untuk pemilik sheet)
 * ================================================================= */

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('Absensi Training')
    .addItem('Setup awal', 'setupAwal')
    .addItem('Atur akun admin', 'aturAkunAdmin')
    .addItem('Rapikan folder Drive', 'rapikanFolderDrive')
    .addToUi();
}

function setupAwal() {
  resetRequest_();
  const ui = SpreadsheetApp.getUi();
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  ensureSheets_(ss);

  const props = props_();
  if (!props.getProperty('CODE_SECRET')) props.setProperty('CODE_SECRET', Utilities.getUuid());
  if (!props.getProperty('REQUIRE_CODE')) props.setProperty('REQUIRE_CODE', '1');
  const home = organizeDrive_();

  if (!accounts_().length) {
    if (!promptAccount_(ui, true)) {
      ui.alert('Setup belum selesai', 'Akun admin belum dibuat. Jalankan lagi menu Absensi Training → Setup awal.', ui.ButtonSet.OK);
      return;
    }
  }
  ui.alert(
    'Setup selesai',
    'Sheet Peserta, Absensi, Training, dan Materi sudah siap, begitu juga akun admin. Sheet ini dan folder "' + FILES_FOLDER_NAME + '" (materi, foto, report) sekarang ada di folder Google Drive "' + home.getName() + '".\n\n' +
    'Langkah berikutnya: di Apps Script pilih Deploy → New deployment → Web app ' +
    '(Execute as: Me, Who has access: Anyone), lalu salin URL-nya ke assets/config.js di repo GitHub.',
    ui.ButtonSet.OK
  );
}

function rapikanFolderDrive() {
  resetRequest_();
  const ui = SpreadsheetApp.getUi();
  const home = organizeDrive_();
  ui.alert('Folder sudah rapi', 'Sheet ini dan folder "' + FILES_FOLDER_NAME + '" ada di folder Google Drive "' + home.getName() + '".', ui.ButtonSet.OK);
}

/**
 * Menaruh Sheet ini dan folder file training dalam satu folder induk.
 * Kalau Sheet sudah berada di folder buatanmu sendiri, folder itu yang dipakai.
 */
function organizeDrive_() {
  const props = props_();
  const sheetFile = DriveApp.getFileById(SpreadsheetApp.getActiveSpreadsheet().getId());
  let home = homeFolder_();
  if (!home) {
    const parents = sheetFile.getParents();
    const current = parents.hasNext() ? parents.next() : null;
    const myDrive = DriveApp.getRootFolder();
    home = current && current.getId() !== myDrive.getId() ? current : DriveApp.createFolder(HOME_FOLDER_NAME);
    props.setProperty('HOME_FOLDER_ID', home.getId());
  }
  if (!isInFolder_(sheetFile, home)) sheetFile.moveTo(home);
  const files = rootFolder_();
  if (!isInFolder_(files, home)) files.moveTo(home);
  if (files.getName() === DRIVE_ROOT_NAME) files.setName(FILES_FOLDER_NAME);
  return home;
}

function homeFolder_() {
  const id = props_().getProperty('HOME_FOLDER_ID');
  if (!id) return null;
  try {
    const f = DriveApp.getFolderById(id);
    return f.isTrashed() ? null : f;
  } catch (err) { return null; }
}

function isInFolder_(item, folder) {
  const it = item.getParents();
  while (it.hasNext()) if (it.next().getId() === folder.getId()) return true;
  return false;
}

function aturAkunAdmin() {
  resetRequest_();
  promptAccount_(SpreadsheetApp.getUi(), false);
}

/** Nama lama menu, tetap ada supaya menu di sheet yang belum dimuat ulang tidak error. */
function gantiPasswordAdmin() {
  resetRequest_();
  aturAkunAdmin();
}

function promptAccount_(ui, first) {
  const r1 = ui.prompt(
    first ? 'Buat akun admin dashboard' : 'Atur akun admin',
    first
      ? 'Username untuk login dashboard (huruf kecil, angka, titik, minus; 3–30 karakter).'
      : 'Username yang mau diatur. Kalau belum ada, dibuat akun Admin baru. Kalau sudah ada, password-nya diganti dan perannya jadi Admin.',
    ui.ButtonSet.OK_CANCEL
  );
  if (r1.getSelectedButton() !== ui.Button.OK) return false;
  const username = normUsername_(r1.getResponseText());
  if (!validUsername_(username)) {
    ui.alert('Username hanya boleh huruf kecil, angka, titik, minus, atau garis bawah, 3–30 karakter.');
    return false;
  }
  const r2 = ui.prompt('Password untuk ' + username, 'Minimal 8 karakter, campur huruf dan angka.', ui.ButtonSet.OK_CANCEL);
  if (r2.getSelectedButton() !== ui.Button.OK) return false;
  const pw = String(r2.getResponseText() || '').trim();
  if (pw.length < 8) {
    ui.alert('Password minimal 8 karakter. Ulangi lewat menu Absensi Training → Atur akun admin.');
    return false;
  }
  const list = accounts_();
  const acc = list.filter(function (a) { return a.u === username; })[0];
  if (acc) { setPassword_(acc, pw); acc.role = ROLE_ADMIN; }
  else list.push(newAccount_(username, username, ROLE_ADMIN, pw));
  saveAccounts_(list);
  ui.alert('Akun "' + username + '" siap dipakai. Login dashboard dengan username dan password ini.');
  return true;
}

function ensureSheets_(ss) {
  Object.keys(HEADERS).forEach(function (name) {
    let sh = ss.getSheetByName(name);
    if (!sh) sh = ss.insertSheet(name);
    if (sh.getLastRow() === 0) {
      sh.getRange(1, 1, 1, HEADERS[name].length).setValues([HEADERS[name]]).setFontWeight('bold');
      sh.setFrozenRows(1);
      markDirty_(name);
      if (name === QZ.SOAL) setupSoalSheet_(sh);
      if (name === EV.Q) seedEvalQuestions_(sh);
    }
  });
}


/* =================================================================
 * Peserta
 * ================================================================= */

function publicConfig_(code) {
  ensureReady_();
  const today = today_();
  const c = clean_(code, 10);
  return {
    today: today,
    todayLabel: dateLabel_(today),
    trainings: trainings_().filter(function (t) { return t.active; }).map(function (t) { return { id: t.id, name: t.name }; }),
    requireCode: requireCode_(),
    codeOk: c !== '' && c === dailyCode_(today),
  };
}

function register_(form) {
  ensureReady_();
  const data = validateRegistration_(form);
  return withLock_(function () {
    const tmap = trainingMap_();
    const training = tmap[data.trainingId];
    if (!training || !training.active) fail_('Training yang kamu pilih sudah tidak dibuka. Muat ulang halaman lalu pilih lagi.');
    const existing = participants_().filter(function (p) { return p.email === data.email && p.trainingId === training.id; })[0];
    if (existing) return { participant: publicParticipant_(existing, tmap), existed: true };
    const id = newId_('P');
    appendRow_(readTable_(SHEET.PESERTA), {
      'ID Peserta': id,
      'Waktu Daftar': Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH:mm'),
      'Nama Lengkap': data.name,
      'Email': data.email,
      'No HP': data.phone,
      'Kantor Asal': data.office,
      'ID Training': training.id,
      'Nama Training': training.name,
    });
    return { participant: { id: id, name: data.name, trainingId: training.id, trainingName: training.name, trainingActive: true }, existed: false };
  });
}

function findParticipant_(identifier) {
  ensureReady_();
  const q = clean_(identifier, 120);
  if (!q) fail_('Isi email atau no HP yang kamu pakai waktu daftar.');
  const isEmail = q.indexOf('@') > -1;
  const key = isEmail ? q.toLowerCase() : normPhone_(q);
  const tmap = trainingMap_();
  const matches = participants_().filter(function (p) { return isEmail ? p.email === key : normPhone_(p.phone) === key; });
  if (!matches.length) fail_('Data kamu belum ada. Kalau belum pernah daftar, isi form pendaftaran dulu.');
  const active = matches.filter(function (p) { return tmap[p.trainingId] && tmap[p.trainingId].active; });
  return publicParticipant_((active.length ? active : matches).slice(-1)[0], tmap);
}

function myStatus_(pid) {
  ensureReady_();
  const p = participantById_(pid);
  if (!p) return { participant: null };
  const today = today_();
  const tmap = trainingMap_();
  const t = tmap[p.trainingId];
  const mine = attendance_(null).rows.filter(function (r) { return r.pid === p.id; });
  const a = mine.filter(function (r) { return r.date === today; })[0];
  return {
    participant: publicParticipant_(p, tmap),
    // Disamarkan: siapa pun yang tahu email peserta bisa "masuk", jadi data kontak tidak dibuka penuh.
    profile: { email: maskEmail_(p.email), phone: maskPhone_(p.phone), office: p.office, registeredAt: p.registeredAt },
    training: t ? { name: t.name, start: t.start, end: t.end, active: t.active } : null,
    history: mine.map(function (r) { return { date: r.date, checkIn: r.checkIn, checkOut: r.checkOut }; }),
    today: today,
    todayLabel: dateLabel_(today),
    checkIn: a ? a.checkIn : '',
    checkOut: a ? a.checkOut : '',
  };
}

function selfAttendance_(pid, code, type) {
  ensureReady_();
  const today = today_();
  if (requireCode_() && clean_(code, 10) !== dailyCode_(today)) {
    fail_('Kode kehadiran salah atau sudah kedaluwarsa. Scan lagi QR di kelas, atau minta 4 angka kodenya ke trainer.');
  }
  return withLock_(function () {
    const p = participantById_(pid);
    if (!p) fail_('Data peserta tidak ditemukan. Masuk lagi pakai email atau no HP.');
    const t = trainingMap_()[p.trainingId];
    if (!t || !t.active) fail_('Training kamu sudah ditutup, jadi absensi tidak bisa dicatat. Hubungi trainer kalau ini keliru.');
    return mark_(p, t, today, type, BY_PARTICIPANT);
  });
}

/** Materi yang boleh diunduh peserta: milik training-nya + materi umum. */
function myMaterials_(pid) {
  ensureReady_();
  const p = participantById_(pid);
  if (!p) fail_('Data peserta tidak ditemukan. Masuk lagi pakai email atau no HP.');
  return materials_()
    .filter(function (m) { return m.visible && (m.trainingId === '' || m.trainingId === p.trainingId); })
    .map(function (m) {
      return {
        id: m.id, title: m.title, folder: m.folder, category: m.category, description: m.description, kind: m.kind,
        fileName: m.fileName, mimeType: m.mimeType, size: m.size, uploadedAt: m.uploadedAt,
        viewUrl: m.viewUrl, downloadUrl: m.downloadUrl,
      };
    })
    .reverse();
}


/* =================================================================
 * Admin: sesi
 * ================================================================= */

function adminLogin_(username, password) {
  ensureReady_();
  const cache = CacheService.getScriptCache();
  const fails = Number(cache.get('loginFails') || 0);
  if (fails >= 30) fail_('Terlalu banyak percobaan login yang salah. Tunggu 15 menit lalu coba lagi.');
  const u = normUsername_(username);
  let list = accounts_();
  let acc = list.filter(function (a) { return a.u === u; })[0];
  const legacy = props_().getProperty('ADMIN_PASS_HASH');
  if (!list.length && u === 'admin' && legacy && password && passHash_(String(password)) === legacy) {
    // Peralihan dari versi lama yang hanya memakai password: username "admin" + password lama.
    acc = newAccount_('admin', 'Admin', ROLE_ADMIN, String(password));
    list = [acc];
    saveAccounts_(list);
  }
  if (!list.length) fail_('Belum ada akun admin. Buka Google Sheet → menu Absensi Training → Setup awal.');
  if (!acc || !checkPassword_(acc, password)) {
    cache.put('loginFails', String(fails + 1), 900);
    Utilities.sleep(800);
    fail_('Username atau password salah.');
  }
  return { token: newSession_(acc), me: publicAccount_(acc) };
}

function newSession_(acc) {
  const token = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
  CacheService.getScriptCache().put('adm:' + token, JSON.stringify({ u: acc.u, v: acc.v }), SESSION_SECONDS);
  return token;
}

function adminLogout_(token) {
  if (token) CacheService.getScriptCache().remove('adm:' + String(token));
  return true;
}

/** Memeriksa sesi dan mengembalikan akun yang sedang login: { u, name, role }. */
function requireAdmin_(token) {
  ensureReady_();
  const key = 'adm:' + String(token || '');
  const cache = CacheService.getScriptCache();
  const raw = token ? cache.get(key) : null;
  if (!raw) fail_(SESSION_EXPIRED);
  let sess = null;
  try { sess = JSON.parse(raw); } catch (err) { sess = null; }
  const acc = sess && sess.u ? accounts_().filter(function (a) { return a.u === sess.u; })[0] : null;
  if (!acc || acc.v !== sess.v) {
    cache.remove(key);
    fail_(SESSION_EXPIRED);
  }
  cache.put(key, raw, SESSION_SECONDS); // sesi diperpanjang selama dipakai
  return { u: acc.u, name: acc.name, role: acc.role };
}

function requireRole_(sess, role) {
  if (!sess || sess.role !== role) fail_('Hanya akun Admin yang bisa melakukan ini.');
  return sess;
}

/* ---------- Hak akses per training ----------
 * Admin boleh semua. Trainer boleh mengubah training yang mencantumkan username-nya
 * di kolom Trainer (sheet Training); training lain hanya bisa dilihat. */

function isAdmin_(sess) { return !!sess && sess.role === ROLE_ADMIN; }

function canTrain_(sess, t) { return isAdmin_(sess) || (!!sess && !!t && t.trainers.indexOf(sess.u) > -1); }

function requireTraining_(sess, trainingId) {
  const t = trainingMap_()[clean_(trainingId, 40)];
  if (!t) fail_('Training tidak ditemukan. Muat ulang dashboard.');
  if (!canTrain_(sess, t)) fail_(NOT_YOURS);
  return t;
}

function requireQuizSession_(sess, sid) {
  const s = sessionById_(sid);
  if (!canTrain_(sess, trainingMap_()[s.trainingId])) fail_(NOT_YOURS);
  return s;
}

/** Materi training ikut hak training-nya; materi umum hanya bisa diubah pengunggahnya (dan Admin). */
function canEditMaterial_(sess, m) {
  if (isAdmin_(sess)) return true;
  if (m.trainingId) return canTrain_(sess, trainingMap_()[m.trainingId]);
  return !!m.by && m.by === sess.u;
}

function parseTrainers_(v) {
  const out = [];
  String(v || '').toLowerCase().split(/[\s,;]+/).forEach(function (u) { if (validUsername_(u) && out.indexOf(u) < 0) out.push(u); });
  return out;
}


/* =================================================================
 * Akun trainer (disimpan di Script Properties, bukan di sheet)
 * ================================================================= */

function accounts_() {
  try {
    const v = JSON.parse(props_().getProperty('ACCOUNTS') || '[]');
    return Array.isArray(v) ? v : [];
  } catch (err) { return []; }
}

function saveAccounts_(list) { props_().setProperty('ACCOUNTS', JSON.stringify(list)); }

function newAccount_(u, name, role, pw) {
  const a = {
    u: u, name: name || u, role: role === ROLE_ADMIN ? ROLE_ADMIN : ROLE_TRAINER,
    created: Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH:mm'), v: 0,
  };
  setPassword_(a, pw);
  return a;
}

function setPassword_(a, pw) {
  a.salt = Utilities.getUuid();
  a.hash = hash_((props_().getProperty('CODE_SECRET') || '') + ':' + a.salt + ':' + String(pw));
  a.v = (a.v || 0) + 1; // sesi lama akun ini otomatis berakhir
}

function checkPassword_(a, pw) {
  return !!pw && a.hash === hash_((props_().getProperty('CODE_SECRET') || '') + ':' + a.salt + ':' + String(pw));
}

function publicAccount_(a) { return { username: a.u, name: a.name, role: a.role, created: a.created }; }
function normUsername_(u) { return String(u || '').trim().toLowerCase(); }
function validUsername_(u) { return /^[a-z0-9._-]{3,30}$/.test(u); }

function listAccounts_() {
  const ts = trainings_();
  return accounts_().map(function (a) {
    const o = publicAccount_(a);
    o.trainings = ts.filter(function (t) { return t.trainers.indexOf(a.u) > -1; }).map(function (t) { return { id: t.id, name: t.name, status: t.status }; });
    return o;
  });
}

function addAccount_(f) {
  f = f || {};
  const u = normUsername_(f.username);
  const name = clean_(f.name, 60) || u;
  const pw = String(f.password || '');
  if (!validUsername_(u)) fail_('Username hanya boleh huruf kecil, angka, titik, minus, atau garis bawah, 3–30 karakter.');
  if (pw.length < 8) fail_('Password awal minimal 8 karakter.');
  return withLock_(function () {
    const list = accounts_();
    if (list.some(function (a) { return a.u === u; })) fail_('Username "' + u + '" sudah dipakai.');
    const a = newAccount_(u, name, f.role, pw);
    list.push(a);
    saveAccounts_(list);
    return publicAccount_(a);
  });
}

function resetAccountPassword_(username, pw) {
  const u = normUsername_(username);
  if (String(pw || '').length < 8) fail_('Password baru minimal 8 karakter.');
  return withLock_(function () {
    const list = accounts_();
    const a = list.filter(function (x) { return x.u === u; })[0];
    if (!a) fail_('Akun tidak ditemukan.');
    setPassword_(a, String(pw));
    saveAccounts_(list);
    return publicAccount_(a);
  });
}

function deleteAccount_(username, sess) {
  const u = normUsername_(username);
  if (u === sess.u) fail_('Akun yang sedang kamu pakai tidak bisa dihapus.');
  return withLock_(function () {
    const list = accounts_();
    const a = list.filter(function (x) { return x.u === u; })[0];
    if (!a) fail_('Akun tidak ditemukan.');
    const rest = list.filter(function (x) { return x.u !== u; });
    if (!rest.some(function (x) { return x.role === ROLE_ADMIN; })) fail_('Harus ada minimal satu akun Admin.');
    saveAccounts_(rest);
    // Lepas akun ini dari daftar trainer setiap training.
    const table = readTable_(SHEET.TRAINING, true);
    table.rows.forEach(function (r) {
      const ts = parseTrainers_(r['Trainer']);
      if (ts.indexOf(u) > -1) setCell_(table, r._row, 'Trainer', ts.filter(function (x) { return x !== u; }).join(', '));
    });
    return { username: u };
  });
}

function changeMyPassword_(sess, oldPw, newPw) {
  if (String(newPw || '').length < 8) fail_('Password baru minimal 8 karakter.');
  return withLock_(function () {
    const list = accounts_();
    const a = list.filter(function (x) { return x.u === sess.u; })[0];
    if (!a || !checkPassword_(a, oldPw)) fail_('Password lama salah.');
    setPassword_(a, String(newPw));
    saveAccounts_(list);
    return { token: newSession_(a) };
  });
}


/* =================================================================
 * Admin: data dashboard
 * ================================================================= */

function dashboard_(date, sess) {
  const today = today_();
  const d = isDate_(date) ? String(date) : today;
  const tmap = trainingMap_();
  const allAtt = attendance_(null).rows;
  const daysPresent = {};
  allAtt.forEach(function (a) { if (a.checkIn) daysPresent[a.pid] = (daysPresent[a.pid] || 0) + 1; });
  // Link Google Sheet dan folder Drive hanya untuk Admin.
  let folderUrl = '', sheetUrl = '';
  if (isAdmin_(sess)) {
    folderUrl = cache_().get('ss:drive') || '';
    if (!folderUrl) {
      try { folderUrl = rootFolder_().getUrl(); cache_().put('ss:drive', folderUrl, 21600); } catch (err) { folderUrl = ''; }
    }
    sheetUrl = cache_().get('ss:url');
    if (!sheetUrl) { sheetUrl = ss_().getUrl(); cache_().put('ss:url', sheetUrl, 21600); }
  }
  return {
    me: { username: sess.u, name: sess.name, role: sess.role },
    today: today,
    todayLabel: dateLabel_(today),
    date: d,
    dateLabel: dateLabel_(d),
    code: dailyCode_(today),
    requireCode: requireCode_(),
    sheetUrl: sheetUrl,
    driveFolderUrl: folderUrl,
    maxUploadMb: MAX_UPLOAD_MB,
    categories: KATEGORI,
    serverTime: Utilities.formatDate(new Date(), TZ, 'HH:mm'),
    quizzes: liveSessions_(),
    trainings: trainings_().map(function (t) {
      return {
        id: t.id, name: t.name, start: t.start, end: t.end, active: t.active, status: t.status, reportUrl: t.reportUrl,
        evalOpen: t.evalOpen, trainers: t.trainers, canEdit: canTrain_(sess, t),
      };
    }),
    staff: accounts_().map(function (a) { return { username: a.u, name: a.name, role: a.role }; }),
    participants: participants_().map(function (p) {
      const t = tmap[p.trainingId];
      return {
        id: p.id, name: p.name, email: p.email, phone: p.phone, office: p.office,
        trainingId: p.trainingId, trainingName: t ? t.name : p.trainingName, registeredAt: p.registeredAt,
      };
    }),
    attendance: allAtt.filter(function (a) { return a.date === d; }).map(function (a) {
      return { pid: a.pid, checkIn: a.checkIn, checkOut: a.checkOut, inBy: a.inBy, outBy: a.outBy };
    }),
    daysPresent: daysPresent,
    materials: materials_().map(function (m) {
      const copy = {};
      Object.keys(m).forEach(function (k) { if (k !== '_row') copy[k] = m[k]; });
      copy.canEdit = canEditMaterial_(sess, m);
      return copy;
    }).reverse(),
  };
}

function addTraining_(form) {
  form = form || {};
  const name = clean_(form.name, 120);
  const start = clean_(form.start, 10);
  const end = clean_(form.end, 10);
  if (name.length < 3) fail_('Nama training minimal 3 huruf.');
  if (start && !isDate_(start)) fail_('Tanggal mulai belum benar.');
  if (end && !isDate_(end)) fail_('Tanggal selesai belum benar.');
  if (start && end && end < start) fail_('Tanggal selesai tidak boleh sebelum tanggal mulai.');
  return withLock_(function () {
    const table = readTable_(SHEET.TRAINING);
    const ids = table.rows.map(function (r) { return str_(r['ID Training']); });
    let n = table.rows.length + 1;
    let id;
    do { id = 'TR' + String(n).padStart(3, '0'); n++; } while (ids.indexOf(id) > -1);
    const trainers = validTrainers_(form.trainers);
    const row = appendRow_(table, {
      'ID Training': id, 'Nama Training': name, 'Tanggal Mulai': start, 'Tanggal Selesai': end, 'Aktif': true,
      'Status': STATUS_BERJALAN, 'Trainer': trainers.join(', '),
    });
    table.sheet.getRange(row, table.col['Aktif'] + 1).insertCheckboxes().setValue(true);
    return { id: id, name: name, start: start, end: end, active: true, status: STATUS_BERJALAN, trainers: trainers };
  });
}

/** Hanya username akun yang ada; Admin tidak perlu dicantumkan karena selalu boleh. */
function validTrainers_(list) {
  const known = {};
  accounts_().forEach(function (a) { known[a.u] = a; });
  const out = [];
  (Array.isArray(list) ? list : parseTrainers_(list)).forEach(function (u) {
    u = normUsername_(u);
    if (!known[u]) fail_('Akun "' + u + '" tidak ditemukan. Muat ulang dashboard.');
    if (out.indexOf(u) < 0) out.push(u);
  });
  return out;
}

function setTrainingTrainers_(id, list) {
  const trainers = validTrainers_(list);
  return withLock_(function () {
    const table = readTable_(SHEET.TRAINING, true);
    const row = table.rows.filter(function (r) { return str_(r['ID Training']) === String(id); })[0];
    if (!row) fail_('Training tidak ditemukan. Muat ulang dashboard.');
    setCell_(table, row._row, 'Trainer', trainers.join(', '));
    return { id: String(id), trainers: trainers };
  });
}

function setTrainingStatus_(id, status) {
  if (status !== STATUS_BERJALAN && status !== STATUS_SELESAI) fail_('Status training tidak dikenal.');
  return withLock_(function () {
    const table = readTable_(SHEET.TRAINING);
    const row = table.rows.filter(function (r) { return str_(r['ID Training']) === String(id); })[0];
    if (!row) fail_('Training tidak ditemukan. Muat ulang dashboard.');
    setCell_(table, row._row, 'Status', status);
    setCell_(table, row._row, 'Aktif', status === STATUS_BERJALAN);
    return { id: String(id), status: status, active: status === STATUS_BERJALAN };
  });
}

function saveTrainingNotes_(id, notes) {
  const text = String(notes === null || notes === undefined ? '' : notes)
    .replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').trim().slice(0, 3000);
  return withLock_(function () {
    const table = readTable_(SHEET.TRAINING);
    const row = table.rows.filter(function (r) { return str_(r['ID Training']) === String(id); })[0];
    if (!row) fail_('Training tidak ditemukan. Muat ulang dashboard.');
    setCell_(table, row._row, 'Catatan', text);
    return { id: String(id), notes: text };
  });
}

function setRequireCode_(on) {
  props_().setProperty('REQUIRE_CODE', on ? '1' : '0');
  return { requireCode: !!on };
}

function adminMark_(pid, type, sess) {
  if (type !== 'in' && type !== 'out') fail_('Aksi tidak dikenal.');
  return withLock_(function () {
    const p = participantById_(pid);
    if (!p) fail_('Peserta tidak ditemukan. Muat ulang dashboard.');
    const known = trainingMap_()[p.trainingId];
    if (!isAdmin_(sess) && !canTrain_(sess, known)) fail_(NOT_YOURS);
    const t = known || { id: p.trainingId, name: p.trainingName };
    return mark_(p, t, today_(), type, BY_TRAINER + ': ' + sess.u);
  });
}


/* =================================================================
 * Admin: materi dan file
 * ================================================================= */

function upload_(r, sess) {
  const meta = materialMeta_(r, sess);
  const name = clean_(r.fileName, 200) || 'file';
  const mime = clean_(r.mimeType, 120) || 'application/octet-stream';
  const data = String(r.data || '').replace(/^data:[^,]*,/, '');
  if (!data) fail_('File "' + name + '" kosong.');
  if (data.length * 3 / 4 > MAX_UPLOAD_MB * 1024 * 1024) {
    fail_('File "' + name + '" lebih dari ' + MAX_UPLOAD_MB + ' MB. Taruh file besar langsung di folder Google Drive, lalu tekan "Ambil dari folder Drive".');
  }
  const blob = Utilities.newBlob(Utilities.base64Decode(data), mime, name);
  const file = trainingFolder_(meta.trainingId).createFile(blob);
  let warning = '';
  if (meta.visible && !share_(file, true)) {
    meta.visible = false;
    warning = 'File tersimpan, tapi Google Drive menolak membagikannya lewat link, jadi peserta belum bisa mengunduh. Akun kantor/kampus kadang melarang berbagi ke publik.';
  }
  const m = withLock_(function () {
    return addMaterialRow_(meta, { kind: 'File', fileName: name, mimeType: mime, size: file.getSize(), driveId: file.getId(), link: file.getUrl() });
  });
  return { material: m, warning: warning };
}

function addLink_(r, sess) {
  const meta = materialMeta_(r, sess);
  const url = clean_(r.url, 1000);
  if (!/^https?:\/\/[^\s]+\.[^\s]+/i.test(url)) fail_('Link belum benar. Salin link lengkap yang diawali https://');
  if (!meta.title) fail_('Isi judul untuk link ini.');
  return {
    material: withLock_(function () {
      return addMaterialRow_(meta, { kind: 'Link', fileName: '', mimeType: '', size: 0, driveId: '', link: url });
    }),
  };
}

function setMaterialVisible_(id, visible, sess) {
  return withLock_(function () {
    const table = readTable_(SHEET.MATERI);
    const row = table.rows.filter(function (r) { return str_(r['ID Materi']) === String(id); })[0];
    if (!row) fail_('Materi tidak ditemukan. Muat ulang dashboard.');
    requireMaterial_(sess, row);
    const driveId = str_(row['ID File Drive']);
    if (driveId) {
      let file;
      try { file = DriveApp.getFileById(driveId); } catch (err) { fail_('File di Google Drive tidak ditemukan. Mungkin sudah dihapus dari Drive.'); }
      if (!share_(file, !!visible)) fail_('Google Drive menolak mengubah izin berbagi file ini.');
    }
    setCell_(table, row._row, 'Bisa Diunduh Peserta', !!visible);
    return { id: String(id), visible: !!visible };
  });
}

function deleteMaterial_(id, sess) {
  return withLock_(function () {
    const table = readTable_(SHEET.MATERI);
    const row = table.rows.filter(function (r) { return str_(r['ID Materi']) === String(id); })[0];
    if (!row) fail_('Materi tidak ditemukan. Muat ulang dashboard.');
    requireMaterial_(sess, row);
    const driveId = str_(row['ID File Drive']);
    let trashed = false;
    if (driveId) {
      try { DriveApp.getFileById(driveId).setTrashed(true); trashed = true; } catch (err) { trashed = false; }
    }
    table.sheet.deleteRow(row._row);
    markDirty_(table.name);
    return { id: String(id), trashed: trashed };
  });
}

/** Memindahkan satu atau beberapa materi ke folder tampilan (misalnya "Hari 1"). Folder kosong = tanpa folder. */
function setMaterialFolder_(ids, folder, sess) {
  const name = cleanFolder_(folder);
  const list = (Array.isArray(ids) ? ids : [ids]).map(function (x) { return String(x || ''); }).filter(Boolean);
  if (!list.length) fail_('Pilih materi yang mau dipindahkan.');
  if (list.length > 200) fail_('Paling banyak 200 materi sekali pindah.');
  return withLock_(function () {
    const table = readTable_(SHEET.MATERI);
    const rows = list.map(function (id) {
      const row = table.rows.filter(function (r) { return str_(r['ID Materi']) === id; })[0];
      if (!row) fail_('Materi tidak ditemukan. Muat ulang dashboard.');
      requireMaterial_(sess, row);
      return row;
    });
    rows.forEach(function (row) { setCell_(table, row._row, 'Folder', name); });
    return { ids: list, folder: name };
  });
}

/** Menambahkan file yang ditaruh langsung di folder Drive (misalnya file besar) ke daftar materi. */
function syncDrive_() {
  const root = rootFolder_();
  const tmap = trainingMap_();
  const known = {};
  materials_().forEach(function (m) { if (m.driveId) known[m.driveId] = true; });
  const found = [];
  const collect = function (folder, trainingId, displayFolder) {
    const files = folder.getFiles();
    while (files.hasNext()) {
      const f = files.next();
      if (!f.isTrashed() && !known[f.getId()]) found.push({ file: f, trainingId: trainingId, folder: displayFolder });
    }
  };
  collect(root, '', '');
  const folders = root.getFolders();
  while (folders.hasNext()) {
    const sub = folders.next();
    const m = /^(\S+) - /.exec(sub.getName());
    const tid = m && tmap[m[1]] ? m[1] : '';
    collect(sub, tid, '');
    // Subfolder di dalam folder training (misalnya "Hari 1") jadi folder tampilan untuk peserta.
    const inner = sub.getFolders();
    while (inner.hasNext()) {
      const day = inner.next();
      if (!day.isTrashed()) collect(day, tid, cleanFolder_(day.getName()));
    }
  }
  if (!found.length) return { added: 0 };
  return withLock_(function () {
    found.forEach(function (x) {
      const f = x.file;
      const title = f.getName().replace(/\.[^.]+$/, '');
      addMaterialRow_(
        { trainingId: x.trainingId, title: title, folder: x.folder || '', category: 'Materi', description: '', visible: false },
        { kind: 'File', fileName: f.getName(), mimeType: f.getMimeType(), size: f.getSize(), driveId: f.getId(), link: f.getUrl() }
      );
    });
    return { added: found.length };
  });
}

function requireMaterial_(sess, row) {
  const m = { trainingId: str_(row['ID Training']), by: str_(row['Oleh']).toLowerCase() };
  if (!canEditMaterial_(sess, m)) {
    fail_(m.trainingId ? NOT_YOURS : 'Materi umum ini diunggah orang lain. Hanya pengunggahnya atau Admin yang bisa mengubahnya.');
  }
}

function materialMeta_(r, sess) {
  const trainingId = clean_(r.trainingId, 40);
  if (trainingId && !trainingMap_()[trainingId]) fail_('Training untuk materi ini tidak ditemukan. Muat ulang dashboard.');
  if (trainingId && sess && !canTrain_(sess, trainingMap_()[trainingId])) fail_(NOT_YOURS);
  let category = clean_(r.category, 40);
  if (KATEGORI.indexOf(category) < 0) category = KATEGORI[0];
  const fallbackTitle = clean_(r.fileName, 200).replace(/\.[^.]+$/, '');
  return {
    trainingId: trainingId,
    title: clean_(r.title, 150) || fallbackTitle,
    folder: cleanFolder_(r.folder),
    category: category,
    description: clean_(r.description, 300),
    visible: !!r.visible && category !== 'Dokumen internal',
    by: sess ? sess.u : '',
  };
}

function addMaterialRow_(meta, f) {
  const table = readTable_(SHEET.MATERI);
  const id = newId_('M');
  const uploadedAt = Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH:mm');
  const row = appendRow_(table, {
    'ID Materi': id, 'Waktu Upload': uploadedAt, 'ID Training': meta.trainingId, 'Judul': meta.title,
    'Kategori': meta.category, 'Keterangan': meta.description, 'Jenis': f.kind, 'Nama File': f.fileName,
    'Tipe File': f.mimeType, 'Ukuran (byte)': f.size, 'ID File Drive': f.driveId, 'Link': f.link,
    'Bisa Diunduh Peserta': !!meta.visible, 'Oleh': meta.by || '', 'Folder': meta.folder || '',
  });
  table.sheet.getRange(row, table.col['Bisa Diunduh Peserta'] + 1).insertCheckboxes().setValue(!!meta.visible);
  return materialFromValues_(id, uploadedAt, meta, f);
}

function materials_() {
  const t = readTable_(SHEET.MATERI);
  return t.rows.map(function (r) {
    return materialFromValues_(
      str_(r['ID Materi']),
      str_(r['Waktu Upload'], t.tz, 'yyyy-MM-dd HH:mm'),
      {
        trainingId: str_(r['ID Training']), title: str_(r['Judul']), folder: cleanFolder_(str_(r['Folder'])), category: str_(r['Kategori']) || KATEGORI[0],
        description: str_(r['Keterangan']), visible: bool_(r['Bisa Diunduh Peserta']), by: str_(r['Oleh']).toLowerCase(),
      },
      {
        kind: str_(r['Jenis']) || 'File', fileName: str_(r['Nama File']), mimeType: str_(r['Tipe File']),
        size: Number(r['Ukuran (byte)']) || 0, driveId: str_(r['ID File Drive']), link: str_(r['Link']),
      },
      r._row
    );
  }).filter(function (m) { return m.id; });
}

function materialFromValues_(id, uploadedAt, meta, f, rowNum) {
  const isDrive = !!f.driveId;
  const isGoogleDoc = /^application\/vnd\.google-apps/.test(f.mimeType || '');
  return {
    id: id,
    uploadedAt: uploadedAt,
    trainingId: meta.trainingId,
    title: meta.title || f.fileName || 'Tanpa judul',
    folder: meta.folder || '',
    category: meta.category,
    description: meta.description,
    visible: !!meta.visible,
    by: meta.by || '',
    kind: f.kind,
    fileName: f.fileName,
    mimeType: f.mimeType,
    size: f.size,
    driveId: f.driveId,
    viewUrl: isDrive ? 'https://drive.google.com/file/d/' + f.driveId + '/view' : f.link,
    downloadUrl: isDrive && !isGoogleDoc ? 'https://drive.google.com/uc?export=download&id=' + f.driveId : '',
    _row: rowNum,
  };
}

function share_(file, on) {
  try {
    if (on) file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    else file.setSharing(DriveApp.Access.PRIVATE, DriveApp.Permission.NONE);
    return true;
  } catch (err) {
    console.error('setSharing gagal: ' + err);
    return false;
  }
}

function rootFolder_() {
  const props = props_();
  const id = props.getProperty('DRIVE_FOLDER_ID');
  if (id) {
    try {
      const f = DriveApp.getFolderById(id);
      if (!f.isTrashed()) return f;
    } catch (err) { /* folder dihapus: buat lagi */ }
  }
  const home = homeFolder_();
  const folder = home ? home.createFolder(FILES_FOLDER_NAME) : DriveApp.createFolder(FILES_FOLDER_NAME);
  props.setProperty('DRIVE_FOLDER_ID', folder.getId());
  cache_().remove('ss:drive');
  return folder;
}

function trainingFolder_(trainingId) {
  const root = rootFolder_();
  if (!trainingId) {
    const it = root.getFoldersByName(UMUM_FOLDER_NAME);
    return it.hasNext() ? it.next() : root.createFolder(UMUM_FOLDER_NAME);
  }
  const t = trainingMap_()[trainingId];
  const prefix = trainingId + ' - ';
  const folders = root.getFolders();
  while (folders.hasNext()) {
    const f = folders.next();
    if (f.getName().indexOf(prefix) === 0) return f;
  }
  return root.createFolder(prefix + (t ? t.name : 'Training'));
}


/* =================================================================
 * Report training
 * ================================================================= */

function report_(trainingId) {
  const t = trainingMap_()[clean_(trainingId, 40)];
  if (!t) fail_('Pilih satu training untuk melihat report.');
  const today = today_();
  const people = participants_().filter(function (p) { return p.trainingId === t.id; })
    .sort(function (a, b) { return a.name.localeCompare(b.name); });
  const ids = {};
  people.forEach(function (p) { ids[p.id] = true; });
  const att = attendance_(null).rows.filter(function (a) { return ids[a.pid] && a.checkIn; });
  const days = reportDays_(t, att);
  const byKey = {};
  att.forEach(function (a) { byKey[a.pid + '|' + a.date] = a; });
  const elapsed = days.filter(function (d) { return d <= today; }).length;

  const perDay = days.map(function () { return 0; });
  let totalPresent = 0;
  let full = 0;
  const rows = people.map(function (p) {
    let present = 0;
    const cells = days.map(function (d, i) {
      const a = byKey[p.id + '|' + d];
      if (!a) return null;
      present++;
      perDay[i]++;
      return { in: a.checkIn, out: a.checkOut };
    });
    totalPresent += present;
    if (elapsed && present >= elapsed) full++;
    return { name: p.name, office: p.office, days: cells, present: present };
  });

  const mats = materials_().filter(function (m) { return m.trainingId === t.id || (m.trainingId === '' && m.category !== FOTO); });
  return {
    training: { id: t.id, name: t.name, start: t.start, end: t.end, status: t.status, notes: t.notes, reportUrl: t.reportUrl },
    generatedAt: Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH:mm'),
    today: today,
    days: days.map(function (d, i) { return { date: d, label: 'Day-' + (i + 1), dateLabel: dateLabel_(d) }; }),
    rows: rows,
    perDay: perDay,
    summary: {
      participants: people.length,
      days: days.length,
      elapsedDays: elapsed,
      attendanceRate: people.length && elapsed ? Math.round(totalPresent * 1000 / (people.length * elapsed)) / 10 : 0,
      fullAttendance: full,
    },
    photos: mats.filter(function (m) { return m.category === FOTO && m.driveId && /^image\//.test(m.mimeType); })
      .map(function (m) { return { id: m.id, title: m.title, description: m.description }; }),
    materials: mats.filter(function (m) { return m.category !== FOTO && m.category !== 'Dokumen internal'; })
      .map(function (m) { return { title: m.title, category: m.category, kind: m.kind, fileName: m.fileName, visible: m.visible }; }),
    quiz: quizReport_(t.id, people),
    evaluation: evalReport_(t.id),
    certificates: certReport_(t.id),
  };
}

/** Ringkasan evaluasi untuk report (null kalau belum ada yang mengisi). */
function evalReport_(trainingId) {
  const r = evalResults_(trainingId);
  if (!r.respondents) return null;
  return {
    participants: r.participants, respondents: r.respondents, overall: r.overall, sections: r.sections, scale: r.scale,
    questions: r.questions.map(function (q) {
      return { section: q.section, text: q.text, type: q.type, n: q.n, avg: q.avg, dist: q.dist, choices: q.choices, texts: q.texts };
    }),
  };
}

/** Hari training: hari kerja dalam periode, plus hari lain yang ada absensinya. */
function reportDays_(t, att) {
  const seen = {};
  att.forEach(function (a) { seen[a.date] = true; });
  const out = [];
  if (isDate_(t.start) && isDate_(t.end) && t.end >= t.start) {
    const all = [];
    let d = ymdToUtc_(t.start);
    const end = ymdToUtc_(t.end);
    for (let i = 0; d <= end && i < 62; i++, d += 86400000) all.push(utcToYmd_(d));
    all.forEach(function (x) {
      const dow = new Date(ymdToUtc_(x)).getUTCDay();
      if ((dow !== 0 && dow !== 6) || seen[x]) out.push(x);
    });
    if (!out.length) Array.prototype.push.apply(out, all);
  }
  Object.keys(seen).forEach(function (x) { if (out.indexOf(x) < 0) out.push(x); });
  return out.sort();
}

function ymdToUtc_(ymd) { const m = ymd.split('-'); return Date.UTC(+m[0], +m[1] - 1, +m[2]); }
function utcToYmd_(ms) { return new Date(ms).toISOString().slice(0, 10); }

/** Foto kegiatan untuk ditampilkan di halaman report (file tetap privat di Drive). */
function photo_(id) {
  const m = materials_().filter(function (x) { return x.id === String(id); })[0];
  if (!m || !m.driveId || m.category !== FOTO) fail_('Foto tidak ditemukan.');
  let file;
  try { file = DriveApp.getFileById(m.driveId); } catch (err) { fail_('File foto di Google Drive tidak ditemukan.'); }
  if (file.getSize() > MAX_PHOTO_MB * 1024 * 1024) fail_('Foto lebih dari ' + MAX_PHOTO_MB + ' MB, buka langsung di Google Drive.');
  const blob = file.getBlob();
  return { id: m.id, mimeType: blob.getContentType(), data: Utilities.base64Encode(blob.getBytes()) };
}

/** Membuat report sebagai Google Docs di folder training, lalu menyimpan link-nya di sheet Training. */
function reportDoc_(trainingId, sess) {
  requireTraining_(sess, trainingId);
  const r = report_(trainingId);
  const t = r.training;
  const doc = DocumentApp.create('Report Training - ' + t.name + ' - ' + r.generatedAt.slice(0, 10));
  const body = doc.getBody();
  const H = DocumentApp.ParagraphHeading;
  if (r.days.length > 6) body.setPageWidth(842).setPageHeight(595); // A4 mendatar untuk banyak hari
  body.setMarginTop(42).setMarginBottom(42).setMarginLeft(48).setMarginRight(48);
  const contentWidth = body.getPageWidth() - 96;

  const first = body.getParagraphs()[0];
  first.setText('Report Training');
  first.setHeading(H.TITLE);
  body.appendParagraph(t.name).setHeading(H.HEADING1);
  body.appendParagraph(periodText_(t) + 'Status: ' + t.status + '.');

  body.appendParagraph('Ringkasan').setHeading(H.HEADING2);
  [
    'Jumlah peserta: ' + r.summary.participants + ' orang',
    'Jumlah hari training: ' + r.summary.days + ' hari' + (r.summary.elapsedDays < r.summary.days ? ' (' + r.summary.elapsedDays + ' sudah berjalan)' : ''),
    'Rata-rata kehadiran: ' + String(r.summary.attendanceRate).replace('.', ',') + '%',
    'Hadir penuh: ' + r.summary.fullAttendance + ' peserta',
  ].forEach(function (line) { body.appendListItem(line).setGlyphType(DocumentApp.GlyphType.BULLET); });

  if (t.notes) {
    body.appendParagraph('Catatan trainer').setHeading(H.HEADING2);
    t.notes.split('\n').forEach(function (line) { body.appendParagraph(line); });
  }

  body.appendParagraph('Rekap kehadiran').setHeading(H.HEADING2);
  if (r.rows.length) {
    const head = ['No', 'Nama', 'Kantor asal'].concat(r.days.map(function (d) { return d.label + '\n' + shortDateId_(d.date); }), ['Hadir']);
    const cells = [head];
    r.rows.forEach(function (row, i) {
      cells.push([String(i + 1), row.name, row.office].concat(row.days.map(function (c) {
        return c ? '✓ ' + c.in + (c.out ? '–' + c.out : '') : '–';
      }), [row.present + '/' + r.summary.elapsedDays]));
    });
    cells.push(['', 'Jumlah hadir', ''].concat(r.perDay.map(String), ['']));
    const table = body.appendTable(cells);
    table.editAsText().setFontSize(9);
    const headRow = table.getRow(0);
    for (let c = 0; c < headRow.getNumCells(); c++) headRow.getCell(c).setBackgroundColor('#DCE8F7').editAsText().setBold(true);
    table.getRow(cells.length - 1).editAsText().setBold(true);
  } else {
    body.appendParagraph('Belum ada peserta terdaftar di training ini.');
  }

  if (r.quiz) {
    const qz = r.quiz;
    const fmtN = function (n) { return n === null || n === undefined ? '–' : String(n).replace('.', ','); };
    body.appendParagraph('Pre-test dan post-test').setHeading(H.HEADING2);
    [['Pre-test', qz.pre], ['Post-test', qz.post]].forEach(function (x) {
      const i = x[1];
      body.appendListItem(i
        ? x[0] + ' (set ' + i.set + ', ' + i.count + ' soal, ' + shortDateId_(i.date) + '): rata-rata ' + fmtN(i.avg) + ' dari ' + i.participants + ' peserta'
        : x[0] + ': belum dilaksanakan').setGlyphType(DocumentApp.GlyphType.BULLET);
    });
    if (qz.both) {
      body.appendListItem('Kenaikan rata-rata: ' + (qz.gain > 0 ? '+' : '') + fmtN(qz.gain) + ' poin; ' + qz.improved + ' dari ' + qz.both + ' peserta nilainya naik')
        .setGlyphType(DocumentApp.GlyphType.BULLET);
    }
    const qcells = [['No', 'Nama', 'Kantor asal', 'Pre-test', 'Post-test', 'Selisih']];
    qz.rows.forEach(function (row, i) {
      qcells.push([String(i + 1), row.name, row.office, fmtN(row.pre), fmtN(row.post),
        row.delta === null ? '–' : (row.delta > 0 ? '+' : '') + row.delta]);
    });
    if (qcells.length > 1) {
      const qt = body.appendTable(qcells);
      qt.editAsText().setFontSize(9);
      const qh = qt.getRow(0);
      for (let c = 0; c < qh.getNumCells(); c++) qh.getCell(c).setBackgroundColor('#DCE8F7').editAsText().setBold(true);
    }
  }

  if (r.evaluation) {
    const ev = r.evaluation;
    const f2 = function (n) { return n === null || n === undefined ? '–' : n.toFixed(2).replace('.', ','); };
    body.appendParagraph('Evaluasi pelatihan').setHeading(H.HEADING2);
    body.appendListItem('Responden: ' + ev.respondents + ' dari ' + ev.participants + ' peserta').setGlyphType(DocumentApp.GlyphType.BULLET);
    if (r.certificates && r.certificates.issued) body.appendListItem('Sertifikat terbit: ' + r.certificates.issued + ' peserta').setGlyphType(DocumentApp.GlyphType.BULLET);
    if (ev.overall !== null) body.appendListItem('Rata-rata seluruh pertanyaan skala: ' + f2(ev.overall) + ' dari 5').setGlyphType(DocumentApp.GlyphType.BULLET);
    ev.sections.forEach(function (s) { body.appendListItem(s.section + ': ' + f2(s.avg) + ' dari 5').setGlyphType(DocumentApp.GlyphType.BULLET); });
    const ecells = [['Bagian', 'Pertanyaan', 'Rata-rata', 'Jawaban']];
    ev.questions.forEach(function (q) { if (q.avg !== null) ecells.push([q.section, q.text, f2(q.avg), String(q.n)]); });
    if (ecells.length > 1) {
      const et = body.appendTable(ecells);
      et.editAsText().setFontSize(9);
      const eh = et.getRow(0);
      for (let c = 0; c < eh.getNumCells(); c++) eh.getCell(c).setBackgroundColor('#DCE8F7').editAsText().setBold(true);
    }
    ev.questions.forEach(function (q) {
      if (q.choices.length) {
        body.appendParagraph(q.text).setHeading(H.HEADING3);
        q.choices.forEach(function (c) { body.appendListItem(c.option + ': ' + c.count).setGlyphType(DocumentApp.GlyphType.BULLET); });
      }
      if (q.texts.length) {
        body.appendParagraph(q.text).setHeading(H.HEADING3);
        q.texts.forEach(function (x) { body.appendListItem('"' + x.text + '" (' + x.name + ')').setGlyphType(DocumentApp.GlyphType.BULLET); });
      }
    });
  }

  if (r.photos.length) {
    body.appendParagraph('Foto kegiatan').setHeading(H.HEADING2);
    const ms = materials_();
    r.photos.slice(0, 30).forEach(function (ph) {
      const m = ms.filter(function (x) { return x.id === ph.id; })[0];
      try {
        const img = body.appendParagraph('').appendInlineImage(DriveApp.getFileById(m.driveId).getBlob());
        const w = img.getWidth(), h = img.getHeight();
        const max = Math.min(contentWidth, 460);
        if (w > max) { img.setWidth(max); img.setHeight(Math.round(h * max / w)); }
        body.appendParagraph(ph.title + (ph.description ? ': ' + ph.description : '')).editAsText().setItalic(true).setFontSize(9);
      } catch (err) {
        body.appendParagraph('Foto "' + ph.title + '" tidak bisa disisipkan.');
      }
    });
  }

  if (r.materials.length) {
    body.appendParagraph('Materi yang dibagikan').setHeading(H.HEADING2);
    r.materials.forEach(function (m) {
      body.appendListItem(m.title + ' (' + m.category + (m.kind === 'Link' ? ', link' : '') + ')').setGlyphType(DocumentApp.GlyphType.BULLET);
    });
  }

  body.appendParagraph('Dibuat dari dashboard Absensi Training oleh ' + sess.name + ' pada ' + r.generatedAt + '.')
    .editAsText().setFontSize(9).setForegroundColor('#4B5E74');
  doc.saveAndClose();

  const file = DriveApp.getFileById(doc.getId());
  try { file.moveTo(trainingFolder_(t.id)); } catch (err) { /* tetap di folder utama Drive */ }
  const url = doc.getUrl();
  withLock_(function () {
    const table = readTable_(SHEET.TRAINING);
    const row = table.rows.filter(function (x) { return str_(x['ID Training']) === t.id; })[0];
    if (row) setCell_(table, row._row, 'Link Report', url);
  });
  return { url: url, name: doc.getName() };
}

function periodText_(t) {
  if (t.start && t.end) return 'Periode ' + dateLabel_(t.start) + ' sampai ' + dateLabel_(t.end) + '. ';
  if (t.start) return 'Mulai ' + dateLabel_(t.start) + '. ';
  return '';
}

function shortDateId_(ymd) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd || '');
  return m ? (+m[3]) + ' ' + BULAN[+m[2] - 1].slice(0, 3) : ymd;
}


/* =================================================================
 * Logika absensi
 * ================================================================= */

function mark_(p, t, date, type, by) {
  const att = attendance_(null);
  const row = att.rows.filter(function (r) { return r.date === date && r.pid === p.id; })[0];
  const now = Utilities.formatDate(new Date(), TZ, 'HH:mm');

  if (type === 'in') {
    if (row && row.checkIn) return { checkIn: row.checkIn, checkOut: row.checkOut, already: true };
    if (row) {
      setCell_(att.table, row._row, 'Check-in', now);
      setCell_(att.table, row._row, 'Check-in oleh', by);
      return { checkIn: now, checkOut: row.checkOut, already: false };
    }
    appendRow_(att.table, {
      'Tanggal': date, 'ID Peserta': p.id, 'Nama Lengkap': p.name,
      'ID Training': t.id, 'Nama Training': t.name, 'Check-in': now, 'Check-in oleh': by,
    });
    return { checkIn: now, checkOut: '', already: false };
  }

  if (!row || !row.checkIn) {
    fail_(by.indexOf(BY_TRAINER) === 0
      ? 'Peserta ini belum check-in hari ini. Check-in dulu, baru check-out.'
      : 'Kamu belum check-in hari ini. Check-in dulu, baru check-out.');
  }
  setCell_(att.table, row._row, 'Check-out', now);
  setCell_(att.table, row._row, 'Check-out oleh', by);
  return { checkIn: row.checkIn, checkOut: now, already: false };
}

function validateRegistration_(f) {
  f = f || {};
  const name = clean_(f.name, 100);
  const email = clean_(f.email, 120).toLowerCase();
  const phone = normPhone_(clean_(f.phone, 30));
  const office = clean_(f.office, 120);
  const trainingId = clean_(f.trainingId, 40);
  if (name.length < 3) fail_('Nama lengkap minimal 3 huruf.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) fail_('Format email belum benar. Contoh: nama@kantor.co.id');
  if (!/^0\d{8,14}$/.test(phone)) fail_('No HP belum benar. Tulis seperti 0812xxxxxxx atau +62812xxxxxxx.');
  if (office.length < 2) fail_('Kantor asal wajib diisi.');
  if (!trainingId) fail_('Pilih training yang sedang kamu ikuti.');
  return { name: name, email: email, phone: phone, office: office, trainingId: trainingId };
}


/* =================================================================
 * Kuis: bank soal, sesi pre-test/post-test live, hasil
 *
 * Bank soal ada di sheet "Soal" (boleh diedit langsung). Satu set soal
 * dipakai oleh satu sesi; peserta menjawab dengan tempo masing-masing
 * (gaya Quizizz) dan penilaian dilakukan di sini, jadi kunci jawaban
 * tidak pernah dikirim ke HP peserta sebelum mereka menjawab.
 * ================================================================= */

/** Dropdown Tipe dan catatan cara mengisi di sheet Soal (dilewati kalau tidak didukung). */
function setupSoalSheet_(sh) {
  try {
    const col = HEADERS[QZ.SOAL].indexOf('Tipe') + 1;
    const rule = SpreadsheetApp.newDataValidation().requireValueInList(Q_TYPES, true).setAllowInvalid(true).build();
    sh.getRange(2, col, 998, 1).setDataValidation(rule);
    sh.getRange(1, HEADERS[QZ.SOAL].indexOf('Kunci') + 1).setNote('Huruf pilihan yang benar, misalnya B. Pilihan jamak: A, C. Benar/Salah: tulis Benar atau Salah.');
    sh.getRange(1, HEADERS[QZ.SOAL].indexOf('Gambar') + 1).setNote('Link Google Drive gambar (diisi otomatis kalau mengunggah dari dashboard).');
    sh.getRange(1, HEADERS[QZ.SOAL].indexOf('Waktu (detik)') + 1).setNote('Kosongkan untuk memakai waktu per soal dari sesi.');
    sh.setColumnWidth(HEADERS[QZ.SOAL].indexOf('Pertanyaan') + 1, 360);
  } catch (err) { /* lingkungan tanpa fitur ini */ }
}

/* ---------- Bentuk soal ---------- */

function normType_(v) {
  const x = String(v || '').toLowerCase().replace(/[^a-z]/g, '');
  if (/^(bs|tf|benar|truefalse|betulsalah)/.test(x)) return Q_BS;
  if (/^(pj|multi|jamak|pilihanjamak|banyak|checkbox)/.test(x)) return Q_MULTI;
  return Q_PG;
}

/** Kunci dari sel atau form: "B", "A, C", "AC", "Benar". Hasil: huruf terurut. */
function parseKey_(raw, type) {
  if (Array.isArray(raw)) raw = raw.join(',');
  const s = String(raw === null || raw === undefined ? '' : raw).trim().toUpperCase();
  if (!s) return [];
  if (type === Q_BS) {
    if (/^(BENAR|BETUL|TRUE|T|B|YA|Y|A|1)$/.test(s)) return ['A'];
    if (/^(SALAH|FALSE|F|S|TIDAK|N|0)$/.test(s)) return ['B'];
    return [];
  }
  let parts = s.split(/[\s,;/&+]+/).filter(Boolean);
  if (parts.length === 1 && /^[A-E]{2,5}$/.test(parts[0])) parts = parts[0].split('');
  const out = [];
  parts.forEach(function (p) { if (/^[A-E]$/.test(p) && out.indexOf(p) < 0) out.push(p); });
  return out.sort();
}

function keyText_(key, type) {
  if (type === Q_BS) return key[0] === 'A' ? 'Benar' : key[0] === 'B' ? 'Salah' : '';
  return key.join(', ');
}

/** Gambar: link Drive (…/d/ID/…, ?id=ID), ID Drive, atau URL https gambar lain. */
function imageRef_(v) {
  const s = String(v === null || v === undefined ? '' : v).trim();
  if (!s) return null;
  const m = /\/d\/([\w-]{4,})/.exec(s) || /[?&]id=([\w-]{4,})/.exec(s);
  if (m) return { driveId: m[1] };
  if (/^[\w-]{20,}$/.test(s)) return { driveId: s };
  if (/^https:\/\/\S+$/i.test(s)) return { url: s };
  return null;
}

function imageInfo_(ref) {
  if (!ref) return null;
  if (ref.driveId) return { driveId: ref.driveId, src: 'https://drive.google.com/thumbnail?id=' + encodeURIComponent(ref.driveId) + '&sz=w1600' };
  return { src: ref.url };
}

function cleanText_(v, max) {
  return String(v === null || v === undefined ? '' : v)
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, max);
}

function num_(v, d) {
  if (v === '' || v === null || v === undefined) return d;
  const n = Number(v);
  return isFinite(n) ? n : d;
}

function nowText_() { return Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH:mm:ss'); }

function questionFromRow_(r) {
  const declared = normType_(str_(r['Tipe']));
  const opts = [];
  if (declared === Q_BS) {
    opts.push({ key: 'A', text: 'Benar' }, { key: 'B', text: 'Salah' });
  } else {
    LETTERS.forEach(function (L) {
      const t = cleanText_(str_(r['Pilihan ' + L]), 600);
      if (t) opts.push({ key: L, text: t });
    });
  }
  const key = parseKey_(r['Kunci'], declared);
  const type = declared === Q_PG && key.length > 1 ? Q_MULTI : declared;
  const has = {};
  opts.forEach(function (o) { has[o.key] = true; });
  const text = cleanText_(str_(r['Pertanyaan']), 2000);
  const problems = [];
  if (!text) problems.push('Pertanyaan kosong');
  if (opts.length < 2) problems.push('Pilihan jawaban kurang dari 2');
  if (!key.length) problems.push('Kunci jawaban belum diisi');
  else if (declared !== Q_BS && String(r['Kunci']).toUpperCase().split(/[\s,;/&+]+/).some(function (t) { return t && !/^[A-E]+$/.test(t) && t !== 'DAN'; })) problems.push('Kunci berisi huruf selain A sampai E');
  else if (key.some(function (k) { return !has[k]; })) problems.push('Kunci menunjuk pilihan yang kosong');
  const time = Math.round(num_(r['Waktu (detik)'], 0));
  return {
    id: str_(r['ID Soal']),
    set: clean_(str_(r['Set']), 80) || NO_SET,
    no: num_(r['No'], 0),
    type: type,
    text: text,
    options: opts,
    key: key,
    image: str_(r['Gambar']),
    imageRef: imageRef_(str_(r['Gambar'])),
    time: time >= 5 ? Math.min(time, 600) : 0,
    explanation: cleanText_(str_(r['Pembahasan']), 1000),
    owner: str_(r['Pemilik']).toLowerCase(),
    problems: problems,
    _row: r._row,
  };
}

/* ---------- Pemilik set soal ----------
 * Setiap baris soal menyimpan username pemilik set-nya (kolom Pemilik). Trainer hanya
 * melihat dan mengubah set miliknya; set tanpa pemilik hanya terlihat oleh Admin. */

function setOwners_(list) {
  const o = {};
  list.forEach(function (q) {
    if (!(q.set in o)) o[q.set] = q.owner || '';
    else if (!o[q.set] && q.owner) o[q.set] = q.owner;
  });
  return o;
}

function canSet_(sess, owners, set) { return isAdmin_(sess) || (!!owners[set] && owners[set] === sess.u); }

function requireSet_(sess, owners, set) {
  if (!canSet_(sess, owners, set)) fail_('Set "' + set + '" milik trainer lain. Kamu hanya bisa memakai dan mengubah set buatanmu sendiri.');
}

/** Pemilik untuk baris baru di sebuah set: pemilik set yang sudah ada, atau pembuatnya kalau set baru. */
function ownerFor_(sess, owners, set) { return set in owners ? owners[set] : sess.u; }

function setSetOwner_(set, owner) {
  set = clean_(set, 80);
  const u = normUsername_(owner);
  if (u && !accounts_().some(function (a) { return a.u === u; })) fail_('Akun "' + u + '" tidak ditemukan.');
  return withLock_(function () {
    const Q = questions_(true);
    if (!Q.list.some(function (q) { return q.set === set; })) fail_('Set "' + set + '" tidak ditemukan.');
    const sh = Q.table.sheet;
    const n = sh.getLastRow() - 1;
    const setCol = Q.table.col['Set'] + 1, ownCol = Q.table.col['Pemilik'] + 1;
    const sets = sh.getRange(2, setCol, n, 1).getValues();
    const own = sh.getRange(2, ownCol, n, 1).getValues().map(function (r, i) {
      const v = str_(sets[i][0]);
      return [v === set || (!v && set === NO_SET) ? cellValue_(u) : r[0]];
    });
    sh.getRange(2, ownCol, n, 1).setValues(own);
    markDirty_(QZ.SOAL);
    return { set: set, owner: u };
  });
}

function questions_(fresh) {
  const t = readTable_(QZ.SOAL, fresh);
  const list = t.rows.map(questionFromRow_).filter(function (q) { return q.id || q.text || q.options.length > 2; });
  return { table: t, list: sortQuestions_(list) };
}

function sortQuestions_(list) {
  return list.slice().sort(function (a, b) {
    if (a.set !== b.set) return a.set.localeCompare(b.set);
    const an = a.no || 1e6, bn = b.no || 1e6;
    return an - bn || a._row - b._row;
  });
}

/** Soal yang diketik langsung di sheet belum punya ID: beri ID supaya jawaban bisa dicatat. */
function ensureQuestionIds_() {
  const peek = readTable_(QZ.SOAL, true);
  const needs = peek.rows.some(function (r) { return str_(r['Pertanyaan']) && (!str_(r['ID Soal']) || !str_(r['Set'])); });
  if (!needs) return;
  withLock_(function () {
    const t = readTable_(QZ.SOAL, true);
    t.rows.forEach(function (r) {
      if (!str_(r['Pertanyaan'])) return;
      if (!str_(r['ID Soal'])) setCell_(t, r._row, 'ID Soal', newId_('Q'));
      if (!str_(r['Set'])) setCell_(t, r._row, 'Set', NO_SET);
    });
  });
}

function adminQuestion_(q) {
  return {
    id: q.id, set: q.set, no: q.no, type: q.type, text: q.text, options: q.options, key: q.key,
    image: q.image, img: imageInfo_(q.imageRef), time: q.time, explanation: q.explanation, problems: q.problems,
  };
}

/* ---------- Bank soal (dashboard) ---------- */

function quizBank_(sess) {
  ensureQuestionIds_();
  const Q = questions_(true);
  const owners = setOwners_(Q.list);
  const mine = Q.list.filter(function (q) { return canSet_(sess, owners, q.set); });
  const sets = {};
  const order = [];
  mine.forEach(function (q) {
    if (!sets[q.set]) { sets[q.set] = { name: q.set, count: 0, valid: 0, owner: owners[q.set] || '' }; order.push(q.set); }
    sets[q.set].count++;
    if (!q.problems.length) sets[q.set].valid++;
  });
  let sheetUrl = '';
  if (isAdmin_(sess)) {
    sheetUrl = ss_().getUrl();
    try { sheetUrl += '#gid=' + Q.table.sheet.getSheetId(); } catch (err) { /* tanpa gid */ }
  }
  return {
    sets: order.map(function (n) { return sets[n]; }),
    questions: mine.map(adminQuestion_),
    canAssign: isAdmin_(sess),
    sheetUrl: sheetUrl,
    types: Q_TYPES,
    kinds: QUIZ_KINDS,
  };
}

/** Periksa satu soal dari form/tempel. Pilihan kosong di tengah dirapatkan, kuncinya ikut digeser. */
function validateQuestion_(f, label) {
  f = f || {};
  const pre = label ? label + ': ' : '';
  const set = clean_(f.set, 80);
  if (!set) fail_(pre + 'Isi nama set soal, misalnya "CCNA - Pre-test".');
  const type = Q_TYPES.indexOf(f.type) > -1 ? f.type : normType_(f.type);
  const text = cleanText_(f.text, 2000);
  if (!text) fail_(pre + 'Pertanyaannya masih kosong.');
  let options = [];
  let key = [];
  if (type === Q_BS) {
    options = ['Benar', 'Salah'];
    key = parseKey_(f.key, Q_BS);
  } else {
    const raw = (Array.isArray(f.options) ? f.options : []).slice(0, 5);
    const rawKey = parseKey_(f.key, Q_PG);
    raw.forEach(function (o, i) {
      const t = cleanText_(o, 600);
      if (!t) return;
      if (rawKey.indexOf(LETTERS[i]) > -1) key.push(LETTERS[options.length]);
      options.push(t);
    });
    if (options.length < 2) fail_(pre + 'Isi minimal dua pilihan jawaban.');
  }
  if (!key.length) fail_(pre + 'Tandai jawaban yang benar.');
  if (type === Q_PG && key.length > 1) fail_(pre + 'Pilihan ganda hanya punya satu jawaban benar. Ganti tipenya ke Pilihan jamak kalau jawabannya lebih dari satu.');
  const time = Math.round(num_(f.time, 0));
  if (time && (time < 5 || time > 600)) fail_(pre + 'Waktu per soal antara 5 dan 600 detik, atau kosongkan.');
  const image = clean_(f.image, 400);
  if (image && !imageRef_(image)) fail_(pre + 'Gambar harus link Google Drive atau link https.');
  return {
    set: set, no: Math.max(0, Math.round(num_(f.no, 0))), type: type, text: text, options: options, key: key,
    image: image, time: time, explanation: cleanText_(f.explanation, 1000),
  };
}

function questionCells_(v) {
  const o = {
    'Set': v.set, 'Tipe': v.type, 'Pertanyaan': v.text, 'Kunci': keyText_(v.key, v.type),
    'Gambar': v.image, 'Waktu (detik)': v.time || '', 'Pembahasan': v.explanation, 'Diubah': nowText_(),
  };
  LETTERS.forEach(function (L, i) { o['Pilihan ' + L] = v.type === Q_BS ? '' : (v.options[i] || ''); });
  if (v.no) o['No'] = v.no;
  return o;
}

function nextNo_(list, set) {
  let max = 0;
  list.forEach(function (q) { if (q.set === set && q.no > max) max = q.no; });
  return max + 1;
}

function saveQuestion_(f, sess) {
  const v = validateQuestion_(f);
  const id = clean_(f && f.id, 40);
  return withLock_(function () {
    const Q = questions_();
    const owners = setOwners_(Q.list);
    if (v.set in owners) requireSet_(sess, owners, v.set);
    if (id) {
      const q = Q.list.filter(function (x) { return x.id === id; })[0];
      if (!q) fail_('Soal ini sudah tidak ada di sheet. Muat ulang bank soal.');
      requireSet_(sess, owners, q.set);
      const cells = questionCells_(v);
      cells['Pemilik'] = ownerFor_(sess, owners, v.set);
      if (!v.no) cells['No'] = q.no || nextNo_(Q.list, v.set);
      updateRow_(Q.table, q._row, cells);
      return { id: id };
    }
    const cells = questionCells_(v);
    cells['ID Soal'] = newId_('Q');
    cells['Pemilik'] = ownerFor_(sess, owners, v.set);
    if (!v.no) cells['No'] = nextNo_(Q.list, v.set);
    appendRow_(Q.table, cells);
    return { id: cells['ID Soal'] };
  });
}

function deleteQuestion_(id, sess) {
  id = clean_(id, 40);
  return withLock_(function () {
    const Q = questions_();
    const q = Q.list.filter(function (x) { return x.id === id; })[0];
    if (!q) fail_('Soal ini sudah tidak ada di sheet.');
    requireSet_(sess, setOwners_(Q.list), q.set);
    Q.table.sheet.deleteRow(q._row);
    markDirty_(QZ.SOAL);
    return { id: id };
  });
}

function importQuestions_(set, items, sess) {
  set = clean_(set, 80);
  if (!set) fail_('Isi nama set untuk soal yang ditempel.');
  if (!Array.isArray(items) || !items.length) fail_('Belum ada soal yang terbaca.');
  if (items.length > 300) fail_('Paling banyak 300 soal sekali tempel.');
  const checked = items.map(function (it, i) { return validateQuestion_(Object.assign({}, it, { set: set }), 'Soal ' + (i + 1)); });
  return withLock_(function () {
    const Q = questions_();
    const owners = setOwners_(Q.list);
    if (set in owners) requireSet_(sess, owners, set);
    const owner = ownerFor_(sess, owners, set);
    let no = nextNo_(Q.list, set);
    const objs = checked.map(function (v) {
      const cells = questionCells_(v);
      cells['ID Soal'] = newId_('Q');
      cells['Pemilik'] = owner;
      cells['No'] = no++;
      return cells;
    });
    appendRows_(Q.table, objs);
    return { added: objs.length, set: set };
  });
}

function renameSet_(from, to, sess) {
  from = clean_(from, 80);
  to = clean_(to, 80);
  if (!to) fail_('Isi nama set yang baru.');
  if (from === to) return { set: to };
  return withLock_(function () {
    const Q = questions_();
    requireSet_(sess, setOwners_(Q.list), from);
    if (Q.list.some(function (q) { return q.set === to; })) fail_('Set "' + to + '" sudah ada. Pakai nama lain.');
    const rows = Q.list.filter(function (q) { return q.set === from; });
    if (!rows.length) fail_('Set "' + from + '" tidak ditemukan.');
    const col = Q.table.col['Set'] + 1;
    const sh = Q.table.sheet;
    const n = sh.getLastRow() - 1;
    const values = sh.getRange(2, col, n, 1).getValues().map(function (r) {
      const v = str_(r[0]);
      return [cellValue_(v === from || (!v && from === NO_SET) ? to : v)];
    });
    sh.getRange(2, col, n, 1).setValues(values);
    markDirty_(QZ.SOAL);
    return { set: to, count: rows.length };
  });
}

function deleteSet_(set, sess) {
  set = clean_(set, 80);
  if (!set) fail_('Pilih set yang mau dihapus.');
  return withLock_(function () {
    requireSet_(sess, setOwners_(questions_(true).list), set);
    return { removed: deleteWhere_(QZ.SOAL, 'Set', set) };
  });
}

function quizImageFolder_() {
  const root = rootFolder_();
  const it = root.getFoldersByName(QUIZ_IMAGE_FOLDER);
  return it.hasNext() ? it.next() : root.createFolder(QUIZ_IMAGE_FOLDER);
}

function quizUpload_(r) {
  const name = clean_(r.fileName, 200) || 'gambar-soal.jpg';
  const mime = clean_(r.mimeType, 80);
  if (!/^image\/(png|jpeg|gif|webp)$/.test(mime)) fail_('Gambar soal harus JPG, PNG, GIF, atau WebP.');
  const data = String(r.data || '').replace(/^data:[^,]*,/, '');
  if (!data) fail_('Gambar kosong.');
  if (data.length * 3 / 4 > MAX_PHOTO_MB * 1024 * 1024) fail_('Gambar lebih dari ' + MAX_PHOTO_MB + ' MB. Perkecil dulu.');
  const file = quizImageFolder_().createFile(Utilities.newBlob(Utilities.base64Decode(data), mime, name));
  const shared = share_(file, true);
  const id = file.getId();
  return { image: 'https://drive.google.com/file/d/' + id + '/view', img: imageInfo_({ driveId: id }), shared: shared };
}

function imageData_(ref) {
  if (!ref || !ref.driveId) fail_('Soal ini tidak memakai gambar dari Google Drive.');
  let file;
  try { file = DriveApp.getFileById(ref.driveId); } catch (err) { fail_('Gambar soal tidak ditemukan di Google Drive.'); }
  if (file.getSize() > MAX_PHOTO_MB * 1024 * 1024) fail_('Gambar soal lebih dari ' + MAX_PHOTO_MB + ' MB.');
  const blob = file.getBlob();
  if (!/^image\//.test(blob.getContentType() || '')) fail_('File gambar soal bukan gambar.');
  return { mimeType: blob.getContentType(), data: Utilities.base64Encode(blob.getBytes()) };
}

function quizAdminImage_(id, sess) {
  const list = questions_().list;
  const q = list.filter(function (x) { return x.id === clean_(id, 40); })[0];
  if (!q) fail_('Soal tidak ditemukan.');
  requireSet_(sess, setOwners_(list), q.set);
  return imageData_(q.imageRef);
}

/* ---------- Sesi ---------- */

function sessions_() {
  const t = readTable_(QZ.SESI);
  const list = t.rows.map(function (r) {
    const time = Math.round(num_(r['Waktu per soal'], QUIZ_DEFAULT_TIME));
    return {
      id: str_(r['ID Sesi']),
      trainingId: str_(r['ID Training']),
      trainingName: str_(r['Nama Training']),
      kind: QUIZ_KINDS.indexOf(str_(r['Jenis'])) > -1 ? str_(r['Jenis']) : QUIZ_KINDS[0],
      set: str_(r['Set']),
      status: [QZ_LOBI, QZ_JALAN, QZ_SELESAI].indexOf(str_(r['Status'])) > -1 ? str_(r['Status']) : QZ_LOBI,
      time: time >= 5 ? Math.min(time, 600) : QUIZ_DEFAULT_TIME,
      showKey: bool_(r['Tampilkan kunci']),
      shuffle: bool_(r['Acak soal']),
      shuffleOptions: bool_(r['Acak pilihan']),
      count: Math.max(0, Math.round(num_(r['Jumlah soal'], 0))),
      openedAt: str_(r['Dibuka'], t.tz, 'yyyy-MM-dd HH:mm:ss'),
      startedAt: str_(r['Dimulai'], t.tz, 'yyyy-MM-dd HH:mm:ss'),
      endedAt: str_(r['Selesai'], t.tz, 'yyyy-MM-dd HH:mm:ss'),
      by: str_(r['Dibuka oleh']),
      _row: r._row,
    };
  }).filter(function (s) { return s.id; });
  return { table: t, list: list };
}

function isLive_(s) { return s.status === QZ_LOBI || s.status === QZ_JALAN; }

function publicSession_(s) {
  return {
    id: s.id, trainingId: s.trainingId, trainingName: s.trainingName, kind: s.kind, set: s.set, status: s.status,
    time: s.time, showKey: s.showKey, shuffle: s.shuffle, shuffleOptions: s.shuffleOptions, count: s.count,
    openedAt: s.openedAt, startedAt: s.startedAt, endedAt: s.endedAt, by: s.by,
  };
}

function sessionById_(sid) {
  const id = clean_(sid, 40);
  const s = id ? sessions_().list.filter(function (x) { return x.id === id; })[0] : null;
  if (!s) fail_('Sesi kuis tidak ditemukan. Muat ulang halaman.');
  return s;
}

function cache_() { return CacheService.getScriptCache(); }

/** Sesi yang sedang terbuka (lobi/berjalan), disimpan sebentar di cache karena dibaca setiap polling. */
function liveSessions_() {
  const hit = cache_().get('qz:live');
  if (hit) return JSON.parse(hit);
  const list = sessions_().list.filter(isLive_).map(publicSession_);
  cache_().put('qz:live', JSON.stringify(list), 15);
  return list;
}

function bustQuiz_(sid) {
  const c = cache_();
  c.remove('qz:live');
  if (sid) { c.remove('qz:board:' + sid); c.remove('qz:an:' + sid); }
}

/** Soal untuk satu sesi, dibekukan saat sesi dimulai supaya edit di sheet tidak mengubah kuis yang berjalan. */
function sessionQuestions_(s, fresh) {
  const key = 'qz:q:' + s.id;
  if (!fresh) {
    const hit = cache_().get(key);
    if (hit) return JSON.parse(hit);
  }
  const list = questions_(fresh).list.filter(function (q) { return q.set === s.set && !q.problems.length && q.id; })
    .map(function (q) {
      return { id: q.id, no: q.no, type: q.type, text: q.text, options: q.options, key: q.key, imageRef: q.imageRef, time: q.time, explanation: q.explanation };
    });
  try { cache_().put(key, JSON.stringify(list), 21600); } catch (err) { /* terlalu besar untuk cache: baca ulang dari sheet */ }
  return list;
}

function openQuiz_(f, sess) {
  f = f || {};
  const t = trainingMap_()[clean_(f.trainingId, 40)];
  if (!t) fail_('Pilih satu training di bagian atas dulu.');
  if (!canTrain_(sess, t)) fail_(NOT_YOURS);
  if (!t.active) fail_('Training ini sudah selesai. Sesi kuis hanya bisa dibuka untuk training yang masih berjalan.');
  const kind = QUIZ_KINDS.indexOf(f.kind) > -1 ? f.kind : fail_('Pilih jenis kuis: Pre-test atau Post-test.');
  const set = clean_(f.set, 80);
  ensureQuestionIds_();
  const all = questions_(true).list;
  if (all.some(function (q) { return q.set === set; })) requireSet_(sess, setOwners_(all), set);
  const valid = all.filter(function (q) { return q.set === set && !q.problems.length; });
  if (!set || !valid.length) fail_('Set "' + set + '" belum punya soal yang lengkap. Periksa bank soal.');
  const time = Math.round(num_(f.time, QUIZ_DEFAULT_TIME));
  if (time < 5 || time > 600) fail_('Waktu per soal antara 5 dan 600 detik.');
  return withLock_(function () {
    const S = sessions_();
    const live = S.list.filter(function (s) { return s.trainingId === t.id && isLive_(s); })[0];
    if (live) fail_('Masih ada sesi ' + live.kind + ' yang terbuka untuk training ini. Akhiri sesi itu dulu.');
    const id = newId_('K');
    const row = {
      'ID Sesi': id, 'ID Training': t.id, 'Nama Training': t.name, 'Jenis': kind, 'Set': set, 'Status': QZ_LOBI,
      'Waktu per soal': time, 'Tampilkan kunci': f.showKey ? 'Ya' : 'Tidak', 'Acak soal': f.shuffle ? 'Ya' : 'Tidak',
      'Acak pilihan': f.shuffleOptions ? 'Ya' : 'Tidak', 'Jumlah soal': valid.length, 'Dibuka': nowText_(), 'Dibuka oleh': sess.name,
    };
    appendRow_(S.table, row);
    bustQuiz_(id);
    return publicSession_({
      id: id, trainingId: t.id, trainingName: t.name, kind: kind, set: set, status: QZ_LOBI, time: time,
      showKey: !!f.showKey, shuffle: !!f.shuffle, shuffleOptions: !!f.shuffleOptions, count: valid.length,
      openedAt: row['Dibuka'], startedAt: '', endedAt: '', by: sess.name,
    });
  });
}

function startQuiz_(sid) {
  return withLock_(function () {
    const S = sessions_();
    const s = S.list.filter(function (x) { return x.id === clean_(sid, 40); })[0];
    if (!s) fail_('Sesi kuis tidak ditemukan.');
    if (s.status === QZ_SELESAI) fail_('Sesi ini sudah selesai.');
    if (s.status === QZ_JALAN) return publicSession_(s);
    const qs = sessionQuestions_(s, true);
    if (!qs.length) fail_('Set "' + s.set + '" tidak punya soal yang lengkap lagi. Periksa bank soal.');
    s.status = QZ_JALAN;
    s.startedAt = nowText_();
    s.count = qs.length;
    updateRow_(S.table, s._row, { 'Status': QZ_JALAN, 'Dimulai': s.startedAt, 'Jumlah soal': qs.length });
    bustQuiz_(s.id);
    return publicSession_(s);
  });
}

function endQuiz_(sid) {
  return withLock_(function () {
    const S = sessions_();
    const s = S.list.filter(function (x) { return x.id === clean_(sid, 40); })[0];
    if (!s) fail_('Sesi kuis tidak ditemukan.');
    if (s.status !== QZ_SELESAI) {
      s.status = QZ_SELESAI;
      s.endedAt = nowText_();
      updateRow_(S.table, s._row, { 'Status': QZ_SELESAI, 'Selesai': s.endedAt });
    }
    bustQuiz_(s.id);
    return publicSession_(s);
  });
}

function deleteQuiz_(sid) {
  sid = clean_(sid, 40);
  return withLock_(function () {
    const removed = deleteWhere_(QZ.SESI, 'ID Sesi', sid);
    if (!removed) fail_('Sesi kuis tidak ditemukan.');
    const results = deleteWhere_(QZ.HASIL, 'ID Sesi', sid);
    deleteWhere_(QZ.JAWABAN, 'ID Sesi', sid);
    bustQuiz_(sid);
    cache_().remove('qz:q:' + sid);
    return { removed: true, results: results };
  });
}

function quizSessions_(trainingId) {
  const tid = clean_(trainingId, 40);
  const R = results_().list;
  return sessions_().list.filter(function (s) { return !tid || s.trainingId === tid; }).map(function (s) {
    const rs = R.filter(function (r) { return r.sid === s.id; });
    const scored = rs.filter(function (r) { return r.answered > 0; });
    const o = publicSession_(s);
    o.joined = rs.length;
    o.finished = rs.filter(function (r) { return s.count && r.answered >= s.count; }).length;
    o.avgScore = scored.length ? Math.round(scored.reduce(function (a, r) { return a + r.score; }, 0) * 10 / scored.length) / 10 : null;
    return o;
  }).reverse();
}

/* ---------- Hasil per peserta ---------- */

function results_(fresh) {
  const t = readTable_(QZ.HASIL, fresh);
  const list = t.rows.map(function (r) {
    const done = str_(r['Soal terjawab']);
    return {
      sid: str_(r['ID Sesi']), pid: str_(r['ID Peserta']), name: str_(r['Nama Lengkap']), office: str_(r['Kantor Asal']),
      trainingId: str_(r['ID Training']), kind: str_(r['Jenis']), set: str_(r['Set']),
      joinedAt: str_(r['Gabung'], t.tz, 'yyyy-MM-dd HH:mm:ss'), doneAt: str_(r['Selesai'], t.tz, 'yyyy-MM-dd HH:mm:ss'),
      answered: num_(r['Dijawab'], 0), correct: num_(r['Benar'], 0), total: num_(r['Jumlah soal'], 0),
      score: num_(r['Nilai'], 0), points: num_(r['Poin'], 0), streak: num_(r['Runtun'], 0),
      seconds: num_(r['Total waktu (detik)'], 0), done: done ? done.split(',') : [], _row: r._row,
    };
  }).filter(function (r) { return r.sid && r.pid; });
  return { table: t, list: list };
}

function progress_(r, s) {
  const total = s.count || r.total;
  return {
    joined: true, answered: r.answered, correct: r.correct, points: r.points, score: r.score, streak: r.streak,
    total: total, done: total > 0 && r.answered >= total,
  };
}

/* Progres satu peserta di satu sesi, disimpan di cache supaya menjawab tidak perlu membaca seluruh Hasil Kuis. */
function meKey_(sid, pid) { return 'qz:me:' + sid + ':' + pid; }

function epoch_() {
  let e = cache_().get('qz:epoch');
  if (!e) { e = newVer_(); cache_().put('qz:epoch', e, 21600); }
  return e;
}

function rememberMe_(r) {
  try {
    cache_().put(meKey_(r.sid, r.pid), JSON.stringify({
      e: epoch_(), row: r._row, answered: r.answered, correct: r.correct, total: r.total, points: r.points,
      streak: r.streak, seconds: r.seconds, done: r.done, name: r.name, office: r.office, kind: r.kind, set: r.set,
      trainingId: r.trainingId, joinedAt: r.joinedAt,
    }), 21600);
  } catch (err) { /* abaikan */ }
}

function recallMe_(sid, pid) {
  try {
    const hit = cache_().get(meKey_(sid, pid));
    if (!hit) return null;
    const m = JSON.parse(hit);
    if (m.e !== epoch_()) return null;
    return {
      sid: sid, pid: pid, name: m.name, office: m.office, trainingId: m.trainingId, kind: m.kind, set: m.set,
      joinedAt: m.joinedAt, doneAt: '', answered: m.answered, correct: m.correct, total: m.total, score: 0,
      points: m.points, streak: m.streak, seconds: m.seconds, done: m.done || [], _row: m.row,
    };
  } catch (err) { return null; }
}

function joinRow_(table, s, p) {
  const row = {
    'ID Sesi': s.id, 'ID Peserta': p.id, 'Nama Lengkap': p.name, 'Kantor Asal': p.office, 'ID Training': p.trainingId,
    'Jenis': s.kind, 'Set': s.set, 'Gabung': nowText_(), 'Dijawab': 0, 'Benar': 0, 'Jumlah soal': s.count,
    'Nilai': 0, 'Poin': 0, 'Runtun': 0, 'Total waktu (detik)': 0, 'Soal terjawab': '',
  };
  const rowNum = appendRow_(table, row);
  const r = {
    sid: s.id, pid: p.id, name: p.name, office: p.office, trainingId: p.trainingId, kind: s.kind, set: s.set,
    joinedAt: row['Gabung'], doneAt: '', answered: 0, correct: 0, total: s.count, score: 0, points: 0, streak: 0, seconds: 0, done: [], _row: rowNum,
  };
  rememberMe_(r);
  return r;
}

function quizParticipant_(pid) {
  ensureReady_();
  const p = participantById_(pid);
  if (!p) fail_('Data peserta tidak ditemukan. Masuk lagi pakai email atau no HP.');
  return p;
}

function sessionForParticipant_(p, sid) {
  const s = sessionById_(sid);
  if (s.trainingId !== p.trainingId) fail_('Sesi kuis ini untuk training lain.');
  return s;
}

/** Untuk halaman peserta: sesi yang sedang dibuka di training-nya, dan nilai kuis yang sudah ada. */
function quizState_(pid) {
  const p = quizParticipant_(pid);
  const live = liveSessions_().filter(function (s) { return s.trainingId === p.trainingId; })[0] || null;
  const R = results_().list;
  const mine = R.filter(function (r) { return r.pid === p.id; });
  const latest = {};
  mine.forEach(function (r) { if (!live || r.sid !== live.id) latest[r.kind] = r; });
  const out = {
    session: live ? { id: live.id, kind: live.kind, set: live.set, status: live.status, count: live.count, time: live.time } : null,
    me: null,
    joined: 0,
    evaluation: null,
    certificate: null,
    results: QUIZ_KINDS.filter(function (k) { return latest[k] && latest[k].answered > 0; }).map(function (k) {
      const r = latest[k];
      return { kind: k, set: r.set, score: r.score, correct: r.correct, total: r.total };
    }),
  };
  if (live) {
    const here = R.filter(function (r) { return r.sid === live.id; });
    out.joined = here.length;
    const r = here.filter(function (x) { return x.pid === p.id; })[0];
    if (r) out.me = progress_(r, live);
  }
  out.evaluation = evalState_(p);
  out.certificate = certState_(p, out.evaluation);
  return out;
}

function quizJoin_(pid, sid) {
  const p = quizParticipant_(pid);
  const s = sessionForParticipant_(p, sid);
  if (!isLive_(s)) fail_('Sesi kuis ini sudah ditutup trainer.');
  return withLock_(function () {
    const R = results_(true);
    const here = R.list.filter(function (x) { return x.sid === s.id; });
    let r = here.filter(function (x) { return x.pid === p.id; })[0];
    let joined = here.length;
    if (!r) { r = joinRow_(R.table, s, p); joined++; }
    cache_().remove('qz:board:' + s.id);
    return { status: s.status, me: progress_(r, s), joined: joined };
  });
}

/** Urutan acak yang tetap untuk peserta yang sama, jadi muat ulang halaman tidak mengacak lagi. */
function seeded_(text) {
  let h = parseInt(hash_(text).slice(0, 8), 16) >>> 0;
  return function () {
    h = (h + 0x6D2B79F5) >>> 0;
    let t = h;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffled_(arr, rnd) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    const tmp = a[i]; a[i] = a[j]; a[j] = tmp;
  }
  return a;
}

/** Soal untuk peserta (tanpa kunci), urutannya, dan soal mana yang sudah dijawab. */
function quizPlay_(pid, sid) {
  const p = quizParticipant_(pid);
  const s = sessionForParticipant_(p, sid);
  let r = s.status === QZ_JALAN ? recallMe_(s.id, p.id) : null;
  if (!r) {
    const R = results_(true);
    r = R.list.filter(function (x) { return x.sid === s.id && x.pid === p.id; })[0];
    if (s.status === QZ_LOBI) return { status: s.status, me: r ? progress_(r, s) : null };
    if (s.status === QZ_SELESAI) return { status: s.status, me: r ? progress_(r, s) : null, rank: r ? rankOf_(R.list, s.id, p.id) : null };
    if (r) rememberMe_(r);
  }
  if (!r) r = withLock_(function () {
    const again = results_(true);
    return again.list.filter(function (x) { return x.sid === s.id && x.pid === p.id; })[0] || joinRow_(again.table, s, p);
  });
  const qs = sessionQuestions_(s);
  const order = s.shuffle ? shuffled_(qs, seeded_(s.id + ':' + p.id)) : qs;
  return {
    status: s.status,
    session: { id: s.id, kind: s.kind, set: s.set, count: qs.length, time: s.time, showKey: s.showKey },
    questions: order.map(function (q, i) {
      const opts = s.shuffleOptions && q.type !== Q_BS ? shuffled_(q.options, seeded_(s.id + ':' + p.id + ':' + q.id)) : q.options;
      return {
        id: q.id, no: i + 1, type: q.type, text: q.text, options: opts, pick: q.type === Q_MULTI ? q.key.length : 1,
        time: q.time || s.time, image: imageInfo_(q.imageRef),
      };
    }),
    answered: r.done,
    me: progress_(r, s),
  };
}

function rankOf_(list, sid, pid) {
  const here = list.filter(function (x) { return x.sid === sid; });
  const mine = here.filter(function (x) { return x.pid === pid; })[0];
  if (!mine) return null;
  const above = here.filter(function (x) { return x.points > mine.points || (x.points === mine.points && x.seconds < mine.seconds); }).length;
  return { rank: above + 1, of: here.length };
}

/**
 * Menilai satu jawaban. Tidak memakai kunci global: setiap peserta hanya menulis barisnya
 * sendiri di Hasil Kuis dan menambah baris di Jawaban Kuis, jadi banyak peserta bisa
 * menjawab bersamaan tanpa antre.
 */
function quizAnswer_(pid, sid, qid, choice, ms) {
  const p = quizParticipant_(pid);
  const s = sessionForParticipant_(p, sid);
  if (s.status === QZ_LOBI) fail_('Kuis belum dimulai. Tunggu aba-aba trainer.');
  if (s.status === QZ_SELESAI) {
    const E = results_(true);
    const er = E.list.filter(function (x) { return x.sid === s.id && x.pid === p.id; })[0];
    return { ended: true, me: er ? progress_(er, s) : null, rank: er ? rankOf_(E.list, s.id, p.id) : null };
  }
  const qs = sessionQuestions_(s);
  const q = qs.filter(function (x) { return x.id === clean_(qid, 40); })[0];
  if (!q) fail_('Soal ini tidak ada di sesi kuis. Muat ulang halaman.');
  let r = recallMe_(s.id, p.id);
  if (!r) {
    r = results_(true).list.filter(function (x) { return x.sid === s.id && x.pid === p.id; })[0];
    if (!r) r = withLock_(function () {
      const again = results_(true);
      return again.list.filter(function (x) { return x.sid === s.id && x.pid === p.id; })[0] || joinRow_(again.table, s, p);
    });
  }
  if (r.done.indexOf(q.id) > -1) {
    const fin = s.count > 0 && r.answered >= s.count;
    return { already: true, me: progress_(r, s), rank: fin ? rankOf_(results_(true).list, s.id, p.id) : null };
  }

  const valid = {};
  q.options.forEach(function (o) { valid[o.key] = true; });
  let picked = [];
  (Array.isArray(choice) ? choice : String(choice || '').split(/[\s,]+/)).forEach(function (c) {
    const k = String(c).trim().toUpperCase();
    if (valid[k] && picked.indexOf(k) < 0) picked.push(k);
  });
  picked.sort();
  if (q.type !== Q_MULTI) picked = picked.slice(0, 1);
  const limit = q.time || s.time;
  const sec = Math.max(0, Math.min(limit, num_(ms, limit * 1000) / 1000));
  const right = picked.length > 0 && picked.join(',') === q.key.join(',');

  const streak = right ? r.streak + 1 : 0;
  const bonus = right ? Math.min(Math.max(streak - 1, 0), 4) * 50 : 0;
  const gained = right ? Math.round(500 + 500 * (1 - sec / limit)) + bonus : 0;
  const total = qs.length;
  const answered = r.answered + 1;
  const correct = r.correct + (right ? 1 : 0);
  const points = r.points + gained;
  const score = total ? Math.round(correct * 100 / total) : 0;
  const done = r.done.concat([q.id]);
  const finished = answered >= total;
  const seconds = Math.round((r.seconds + sec) * 10) / 10;

  const cells = {
    'Dijawab': answered, 'Benar': correct, 'Jumlah soal': total, 'Nilai': score, 'Poin': points, 'Runtun': streak,
    'Total waktu (detik)': seconds, 'Soal terjawab': done.join(','), 'Selesai': finished ? nowText_() : '',
  };
  const guard = { 'ID Sesi': s.id, 'ID Peserta': p.id };
  const H = headerTable_(QZ.HASIL);
  if (!updateRow_(H, r._row, cells, guard)) {
    // Nomor baris di cache sudah tidak cocok (sheet diurutkan atau baris dihapus): cari lagi.
    const again = results_(true).list.filter(function (x) { return x.sid === s.id && x.pid === p.id; })[0];
    if (!again) fail_('Data kuismu tidak ditemukan di Hasil Kuis. Hubungi trainer.');
    if (again.done.indexOf(q.id) > -1) return { already: true, me: progress_(again, s), rank: null };
    if (again.answered !== r.answered) fail_('Progres kuismu berubah di perangkat lain. Muat ulang halaman.');
    r._row = again._row;
    if (!updateRow_(H, r._row, cells, guard)) fail_('Jawaban belum bisa disimpan. Coba kirim lagi.');
  }
  appendRow_(headerTable_(QZ.JAWABAN), {
    'Waktu': nowText_(), 'ID Sesi': s.id, 'ID Peserta': p.id, 'Nama Lengkap': p.name, 'ID Soal': q.id, 'No': q.no,
    'Jawaban': picked.length ? picked.join(', ') : '(waktu habis)', 'Kunci': q.key.join(', '), 'Benar': right ? 'Ya' : 'Tidak',
    'Waktu (detik)': Math.round(sec * 10) / 10, 'Poin': gained,
  });
  commitDirty_();
  cache_().remove('qz:board:' + s.id);

  const mine = Object.assign({}, r, { answered: answered, correct: correct, total: total, points: points, score: score, streak: streak, seconds: seconds, done: done });
  rememberMe_(mine);
  let rank = null;
  if (finished) {
    // Peringkat hanya dibutuhkan di layar hasil, jadi Hasil Kuis dibaca sekali di soal terakhir.
    const list = results_(true).list.map(function (x) { return x.sid === s.id && x.pid === p.id ? mine : x; });
    rank = rankOf_(list, s.id, p.id);
  }
  return {
    right: right, timeout: !picked.length, picked: picked, gained: gained, bonus: bonus,
    key: s.showKey ? q.key : null, explanation: s.showKey ? q.explanation : '',
    me: progress_(mine, { count: total }), rank: rank,
  };
}

function quizImage_(pid, sid, qid) {
  const p = quizParticipant_(pid);
  const s = sessionForParticipant_(p, sid);
  const q = sessionQuestions_(s).filter(function (x) { return x.id === clean_(qid, 40); })[0];
  if (!q) fail_('Soal tidak ditemukan.');
  return imageData_(q.imageRef);
}

/* ---------- Layar proyektor ---------- */

function quizLive_(sid) {
  const s = sessionById_(sid);
  const key = 'qz:board:' + s.id;
  const hit = cache_().get(key);
  if (hit) return JSON.parse(hit);
  const total = s.count;
  const players = results_().list.filter(function (r) { return r.sid === s.id; }).map(function (r) {
    return {
      pid: r.pid, name: r.name, office: r.office, answered: r.answered, correct: r.correct, points: r.points,
      score: r.score, streak: r.streak, seconds: r.seconds, done: total > 0 && r.answered >= total, joinedAt: r.joinedAt,
    };
  }).sort(function (a, b) { return b.points - a.points || a.seconds - b.seconds || a.name.localeCompare(b.name); });
  const scored = players.filter(function (x) { return x.answered > 0; });
  const out = {
    session: publicSession_(s),
    total: total,
    players: players,
    summary: {
      joined: players.length,
      finished: players.filter(function (x) { return x.done; }).length,
      avgScore: scored.length ? Math.round(scored.reduce(function (a, x) { return a + x.score; }, 0) * 10 / scored.length) / 10 : null,
    },
    analysis: s.status === QZ_SELESAI ? quizAnalysis_(s) : null,
  };
  try { cache_().put(key, JSON.stringify(out), s.status === QZ_SELESAI ? 300 : 2); } catch (err) { /* abaikan */ }
  return out;
}

/** Analisis per soal setelah sesi selesai: berapa persen benar dan jawaban salah yang paling sering. */
function quizAnalysis_(s) {
  const qs = sessionQuestions_(s);
  const stat = {};
  qs.forEach(function (q) { stat[q.id] = { n: 0, right: 0, picks: {} }; });
  readTable_(QZ.JAWABAN).rows.forEach(function (r) {
    if (str_(r['ID Sesi']) !== s.id) return;
    const st = stat[str_(r['ID Soal'])];
    if (!st) return;
    st.n++;
    if (bool_(r['Benar'])) st.right++;
    else st.picks[str_(r['Jawaban'])] = (st.picks[str_(r['Jawaban'])] || 0) + 1;
  });
  return qs.map(function (q, i) {
    const st = stat[q.id];
    let wrong = '', most = 0;
    Object.keys(st.picks).forEach(function (k) { if (st.picks[k] > most) { most = st.picks[k]; wrong = k; } });
    if (q.type === Q_BS) wrong = wrong === 'A' ? 'Benar' : wrong === 'B' ? 'Salah' : wrong;
    return {
      no: i + 1, id: q.id, text: q.text.length > 160 ? q.text.slice(0, 157) + '…' : q.text, type: q.type,
      key: keyText_(q.key, q.type), answered: st.n, right: st.right,
      pct: st.n ? Math.round(st.right * 100 / st.n) : null, commonWrong: wrong, commonWrongCount: most,
    };
  });
}

/* ---------- Report ---------- */

/** Nilai pre-test vs post-test per peserta dari sesi terakhir yang sudah selesai untuk tiap jenis. */
function quizReport_(trainingId, people) {
  const S = sessions_().list.filter(function (s) { return s.trainingId === trainingId && s.status === QZ_SELESAI; });
  if (!S.length) return null;
  const latest = {};
  S.forEach(function (s) { latest[s.kind] = s; });
  const R = results_().list;
  function pick(kind) {
    const s = latest[kind];
    if (!s) return null;
    const map = {};
    R.forEach(function (r) { if (r.sid === s.id) map[r.pid] = r; });
    return { s: s, map: map };
  }
  const pre = pick('Pre-test'), post = pick('Post-test');
  const rows = people.map(function (p) {
    const a = pre && pre.map[p.id], b = post && post.map[p.id];
    return {
      name: p.name, office: p.office,
      pre: a ? a.score : null, post: b ? b.score : null,
      delta: a && b ? b.score - a.score : null,
    };
  });
  function avg(arr) { return arr.length ? Math.round(arr.reduce(function (x, y) { return x + y; }, 0) * 10 / arr.length) / 10 : null; }
  function info(x, key) {
    if (!x) return null;
    const scores = rows.filter(function (r) { return r[key] !== null; }).map(function (r) { return r[key]; });
    return { set: x.s.set, count: x.s.count, date: (x.s.startedAt || x.s.openedAt).slice(0, 10), participants: scores.length, avg: avg(scores) };
  }
  const both = rows.filter(function (r) { return r.delta !== null; });
  return {
    pre: info(pre, 'pre'),
    post: info(post, 'post'),
    gain: avg(both.map(function (r) { return r.delta; })),
    both: both.length,
    improved: both.filter(function (r) { return r.delta > 0; }).length,
    rows: rows,
  };
}

/* ---------- Bantuan tulis sheet ---------- */

/** Hanya baris judul: untuk menambah baris ke sheet panjang (Jawaban Kuis) tanpa membaca semua isinya. */
function headerTable_(name) {
  const key = 'hdr:' + name;
  let col = null;
  try { const hit = cache_().get(key); if (hit) col = JSON.parse(hit); } catch (err) { col = null; }
  if (!col) {
    const sh = sheet_(name);
    const width = Math.max(sh.getLastColumn(), HEADERS[name].length);
    const header = sh.getRange(1, 1, 1, width).getValues()[0].map(function (h) { return String(h).trim(); });
    col = {};
    header.forEach(function (h, i) { if (h && !(h in col)) col[h] = i; });
    HEADERS[name].forEach(function (h) {
      if (!(h in col)) fail_('Kolom "' + h + '" di sheet ' + name + ' tidak ditemukan. Kembalikan judul kolomnya seperti semula.');
    });
    try { cache_().put(key, JSON.stringify(col), 3600); } catch (err) { /* abaikan */ }
  }
  return tableObj_(name, col, []);
}

/**
 * Ubah beberapa kolom di satu baris dengan sekali tulis. Kalau guard diisi ({kolom: nilai}),
 * baris diperiksa dulu dan tidak ditulis bila isinya bukan milik yang dimaksud (hasil false),
 * misalnya karena sheet diurutkan ulang.
 */
function updateRow_(table, rowNum, obj, guard) {
  const keys = Object.keys(obj);
  const gkeys = guard ? Object.keys(guard) : [];
  const idx = keys.concat(gkeys).map(function (k) { return table.col[k]; });
  const first = Math.min.apply(null, idx), last = Math.max.apply(null, idx);
  const range = table.sheet.getRange(rowNum, first + 1, 1, last - first + 1);
  let full = !guard;
  for (let c = first; full && c <= last; c++) { if (keys.every(function (k) { return table.col[k] !== c; })) full = false; }
  let row;
  if (full) {
    row = [];
    for (let c = first; c <= last; c++) row.push('');
  } else {
    const cur = range.getValues()[0];
    if (gkeys.some(function (k) { return str_(cur[table.col[k] - first]) !== guard[k]; })) return false;
    row = cur.map(cellValue_);
  }
  keys.forEach(function (k) { row[table.col[k] - first] = cellValue_(obj[k]); });
  range.setValues([row]);
  markDirty_(table.name);
  return true;
}

function appendRows_(table, objs) {
  if (!objs.length) return;
  const width = Math.max.apply(null, Object.keys(table.col).map(function (k) { return table.col[k]; })) + 1;
  const rows = objs.map(function (obj) {
    const row = [];
    for (let i = 0; i < width; i++) row.push('');
    Object.keys(obj).forEach(function (k) { row[table.col[k]] = cellValue_(obj[k]); });
    return row;
  });
  const start = table.sheet.getLastRow() + 1;
  table.sheet.getRange(start, 1, rows.length, width).setValues(rows);
  markDirty_(table.name);
}

/** Hapus semua baris yang kolomnya bernilai tertentu, dengan menulis ulang isi sheet sekali jalan. */
function deleteWhere_(name, colName, value) {
  const sh = sheet_(name);
  const values = sh.getDataRange().getValues();
  if (values.length < 2) return 0;
  const head = values[0].map(function (h) { return String(h).trim(); });
  const c = head.indexOf(colName);
  if (c < 0) return 0;
  const width = values[0].length;
  const keep = [];
  let removed = 0;
  for (let i = 1; i < values.length; i++) {
    if (str_(values[i][c]) === value) { removed++; continue; }
    keep.push(values[i].map(cellValue_));
  }
  if (!removed) return 0;
  sh.getRange(2, 1, values.length - 1, width).clearContent();
  if (keep.length) sh.getRange(2, 1, keep.length, width).setValues(keep);
  markDirty_(name);
  if (name === QZ.HASIL) cache_().put('qz:epoch', newVer_(), 21600); // nomor baris hasil bergeser
  return removed;
}


/* =================================================================
 * Evaluasi pelatihan
 *
 * Kuesioner ada di sheet "Evaluasi Pertanyaan" (template standar dibuat otomatis,
 * boleh diedit dari dashboard atau langsung di sheet). Jawaban disimpan satu baris
 * per pertanyaan di "Evaluasi", beserta teks pertanyaannya saat itu, jadi mengubah
 * kuesioner tidak mengubah hasil lama. "Evaluasi Peserta" mencatat siapa yang sudah mengisi.
 * ================================================================= */

function seedEvalQuestions_(sh) {
  const rows = EV_DEFAULT.map(function (d, i) {
    return [newId_('E'), i + 1, d[0], d[1], d[2], '', d[3] ? 'Ya' : 'Tidak', 'Ya'];
  });
  sh.getRange(2, 1, rows.length, rows[0].length).setValues(rows);
  try { sh.setColumnWidth(4, 380); } catch (err) { /* abaikan */ }
}

function normEvType_(v) {
  const x = String(v || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  if (/^(teks|text|isian|esai|essay|uraian|komentar)/.test(x)) return EV_TEKS;
  if (/^(pilih|choice|opsi|option|ganda)/.test(x)) return EV_PILIHAN;
  return EV_SKALA;
}

function evalOptions_(v) {
  return String(v === null || v === undefined ? '' : v).split(/\s*[;\n]\s*/).map(function (o) { return clean_(o, 120); }).filter(Boolean).slice(0, 10);
}

function evalQuestionFromRow_(r) {
  const type = normEvType_(str_(r['Tipe']));
  const req = str_(r['Wajib']);
  const act = str_(r['Aktif']);
  return {
    id: str_(r['ID Pertanyaan']),
    no: num_(r['No'], 0),
    section: clean_(str_(r['Bagian']), 40) || 'Umum',
    text: cleanText_(str_(r['Pertanyaan']), 300),
    type: type,
    options: type === EV_PILIHAN ? evalOptions_(r['Pilihan']) : [],
    required: req ? bool_(r['Wajib']) : type !== EV_TEKS,
    active: act ? bool_(r['Aktif']) : true,
    _row: r._row,
  };
}

function evalQuestions_(fresh) {
  const t = readTable_(EV.Q, fresh);
  const list = t.rows.map(evalQuestionFromRow_).filter(function (q) { return q.text; });
  list.sort(function (a, b) { return (a.no || 1e6) - (b.no || 1e6) || a._row - b._row; });
  return { table: t, list: list };
}

/** Pertanyaan yang diketik langsung di sheet belum punya ID: beri ID supaya jawabannya bisa dikelompokkan. */
function ensureEvalIds_() {
  const peek = readTable_(EV.Q, true);
  if (!peek.rows.some(function (r) { return str_(r['Pertanyaan']) && !str_(r['ID Pertanyaan']); })) return;
  withLock_(function () {
    const t = readTable_(EV.Q, true);
    t.rows.forEach(function (r) { if (str_(r['Pertanyaan']) && !str_(r['ID Pertanyaan'])) setCell_(t, r._row, 'ID Pertanyaan', newId_('E')); });
  });
}

function publicEvalQuestion_(q) {
  return { id: q.id, no: q.no, section: q.section, text: q.text, type: q.type, options: q.options, required: q.required, active: q.active };
}

/* ---------- Kuesioner (dashboard) ---------- */

function evalQuestionsAdmin_(sess) {
  ensureEvalIds_();
  const Q = evalQuestions_(true);
  let sheetUrl = '';
  if (isAdmin_(sess)) {
    sheetUrl = ss_().getUrl();
    try { sheetUrl += '#gid=' + Q.table.sheet.getSheetId(); } catch (err) { /* tanpa gid */ }
  }
  return { questions: Q.list.map(publicEvalQuestion_), types: EV_TYPES, scale: EV_SCALE, sheetUrl: sheetUrl };
}

function saveEvalQuestion_(f) {
  f = f || {};
  const text = cleanText_(f.text, 300);
  if (!text) fail_('Tulis pertanyaannya dulu.');
  const type = EV_TYPES.indexOf(f.type) > -1 ? f.type : normEvType_(f.type);
  const options = type === EV_PILIHAN ? (Array.isArray(f.options) ? f.options : evalOptions_(f.options)).map(function (o) { return clean_(o, 120); }).filter(Boolean).slice(0, 10) : [];
  if (type === EV_PILIHAN && options.length < 2) fail_('Pertanyaan pilihan butuh minimal dua pilihan jawaban.');
  const cells = {
    'Bagian': clean_(f.section, 40) || 'Umum', 'Pertanyaan': text, 'Tipe': type, 'Pilihan': options.join('; '),
    'Wajib': f.required ? 'Ya' : 'Tidak', 'Aktif': f.active === false ? 'Tidak' : 'Ya',
  };
  const id = clean_(f.id, 40);
  return withLock_(function () {
    const Q = evalQuestions_(true);
    const no = Math.round(num_(f.no, 0));
    if (id) {
      const q = Q.list.filter(function (x) { return x.id === id; })[0];
      if (!q) fail_('Pertanyaan ini sudah tidak ada di sheet. Muat ulang.');
      cells['No'] = no > 0 ? no : q.no;
      updateRow_(Q.table, q._row, cells);
      return { id: id };
    }
    let max = 0;
    Q.list.forEach(function (q) { if (q.no > max) max = q.no; });
    cells['ID Pertanyaan'] = newId_('E');
    cells['No'] = no > 0 ? no : max + 1;
    appendRow_(Q.table, cells);
    return { id: cells['ID Pertanyaan'] };
  });
}

function deleteEvalQuestion_(id) {
  id = clean_(id, 40);
  return withLock_(function () {
    const Q = evalQuestions_(true);
    const q = Q.list.filter(function (x) { return x.id === id; })[0];
    if (!q) fail_('Pertanyaan ini sudah tidak ada di sheet.');
    Q.table.sheet.deleteRow(q._row);
    markDirty_(EV.Q);
    return { id: id };
  });
}

function setEvalOpen_(trainingId, open) {
  return withLock_(function () {
    const table = readTable_(SHEET.TRAINING);
    const row = table.rows.filter(function (r) { return str_(r['ID Training']) === String(trainingId); })[0];
    if (!row) fail_('Training tidak ditemukan. Muat ulang dashboard.');
    if (open && !evalQuestions_(true).list.some(function (q) { return q.active; })) fail_('Belum ada pertanyaan evaluasi yang aktif.');
    setCell_(table, row._row, 'Evaluasi', open ? EV_OPEN : EV_CLOSED);
    return { id: String(trainingId), evalOpen: !!open };
  });
}

/* ---------- Peserta ---------- */

function evalDone_(trainingId, pid) {
  const rows = readTable_(EV.P).rows;
  for (let i = rows.length - 1; i >= 0; i--) {
    if (str_(rows[i]['ID Training']) === trainingId && str_(rows[i]['ID Peserta']) === pid) return str_(rows[i]['Waktu']);
  }
  return '';
}

/** Ringkas untuk halaman peserta (ikut di quizState): evaluasi dibuka? sudah mengisi? */
function evalState_(p) {
  const t = trainingMap_()[p.trainingId];
  const doneAt = evalDone_(p.trainingId, p.id);
  return { open: !!(t && t.evalOpen), done: !!doneAt, doneAt: doneAt };
}

function evalForm_(pid) {
  const p = quizParticipant_(pid);
  const st = evalState_(p);
  if (st.done) return { done: true, doneAt: st.doneAt };
  if (!st.open) fail_('Evaluasi untuk training ini belum dibuka trainer.');
  const t = trainingMap_()[p.trainingId];
  return {
    done: false,
    training: t ? t.name : '',
    scale: EV_SCALE,
    questions: evalQuestions_().list.filter(function (q) { return q.active; }).map(publicEvalQuestion_),
  };
}

function evalSubmit_(pid, answers) {
  const p = quizParticipant_(pid);
  answers = answers && typeof answers === 'object' ? answers : {};
  const t = trainingMap_()[p.trainingId];
  if (!t || !t.evalOpen) fail_('Evaluasi untuk training ini sudah ditutup trainer.');
  const qs = evalQuestions_(true).list.filter(function (q) { return q.active; });
  if (!qs.length) fail_('Belum ada pertanyaan evaluasi.');
  const rows = [];
  const missing = [];
  const scores = [];
  qs.forEach(function (q, i) {
    const raw = answers[q.id];
    let text = '', score = '';
    if (q.type === EV_SKALA) {
      const n = Math.round(num_(raw, 0));
      if (n >= 1 && n <= 5) { score = n; text = EV_SCALE[n - 1]; scores.push(n); }
    } else if (q.type === EV_PILIHAN) {
      const v = clean_(raw, 120);
      if (v && q.options.indexOf(v) > -1) text = v;
    } else {
      text = cleanText_(raw, 1000);
    }
    if (!text) { if (q.required) missing.push(i + 1); return; }
    rows.push({
      'ID Training': t.id, 'Nama Training': t.name, 'ID Peserta': p.id, 'Nama Lengkap': p.name, 'Kantor Asal': p.office,
      'ID Pertanyaan': q.id, 'Bagian': q.section, 'Pertanyaan': q.text, 'Jawaban': text, 'Nilai': score,
    });
  });
  if (missing.length) fail_('Pertanyaan nomor ' + missing.join(', ') + ' wajib diisi.');
  return withLock_(function () {
    if (evalDone_(t.id, p.id)) return { done: true, already: true };
    const now = nowText_();
    rows.forEach(function (r) { r['Waktu'] = now; });
    appendRows_(headerTable_(EV.A), rows);
    const avg = scores.length ? Math.round(scores.reduce(function (a, b) { return a + b; }, 0) * 100 / scores.length) / 100 : '';
    appendRow_(readTable_(EV.P, true), {
      'Waktu': now, 'ID Training': t.id, 'Nama Training': t.name, 'ID Peserta': p.id, 'Nama Lengkap': p.name,
      'Kantor Asal': p.office, 'Rata-rata skala': avg,
    });
    return { done: true, doneAt: now };
  });
}

/* ---------- Hasil (dashboard & report) ---------- */

function evalResults_(trainingId) {
  const tid = clean_(trainingId, 40);
  const t = trainingMap_()[tid];
  if (!t) fail_('Pilih satu training dulu.');
  const people = participants_().filter(function (p) { return p.trainingId === tid; });
  const resp = readTable_(EV.P).rows.filter(function (r) { return str_(r['ID Training']) === tid; }).map(function (r) {
    return { pid: str_(r['ID Peserta']), name: str_(r['Nama Lengkap']), office: str_(r['Kantor Asal']), at: str_(r['Waktu']), avg: num_(r['Rata-rata skala'], null) };
  });
  const current = evalQuestions_().list;
  const order = {};
  current.forEach(function (q, i) { order[q.id] = i; });
  const byQ = {};
  readTable_(EV.A).rows.forEach(function (r) {
    if (str_(r['ID Training']) !== tid) return;
    const id = str_(r['ID Pertanyaan']) || str_(r['Pertanyaan']);
    let g = byQ[id];
    if (!g) {
      const cur = current.filter(function (q) { return q.id === id; })[0];
      g = byQ[id] = {
        id: id, section: cur ? cur.section : str_(r['Bagian']) || 'Umum', text: str_(r['Pertanyaan']),
        type: cur ? cur.type : (num_(r['Nilai'], 0) ? EV_SKALA : EV_TEKS), n: 0, sum: 0, dist: [0, 0, 0, 0, 0], choices: {}, texts: [],
      };
    }
    g.n++;
    const score = num_(r['Nilai'], 0);
    const ans = str_(r['Jawaban']);
    if (score >= 1 && score <= 5) { g.sum += score; g.dist[score - 1]++; }
    else if (g.type === EV_PILIHAN) g.choices[ans] = (g.choices[ans] || 0) + 1;
    else g.texts.push({ name: str_(r['Nama Lengkap']), office: str_(r['Kantor Asal']), text: ans });
  });
  const list = Object.keys(byQ).map(function (k) { return byQ[k]; }).sort(function (a, b) {
    const oa = a.id in order ? order[a.id] : 1e6, ob = b.id in order ? order[b.id] : 1e6;
    return oa - ob;
  }).map(function (g) {
    const scaleN = g.dist.reduce(function (a, b) { return a + b; }, 0);
    return {
      id: g.id, section: g.section, text: g.text, type: g.type, n: g.n,
      avg: scaleN ? Math.round(g.sum * 100 / scaleN) / 100 : null, dist: g.dist,
      choices: Object.keys(g.choices).map(function (k) { return { option: k, count: g.choices[k] }; }).sort(function (a, b) { return b.count - a.count; }),
      texts: g.texts,
    };
  });
  const sections = [];
  const secMap = {};
  list.forEach(function (q) {
    if (q.avg === null) return;
    if (!secMap[q.section]) { secMap[q.section] = { section: q.section, sum: 0, n: 0 }; sections.push(secMap[q.section]); }
    secMap[q.section].sum += q.avg;
    secMap[q.section].n++;
  });
  const scaleQs = list.filter(function (q) { return q.avg !== null; });
  const done = {};
  resp.forEach(function (r) { done[r.pid] = r; });
  return {
    training: { id: t.id, name: t.name, evalOpen: t.evalOpen },
    participants: people.length,
    respondents: resp.length,
    overall: scaleQs.length ? Math.round(scaleQs.reduce(function (a, q) { return a + q.avg; }, 0) * 100 / scaleQs.length) / 100 : null,
    sections: sections.map(function (x) { return { section: x.section, avg: Math.round(x.sum * 100 / x.n) / 100 }; }),
    questions: list,
    pending: people.filter(function (p) { return !done[p.id]; }).map(function (p) { return { name: p.name, office: p.office }; }),
    scale: EV_SCALE,
  };
}


/* =================================================================
 * Sertifikat
 * Template Google Slides (atau Google Docs) berisi tag seperti {{NAMA}}.
 * Saat diterbitkan, template disalin, tagnya diganti data peserta, lalu
 * diekspor jadi PDF ke folder training/Sertifikat. File PDF tetap privat:
 * peserta mengunduhnya lewat API setelah mengisi evaluasi.
 * ================================================================= */

/* ---------- Pengaturan ---------- */

function certSettings_(sess) {
  const pr = props_();
  const id = pr.getProperty('CERT_TEMPLATE_ID') || '';
  const format = pr.getProperty('CERT_FORMAT') || CERT_DEFAULT_FORMAT;
  return {
    template: id ? {
      id: id,
      name: pr.getProperty('CERT_TEMPLATE_NAME') || '',
      kind: pr.getProperty('CERT_TEMPLATE_KIND') || '',
      url: isAdmin_(sess) ? templateUrl_(id, pr.getProperty('CERT_TEMPLATE_KIND')) : '',
    } : null,
    format: format,
    next: certSeqPeek_(),
    example: certNumber_(format, certSeqPeek_(), new Date(), 'TR001'),
    tags: CERT_TAGS.map(function (t) { return { tag: '{{' + t[0] + '}}', desc: t[1] }; }),
    tokens: CERT_FORMAT_TOKENS,
    canEdit: !!sess && sess.role === ROLE_ADMIN,
  };
}

function templateUrl_(id, kind) {
  return kind === 'Google Docs' ? 'https://docs.google.com/document/d/' + id + '/edit' : 'https://docs.google.com/presentation/d/' + id + '/edit';
}

/** Terima link Google Slides/Docs/Drive atau ID file langsung. */
function certFileId_(link) {
  const s = String(link || '').trim();
  if (!s) fail_('Tempel link template Google Slides dulu.');
  const m = /\/d\/([a-zA-Z0-9_-]{20,})/.exec(s) || /[?&]id=([a-zA-Z0-9_-]{20,})/.exec(s) || /^([a-zA-Z0-9_-]{20,})$/.exec(s);
  if (!m) fail_('Link template tidak dikenali. Salin link dari tombol Bagikan atau dari address bar Google Slides.');
  return m[1];
}

/** Buka template, pastikan jenisnya bisa dipakai, dan catat tag apa saja yang ada di dalamnya. */
function certTemplateInfo_(id) {
  let file;
  try { file = DriveApp.getFileById(id); } catch (err) {
    fail_('Template tidak ditemukan, atau akun Google pemilik script ini tidak punya akses ke file tersebut.');
  }
  if (file.isTrashed()) fail_('File template ada di tempat sampah Google Drive. Pulihkan dulu, atau pakai file lain.');
  const mime = file.getMimeType();
  let kind, text, pages = 1;
  if (mime === MIME_SLIDES) {
    kind = 'Google Slides';
    const pres = SlidesApp.openById(id);
    const slides = pres.getSlides();
    pages = slides.length;
    text = slides.map(function (sl) { return slideText_(sl.getPageElements()); }).join('\n');
  } else if (mime === MIME_DOCS) {
    kind = 'Google Docs';
    const doc = DocumentApp.openById(id);
    text = [doc.getBody(), doc.getHeader(), doc.getFooter()].map(function (x) { return x ? x.getText() : ''; }).join('\n');
  } else if (/presentationml|powerpoint/i.test(mime)) {
    fail_('File ini masih PowerPoint (.pptx). Buka di Google Slides, pilih File → Simpan sebagai Google Slide, lalu tempel link file hasilnya.');
  } else if (/wordprocessingml|msword/i.test(mime)) {
    fail_('File ini masih Word (.docx). Buka di Google Docs, pilih File → Simpan sebagai Google Dokumen, lalu tempel link file hasilnya.');
  } else {
    fail_('Template harus berupa Google Slides atau Google Docs. File ini bertipe ' + mime + '.');
  }
  const known = {};
  CERT_TAGS.forEach(function (t) { known[t[0]] = true; });
  known.KANTOR = true; // nama lain untuk INSTANSI
  const found = [], unknown = [];
  // Tag ditulis persis: dua kurung kurawal, huruf besar, tanpa spasi. Selain itu dianggap tidak dikenal.
  const re = /\{\{([^{}]{1,40})\}\}/g;
  let m;
  while ((m = re.exec(text))) {
    const tag = m[1];
    const list = known[tag] ? found : unknown;
    if (list.indexOf(tag) < 0) list.push(tag);
  }
  return {
    id: id, name: file.getName(), kind: kind, url: templateUrl_(id, kind), pages: pages,
    found: found.map(function (t) { return '{{' + t + '}}'; }),
    unknown: unknown.map(function (t) { return '{{' + t + '}}'; }),
    hasName: found.indexOf('NAMA') > -1,
  };
}

function slideText_(elements) {
  const T = SlidesApp.PageElementType;
  return elements.map(function (el) {
    const type = el.getPageElementType();
    if (type === T.SHAPE) return el.asShape().getText().asString();
    if (type === T.GROUP) return slideText_(el.asGroup().getChildren());
    if (type === T.TABLE) {
      const tb = el.asTable(), out = [];
      for (let r = 0; r < tb.getNumRows(); r++) for (let c = 0; c < tb.getNumColumns(); c++) {
        try { out.push(tb.getCell(r, c).getText().asString()); } catch (err) { /* sel gabungan */ }
      }
      return out.join('\n');
    }
    return '';
  }).join('\n');
}

function saveCertSettings_(template, format, sess) {
  const pr = props_();
  const out = {};
  if (template !== undefined && template !== null && String(template).trim()) {
    const info = certTemplateInfo_(certFileId_(template));
    if (!info.hasName) fail_('Template belum punya tag {{NAMA}}. Ketik {{NAMA}} di tempat nama peserta, lalu periksa lagi.');
    pr.setProperty('CERT_TEMPLATE_ID', info.id);
    pr.setProperty('CERT_TEMPLATE_NAME', info.name);
    pr.setProperty('CERT_TEMPLATE_KIND', info.kind);
    out.info = info;
  }
  if (format !== undefined && format !== null) {
    const f = clean_(format, 80) || CERT_DEFAULT_FORMAT;
    if (f.indexOf('{URUT}') < 0) fail_('Format nomor harus memuat {URUT} supaya setiap sertifikat punya nomor berbeda.');
    const bad = (f.match(/\{[^}]*\}/g) || []).filter(function (x) { return CERT_FORMAT_TOKENS.indexOf(x.slice(1, -1)) < 0; });
    if (bad.length) fail_('Format nomor memakai ' + bad.join(', ') + ' yang tidak dikenal. Pilihan yang ada: {' + CERT_FORMAT_TOKENS.join('}, {') + '}.');
    pr.setProperty('CERT_FORMAT', f);
  }
  const st = certSettings_(sess);
  st.info = out.info || null;
  return st;
}

function certTemplate_() {
  const pr = props_();
  const id = pr.getProperty('CERT_TEMPLATE_ID');
  if (!id) fail_('Template sertifikat belum dipasang. Admin perlu menempel link Google Slides di menu Evaluasi & sertifikat → Atur template.');
  return { id: id, kind: pr.getProperty('CERT_TEMPLATE_KIND') || 'Google Slides', name: pr.getProperty('CERT_TEMPLATE_NAME') || '' };
}

/* ---------- Nomor ---------- */

function certNumber_(format, n, date, trainingId) {
  const y = Utilities.formatDate(date, TZ, 'yyyy');
  const mo = +Utilities.formatDate(date, TZ, 'MM');
  return String(format || CERT_DEFAULT_FORMAT)
    .replace(/\{URUT\}/g, String(n).padStart(3, '0'))
    .replace(/\{BULAN_ANGKA\}/g, String(mo).padStart(2, '0'))
    .replace(/\{BULAN\}/g, ROMAWI[mo - 1])
    .replace(/\{TAHUN\}/g, y)
    .replace(/\{KODE\}/g, trainingId || '');
}

function certSeqKey_(date) { return 'CERT_SEQ_' + Utilities.formatDate(date || new Date(), TZ, 'yyyy'); }

/** Nomor urut berikutnya tanpa memakainya (untuk contoh). */
function certSeqPeek_() {
  return (+(PropertiesService.getScriptProperties().getProperty(certSeqKey_()) || 0)) + 1;
}

/** Hanya dipanggil di dalam withLock_: nomor urut per tahun, dibaca langsung supaya tidak ganda. */
function certSeqNext_(date) {
  const key = certSeqKey_(date);
  const real = PropertiesService.getScriptProperties();
  const n = (+(real.getProperty(key) || 0)) + 1;
  real.setProperty(key, String(n));
  if (REQ.props) REQ.props = null; // ingatan properti permintaan ini sudah usang
  return n;
}

/* ---------- Data peserta untuk tag ---------- */

function certPeriod_(t) {
  const a = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t.start || ''), b = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t.end || '');
  if (!a) return '';
  const da = +a[3], ma = BULAN[+a[2] - 1], ya = a[1];
  if (!b || t.end === t.start) return da + ' ' + ma + ' ' + ya;
  const db = +b[3], mb = BULAN[+b[2] - 1], yb = b[1];
  if (ya === yb && ma === mb) return da + '–' + db + ' ' + ma + ' ' + ya;
  if (ya === yb) return da + ' ' + ma + ' – ' + db + ' ' + mb + ' ' + ya;
  return da + ' ' + ma + ' ' + ya + ' – ' + db + ' ' + mb + ' ' + yb;
}

function certDuration_(t) {
  if (!isDate_(t.start)) return '';
  const days = reportDays_({ start: t.start, end: isDate_(t.end) ? t.end : t.start }, []).length;
  return days ? days + ' hari' : '';
}

function certScores_(trainingId) {
  const out = {};
  results_().list.forEach(function (r) {
    if (r.trainingId !== trainingId || r.answered <= 0) return;
    const k = r.pid + '|' + r.kind;
    const prev = out[k];
    if (!prev || r.joinedAt > prev.joinedAt) out[k] = r;
  });
  return out;
}

function certValues_(t, p, number, issuedAt, scores) {
  const pre = scores[p.id + '|Pre-test'], post = scores[p.id + '|Post-test'];
  const d = /^(\d{4})-(\d{2})-(\d{2})/.exec(issuedAt || today_());
  return {
    NAMA: p.name, INSTANSI: p.office, KANTOR: p.office, TRAINING: t.name,
    TANGGAL: certPeriod_(t), DURASI: certDuration_(t), NOMOR: number,
    TANGGAL_TERBIT: d ? (+d[3]) + ' ' + BULAN[+d[2] - 1] + ' ' + d[1] : '',
    NILAI_PRE: pre ? String(pre.score) : '-', NILAI_POST: post ? String(post.score) : '-',
  };
}

/** Salin template, isi tagnya, ekspor jadi PDF. Salinan sementara langsung dibuang. */
function certPdf_(tpl, values, fileName, folder) {
  let copy;
  try {
    copy = DriveApp.getFileById(tpl.id).makeCopy('(sementara) ' + fileName, folder);
  } catch (err) {
    fail_('Template sertifikat tidak bisa disalin. Periksa apakah file template masih ada: ' + err.message);
  }
  try {
    const keys = Object.keys(values);
    if (tpl.kind === 'Google Docs') {
      const doc = DocumentApp.openById(copy.getId());
      [doc.getBody(), doc.getHeader(), doc.getFooter()].forEach(function (part) {
        if (!part) return;
        keys.forEach(function (k) { part.replaceText('\\{\\{' + k + '\\}\\}', String(values[k])); });
      });
      doc.saveAndClose();
    } else {
      const pres = SlidesApp.openById(copy.getId());
      keys.forEach(function (k) { pres.replaceAllText('{{' + k + '}}', String(values[k]), true); });
      pres.saveAndClose();
    }
    return copy.getAs('application/pdf').setName(fileName + '.pdf');
  } finally {
    try { copy.setTrashed(true); } catch (err) { /* abaikan */ }
  }
}

function certFolder_(trainingId) {
  const parent = trainingFolder_(trainingId);
  const it = parent.getFoldersByName(CERT_FOLDER);
  return it.hasNext() ? it.next() : parent.createFolder(CERT_FOLDER);
}

function certFileName_(t, p) {
  return ('Sertifikat - ' + p.name + ' - ' + t.name).replace(/[\\/:*?"<>|]+/g, '-').slice(0, 150);
}

/* ---------- Baris sheet ---------- */

function certRows_(fresh) {
  const t = readTable_(CERT_SHEET, fresh);
  return {
    table: t,
    list: t.rows.map(function (r) {
      return {
        number: str_(r['Nomor']), trainingId: str_(r['ID Training']), pid: str_(r['ID Peserta']),
        status: str_(r['Status']), issuedAt: str_(r['Diterbitkan'], t.tz, 'yyyy-MM-dd HH:mm:ss'), by: str_(r['Oleh']),
        fileId: str_(r['ID File']), _row: r._row,
      };
    }).filter(function (c) { return c.trainingId && c.pid; }),
  };
}

function certFor_(list, trainingId, pid) {
  for (let i = list.length - 1; i >= 0; i--) if (list[i].trainingId === trainingId && list[i].pid === pid) return list[i];
  return null;
}

function certIssued_(c) { return !!(c && c.status === CERT_TERBIT && c.fileId); }

/* ---------- Peserta ---------- */

/** none: belum ada apa-apa, waiting: evaluasi terisi tapi belum terbit, locked: terbit tapi evaluasi belum, ready: bisa diunduh. */
function certState_(p, ev) {
  const c = certFor_(certRows_().list, p.trainingId, p.id);
  const issued = certIssued_(c);
  if (issued && ev.done) return { status: 'ready', number: c.number };
  if (issued) return { status: 'locked', number: c.number };
  return { status: ev.done ? 'waiting' : 'none' };
}

function certDownload_(pid) {
  const p = quizParticipant_(pid);
  const ev = evalState_(p);
  const c = certFor_(certRows_().list, p.trainingId, p.id);
  if (!certIssued_(c)) fail_('Sertifikatmu belum diterbitkan trainer.');
  if (!ev.done) fail_('Isi evaluasi pelatihan dulu, lalu sertifikat bisa diunduh.');
  return certBlob_(c);
}

function certBlob_(c) {
  let file;
  try { file = DriveApp.getFileById(c.fileId); } catch (err) { fail_('File sertifikat tidak ditemukan di Google Drive. Minta trainer menerbitkannya ulang.'); }
  if (file.isTrashed()) fail_('File sertifikat sudah dihapus dari Google Drive. Minta trainer menerbitkannya ulang.');
  if (file.getSize() > CERT_MAX_MB * 1024 * 1024) fail_('File sertifikat terlalu besar untuk diunduh lewat halaman ini.');
  const blob = file.getBlob();
  return { number: c.number, fileName: file.getName(), mimeType: 'application/pdf', data: Utilities.base64Encode(blob.getBytes()) };
}

/* ---------- Dashboard ---------- */

function certTraining_(trainingId) {
  const t = trainingMap_()[clean_(trainingId, 40)];
  if (!t) fail_('Pilih satu training dulu.');
  return t;
}

function certList_(trainingId, sess) {
  const t = certTraining_(trainingId);
  const people = participants_().filter(function (p) { return p.trainingId === t.id; })
    .sort(function (a, b) { return a.name.localeCompare(b.name); });
  const ids = {};
  people.forEach(function (p) { ids[p.id] = true; });
  const att = attendance_(null).rows.filter(function (a) { return ids[a.pid] && a.checkIn; });
  const days = reportDays_(t, att);
  const today = today_();
  const present = {};
  att.forEach(function (a) { present[a.pid] = (present[a.pid] || 0) + 1; });
  const evDone = {};
  readTable_(EV.P).rows.forEach(function (r) { if (str_(r['ID Training']) === t.id) evDone[str_(r['ID Peserta'])] = true; });
  const certs = certRows_().list;
  const rows = people.map(function (p) {
    const c = certFor_(certs, t.id, p.id);
    return {
      pid: p.id, name: p.name, office: p.office, present: present[p.id] || 0, evalDone: !!evDone[p.id],
      cert: c && c.status !== CERT_DITARIK ? { number: c.number, status: c.status, issuedAt: c.issuedAt, by: c.by } : null,
    };
  });
  const settings = certSettings_(sess);
  return {
    training: { id: t.id, name: t.name, evalOpen: t.evalOpen, canEdit: canTrain_(sess, t) },
    template: settings.template,
    canEdit: settings.canEdit,
    days: days.length,
    elapsed: days.filter(function (d) { return d <= today; }).length,
    rows: rows,
    counts: {
      participants: rows.length,
      issued: rows.filter(function (r) { return r.cert && r.cert.status === CERT_TERBIT; }).length,
      ready: rows.filter(function (r) { return r.cert && r.cert.status === CERT_TERBIT && r.evalDone; }).length,
    },
  };
}

/** Contoh PDF dengan data peserta pertama (atau data contoh) tanpa menyimpan apa pun. */
function certPreview_(trainingId) {
  const tpl = certTemplate_();
  const t = trainingId ? certTraining_(trainingId) : { id: 'TR001', name: 'Nama Training', start: today_(), end: today_() };
  const p = participants_().filter(function (x) { return x.trainingId === t.id; })
    .sort(function (a, b) { return a.name.localeCompare(b.name); })[0] || { id: '-', name: 'Nama Peserta', office: 'Kantor Asal' };
  const format = props_().getProperty('CERT_FORMAT') || CERT_DEFAULT_FORMAT;
  const number = certNumber_(format, certSeqPeek_(), new Date(), t.id);
  const values = certValues_(t, p, number, today_(), certScores_(t.id));
  const blob = certPdf_(tpl, values, 'Contoh sertifikat - ' + p.name, rootFolder_());
  return { name: p.name, number: number, fileName: blob.getName(), mimeType: 'application/pdf', data: Utilities.base64Encode(blob.getBytes()) };
}

/**
 * Terbitkan (atau buat ulang) sertifikat untuk daftar peserta. Satu permintaan berhenti
 * setelah sekitar 20 detik; sisanya dikembalikan supaya dashboard memanggil lagi.
 */
function certIssue_(trainingId, pids, sess) {
  const t = certTraining_(trainingId);
  const tpl = certTemplate_();
  const list = (Array.isArray(pids) ? pids : []).map(function (x) { return clean_(x, 40); }).filter(Boolean).slice(0, 200);
  if (!list.length) fail_('Pilih peserta yang mau diterbitkan sertifikatnya.');
  const byId = {};
  participants_().forEach(function (p) { if (p.trainingId === t.id) byId[p.id] = p; });
  const folder = certFolder_(t.id);
  const scores = certScores_(t.id);
  const started = Date.now();
  const issued = [], errors = [], remaining = [];
  list.forEach(function (pid, i) {
    if (i > 0 && Date.now() - started > CERT_BUDGET_MS) { remaining.push(pid); return; }
    const p = byId[pid];
    if (!p) { errors.push({ pid: pid, error: 'Peserta tidak terdaftar di training ini.' }); return; }
    try {
      issued.push(certIssueOne_(t, p, tpl, folder, scores, sess));
    } catch (err) {
      errors.push({ pid: pid, name: p.name, error: String(err && err.message || err) });
    }
  });
  return { issued: issued, errors: errors, remaining: remaining };
}

function certIssueOne_(t, p, tpl, folder, scores, sess) {
  // 1. Pesan nomor (sekali seumur sertifikat, dipakai lagi saat dibuat ulang).
  const slot = withLock_(function () {
    const C = certRows_(true);
    const c = certFor_(C.list, t.id, p.id);
    if (c && c.number) return { number: c.number, oldFile: c.fileId };
    const now = new Date();
    const number = certNumber_(props_().getProperty('CERT_FORMAT') || CERT_DEFAULT_FORMAT, certSeqNext_(now), now, t.id);
    appendRow_(C.table, {
      'Nomor': number, 'ID Training': t.id, 'Nama Training': t.name, 'ID Peserta': p.id,
      'Nama Lengkap': p.name, 'Kantor Asal': p.office, 'Status': CERT_PROSES,
    });
    return { number: number, oldFile: '' };
  });
  // 2. Buat PDF di luar kunci: lambat (beberapa detik) dan tidak menyentuh sheet.
  const issuedAt = nowText_();
  const blob = certPdf_(tpl, certValues_(t, p, slot.number, issuedAt, scores), certFileName_(t, p), folder);
  const file = folder.createFile(blob);
  // 3. Catat hasilnya.
  withLock_(function () {
    const C = certRows_(true);
    const c = certFor_(C.list, t.id, p.id);
    const rec = {
      'Nomor': slot.number, 'Nama Training': t.name, 'Nama Lengkap': p.name, 'Kantor Asal': p.office,
      'Status': CERT_TERBIT, 'Diterbitkan': issuedAt, 'Oleh': sess.name || sess.u, 'ID File': file.getId(), 'Link': file.getUrl(),
    };
    const guard = { 'ID Training': t.id, 'ID Peserta': p.id };
    if (!c || !updateRow_(C.table, c._row, rec, guard)) {
      appendRow_(C.table, Object.assign({ 'ID Training': t.id, 'ID Peserta': p.id }, rec));
    }
  });
  if (slot.oldFile && slot.oldFile !== file.getId()) {
    try { DriveApp.getFileById(slot.oldFile).setTrashed(true); } catch (err) { /* file lama sudah tidak ada */ }
  }
  return { pid: p.id, name: p.name, number: slot.number, issuedAt: issuedAt };
}

/** Tarik sertifikat: file dibuang, nomornya tetap tercatat dan dipakai lagi kalau diterbitkan ulang. */
function certRevoke_(trainingId, pid) {
  const t = certTraining_(trainingId);
  const id = clean_(pid, 40);
  const fileId = withLock_(function () {
    const C = certRows_(true);
    const c = certFor_(C.list, t.id, id);
    if (!c || c.status === CERT_DITARIK) fail_('Sertifikat peserta ini belum diterbitkan.');
    updateRow_(C.table, c._row, { 'Status': CERT_DITARIK, 'ID File': '', 'Link': '' }, { 'ID Training': t.id, 'ID Peserta': id });
    return c.fileId;
  });
  if (fileId) { try { DriveApp.getFileById(fileId).setTrashed(true); } catch (err) { /* sudah tidak ada */ } }
  return { pid: id, revoked: true };
}

function certFileData_(trainingId, pid) {
  const t = certTraining_(trainingId);
  const c = certFor_(certRows_().list, t.id, clean_(pid, 40));
  if (!certIssued_(c)) fail_('Sertifikat peserta ini belum diterbitkan.');
  return certBlob_(c);
}

/** Ringkasan untuk report training. */
function certReport_(trainingId) {
  const list = certRows_().list.filter(function (c) { return c.trainingId === trainingId && certIssued_(c); });
  return { issued: list.length };
}


/* =================================================================
 * Cache baca sheet
 * Membaca Google Sheet memakan 0,5–1 detik per sheet. Isi sheet disimpan di CacheService
 * di bawah token versi. Setiap kali script menulis ke sebuah sheet, tokennya diganti setelah
 * tulisan tersimpan (flush), jadi bacaan berikutnya selalu mengambil isi terbaru. Edit manual
 * di Google Sheet mengganti token lewat onEdit, dan cache kedaluwarsa sendiri setelah 5 menit.
 * ================================================================= */

const CACHED_SHEETS = { Peserta: true, Absensi: true, Training: true, Materi: true, Soal: true, Kuis: true, 'Hasil Kuis': true, 'Evaluasi Pertanyaan': true, 'Evaluasi Peserta': true, Evaluasi: true, Sertifikat: true };
const TABLE_TTL = 300;
const CHUNK_CHARS = 30000; // batas nilai CacheService 100 KB, aman untuk huruf multibyte

let REQ = freshReq_();

function freshReq_() { return { ss: null, sheets: {}, props: null, memo: {}, dirty: {}, tz: null }; }

/** Dipanggil di awal setiap permintaan dan fungsi menu, supaya tidak ada sisa dari eksekusi lain. */
function resetRequest_() { REQ = freshReq_(); }

function newVer_() { return Utilities.getUuid().slice(0, 8); }

function markDirty_(name) {
  REQ.dirty[name] = true;
  delete REQ.memo[name];
}

/** Simpan semua tulisan, lalu ganti token versi sheet yang ditulis. */
function commitDirty_() {
  const names = Object.keys(REQ.dirty);
  if (!names.length) return;
  SpreadsheetApp.flush();
  const tokens = {};
  names.forEach(function (n) { if (CACHED_SHEETS[n]) tokens['tv:' + n] = newVer_(); });
  REQ.dirty = {};
  if (Object.keys(tokens).length) {
    try { cache_().putAll(tokens, 21600); } catch (err) { console.error('cache versi gagal: ' + err); }
  }
}

/** Isi sheet (seperti getDataRange().getValues()), dari cache kalau masih berlaku. */
function sheetValues_(name, fresh) {
  if (REQ.memo[name] && !fresh) return REQ.memo[name];
  const cacheable = !!CACHED_SHEETS[name] && !REQ.dirty[name];
  let values = null, ver = null;
  if (cacheable && !fresh) {
    try {
      ver = cache_().get('tv:' + name);
      if (ver) values = cacheGetChunks_('t:' + name + ':' + ver);
    } catch (err) { values = null; }
  }
  if (!values) {
    values = sheet_(name).getDataRange().getValues();
    if (cacheable) {
      try {
        if (!ver) ver = cache_().get('tv:' + name);
        if (!ver) { ver = newVer_(); cache_().put('tv:' + name, ver, 21600); }
        cachePutChunks_('t:' + name + ':' + ver, values);
      } catch (err) { /* cache penuh atau terlalu besar: tetap jalan tanpa cache */ }
    }
  }
  REQ.memo[name] = values;
  return values;
}

function dateReplacer_(k, v) {
  const raw = this[k];
  return raw instanceof Date ? { __d: raw.getTime() } : v;
}

function dateReviver_(k, v) {
  return v && typeof v === 'object' && typeof v.__d === 'number' && Object.keys(v).length === 1 ? new Date(v.__d) : v;
}

function cachePutChunks_(key, values) {
  const json = JSON.stringify(values, dateReplacer_);
  const n = Math.max(1, Math.ceil(json.length / CHUNK_CHARS));
  if (n > 60) return; // lebih dari ~1,8 juta karakter: baca langsung dari sheet saja
  const obj = {};
  for (let i = 0; i < n; i++) obj[key + ':' + i] = json.slice(i * CHUNK_CHARS, (i + 1) * CHUNK_CHARS);
  obj[key] = String(n);
  cache_().putAll(obj, TABLE_TTL);
}

function cacheGetChunks_(key) {
  const c = cache_();
  const first = c.getAll([key, key + ':0']); // kebanyakan sheet cukup satu potongan: satu panggilan
  const head = first[key];
  if (!head) return null;
  const keys = [];
  for (let i = 0; i < +head; i++) keys.push(key + ':' + i);
  const got = +head > 1 ? c.getAll(keys) : first;
  let json = '';
  for (let i = 0; i < keys.length; i++) {
    if (got[keys[i]] === undefined || got[keys[i]] === null) return null;
    json += got[keys[i]];
  }
  return JSON.parse(json, dateReviver_);
}

/** Zona waktu spreadsheet, jarang berubah: simpan 6 jam. */
function tz_() {
  if (REQ.tz) return REQ.tz;
  let tz = null;
  try { tz = cache_().get('ss:tz'); } catch (err) { tz = null; }
  if (!tz) {
    tz = ss_().getSpreadsheetTimeZone();
    try { cache_().put('ss:tz', tz, 21600); } catch (err) { /* abaikan */ }
  }
  REQ.tz = tz;
  return tz;
}

/** Edit manual di Google Sheet: ganti token versi sheet itu supaya cache tidak memberi isi lama. */
function onEdit(e) {
  try {
    const name = e && e.range ? e.range.getSheet().getName() : '';
    if (CACHED_SHEETS[name]) CacheService.getScriptCache().put('tv:' + name, newVer_(), 21600);
    if (name === QZ.HASIL) CacheService.getScriptCache().put('qz:epoch', newVer_(), 21600);
    if (name === QZ.JAWABAN || name === QZ.HASIL) CacheService.getScriptCache().remove('hdr:' + name);
  } catch (err) { /* trigger sederhana: abaikan */ }
}


/* =================================================================
 * Akses data sheet
 * ================================================================= */

function trainings_() {
  const t = readTable_(SHEET.TRAINING);
  return t.rows.map(function (r) {
    return {
      id: str_(r['ID Training']),
      name: str_(r['Nama Training']),
      start: str_(r['Tanggal Mulai'], t.tz),
      end: str_(r['Tanggal Selesai'], t.tz),
      active: activeOf_(r),
      status: activeOf_(r) ? STATUS_BERJALAN : STATUS_SELESAI,
      notes: str_(r['Catatan']),
      reportUrl: str_(r['Link Report']),
      evalOpen: str_(r['Evaluasi']) === EV_OPEN,
      trainers: parseTrainers_(r['Trainer']),
    };
  }).filter(function (x) { return x.id && x.name; });
}

/** Kolom Status menentukan; sheet lama yang belum punya Status memakai centang Aktif. */
function activeOf_(r) {
  const status = str_(r['Status']);
  return status ? status === STATUS_BERJALAN : bool_(r['Aktif']);
}

function trainingMap_() {
  const map = {};
  trainings_().forEach(function (t) { map[t.id] = t; });
  return map;
}

function participants_() {
  const t = readTable_(SHEET.PESERTA);
  return t.rows.map(function (r) {
    return {
      id: str_(r['ID Peserta']),
      registeredAt: str_(r['Waktu Daftar'], t.tz, 'yyyy-MM-dd HH:mm'),
      name: str_(r['Nama Lengkap']),
      email: str_(r['Email']).toLowerCase(),
      phone: phoneCell_(r['No HP']),
      office: str_(r['Kantor Asal']),
      trainingId: str_(r['ID Training']),
      trainingName: str_(r['Nama Training']),
    };
  }).filter(function (p) { return p.id; });
}

function participantById_(pid) {
  const id = clean_(pid, 40);
  if (!id) return null;
  return participants_().filter(function (p) { return p.id === id; })[0] || null;
}

function publicParticipant_(p, tmap) {
  const t = tmap[p.trainingId];
  return { id: p.id, name: p.name, trainingId: p.trainingId, trainingName: t ? t.name : p.trainingName, trainingActive: !!(t && t.active) };
}

/** date = 'yyyy-MM-dd' untuk satu hari, atau null untuk semua baris. */
function attendance_(date) {
  const t = readTable_(SHEET.ABSENSI);
  const rows = t.rows.map(function (r) {
    return {
      date: str_(r['Tanggal'], t.tz),
      pid: str_(r['ID Peserta']),
      checkIn: str_(r['Check-in'], t.tz, 'HH:mm'),
      checkOut: str_(r['Check-out'], t.tz, 'HH:mm'),
      inBy: str_(r['Check-in oleh']),
      outBy: str_(r['Check-out oleh']),
      _row: r._row,
    };
  }).filter(function (a) { return !date || a.date === date; });
  return { table: t, rows: rows };
}

function readTable_(name, fresh) {
  const values = sheetValues_(name, fresh);
  const header = (values[0] || []).map(function (h) { return String(h).trim(); });
  const col = {};
  header.forEach(function (h, i) { if (h && !(h in col)) col[h] = i; });
  const optional = OPTIONAL_HEADERS[name] || [];
  let last = header.length;
  while (last > 0 && !header[last - 1]) last--;
  optional.forEach(function (h) {
    if (!(h in col)) {
      sheet_(name).getRange(1, last + 1).setValue(h).setFontWeight('bold');
      markDirty_(name);
      header[last] = h;
      col[h] = last;
      last++;
    }
  });
  HEADERS[name].forEach(function (h) {
    if (!(h in col)) fail_('Kolom "' + h + '" di sheet ' + name + ' tidak ditemukan. Kembalikan judul kolomnya seperti semula.');
  });
  const rows = [];
  for (let i = 1; i < values.length; i++) {
    const r = values[i];
    if (r.every(function (v) { return v === '' || v === null; })) continue;
    const obj = { _row: i + 1 };
    header.forEach(function (h, j) { if (h) obj[h] = r[j]; });
    rows.push(obj);
  }
  return tableObj_(name, col, rows);
}

/** Objek tabel: sheet dibuka hanya kalau benar-benar ditulis (membuka sheet juga memakan waktu). */
function tableObj_(name, col, rows) {
  return {
    name: name, col: col, rows: rows, tz: tz_(), _sh: null,
    get sheet() { if (!this._sh) this._sh = sheet_(name); return this._sh; },
  };
}

function appendRow_(table, obj) {
  const width = Math.max.apply(null, Object.keys(table.col).map(function (k) { return table.col[k]; })) + 1;
  const row = [];
  for (let i = 0; i < width; i++) row.push('');
  Object.keys(obj).forEach(function (k) { row[table.col[k]] = cellValue_(obj[k]); });
  table.sheet.appendRow(row);
  markDirty_(table.name);
  return table.sheet.getLastRow();
}

function setCell_(table, rowNum, key, value) {
  table.sheet.getRange(rowNum, table.col[key] + 1).setValue(cellValue_(value));
  markDirty_(table.name);
}

/**
 * Teks disimpan dengan awalan apostrof supaya Google Sheets tidak mengubahnya:
 * no HP tetap diawali 0, tanggal/jam tetap teks, dan isian yang diawali "="
 * tidak dijalankan sebagai rumus.
 */
function cellValue_(v) {
  if (typeof v === 'string') return v === '' ? '' : "'" + v;
  return v;
}

function ss_() { return REQ.ss || (REQ.ss = SpreadsheetApp.getActiveSpreadsheet()); }

function sheet_(name) {
  if (REQ.sheets[name]) return REQ.sheets[name];
  let sh = ss_().getSheetByName(name);
  if (!sh && (name === SHEET.MATERI || name === QZ.SOAL || name === QZ.SESI || name === QZ.HASIL || name === QZ.JAWABAN || name === EV.Q || name === EV.P || name === EV.A || name === CERT_SHEET)) {
    // Sheet Materi (versi 2) dan sheet kuis (versi 5) dibuat otomatis kalau belum ada.
    ensureSheets_(ss_());
    sh = ss_().getSheetByName(name);
  }
  if (!sh) fail_('Sheet "' + name + '" tidak ditemukan. Jalankan menu Absensi Training → Setup awal di Google Sheet.');
  REQ.sheets[name] = sh;
  return sh;
}


/* =================================================================
 * Utilitas
 * ================================================================= */

function api_(fn) {
  try {
    const data = fn();
    commitDirty_();
    return { ok: true, data: data };
  } catch (err) {
    try { commitDirty_(); } catch (e2) { /* tetap laporkan error aslinya */ }
    console.error(err && err.stack ? err.stack : err);
    return { ok: false, error: String((err && err.message) || err) };
  }
}

function fail_(msg) { throw new Error(msg); }

/** Script Properties dengan ingatan per permintaan: setiap getProperty ke Google memakan waktu. */
function props_() {
  if (REQ.props) return REQ.props;
  const real = PropertiesService.getScriptProperties();
  let all = null; // semua properti diambil sekali saja, saat pertama dibutuhkan
  REQ.props = {
    getProperty: function (k) {
      if (!all) all = real.getProperties() || {};
      return k in all ? all[k] : null;
    },
    setProperty: function (k, v) {
      real.setProperty(k, v);
      if (all) all[k] = String(v);
      return REQ.props;
    },
  };
  return REQ.props;
}

function ensureReady_() {
  if (!props_().getProperty('CODE_SECRET')) {
    fail_('Aplikasi absensi belum di-setup. Trainer perlu menjalankan menu Absensi Training → Setup awal di Google Sheet.');
  }
}

function requireCode_() { return props_().getProperty('REQUIRE_CODE') !== '0'; }

/** Kode 4 angka yang berganti tiap hari, diturunkan dari rahasia acak milik script. */
function dailyCode_(date) {
  const secret = props_().getProperty('CODE_SECRET');
  if (!secret) fail_('Aplikasi absensi belum di-setup.');
  const sig = Utilities.computeHmacSha256Signature('absensi:' + date, secret);
  const n = (((sig[0] & 255) << 16) | ((sig[1] & 255) << 8) | (sig[2] & 255)) >>> 0;
  return String(n % 10000).padStart(4, '0');
}

function withLock_(fn) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) fail_('Server sedang ramai. Tunggu beberapa detik lalu coba lagi.');
  try {
    const result = fn();
    commitDirty_();
    return result;
  } finally {
    lock.releaseLock();
  }
}

function passHash_(pw) {
  return hash_((props_().getProperty('CODE_SECRET') || '') + ':' + pw);
}

function hash_(s) {
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s, Utilities.Charset.UTF_8);
  return bytes.map(function (b) { return ((b + 256) % 256).toString(16).padStart(2, '0'); }).join('');
}

function newId_(prefix) {
  return prefix + Utilities.getUuid().replace(/-/g, '').slice(0, 12).toUpperCase();
}

function today_() { return Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd'); }

function isDate_(s) { return /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')); }

function dateLabel_(ymd) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  if (!m) return ymd;
  const y = +m[1], mo = +m[2], d = +m[3];
  const dow = new Date(Date.UTC(y, mo - 1, d)).getUTCDay();
  return HARI[dow] + ', ' + d + ' ' + BULAN[mo - 1] + ' ' + y;
}

function str_(v, tz, pattern) {
  if (v instanceof Date) return Utilities.formatDate(v, tz || TZ, pattern || 'yyyy-MM-dd');
  if (v === null || v === undefined) return '';
  return String(v).trim();
}

function bool_(v) {
  if (v === true) return true;
  return /^(true|ya|yes|1|aktif)$/i.test(String(v).trim());
}

function clean_(v, max) {
  return String(v === null || v === undefined ? '' : v)
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

/** Nama folder tampilan materi: satu baris, tanpa garis miring, maksimal 60 huruf. */
function cleanFolder_(v) {
  return clean_(String(v === null || v === undefined ? '' : v).replace(/[\\/]+/g, ' '), 60);
}

function maskEmail_(email) {
  const m = /^([^@]*)@(.*)$/.exec(email || '');
  if (!m) return '';
  return m[1].slice(0, 2) + '•••@' + m[2];
}

function maskPhone_(phone) {
  const d = String(phone || '');
  return d.length > 7 ? d.slice(0, 4) + '•••' + d.slice(-3) : d;
}

/** Samakan format no HP Indonesia: +62 812-… / 62812… / 812… → 0812… */
function normPhone_(v) {
  let d = String(v || '').replace(/\D/g, '');
  if (d.indexOf('62') === 0) d = '0' + d.slice(2);
  else if (d.indexOf('8') === 0) d = '0' + d;
  return d;
}

/** No HP yang terlanjur jadi angka di sheet (nol depannya hilang) dikembalikan lagi. */
function phoneCell_(v) {
  if (typeof v === 'number') return normPhone_(String(v));
  return str_(v);
}

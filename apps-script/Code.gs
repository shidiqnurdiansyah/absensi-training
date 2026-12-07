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
const API_VERSION = 4;
const MAX_PHOTO_MB = 4;
const MAX_UPLOAD_MB = 20;
const SESSION_SECONDS = 6 * 60 * 60;

const SHEET = { PESERTA: 'Peserta', ABSENSI: 'Absensi', TRAINING: 'Training', MATERI: 'Materi' };

const HEADERS = {
  Peserta: ['ID Peserta', 'Waktu Daftar', 'Nama Lengkap', 'Email', 'No HP', 'Kantor Asal', 'ID Training', 'Nama Training'],
  Absensi: ['Tanggal', 'ID Peserta', 'Nama Lengkap', 'ID Training', 'Nama Training', 'Check-in', 'Check-out', 'Check-in oleh', 'Check-out oleh'],
  Training: ['ID Training', 'Nama Training', 'Tanggal Mulai', 'Tanggal Selesai', 'Aktif', 'Status', 'Catatan', 'Link Report'],
  Materi: ['ID Materi', 'Waktu Upload', 'ID Training', 'Judul', 'Kategori', 'Keterangan', 'Jenis', 'Nama File', 'Tipe File', 'Ukuran (byte)', 'ID File Drive', 'Link', 'Bisa Diunduh Peserta'],
};

const KATEGORI = ['Materi', 'Modul lab', 'Tugas', 'Referensi', 'Foto kegiatan', 'Dokumen internal'];
const FOTO = 'Foto kegiatan';

// Kolom yang ditambahkan di versi baru: dibuat otomatis di sheet lama.
const OPTIONAL_HEADERS = { Training: ['Status', 'Catatan', 'Link Report'] };

const STATUS_BERJALAN = 'Berjalan';
const STATUS_SELESAI = 'Selesai';
const ROLE_ADMIN = 'Admin';
const ROLE_TRAINER = 'Trainer';

const HARI = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
const BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];

const BY_PARTICIPANT = 'Peserta (QR)';
const BY_TRAINER = 'Trainer';
const SESSION_EXPIRED = 'Sesi admin berakhir. Masuk lagi dengan username dan password.';
const DRIVE_ROOT_NAME = 'Absensi Training - File Training'; // nama lama, diganti saat dirapikan
const HOME_FOLDER_NAME = 'Absensi Training';
const FILES_FOLDER_NAME = 'File Training';
const UMUM_FOLDER_NAME = 'Umum (semua training)';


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

  // Dashboard trainer
  adminLogin:  function (r) { return adminLogin_(r.username, r.password); },
  adminLogout: function (r) { return adminLogout_(r.token); },
  dashboard:   function (r) { return dashboard_(r.date, requireAdmin_(r.token)); },
  addTraining: function (r) { requireAdmin_(r.token); return addTraining_(r.form); },
  setTrainingActive: function (r) { requireAdmin_(r.token); return setTrainingStatus_(r.id, r.active ? STATUS_BERJALAN : STATUS_SELESAI); },
  setTrainingStatus: function (r) { requireAdmin_(r.token); return setTrainingStatus_(r.id, r.status); },
  saveTrainingNotes: function (r) { requireAdmin_(r.token); return saveTrainingNotes_(r.id, r.notes); },
  setRequireCode:    function (r) { requireAdmin_(r.token); return setRequireCode_(r.on); },
  mark:        function (r) { return adminMark_(r.pid, r.type, requireAdmin_(r.token)); },
  upload:      function (r) { requireAdmin_(r.token); return upload_(r); },
  addLink:     function (r) { requireAdmin_(r.token); return addLink_(r); },
  setMaterialVisible: function (r) { requireAdmin_(r.token); return setMaterialVisible_(r.id, r.visible); },
  deleteMaterial:     function (r) { requireAdmin_(r.token); return deleteMaterial_(r.id); },
  syncDrive:   function (r) { requireAdmin_(r.token); return syncDrive_(); },
  report:      function (r) { requireAdmin_(r.token); return report_(r.trainingId); },
  photo:       function (r) { requireAdmin_(r.token); return photo_(r.id); },
  reportDoc:   function (r) { return reportDoc_(r.trainingId, requireAdmin_(r.token)); },

  // Akun trainer
  accounts:    function (r) { requireRole_(requireAdmin_(r.token), ROLE_ADMIN); return listAccounts_(); },
  addAccount:  function (r) { requireRole_(requireAdmin_(r.token), ROLE_ADMIN); return addAccount_(r.form); },
  resetAccountPassword: function (r) { requireRole_(requireAdmin_(r.token), ROLE_ADMIN); return resetAccountPassword_(r.username, r.password); },
  deleteAccount: function (r) { return deleteAccount_(r.username, requireRole_(requireAdmin_(r.token), ROLE_ADMIN)); },
  changeMyPassword: function (r) { return changeMyPassword_(requireAdmin_(r.token), r.oldPassword, r.newPassword); },
};

function doPost(e) {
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
  promptAccount_(SpreadsheetApp.getUi(), false);
}

/** Nama lama menu, tetap ada supaya menu di sheet yang belum dimuat ulang tidak error. */
function gantiPasswordAdmin() {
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
        id: m.id, title: m.title, category: m.category, description: m.description, kind: m.kind,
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

function listAccounts_() { return accounts_().map(publicAccount_); }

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
  let folderUrl = '';
  try { folderUrl = rootFolder_().getUrl(); } catch (err) { folderUrl = ''; }
  return {
    me: { username: sess.u, name: sess.name, role: sess.role },
    today: today,
    todayLabel: dateLabel_(today),
    date: d,
    dateLabel: dateLabel_(d),
    code: dailyCode_(today),
    requireCode: requireCode_(),
    sheetUrl: ss_().getUrl(),
    driveFolderUrl: folderUrl,
    maxUploadMb: MAX_UPLOAD_MB,
    categories: KATEGORI,
    serverTime: Utilities.formatDate(new Date(), TZ, 'HH:mm'),
    trainings: trainings_().map(function (t) {
      return { id: t.id, name: t.name, start: t.start, end: t.end, active: t.active, status: t.status, reportUrl: t.reportUrl };
    }),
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
    const row = appendRow_(table, { 'ID Training': id, 'Nama Training': name, 'Tanggal Mulai': start, 'Tanggal Selesai': end, 'Aktif': true, 'Status': STATUS_BERJALAN });
    table.sheet.getRange(row, table.col['Aktif'] + 1).insertCheckboxes().setValue(true);
    return { id: id, name: name, start: start, end: end, active: true, status: STATUS_BERJALAN };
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
    const t = trainingMap_()[p.trainingId] || { id: p.trainingId, name: p.trainingName };
    return mark_(p, t, today_(), type, BY_TRAINER + ': ' + sess.u);
  });
}


/* =================================================================
 * Admin: materi dan file
 * ================================================================= */

function upload_(r) {
  const meta = materialMeta_(r);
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

function addLink_(r) {
  const meta = materialMeta_(r);
  const url = clean_(r.url, 1000);
  if (!/^https?:\/\/[^\s]+\.[^\s]+/i.test(url)) fail_('Link belum benar. Salin link lengkap yang diawali https://');
  if (!meta.title) fail_('Isi judul untuk link ini.');
  return {
    material: withLock_(function () {
      return addMaterialRow_(meta, { kind: 'Link', fileName: '', mimeType: '', size: 0, driveId: '', link: url });
    }),
  };
}

function setMaterialVisible_(id, visible) {
  return withLock_(function () {
    const table = readTable_(SHEET.MATERI);
    const row = table.rows.filter(function (r) { return str_(r['ID Materi']) === String(id); })[0];
    if (!row) fail_('Materi tidak ditemukan. Muat ulang dashboard.');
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

function deleteMaterial_(id) {
  return withLock_(function () {
    const table = readTable_(SHEET.MATERI);
    const row = table.rows.filter(function (r) { return str_(r['ID Materi']) === String(id); })[0];
    if (!row) fail_('Materi tidak ditemukan. Muat ulang dashboard.');
    const driveId = str_(row['ID File Drive']);
    let trashed = false;
    if (driveId) {
      try { DriveApp.getFileById(driveId).setTrashed(true); trashed = true; } catch (err) { trashed = false; }
    }
    table.sheet.deleteRow(row._row);
    return { id: String(id), trashed: trashed };
  });
}

/** Menambahkan file yang ditaruh langsung di folder Drive (misalnya file besar) ke daftar materi. */
function syncDrive_() {
  const root = rootFolder_();
  const tmap = trainingMap_();
  const known = {};
  materials_().forEach(function (m) { if (m.driveId) known[m.driveId] = true; });
  const found = [];
  const collect = function (folder, trainingId) {
    const files = folder.getFiles();
    while (files.hasNext()) {
      const f = files.next();
      if (!f.isTrashed() && !known[f.getId()]) found.push({ file: f, trainingId: trainingId });
    }
  };
  collect(root, '');
  const folders = root.getFolders();
  while (folders.hasNext()) {
    const sub = folders.next();
    const m = /^(\S+) - /.exec(sub.getName());
    const tid = m && tmap[m[1]] ? m[1] : '';
    collect(sub, tid);
  }
  if (!found.length) return { added: 0 };
  return withLock_(function () {
    found.forEach(function (x) {
      const f = x.file;
      const title = f.getName().replace(/\.[^.]+$/, '');
      addMaterialRow_(
        { trainingId: x.trainingId, title: title, category: 'Materi', description: '', visible: false },
        { kind: 'File', fileName: f.getName(), mimeType: f.getMimeType(), size: f.getSize(), driveId: f.getId(), link: f.getUrl() }
      );
    });
    return { added: found.length };
  });
}

function materialMeta_(r) {
  const trainingId = clean_(r.trainingId, 40);
  if (trainingId && !trainingMap_()[trainingId]) fail_('Training untuk materi ini tidak ditemukan. Muat ulang dashboard.');
  let category = clean_(r.category, 40);
  if (KATEGORI.indexOf(category) < 0) category = KATEGORI[0];
  const fallbackTitle = clean_(r.fileName, 200).replace(/\.[^.]+$/, '');
  return {
    trainingId: trainingId,
    title: clean_(r.title, 150) || fallbackTitle,
    category: category,
    description: clean_(r.description, 300),
    visible: !!r.visible && category !== 'Dokumen internal',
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
    'Bisa Diunduh Peserta': !!meta.visible,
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
        trainingId: str_(r['ID Training']), title: str_(r['Judul']), category: str_(r['Kategori']) || KATEGORI[0],
        description: str_(r['Keterangan']), visible: bool_(r['Bisa Diunduh Peserta']),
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
    category: meta.category,
    description: meta.description,
    visible: !!meta.visible,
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

function readTable_(name) {
  const sh = sheet_(name);
  const values = sh.getDataRange().getValues();
  const header = (values[0] || []).map(function (h) { return String(h).trim(); });
  const col = {};
  header.forEach(function (h, i) { if (h && !(h in col)) col[h] = i; });
  const optional = OPTIONAL_HEADERS[name] || [];
  let last = header.length;
  while (last > 0 && !header[last - 1]) last--;
  optional.forEach(function (h) {
    if (!(h in col)) {
      sh.getRange(1, last + 1).setValue(h).setFontWeight('bold');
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
  return { sheet: sh, col: col, rows: rows, tz: ss_().getSpreadsheetTimeZone() };
}

function appendRow_(table, obj) {
  const width = Math.max.apply(null, Object.keys(table.col).map(function (k) { return table.col[k]; })) + 1;
  const row = [];
  for (let i = 0; i < width; i++) row.push('');
  Object.keys(obj).forEach(function (k) { row[table.col[k]] = cellValue_(obj[k]); });
  table.sheet.appendRow(row);
  return table.sheet.getLastRow();
}

function setCell_(table, rowNum, key, value) {
  table.sheet.getRange(rowNum, table.col[key] + 1).setValue(cellValue_(value));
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

function ss_() { return SpreadsheetApp.getActiveSpreadsheet(); }

function sheet_(name) {
  let sh = ss_().getSheetByName(name);
  if (!sh && name === SHEET.MATERI) {
    // Sheet Materi ditambahkan di versi 2: buat otomatis kalau belum ada.
    ensureSheets_(ss_());
    sh = ss_().getSheetByName(name);
  }
  if (!sh) fail_('Sheet "' + name + '" tidak ditemukan. Jalankan menu Absensi Training → Setup awal di Google Sheet.');
  return sh;
}


/* =================================================================
 * Utilitas
 * ================================================================= */

function api_(fn) {
  try {
    return { ok: true, data: fn() };
  } catch (err) {
    console.error(err && err.stack ? err.stack : err);
    return { ok: false, error: String((err && err.message) || err) };
  }
}

function fail_(msg) { throw new Error(msg); }

function props_() { return PropertiesService.getScriptProperties(); }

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
    SpreadsheetApp.flush();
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

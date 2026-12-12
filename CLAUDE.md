# CLAUDE.md

Panduan untuk Claude (dan developer lain) saat bekerja di repo ini. Penjelasan untuk pengguna ada di `README.md`.

## Gambaran singkat

Web absensi dan pusat materi training. Dua bagian, tanpa build step dan tanpa dependency:

- **Frontend statis** di GitHub Pages: `index.html` (peserta, dibuka dari HP) dan `admin.html` (dashboard trainer). JavaScript biasa (ES5-style, IIFE, `var`), tanpa framework dan tanpa bundler.
- **Backend** `apps-script/Code.gs`: satu file Google Apps Script yang ditempel manual ke editor Apps Script dan di-deploy sebagai Web app. Data di Google Sheet (satu sheet per tabel), file di Google Drive.

Alur: browser → `assets/api.js` (POST JSON `{ action, ... }`) → `doPost` → `ROUTES[action]` di `Code.gs` → jawaban `{ ok: true, data }` atau `{ ok: false, error }`.

## Peta file

| File | Isi |
| --- | --- |
| `assets/config.js` | URL web app Apps Script dan nama aplikasi. Satu-satunya file yang diubah saat deploy. |
| `assets/api.js` | Pemanggil API dan helper DOM bersama (`App.$`, `App.el`). |
| `assets/peserta.js`, `kuis.js`, `evaluasi.js` | Halaman peserta: absen, materi, kuis, evaluasi, sertifikat. |
| `assets/admin.js` | Dashboard inti (`window.AdminApp`): login, kelas, daftar hadir, materi, kontak, training, report, akun. |
| `assets/kuis-admin.js`, `evaluasi-admin.js`, `sertifikat-admin.js` | Menu tambahan dashboard; memakai `window.AdminApp`. |
| `assets/topology.js` | Latar animasi topologi jaringan. |
| `assets/qrcode.js` | Library pihak ketiga (MIT). Jangan diubah. |
| `apps-script/Code.gs` | Seluruh backend: routing, auth, absensi, materi, kuis, evaluasi, sertifikat, cache. |
| `tests/` | Test otomatis (Node, tanpa dependency). |

## Aturan penting

- **Bahasa**: semua teks UI, pesan error, komentar, dan dokumentasi dalam Bahasa Indonesia yang santai dan jelas, sama seperti yang sudah ada.
- **Tanpa dependency dan tanpa build**: jangan tambah npm package, framework, atau bundler ke frontend/backend. Test cukup pakai `node:test` bawaan.
- **Keamanan dicek di server**: setiap aksi yang mengubah data harus lewat `requireAdmin_`, `requireTraining_`, `requireSet_`, `canEditMaterial_`, dsb. di `Code.gs`. Menyembunyikan tombol di dashboard saja tidak cukup.
- **Kunci jawaban kuis tidak boleh dikirim ke HP peserta** sebelum peserta menjawab. Penilaian (`quizAnswer_`) tetap di server.
- **Isian pengguna ke Sheet** selalu lewat `cellValue_` / `appendRow_` / `updateRow_` supaya teks diawali `=` tidak jadi rumus. Rapikan input dengan `clean_` / `cleanText_`.
- **Data pribadi**: tampilkan email/HP peserta dengan `maskEmail_` / `maskPhone_` di tempat publik.
- **Link Google Sheet dan folder Drive** hanya dikirim ke Admin.
- **Kolom sheet baru** ditambahkan lewat `HEADERS` / `OPTIONAL_HEADERS`, jangan mengubah urutan kolom lama (sheet milik pengguna yang sudah berjalan harus tetap jalan).
- **Cache**: baca sheet lewat `sheetValues_` / `readTable_`; setelah menulis, pastikan `markDirty_` + `commitDirty_` terpanggil supaya cache ikut diperbarui.
- **Waktu**: zona waktu `Asia/Jakarta` (`TZ`); tanggal disimpan sebagai `yyyy-MM-dd`.
- Fungsi privat Apps Script diakhiri `_` (tidak bisa dipanggil langsung dari luar). Fungsi menu tanpa `_`.

## Test

```bash
npm test
```

- `tests/code.test.js`: fungsi murni di `Code.gs` (validasi, kunci jawaban, nomor sertifikat, tanggal, dsb.). `tests/load-code.js` memuat `Code.gs` di Node dengan tiruan `Utilities`, `PropertiesService`, `CacheService`.
- `tests/frontend.test.js`: sintaks semua file JS, file yang dirujuk HTML benar-benar ada, dan `config.js` berisi URL `/exec`.
- Test juga jalan otomatis di GitHub Actions (`.github/workflows/test.yml`) setiap push ke `main` dan setiap pull request.
- Saat menambah atau mengubah fungsi murni di `Code.gs`, tambahkan test-nya di `tests/code.test.js` (daftarkan namanya di `loadCode([...])`). Fungsi yang menyentuh Sheet/Drive belum dites otomatis; uji manual di Apps Script.

## Deploy

- **Frontend**: merge ke `main` → GitHub Pages memperbarui situs dalam 1–2 menit.
- **Backend**: perubahan `Code.gs` **tidak** ikut otomatis. Salin isi file ke editor Apps Script, simpan, lalu **Deploy → Manage deployments → Edit → New version → Deploy**. URL `/exec` tetap sama.
- Kalau perubahan backend butuh izin Google baru (layanan baru), jalankan menu **Absensi Training → Setup awal** di Google Sheet dulu sebelum deploy.
- Naikkan `API_VERSION` di `Code.gs` saat backend berubah. Nilainya terlihat dengan membuka URL `/exec` di browser, jadi mudah memastikan versi yang ter-deploy sudah yang terbaru.
- Perbarui `README.md` setiap ada fitur atau langkah setup yang berubah.

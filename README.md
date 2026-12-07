# Absensi Training

Web absensi dan pusat materi untuk training. Peserta scan QR di kelas, daftar sekali, lalu check-in dan check-out setiap hari dari HP. Di halaman yang sama mereka bisa mengunduh materi. Trainer memantau kehadiran, mengelola buku kontak peserta, dan mengunggah file dari satu dashboard.

- **Halaman peserta** (`index.html`): tab Absen (check-in/check-out dengan kode harian, deretan hari training), Materi (unduh file, saring per kategori), dan Profil.
- **Dashboard trainer** (`admin.html`): login dengan username, menu sidebar untuk Kelas hari ini (kursi peserta yang bisa diklik untuk detail, QR, mode proyektor), Daftar hadir (saring status, absen manual, riwayat per tanggal), Materi & file, Buku kontak, Training (status Berjalan/Selesai), Report (rekap hadir, foto kegiatan, catatan; cetak/PDF atau Google Docs), dan Akun (beberapa akun trainer).

## Cara kerja

```
HP peserta / laptop trainer
        │
        ▼
GitHub Pages  ──fetch──▶  Google Apps Script (API)  ──▶  Google Sheet  (Peserta, Absensi, Training, Materi)
(index.html, admin.html)                              └─▶  Google Drive  (file materi)
```

Tampilan di-hosting gratis di GitHub Pages. Data dan file tetap di akun Google-mu: Google Sheet sebagai database, Google Drive sebagai penyimpanan file.

## Struktur

```
index.html            halaman peserta
admin.html            dashboard trainer
assets/config.js      ← isi URL Apps Script di sini
assets/api.js         penghubung ke Apps Script
assets/peserta.js     logika halaman peserta
assets/admin.js       logika dashboard
assets/style.css      tampilan
assets/qrcode.js      pembuat QR (MIT, Kazuhiko Arase)
apps-script/Code.gs   backend, ditempel ke Google Apps Script
```

## Setup

### 1. Backend di Google (sekitar 5 menit)

1. Buka [sheets.new](https://sheets.new), beri nama misalnya **Absensi Training**.
2. Pilih **Extensions → Apps Script**. Hapus isi `Code.gs`, lalu tempel isi file [`apps-script/Code.gs`](apps-script/Code.gs). Simpan (Ctrl+S).
3. Kembali ke Google Sheet dan muat ulang halamannya. Pilih menu **Absensi Training → Setup awal**.
   - Google akan minta izin ke Sheet dan Drive. Karena script ini buatanmu sendiri dan belum diverifikasi Google, pilih akunmu → **Advanced** → **Go to (nama project)**.
   - Buat **akun admin**: username, lalu password minimal 8 karakter.
   - Setup juga merapikan Google Drive: Sheet ini dan folder **File Training** ditaruh dalam satu folder **Absensi Training**. Kalau nanti berantakan lagi, pakai menu **Absensi Training → Rapikan folder Drive**.
4. Di Apps Script klik **Deploy → New deployment → ⚙ → Web app**:
   - Execute as: **Me**
   - Who has access: **Anyone**
5. Klik **Deploy**, lalu salin **Web app URL** yang berakhiran `/exec`.

### 2. Frontend di GitHub (sekitar 5 menit)

1. Buat repository baru di GitHub, misalnya `absensi-training`. Untuk akun GitHub gratis, repo harus **Public** supaya GitHub Pages aktif. Kodenya aman dipublikasikan karena password dan kode harian tersimpan di Apps Script, bukan di repo.
2. Upload semua file repo ini (lewat **Add file → Upload files**, atau `git push`).
3. Edit `assets/config.js`, lalu ganti `TEMPEL_URL_WEB_APP_APPS_SCRIPT_DI_SINI` dengan URL `/exec` dari langkah 1.5. Commit.
4. Buka **Settings → Pages**. Di *Build and deployment* pilih **Deploy from a branch**, branch **main**, folder **/ (root)**, lalu simpan.
5. Tunggu 1–2 menit. Situsmu aktif di:
   - Peserta: `https://USERNAME.github.io/absensi-training/`
   - Dashboard: `https://USERNAME.github.io/absensi-training/admin.html`

### 3. Mulai pakai

1. Buka dashboard dan masuk dengan username dan password admin.
   Tambahkan akun co-trainer di menu **Akun** kalau perlu.
2. Di tab **Training**, tambahkan training yang sedang berjalan.
3. Di tab **Materi & file**, tarik file ke kotak unggah. Pilih training dan kategorinya, lalu tentukan apakah peserta boleh mengunduh.
4. Di kelas, tekan **Tampilkan di proyektor**. Peserta scan QR, daftar, check-in, dan bisa langsung mengunduh materi.

## Materi & file

- File yang diunggah lewat dashboard disimpan di Google Drive, di folder **Absensi Training → File Training**. Setiap training punya subfolder sendiri.
- Batas unggah lewat dashboard **20 MB per file**. Untuk file yang lebih besar (video, image lab, dan sejenisnya), taruh langsung di subfolder training di Google Drive, lalu tekan **Ambil dari folder Drive**. File yang diambil dengan cara ini awalnya hanya terlihat oleh trainer.
- Peserta hanya melihat materi dari training mereka sendiri, plus materi **Umum**.
- File yang dicentang **Bisa diunduh peserta** dibagikan di Drive sebagai "siapa pun yang punya link bisa melihat". Link-nya hanya muncul untuk peserta terdaftar, tapi bisa diteruskan ke orang lain. Jangan centang file yang rahasia.
- Kategori **Dokumen internal** selalu hanya untuk trainer.
- Menghapus materi akan memindahkan file-nya ke Sampah Google Drive. File masih bisa dipulihkan selama 30 hari.

## Report training

Menu **Report** menyusun rekap untuk satu training: ringkasan kehadiran, tabel hadir Day-1 sampai hari terakhir, catatan trainer, foto kegiatan, dan daftar materi.

- **Cetak / simpan PDF** membuka dialog cetak browser. Pilih *Save as PDF* untuk menyimpan.
- **Buat Google Docs** membuat dokumen report di folder training di Google Drive, lengkap dengan tabel dan foto. Dokumen ini hanya bisa dibuka pemilik Drive, kecuali kamu membagikannya.
- Foto kegiatan diperkecil otomatis sebelum diunggah, dan secara bawaan tidak terlihat oleh peserta.

## Mengubah kode backend

Setelah mengedit `Code.gs` di Apps Script, pilih **Deploy → Manage deployments → ✏ Edit → Version: New version → Deploy**. URL `/exec` tetap sama, jadi `config.js` tidak perlu diubah.

## Catatan keamanan

- Password admin disimpan sebagai hash di Script Properties. Sesi dashboard berlaku 6 jam sejak terakhir dipakai. Setelah 30 kali password salah, login dikunci 15 menit.
- Kode kehadiran 4 angka berganti setiap hari. Kode ini mencegah titip absen dari luar kelas, dan bisa dimatikan di dashboard.
- Semua isian peserta disimpan sebagai teks di Google Sheet, sehingga isian yang diawali `=` tidak dijalankan sebagai rumus.
- Setiap trainer bisa mengganti password sendiri di menu **Akun**. Admin bisa menambah, mereset, dan menghapus akun. Kalau lupa password Admin, gunakan menu **Absensi Training → Atur akun admin** di Google Sheet.
- Data akun (hash password) disimpan di Script Properties, tidak terlihat di Google Sheet.

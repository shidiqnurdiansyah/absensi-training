# Absensi Training

Web absensi dan pusat materi untuk training. Peserta scan QR di kelas, daftar sekali, lalu check-in dan check-out setiap hari dari HP. Di halaman yang sama mereka bisa mengunduh materi. Trainer memantau kehadiran, mengelola buku kontak peserta, dan mengunggah file dari satu dashboard.

- **Halaman peserta** (`index.html`): tab Absen (check-in/check-out dengan kode harian, deretan hari training), Materi (unduh file per folder seperti "Hari 1", "Hari 2", saring per kategori), dan Profil.
- **Dashboard trainer** (`admin.html`): login dengan username, menu sidebar untuk Kelas hari ini (kursi peserta yang bisa diklik untuk detail, QR, mode proyektor), Daftar hadir (saring status, absen manual, riwayat per tanggal), Materi & file, Buku kontak, Training (status Berjalan/Selesai), Kuis (pre-test dan post-test live), Report (rekap hadir, nilai pre/post, foto kegiatan, catatan; cetak/PDF atau Google Docs), dan Akun (beberapa akun trainer).

## Cara kerja

```
HP peserta / laptop trainer
        │
        ▼
GitHub Pages  ──fetch──▶  Google Apps Script (API)  ──▶  Google Sheet  (Peserta, Absensi, Training, Materi, Soal, Kuis, Hasil Kuis, Jawaban Kuis)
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
assets/kuis-admin.js  menu Kuis di dashboard: bank soal, sesi, layar proyektor
assets/kuis.js        kuis di HP peserta
assets/evaluasi.js    evaluasi pelatihan dan unduh sertifikat di HP peserta
assets/evaluasi-admin.js    menu Evaluasi di dashboard: buka/tutup, hasil, kuesioner
assets/sertifikat-admin.js  sertifikat di dashboard: template, terbitkan, tarik
assets/topology.js    latar topologi jaringan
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
- **Folder materi**: isi kolom **Folder** saat mengunggah (misalnya `Hari 1`, `Hari 2`). Di HP peserta, materi tampil per folder yang bisa dibuka-tutup, diurutkan alami (Hari 2 sebelum Hari 10). Materi tanpa folder masuk ke **Lainnya**. Kalau tidak ada satu pun materi yang punya folder, tampilan peserta tetap per kategori seperti sebelumnya.
- Untuk merapikan materi yang sudah ada: centang beberapa materi di tabel, tekan **Pindahkan ke folder**, lalu ketik nama foldernya. Kosongkan nama untuk mengeluarkan dari folder. Tabel juga bisa disaring per folder.
- File besar yang ditaruh di subfolder di dalam folder training di Google Drive (misalnya `Hari 3`) otomatis masuk ke folder dengan nama yang sama saat menekan **Ambil dari folder Drive**.
- File yang dicentang **Bisa diunduh peserta** dibagikan di Drive sebagai "siapa pun yang punya link bisa melihat". Link-nya hanya muncul untuk peserta terdaftar, tapi bisa diteruskan ke orang lain. Jangan centang file yang rahasia.
- Kategori **Dokumen internal** selalu hanya untuk trainer.
- Menghapus materi akan memindahkan file-nya ke Sampah Google Drive. File masih bisa dipulihkan selama 30 hari.

## Report training

Menu **Report** menyusun rekap untuk satu training: ringkasan kehadiran, tabel hadir Day-1 sampai hari terakhir, catatan trainer, foto kegiatan, dan daftar materi.

- **Cetak / simpan PDF** membuka dialog cetak browser. Pilih *Save as PDF* untuk menyimpan.
- **Buat Google Docs** membuat dokumen report di folder training di Google Drive, lengkap dengan tabel dan foto. Dokumen ini hanya bisa dibuka pemilik Drive, kecuali kamu membagikannya.
- Foto kegiatan diperkecil otomatis sebelum diunggah, dan secara bawaan tidak terlihat oleh peserta.

## Kuis pre-test dan post-test

Menu **Kuis** menjalankan kuis live ala Quizizz. Peserta menjawab dari HP dengan tempo masing-masing; setiap soal punya timer, jawaban benar yang lebih cepat dapat poin lebih besar, dan jawaban benar berturut-turut dapat bonus.

1. **Isi bank soal.** Soal dikelompokkan per *set*, misalnya `CCNA - Pre-test` dan `CCNA - Post-test`. Jenisnya pilihan ganda, Benar/Salah, dan jawaban lebih dari satu; setiap soal boleh memakai gambar. Ada tiga cara mengisi:
   - **Tambah soal** di dashboard (form per soal, termasuk unggah gambar ke folder *Gambar soal* di Drive).
   - **Tempel banyak soal** dengan format berikut. Pratinjau menandai soal yang salah tulis sebelum disimpan.
     ```
     Perintah untuk melihat tabel routing adalah…
     A. show ip route
     B. show vlan
     C. show running-config
     ANSWER: A

     Pilih dua protokol routing link-state.
     A. OSPF
     B. RIP
     C. IS-IS
     ANSWER: A, C

     OSPF memakai algoritma Dijkstra.
     ANSWER: Benar
     WAKTU: 20
     PEMBAHASAN: Dijkstra dipakai untuk menghitung shortest path tree.
     ```
   - **Langsung di sheet Soal.** Isi kolom Set, Tipe, Pertanyaan, Pilihan A–E, dan Kunci (`B`, `A, C`, atau `Benar`/`Salah`). ID soal diisi otomatis saat dashboard membuka bank soal.
   Baris output CLI di pertanyaan (misalnya `R1# show ip route` atau kolom tabel) otomatis tampil dengan huruf monospace.
2. **Buka sesi.** Pilih training di atas, jenis (Pre-test/Post-test), set soal, waktu per soal, lalu **Buka sesi**. Layar proyektor menampilkan QR dan nama peserta yang sudah gabung.
3. **Peserta gabung** dari halaman peserta: kartu kuis muncul di tab Absen, lalu tekan **Gabung**.
4. **Mulai kuis** dari layar proyektor. Peserta mengetuk pilihan untuk memilih (masih bisa diganti), lalu menekan **Kirim jawaban**. Kalau waktu habis sebelum dikirim, pilihan terakhir tetap ikut dinilai. Selama kuis berjalan, proyektor menampilkan papan peringkat live. **Akhiri kuis** menampilkan podium dan analisis per soal (persen benar dan jawaban salah yang paling sering dipilih).
5. Nilai (0–100) masuk ke sheet **Hasil Kuis**, dan Report training menampilkan perbandingan pre-test dan post-test per peserta.

Set soal punya pemilik (kolom **Pemilik** di sheet Soal). Trainer hanya melihat, mengubah, dan memakai set buatannya sendiri; Admin melihat semua set dan bisa mengganti pemiliknya di bank soal. Set yang diketik langsung di sheet tanpa pemilik hanya terlihat oleh Admin.

Kunci jawaban tidak pernah dikirim ke HP peserta sebelum mereka menjawab, dan penilaian dilakukan di server. Opsi **Tampilkan jawaban benar** mengatur apakah peserta melihat kunci dan pembahasan setelah menjawab.

## Evaluasi pelatihan

Menu **Evaluasi & sertifikat** di dashboard:

1. **Buka evaluasi** di hari terakhir, setelah post-test. Kartu evaluasi langsung muncul di tab Absen di HP peserta.
2. Peserta mengisi kuesioner (sekitar 3 menit). Jawaban tercatat dengan nama peserta di sheet **Evaluasi** (per jawaban) dan **Evaluasi Peserta** (satu baris per peserta).
3. Dashboard menampilkan rata-rata per bagian (Materi, Trainer, Fasilitas, Umum), sebaran jawaban 1–5 per pertanyaan, dan semua masukan tertulis. Ringkasannya ikut masuk ke Report training.

Kuesioner standar (13 pertanyaan) dibuat otomatis di sheet **Evaluasi Pertanyaan**. Ubah, tambah, atau sembunyikan pertanyaan dari dashboard (**Pertanyaan evaluasi**) atau langsung di sheet itu. Jenis jawaban: skala 1–5, pilihan, atau isian teks.

## Sertifikat otomatis

Sertifikat dibuat dari template Google Slides milik training center, lalu disimpan sebagai PDF di folder training (`File Training/<training>/Sertifikat`). Peserta bisa mengunduh sertifikatnya kalau dua syarat terpenuhi: **sertifikat sudah diterbitkan trainer** dan **peserta sudah mengisi evaluasi**.

**Menyiapkan template (sekali saja, oleh Admin)**

1. Buka template sertifikat di Google Slides. Kalau masih file PowerPoint, unggah ke Google Drive, buka dengan Google Slides, lalu **File → Simpan sebagai Google Slide**.
2. Di tempat yang mau diisi data peserta, ketik tag berikut persis (huruf besar, dua kurung kurawal). Tag boleh diberi huruf, ukuran, dan warna apa pun; hasilnya mengikuti gaya itu.

   | Tag | Isi |
   | --- | --- |
   | `{{NAMA}}` | nama lengkap peserta (wajib ada) |
   | `{{INSTANSI}}` | kantor asal peserta |
   | `{{TRAINING}}` | nama training |
   | `{{TANGGAL}}` | tanggal pelaksanaan, misal 7–11 Desember 2026 |
   | `{{DURASI}}` | lama training dalam hari kerja, misal 5 hari |
   | `{{NOMOR}}` | nomor sertifikat |
   | `{{TANGGAL_TERBIT}}` | tanggal sertifikat diterbitkan |
   | `{{NILAI_PRE}}`, `{{NILAI_POST}}` | nilai pre-test dan post-test (tanda `-` kalau belum ada) |

3. Di dashboard, buka **Evaluasi & sertifikat → Atur template**, tempel link Google Slides, tekan **Periksa** untuk melihat tag yang terbaca, atur format nomor, lalu **Simpan pengaturan**. **Lihat contoh PDF** membuat contoh dengan data peserta pertama tanpa memakai nomor.

Format nomor bawaan `{URUT}/SERT/{BULAN}/{TAHUN}`, misalnya `001/SERT/XII/2026`. Pilihan lain: `{BULAN_ANGKA}` (12) dan `{KODE}` (ID training). Nomor urut dimulai dari 001 setiap tahun.

**Menerbitkan**

- Centang peserta di **Daftar sertifikat** (ada kolom kehadiran dan status evaluasi sebagai bahan pertimbangan), lalu **Terbitkan**. Satu sertifikat butuh beberapa detik; dashboard memprosesnya bertahap dan menampilkan progres, jadi biarkan halaman terbuka sampai selesai.
- Menerbitkan ulang memakai nomor yang sama dengan data peserta terbaru, misalnya setelah nama diperbaiki. **Tarik** membuang file PDF; nomornya tetap tercatat di sheet **Sertifikat**.
- File PDF tetap privat di Google Drive. Peserta mengunduhnya lewat halaman peserta, bukan lewat link Drive.

> Sertifikat memakai izin Google Slides. Setelah memperbarui `Code.gs` ke versi yang punya fitur ini, jalankan sekali menu **Absensi Training → Setup awal** di Google Sheet dan setujui izin yang diminta, **sebelum** deploy versi baru. Tanpa itu, web app tidak bisa berjalan.

## Akun dan hak akses trainer

- **Admin** bisa mengubah semua training, membuat training baru, mengelola akun, mengatur kuesioner evaluasi, template sertifikat, kode harian, dan ambil file dari folder Drive.
- Link **Buka Google Sheet**, **Buka folder Drive**, dan **Edit di Google Sheet** hanya muncul untuk Admin; server juga tidak mengirim alamatnya ke akun trainer.
- **Trainer** hanya bisa mengubah training yang ditugaskan kepadanya. Admin menugaskan trainer di menu **Training → Atur** (satu training boleh punya beberapa trainer); daftarnya tersimpan di kolom **Trainer** sheet Training sebagai username.
- Training lain tetap bisa dibuka trainer dalam mode **lihat saja**: daftar hadir, materi, kuis, evaluasi, sertifikat, dan report terlihat, tapi tombol perubahannya disembunyikan dan server menolak perubahan.
- **Materi umum** (semua training) boleh ditambah semua trainer, tapi hanya bisa diubah atau dihapus oleh pengunggahnya (kolom **Oleh** di sheet Materi) dan Admin.
- Akun trainer yang dihapus otomatis dilepas dari daftar trainer setiap training.

## Kecepatan dan cache

Setiap permintaan ke Google Apps Script butuh sekitar 1 detik sebelum script mulai bekerja, dan membaca Google Sheet menambah 0,5–1 detik per sheet. Supaya halaman lebih cepat, isi sheet yang sering dibaca disimpan sementara di cache Apps Script:

- Setiap kali dashboard atau halaman peserta menulis data, cache sheet itu langsung diganti, jadi data yang tampil selalu terbaru.
- Edit manual di Google Sheet juga langsung terbaca (lewat trigger `onEdit`). Kalau suatu edit tidak tertangkap, cache kedaluwarsa sendiri paling lama 5 menit.
- Bank soal di menu Kuis selalu dibaca langsung dari sheet saat dibuka atau menekan **Muat ulang**.

## Mengubah kode backend

Setelah mengedit `Code.gs` di Apps Script, pilih **Deploy → Manage deployments → ✏ Edit → Version: New version → Deploy**. URL `/exec` tetap sama, jadi `config.js` tidak perlu diubah.

## Catatan keamanan

- Password admin disimpan sebagai hash di Script Properties. Sesi dashboard berlaku 6 jam sejak terakhir dipakai. Setelah 30 kali password salah, login dikunci 15 menit.
- Kode kehadiran 4 angka berganti setiap hari. Kode ini mencegah titip absen dari luar kelas, dan bisa dimatikan di dashboard.
- Semua isian peserta disimpan sebagai teks di Google Sheet, sehingga isian yang diawali `=` tidak dijalankan sebagai rumus.
- Hak akses trainer diperiksa di server untuk setiap perubahan, bukan hanya disembunyikan di dashboard.
- Setiap trainer bisa mengganti password sendiri di menu **Akun**. Admin bisa menambah, mereset, dan menghapus akun. Kalau lupa password Admin, gunakan menu **Absensi Training → Atur akun admin** di Google Sheet.
- Data akun (hash password) disimpan di Script Properties, tidak terlihat di Google Sheet.

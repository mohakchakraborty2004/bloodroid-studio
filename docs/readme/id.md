# <img src="../../web/mark.svg" width="32" alt=""> Bloodroid Studio

Built with [orchestrator.inc](https://orchestrator.inc)

**Dukung proyek ini** · **[Buy Me a Coffee][coffee]** · **[Bergabunglah di Discord][discord]**

**Bahasa Indonesia** · [English][en] · **[Semua 21 bahasa][languages]**

Bloodroid Studio adalah IDE desktop untuk pengembangan aplikasi Android. Antarmuka Electron berjalan di dalam sandbox dan terhubung ke backend native yang ditulis dalam bahasa Blood.

Tanpa Android SDK sekalipun, Anda dapat menyunting berkas Java, Kotlin, dan XML, menelusuri perubahan yang belum disimpan, memeriksa hasil diagnostik, dan melihat pratinjau tata letak secara luring.

## Unduhan

| Platform | Unduhan | Cara memasang |
| --- | --- | --- |
| Ubuntu 24.04 / Debian 12, 13 · amd64 · **0.3.2** | [`bloodroid-studio_0.3.2_amd64.deb`][ubuntu]<br>96.3 MiB | Buka paket di [App Center][install]. Ubuntu akan memasang alat yang diperlukan untuk melakukan build proyek contoh Java secara luring.<br>Debian: `sudo apt install ./bloodroid-studio_0.3.2_amd64.deb` |
| macOS 13+ · Apple Silicon · **0.3.2** | [`Bloodroid-Studio-0.3.2-arm64.tar.xz`][mac-arm]<br>80.9 MiB | Ekstrak arsip, lalu seret **Bloodroid Studio.app** ke folder Applications. |
| macOS 13+ · Intel · **0.3.2** | [`Bloodroid-Studio-0.3.2-x64.tar.xz`][mac-intel]<br>89.6 MiB | Ekstrak arsip, lalu seret **Bloodroid Studio.app** ke folder Applications. |
| Windows · x64 · Portabel · **0.2.0** | [`Bloodroid-Studio-0.2.0-windows-x64.7z`][windows]<br>97.7 MiB | Ekstrak seluruh isi arsip ke folder lokal dengan jalur pendek yang hanya berisi karakter ASCII, misalnya `C:\Bloodroid`. Jalur proyek juga harus menggunakan karakter ASCII saja. Jalankan `Bloodroid Studio.exe`. |

[SHA256SUMS · 0.3.2][checksums] · [SHA256SUMS · Windows 0.2.0][win-checksums] · [Kode sumber (0.3.2 tar.gz)][source]

Perbarui secara manual melalui [GitHub Releases][releases]. Versi 0.3.2 untuk Ubuntu dan macOS mendukung penggunaan ulang tahap build terverifikasi, pencerminan layar perangkat, deployment yang lebih baik, navigasi kode, pratinjau Compose, dan commit Git lokal. Terminal Bash hanya tersedia di Linux. Windows tetap di versi 0.2.0 sampai build-nya mendukung mesin proyek besar yang baru.

**Versi pratinjau.** [Aplikasi macOS][mac] menggunakan tanda tangan ad hoc dan belum melalui proses notarisasi Apple. Gatekeeper mungkin memblokirnya. Versi Windows tidak ditandatangani dan baru diuji di Wine. Buka hanya versi yang Anda percayai.

![Penyuntingan tata letak XML Orbit dengan pratinjau langsung di sebelah kanan][workspace]

## Build lebih cepat · [Bloodroid Studio 0.3.2][release-032]

Aplikasi Kotlin dan Java dibangun lebih cepat di 0.3.2. Kotlin dikompilasi secara inkremental dalam pembantu build berumur pendek yang keluar saat build selesai, resource ditautkan dengan aapt2, file build Gradle dibaca secara native, dan aplikasi dengan beberapa modul dibangun tanpa Gradle.

| Pengukuran | 0.3.1 | 0.3.2 |
| --- | ---: | ---: |
| Aplikasi Kotlin: build ulang setelah kode diubah | 5.43 s | 4.03 s |
| Aplikasi Kotlin: build bersih | 5.41 s | 4.32 s |
| Aplikasi Kotlin: build pertama | 9.21 s | 8.39 s |
| Aplikasi Kotlin: build pertama tanpa arsip kelas kompiler | 9.21 s | 9.89 s |
| Aplikasi Java: build ulang setelah kode diubah | 1.37 s | 1.16 s |
| Aplikasi Kotlin: build ulang setelah XML diubah | 914 ms | 403 ms |
| Build tanpa perubahan | 99 ms | 13 ms |
| Puncak memori alat build (perubahan Kotlin) | 270 MiB | 246 MiB |
| Memori saat diam dengan proyek terbuka | 238.5 MiB | 238.7 MiB |
| Alat build yang tersisa di memori setelah build | Tidak ada | Tidak ada |

Build yang sama dengan batas 2 core CPU dan memori 4 GiB:

| Pengukuran | 0.3.1 | 0.3.2 |
| --- | ---: | ---: |
| Aplikasi Kotlin: build ulang setelah kode diubah | 5.72 s | 4.03 s |
| Aplikasi Kotlin: build bersih | 5.78 s | 4.38 s |
| Aplikasi Kotlin: build pertama | 10.40 s | 9.20 s |
| Aplikasi Kotlin: build pertama tanpa arsip kelas kompiler | 10.40 s | 10.59 s |
| Aplikasi Java: build ulang setelah kode diubah | 1.42 s | 1.23 s |
| Aplikasi Kotlin: build ulang setelah XML diubah | 904 ms | 405 ms |
| Build tanpa perubahan | 97 ms | 13 ms |
| Puncak memori alat build (perubahan Kotlin) | 284 MiB | 245 MiB |
| Memori saat diam dengan proyek terbuka | 238.9 MiB | 239.5 MiB |
| Alat build yang tersisa di memori setelah build | Tidak ada | Tidak ada |

Rata-rata lima putaran berselang-seling pada satu VM Linux empat core, dengan aplikasi contoh yang dibuat otomatis. Windows 0.2.0 tidak menyertakan perubahan ini. [Metode dan hasil][perf] · 2027-01-01

Setelah memperbarui Studio, JDK, atau Kotlin, arsip kelas kompiler tersedia kembali saat Setup memasang komponen. Tanpa arsip itu, build pertama proyek Kotlin baru lebih lambat. Pengukuran dilakukan pada aplikasi contoh kecil di Linux.

Juga baru: panel Logcat langsung, debugger native untuk Kotlin dan Java, serta deployment yang memeriksa apa yang terpasang dan hanya memasang sekali.

## Proyek besar · Bloodroid Studio 0.3.1

Proyek berukuran berapa pun kini dapat dibuka. Batas 10,000 file sudah dihapus. Studio menyimpan indeks ke disk, hanya membaca ulang file yang berubah, dan mengindeks di latar belakang selagi Anda terus mengedit.

| Pengukuran | 0.3.0 | 0.3.1 |
| --- | ---: | ---: |
| Proyek terbesar yang dapat dibuka | 10,000 file | Tanpa batas. Diuji dengan 100,000 file |
| Pengindeksan pertama Thunderbird for Android (8,695 file) | 14.2 s | 1.33 s |
| Memori pengindeksan untuk 22.8 MB XML resource | 6,375 MiB | 84 MiB |
| Pengindeksan pertama 100,000 file | Tidak bisa | 37 s · 104 MiB |
| Proses berikutnya pada 100,000 file yang tidak berubah | Tidak bisa | 0.43 s |

![Mengedit file Kotlin di proyek berisi 100,000 file selagi bilah status menampilkan pengindeksan yang sedang berjalan][indexing]

Diukur pada satu VM Linux empat inti. Proyek 100,000 file tersebut bersifat sintetis. Windows 0.2.0 tidak menyertakan mesin ini. [Metode dan hasil][perf]

## Tolok ukur kinerja · Bloodroid Studio 0.2.0

Kami menjalankan Bloodroid Studio 0.2.0 dan Android Studio Rabbit 3 (2026.2.3 Patch 1) secara bergantian di mesin virtual Ubuntu 24.04 x64 yang sama. Di setiap IDE, kami membuka Orbit, sebuah aplikasi Java kecil. Setiap nilai merupakan median dari tiga kali pengujian, kecuali ukuran setelah ekstraksi yang hanya diukur sekali.

| Metrik | Bloodroid Studio | Android Studio | Selisih dari Android Studio |
| --- | ---: | ---: | ---: |
| Waktu hingga editor Java siap (warm start) | 251.59 ms | 5,263.68 ms | −95.22% |
| Waktu hingga editor Java siap (cold start) | 304.60 ms | 6,802.78 ms | −95.52% |
| Penggunaan memori saat tidak aktif (PSS) | 252.15 MiB | 1,967.23 MiB | −87.18% |
| Penggunaan CPU saat kursor bergerak (% dari satu inti) | 5.416% | 64.577% | −91.61% |
| Ukuran setelah ekstraksi (hanya IDE) | 279.49 MB | 3,748.08 MB | −92.54% |
| Build bersih dengan Gradle | 1,018.43 ms | 1,018.78 ms | −0.03% |

Untuk pengujian cold start, kami menyetel ulang profil atau cache IDE dan mempertahankan cache sistem operasi. Ukuran setelah ekstraksi tidak mencakup SDK, Gradle, maupun proyek.

**Waktu build Gradle hampir sama.** Kami membuka satu IDE pada satu waktu, lalu menjalankan build luring yang sama dari luar IDE tanpa Android Gradle Plugin. Pengujian ini hanya mencakup satu proyek kecil. Hasilnya bisa berbeda untuk aplikasi yang lebih besar.

[Metode dan hasil][perf] · [Data mentah (JSON)][data] · [Verifikasi dan batasan][verification]

## Jalankan aplikasi pertama Anda

1. Pilih **New project** untuk membuat aplikasi pengatur waktu dengan Java atau Kotlin di folder kosong. Untuk bekerja di folder yang sudah ada, pilih **Open project**.
2. Buka **Manage tools** atau **Studio setup**. Pilih **Java & XML** atau **Kotlin & XML**, lalu periksa alat yang belum terpasang dan baca persyaratan SDK. ADB digunakan untuk menghubungkan perangkat. Proses build juga memerlukan [JDK dan Android SDK][setup].
3. Sunting `app/src/main/res/layout/activity_main.xml`. [Pratinjau][preview] hanya menunjukkan perkiraan tampilan di Android. Periksa hasilnya di perangkat.
4. Pilih **Build**. Percayai hanya proyek yang sudah Anda tinjau. Skrip build dapat menjalankan perintah dengan hak akses Anda. APK debug yang telah ditandatangani tersedia di `app/build/outputs/apk/debug/`.
5. Aktifkan debugging USB dan izinkan koneksi dari komputer tepercaya, atau jalankan perangkat virtual. Pilih perangkat tujuan, lalu pilih **Run**. Gunakan **Logcat** untuk melihat log atau **Debug** untuk menetapkan titik henti di kode Java.

[Pintasan editor][editor] · [Penyiapan USB][usb] · [Perangkat dan debugging][devices]

## Proyek yang didukung

- **Build langsung** menggunakan [alat build Blood][build] untuk proyek satu modul yang dibuat oleh Studio dan memakai skrip standar. Alat ini mendukung berkas JAR lokal yang berisi kelas serta [sebagian dependensi Maven Central][deps].
- Studio mengutamakan **Gradle** jika proyek menyertakan Gradle Wrapper. Untuk build khusus tanpa wrapper, pasang **Gradle compatibility**. Studio menjalankan `:app:assembleDebug` dan mencari APK debug di lokasi standar. Modul lain, varian produk (flavor), atau berkas keluaran yang namanya diubah mungkin memerlukan alur kerja Gradle tersendiri.

## Menjalankan build dan pengujian Studio

Di Linux x86-64, pasang Git, Node.js 22.12+, npm, Clang dan LLVM versi 18, GNU coreutils, awk, linker, serta alat build standar. Gunakan lingkungan desktop grafis yang dilengkapi pustaka Electron dan mendukung sandbox Chromium. Proses build akan mengambil [toolchain Anomaly Blood 0.0.30 dengan versi yang telah ditentukan][blood], kecuali jika `ANOMALY_BLOOD_ROOT` sudah mengarah ke salinan lokal versi tersebut.

```sh
npm ci
npm run build:native
npm run check:native
npm start
```

Setelah menutup Studio, jalankan pengujian dari direktori utama repositori.

```sh
npm test
npm run test:desktop
```

[Prasyarat pengujian][tests] · [Arsitektur dan pengemasan aplikasi desktop][desktop] · [Router native][router]

## Lisensi

Bloodroid Studio dilisensikan di bawah [Apache License 2.0][license]. Paket menyertakan [pemberitahuan pihak ketiga][notices]. Ingin membantu? Baca [panduan kontribusi][contributing].

[en]: ../../README.md
[languages]: ../languages.md
[install]: ../installer.md
[mac]: ../../packaging/macos/README.md
[workspace]: ../workspace.png
[indexing]: ../images/large-project/editing-while-indexing.png
[release-032]: https://github.com/mohakchakraborty2004/bloodroid-studio/releases/tag/v0.3.2
[perf]: ../../perf/README.md
[data]: ../../perf/orbit.json
[verification]: ../verification.md
[setup]: ../setup.md
[preview]: ../preview.md
[editor]: ../editor.md
[usb]: ../devices.md#connect-a-phone-over-usb
[devices]: ../devices.md
[build]: ../android-build.md
[deps]: ../dependencies.md
[blood]: https://github.com/anomalyco/blood/releases/tag/v0.0.30
[tests]: ../../tests/README.md
[desktop]: ../electron.md
[router]: ../../native/router.blood
[ubuntu]: https://github.com/mohakchakraborty2004/bloodroid-studio/releases/download/v0.3.2/bloodroid-studio_0.3.2_amd64.deb
[mac-arm]: https://github.com/mohakchakraborty2004/bloodroid-studio/releases/download/v0.3.2/Bloodroid-Studio-0.3.2-arm64.tar.xz
[mac-intel]: https://github.com/mohakchakraborty2004/bloodroid-studio/releases/download/v0.3.2/Bloodroid-Studio-0.3.2-x64.tar.xz
[windows]: https://github.com/mohakchakraborty2004/bloodroid-studio/releases/download/v0.2.0/Bloodroid-Studio-0.2.0-windows-x64.7z
[checksums]: https://github.com/mohakchakraborty2004/bloodroid-studio/releases/download/v0.3.2/SHA256SUMS
[source]: https://github.com/mohakchakraborty2004/bloodroid-studio/releases/download/v0.3.2/bloodroid-studio-0.3.2-source.tar.gz
[releases]: https://github.com/mohakchakraborty2004/bloodroid-studio/releases
[win-checksums]: https://github.com/mohakchakraborty2004/bloodroid-studio/releases/download/v0.2.0/SHA256SUMS
[coffee]: https://buymeacoffee.com/cmohak2004z
[discord]: https://discord.gg/nXWTCq6Fkk
[license]: ../../LICENSE
[notices]: ../../THIRD_PARTY_NOTICES.md
[contributing]: ../../CONTRIBUTING.md

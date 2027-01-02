# <img src="../../web/mark.svg" width="32" alt=""> Bloodroid Studio

Built with [orchestrator.inc](https://orchestrator.inc)

**Projeyi destekleyin** · **[Buy Me a Coffee][coffee]** · **[Discord’da bize katılın][discord]**

**Türkçe** · [English][en] · **[Tüm diller (21)][languages]**

Bloodroid Studio, Android uygulamaları geliştirmek için kullanılan bir masaüstü IDE’sidir. Korumalı alanda çalışan Electron arayüzü, Blood ile yazılmış yerel arka uçla iletişim kurar.

İnternet bağlantısı veya Android SDK olmadan da Java, Kotlin ve XML kodunu düzenleyebilir, kaydedilmemiş değişikliklerde arama yapabilir, tanılama iletilerini inceleyebilir ve ekran düzenlerini önizleyebilirsiniz.

## Bloodroid Studio v0.4.0

[İndirmeler · GitHub Releases][releases] · [Kurulum ve yükseltme][install] · [Desteklenen platformlar][matrix] · [Performans ölçümleri][measured]

Sisteminiz için yayımlanmış bir paket seçip SHA-256 değerini doğrulayın. Sunulan paketler sürüme göre değişir.

![Orbit’in ekran düzenine ait XML kodu ve hemen yanında değişikliklerin canlı önizlemesi][workspace]

## Desteklenen projeler

Studio, desteklenen Gradle betiklerini ve kural eklentilerini doğrudan okur. Projede Gradle Wrapper olsa bile birden fazla modülü olan uygulamaları derleyebilir. Derleme desteklenmeyen bir eklenti veya özel bir görev nedeniyle durursa gerekli Gradle görevlerini Studio dışında çalıştırın.

Gradle betiği olmayan bir projede [`bloodforge.toml`][config] dosyasını projenin kök dizinine yerleştirin.

[Derleme kılavuzu][build] · [Maven][deps] · [Derleme varyantları (APK / AAB)][variants] · [C/C++][ndk] · [Testler ve lint][checks]

[Proje modelini okuma süresi · medyan · 4 vCPU · n=9][measured]<br>
AntennaPod **22.175 ms** · Now in Android **23.623 ms** · Thunderbird **117.663 ms**

## İlk uygulamanızı çalıştırın

1. Boş bir klasörde Java veya Kotlin ile bir zamanlayıcı uygulaması oluşturmak için **New project** seçeneğini kullanın. Mevcut bir klasörde çalışmak için **Open project** seçeneğini kullanın.
2. **Manage tools** veya **Studio setup** bölümünü açın. **Java & XML** ya da **Kotlin & XML** seçeneğini belirleyip eksik araçları ve SDK kullanım koşullarını inceleyin. ADB, cihazlara bağlanmak için kullanılır. Derleme için ayrıca [JDK ve Android SDK][setup] gerekir.
3. `app/src/main/res/layout/activity_main.xml` dosyasını düzenleyin. [Önizleme][preview], arayüzün Android’de nasıl görüneceği hakkında yaklaşık bir fikir verir. Sonucu bir cihazda kontrol edin.
4. **Build** düğmesine tıklayın. Yalnızca incelediğiniz projelere güvenin. Derleme betikleri sizin yetkilerinizle komut çalıştırabilir. Hata ayıklama için imzalanmış APK dosyasını `app/build/outputs/apk/debug/` klasöründe bulabilirsiniz.
5. USB üzerinden hata ayıklamayı etkinleştirip güvendiğiniz bir bilgisayara erişim izni verin veya bir sanal cihaz başlatın. Hedef cihazı seçip **Run** düğmesine tıklayın. Günlükleri görüntülemek için **Logcat**, Java kodunda kesme noktalarıyla çalışmak için **Debug** bölümünü kullanın.

[Düzenleyici kısayolları][editor] · [USB kurulumu][usb] · [Cihazlar ve hata ayıklama][devices]

## Studio’yu derleme ve test etme

Linux x86-64 üzerinde Git, Node.js 22.12+, npm, Clang ve LLVM (sürüm 18), GNU coreutils, awk, bir bağlayıcı ve standart derleme araçlarını kurun. Electron kitaplıklarını içeren ve Chromium’un korumalı alanını destekleyen bir grafik masaüstü ortamı kullanın. Derleme sırasında [Anomaly Blood 0.0.30 araç zincirinin sabitlenmiş sürümü][blood] indirilir. `ANOMALY_BLOOD_ROOT` bu sürümün yerel kopyasını gösteriyorsa indirme adımı atlanır.

```sh
npm ci
sh packaging/toolchain.sh
npm run build:native
npm run check:native
npm start
```

Studio’yu kapattıktan sonra testleri deponun kök dizininden çalıştırın.

```sh
npm test
npm run test:desktop
```

[Testler için ön koşullar][tests] · [Masaüstü uygulamasının mimarisi ve paketlenmesi][desktop] · [Yerel yönlendirici][router]

## Önceki sürümler

### Daha hızlı derlemeler · [Bloodroid Studio 0.3.2][release-032]

Kotlin ve Java uygulamaları 0.3.2 sürümünde daha hızlı derlenir. Kotlin, derleme bitince kapanan kısa ömürlü bir derleme yardımcısında artımlı olarak derlenir, kaynaklar aapt2 ile bağlanır, Gradle derleme dosyaları yerel olarak okunur ve birden çok modüllü uygulamalar Gradle olmadan derlenir.

| Ölçüm | 0.3.1 | 0.3.2 |
| --- | ---: | ---: |
| Kotlin uygulaması: kod değişikliğinden sonra yeniden derleme | 5.43 s | 4.03 s |
| Kotlin uygulaması: temiz derleme | 5.41 s | 4.32 s |
| Kotlin uygulaması: ilk derleme | 9.21 s | 8.39 s |
| Kotlin uygulaması: derleyici sınıf arşivi olmadan ilk derleme | 9.21 s | 9.89 s |
| Java uygulaması: kod değişikliğinden sonra yeniden derleme | 1.37 s | 1.16 s |
| Kotlin uygulaması: XML değişikliğinden sonra yeniden derleme | 914 ms | 403 ms |
| Hiçbir değişiklik olmadan derleme | 99 ms | 13 ms |
| Derleme araçlarının en yüksek bellek kullanımı (Kotlin değişikliği) | 270 MiB | 246 MiB |
| Proje açıkken boşta bellek | 238.5 MiB | 238.7 MiB |
| Derlemeden sonra bellekte kalan derleme araçları | Yok | Yok |

Aynı derlemeler, 2 CPU çekirdeği ve 4 GiB bellek sınırıyla:

| Ölçüm | 0.3.1 | 0.3.2 |
| --- | ---: | ---: |
| Kotlin uygulaması: kod değişikliğinden sonra yeniden derleme | 5.72 s | 4.03 s |
| Kotlin uygulaması: temiz derleme | 5.78 s | 4.38 s |
| Kotlin uygulaması: ilk derleme | 10.40 s | 9.20 s |
| Kotlin uygulaması: derleyici sınıf arşivi olmadan ilk derleme | 10.40 s | 10.59 s |
| Java uygulaması: kod değişikliğinden sonra yeniden derleme | 1.42 s | 1.23 s |
| Kotlin uygulaması: XML değişikliğinden sonra yeniden derleme | 904 ms | 405 ms |
| Hiçbir değişiklik olmadan derleme | 97 ms | 13 ms |
| Derleme araçlarının en yüksek bellek kullanımı (Kotlin değişikliği) | 284 MiB | 245 MiB |
| Proje açıkken boşta bellek | 238.9 MiB | 239.5 MiB |
| Derlemeden sonra bellekte kalan derleme araçları | Yok | Yok |

Dört çekirdekli tek bir Linux sanal makinesinde, oluşturulan örnek uygulamalarla, sırayla çalıştırılan beş turun ortalamaları. Windows 0.2.0 bu değişiklikleri içermez. [Yöntem ve sonuçlar][perf] · 2027-01-01

Studio, JDK veya Kotlin güncellendikten sonra derleyicinin sınıf arşivi, kurulum aracı bir bileşen yüklediğinde yeniden kullanılabilir. Arşiv olmadan yeni bir Kotlin projesinin ilk derlemesi daha uzun sürer. Ölçümler Linux üzerinde küçük örnek uygulamalarla yapıldı.

Diğer yenilikler: canlı Logcat paneli, Kotlin ve Java için yerel hata ayıklayıcı ve yüklü olanı denetleyip yalnızca bir kez yükleyen dağıtım.

### Büyük projeler · Bloodroid Studio 0.3.1

Artık her boyutta proje açılabiliyor. 10,000 dosya sınırı kaldırıldı. Studio dizini diske kaydeder, yalnızca değişen dosyaları yeniden okur ve siz düzenlemeye devam ederken arka planda dizin oluşturur.

| Ölçüm | 0.3.0 | 0.3.1 |
| --- | ---: | ---: |
| Açılabilen en büyük proje | 10,000 dosya | Sınır yok. 100,000 dosyayla test edildi |
| Thunderbird for Android için ilk dizin oluşturma (8,695 dosya) | 14.2 s | 1.33 s |
| 22.8 MB kaynak XML’i için dizin oluşturma belleği | 6,375 MiB | 84 MiB |
| 100,000 dosyanın ilk dizinlenmesi | Mümkün değil | 37 s · 104 MiB |
| Değişmemiş 100,000 dosya üzerinde sonraki geçiş | Mümkün değil | 0.43 s |

![Durum çubuğu dizin oluşturmanın sürdüğünü gösterirken 100,000 dosyalı bir projede Kotlin dosyası düzenleniyor][indexing]

Dört çekirdekli tek bir Linux sanal makinesinde ölçüldü. 100,000 dosyalı proje yapaydır. Windows 0.2.0 bu motoru içermez. [Yöntem ve sonuçlar][perf]

### Performans ölçümleri · Bloodroid Studio 0.2.0

Küçük bir Java uygulaması olan Orbit’i aynı Ubuntu 24.04 x64 sanal makinesinde sırasıyla Bloodroid Studio 0.2.0 ve Android Studio Rabbit 3 (2026.2.3 Patch 1) ile açtık. İki IDE’yi ayrı ayrı çalıştırdık. Arşivden çıkarılan dosyaların boyutunu bir kez ölçtük. Diğer değerler üç ölçümün ortancasıdır.

| Ölçüt | Bloodroid Studio | Android Studio | Android Studio’ya göre fark |
| --- | ---: | ---: | ---: |
| Java düzenleyicisinin hazır olma süresi, sıcak başlatma | 251.59 ms | 5,263.68 ms | −95.22% |
| Java düzenleyicisinin hazır olma süresi, soğuk başlatma | 304.60 ms | 6,802.78 ms | −95.52% |
| Boştayken bellek kullanımı (PSS) | 252.15 MiB | 1,967.23 MiB | −87.18% |
| İmleç hareket ederken CPU kullanımı (tek çekirdeğin yüzdesi) | 5.416% | 64.577% | −91.61% |
| Arşivden çıkarılan IDE’nin tek başına boyutu | 279.49 MB | 3,748.08 MB | −92.54% |
| Gradle ile sıfırdan derleme | 1,018.43 ms | 1,018.78 ms | −0.03% |

Soğuk başlatmalarda IDE profilini sıfırladık veya IDE önbelleğini temizledik. İşletim sisteminin önbellekleri sıcak kaldı. Boyuta SDK, Gradle ve proje dâhil değildir.

**Gradle ile derleme süreleri neredeyse aynıydı.** Her iki durumda da IDE açıkken aynı derlemeyi IDE dışında, çevrimdışı olarak ve Android Gradle Plugin kullanmadan gerçekleştirdik. Sonuçlar tek bir küçük projeye aittir ve daha büyük uygulamalarda farklılık gösterebilir.

[Yöntem ve sonuçlar][perf] · [Ham veriler (JSON)][data] · [Doğrulama ve sınırlamalar][verification]

## Lisans

Bloodroid Studio, [Apache License 2.0][license] ile lisanslanmıştır. Paketler [üçüncü taraf bildirimlerini][notices] içerir. Yardım etmek ister misiniz? [Katkı rehberini][contributing] okuyun.

[en]: ../../README.md
[languages]: ../languages.md
[matrix]: ../support.md
[measured]: ../../perf/README.md#v040
[variants]: ../release-builds.md
[ndk]: ../native-builds.md
[checks]: ../tests.md
[config]: ../bloodforge.md
[install]: ../installer.md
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
[releases]: https://github.com/mohakchakraborty2004/bloodroid-studio/releases
[coffee]: https://buymeacoffee.com/cmohak2004z
[discord]: https://discord.gg/nXWTCq6Fkk
[license]: ../../LICENSE
[notices]: ../../THIRD_PARTY_NOTICES.md
[contributing]: ../../CONTRIBUTING.md

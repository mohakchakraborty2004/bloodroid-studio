# <img src="../../web/mark.svg" width="32" alt=""> Bloodroid Studio

Built with [orchestrator.inc](https://orchestrator.inc)

**Wesprzyj projekt** · **[Buy Me a Coffee][coffee]** · **[Dołącz do nas na Discordzie][discord]**

**Polski** · [English][en] · **[Wszystkie języki (21)][languages]**

Bloodroid Studio to desktopowe środowisko programistyczne do tworzenia aplikacji na Androida. Interfejs oparty na Electronie działa w piaskownicy i komunikuje się z natywnym backendem napisanym w języku Blood.

Nawet bez internetu i pakietu Android SDK możesz edytować kod w językach Java, Kotlin i XML, przeszukiwać niezapisane zmiany, przeglądać komunikaty diagnostyczne i korzystać z podglądu układu ekranu.

## Pobieranie

| Platforma | Do pobrania | Instalacja |
| --- | --- | --- |
| Ubuntu 24.04 / Debian 12, 13 · amd64 · **0.3.2** | [`bloodroid-studio_0.3.2_amd64.deb`][ubuntu]<br>96.3 MiB | Otwórz pakiet w [App Center][install]. Ubuntu zainstaluje narzędzia potrzebne do zbudowania przykładowego projektu w Javie bez dostępu do internetu.<br>Debian: `sudo apt install ./bloodroid-studio_0.3.2_amd64.deb` |
| macOS 13+ · Apple Silicon · **0.3.2** | [`Bloodroid-Studio-0.3.2-arm64.tar.xz`][mac-arm]<br>80.9 MiB | Rozpakuj archiwum i przeciągnij **Bloodroid Studio.app** do folderu Applications. |
| macOS 13+ · Intel · **0.3.2** | [`Bloodroid-Studio-0.3.2-x64.tar.xz`][mac-intel]<br>89.6 MiB | Rozpakuj archiwum i przeciągnij **Bloodroid Studio.app** do folderu Applications. |
| Windows · x64 · Wersja przenośna · **0.2.0** | [`Bloodroid-Studio-0.2.0-windows-x64.7z`][windows]<br>97.7 MiB | Rozpakuj całe archiwum do folderu lokalnego o krótkiej ścieżce zawierającej wyłącznie znaki ASCII, np. `C:\Bloodroid`. W ścieżkach projektów również używaj tylko znaków ASCII. Uruchom `Bloodroid Studio.exe`. |

[SHA256SUMS · 0.3.2][checksums] · [SHA256SUMS · Windows 0.2.0][win-checksums] · [Kod źródłowy (0.3.2 tar.gz)][source]

Aktualizuj ręcznie przez [GitHub Releases][releases]. Wersja 0.3.2 dla Ubuntu i macOS umożliwia ponowne użycie zweryfikowanych etapów kompilacji, podgląd ekranu urządzenia, nawigację po kodzie, podgląd Compose i lokalne zatwierdzanie zmian w Git. Usprawnia też wdrażanie aplikacji. Terminal Bash działa tylko w systemie Linux. Windows pozostaje przy wersji 0.2.0, dopóki jego kompilacja nie będzie obsługiwać nowego silnika dużych projektów.

**Wersje testowe.** [Aplikacje na macOS][mac] mają podpis ad hoc i nie mają poświadczenia Apple. Gatekeeper może zablokować ich uruchomienie. Wersja na Windows nie ma podpisu i była testowana wyłącznie w środowisku Wine. Uruchamiaj tylko wersje, którym ufasz.

![Edycja układu ekranu aplikacji Orbit w XML z podglądem zmian na żywo w sąsiednim panelu][workspace]

## Szybsze buildy · [Bloodroid Studio 0.3.2][release-032]

W wersji 0.3.2 aplikacje w Kotlinie i Javie budują się szybciej. Kotlin jest kompilowany przyrostowo w krótko działającym pomocniku builda, który kończy pracę razem z buildem, zasoby są linkowane przez aapt2, pliki builda Gradle są odczytywane natywnie, a aplikacje z wieloma modułami budują się bez Gradle.

| Pomiar | 0.3.1 | 0.3.2 |
| --- | ---: | ---: |
| Aplikacja Kotlin: ponowny build po zmianie kodu | 5.43 s | 4.03 s |
| Aplikacja Kotlin: czysty build | 5.41 s | 4.32 s |
| Aplikacja Kotlin: pierwsza kompilacja | 9.21 s | 8.39 s |
| Aplikacja Kotlin: pierwsza kompilacja bez archiwum klas kompilatora | 9.21 s | 9.89 s |
| Aplikacja Java: ponowny build po zmianie kodu | 1.37 s | 1.16 s |
| Aplikacja Kotlin: ponowny build po zmianie XML | 914 ms | 403 ms |
| Build bez żadnych zmian | 99 ms | 13 ms |
| Szczytowe zużycie pamięci przez narzędzia builda (zmiana w Kotlinie) | 270 MiB | 246 MiB |
| Pamięć w stanie bezczynności z otwartym projektem | 238.5 MiB | 238.7 MiB |
| Narzędzia builda pozostające w pamięci po buildzie | Brak | Brak |

Te same buildy z ograniczeniem do 2 rdzeni CPU i 4 GiB pamięci:

| Pomiar | 0.3.1 | 0.3.2 |
| --- | ---: | ---: |
| Aplikacja Kotlin: ponowny build po zmianie kodu | 5.72 s | 4.03 s |
| Aplikacja Kotlin: czysty build | 5.78 s | 4.38 s |
| Aplikacja Kotlin: pierwsza kompilacja | 10.40 s | 9.20 s |
| Aplikacja Kotlin: pierwsza kompilacja bez archiwum klas kompilatora | 10.40 s | 10.59 s |
| Aplikacja Java: ponowny build po zmianie kodu | 1.42 s | 1.23 s |
| Aplikacja Kotlin: ponowny build po zmianie XML | 904 ms | 405 ms |
| Build bez żadnych zmian | 97 ms | 13 ms |
| Szczytowe zużycie pamięci przez narzędzia builda (zmiana w Kotlinie) | 284 MiB | 245 MiB |
| Pamięć w stanie bezczynności z otwartym projektem | 238.9 MiB | 239.5 MiB |
| Narzędzia builda pozostające w pamięci po buildzie | Brak | Brak |

Średnie z pięciu naprzemiennych rund na jednej czterordzeniowej maszynie wirtualnej z Linuksem, na wygenerowanych przykładowych aplikacjach. Windows 0.2.0 nie zawiera tych zmian. [Metodyka i wyniki][perf] · 2027-01-01

Po aktualizacji Studio, JDK lub Kotlina archiwum klas kompilatora staje się ponownie dostępne po zainstalowaniu komponentu w konfiguratorze. Bez archiwum pierwsza kompilacja nowego projektu Kotlin trwa dłużej. Pomiary dotyczą małych aplikacji przykładowych w Linuksie.

Nowością są też: panel Logcat na żywo, natywny debuger dla Kotlina i Javy oraz wdrażanie, które sprawdza, co jest zainstalowane, i instaluje tylko raz.

## Duże projekty · Bloodroid Studio 0.3.1

Można teraz otwierać projekty dowolnej wielkości. Limit 10,000 plików został zniesiony. Studio zapisuje indeks na dysku, ponownie odczytuje tylko zmienione pliki i indeksuje w tle, gdy dalej edytujesz.

| Pomiar | 0.3.0 | 0.3.1 |
| --- | ---: | ---: |
| Największy projekt, który da się otworzyć | 10,000 plików | Bez limitu. Sprawdzono na 100,000 plików |
| Pierwsze indeksowanie Thunderbird dla Androida (8,695 plików) | 14.2 s | 1.33 s |
| Pamięć indeksowania dla 22.8 MB plików XML zasobów | 6,375 MiB | 84 MiB |
| Pierwsze indeksowanie 100,000 plików | Niemożliwe | 37 s · 104 MiB |
| Kolejny przebieg po 100,000 niezmienionych plików | Niemożliwe | 0.43 s |

![Edycja pliku Kotlin w projekcie ze 100,000 plików, gdy pasek stanu pokazuje trwające indeksowanie][indexing]

Pomiary wykonano na jednej czterordzeniowej maszynie wirtualnej z systemem Linux. Projekt ze 100,000 plików jest syntetyczny. Windows 0.2.0 nie zawiera tego silnika. [Metodyka i wyniki][perf]

## Testy wydajności · Bloodroid Studio 0.2.0

Na tej samej maszynie wirtualnej z Ubuntu 24.04 x64 otwieraliśmy projekt Orbit, niewielką aplikację w Javie, kolejno w Bloodroid Studio 0.2.0 i Android Studio Rabbit 3 (2026.2.3 Patch 1). Każdy wynik to mediana z trzech prób. Wyjątkiem jest rozmiar po rozpakowaniu, który zmierzyliśmy raz.

| Mierzona wielkość | Bloodroid Studio | Android Studio | Zmiana względem Android Studio |
| --- | ---: | ---: | ---: |
| Czas do gotowości edytora Javy przy ciepłym starcie | 251.59 ms | 5,263.68 ms | −95.22% |
| Czas do gotowości edytora Javy przy zimnym starcie | 304.60 ms | 6,802.78 ms | −95.52% |
| Zużycie pamięci w stanie bezczynności (PSS) | 252.15 MiB | 1,967.23 MiB | −87.18% |
| Obciążenie procesora podczas przesuwania kursora (% jednego rdzenia) | 5.416% | 64.577% | −91.61% |
| Rozmiar samego IDE po rozpakowaniu | 279.49 MB | 3,748.08 MB | −92.54% |
| Budowanie od zera w Gradle | 1,018.43 ms | 1,018.78 ms | −0.03% |

Przed zimnym startem resetowaliśmy profil IDE lub czyściliśmy jego pamięć podręczną. Pamięć podręczna systemu operacyjnego pozostawała rozgrzana. Podany rozmiar nie obejmuje SDK, Gradle ani projektu.

**Czasy budowania w Gradle były niemal identyczne.** W obu przypadkach uruchamialiśmy ten sam proces budowania poza IDE, w trybie offline i bez wtyczki Android Gradle Plugin. Podczas budowania badane środowisko pozostawało otwarte. Wyniki dotyczą jednego małego projektu i mogą się różnić w przypadku większych aplikacji.

[Metodyka i wyniki][perf] · [Dane źródłowe (JSON)][data] · [Weryfikacja i ograniczenia][verification]

## Uruchom pierwszą aplikację

1. Wybierz **New project**, aby w pustym folderze utworzyć aplikację z minutnikiem w Javie lub Kotlinie. Aby pracować w istniejącym folderze, wybierz **Open project**.
2. Otwórz **Manage tools** lub **Studio setup**. Wybierz **Java & XML** lub **Kotlin & XML** i zapoznaj się z listą brakujących narzędzi oraz warunkami korzystania z SDK. ADB służy do komunikacji z urządzeniami. Do zbudowania aplikacji potrzebujesz również [JDK i Android SDK][setup].
3. Edytuj plik `app/src/main/res/layout/activity_main.xml`. [Podgląd][preview] pokazuje jedynie przybliżony wygląd interfejsu na Androidzie. Sprawdź efekt na urządzeniu.
4. Wybierz **Build**. Oznaczaj jako zaufane tylko sprawdzone projekty. Skrypty budowania mogą wykonywać polecenia z Twoimi uprawnieniami. Podpisany plik APK do debugowania znajdziesz w `app/build/outputs/apk/debug/`.
5. Włącz debugowanie USB i zezwól na połączenie z zaufanym komputerem albo uruchom urządzenie wirtualne. Wybierz urządzenie docelowe i kliknij **Run**. W panelu **Logcat** możesz przeglądać logi, a w **Debug** ustawiać punkty przerwania w kodzie Javy.

[Skróty klawiszowe edytora][editor] · [Konfiguracja USB][usb] · [Urządzenia i debugowanie][devices]

## Obsługiwane projekty

- **Budowanie bezpośrednie** za pomocą [narzędzia napisanego w języku Blood][build] jest dostępne dla wygenerowanych projektów jednomodułowych ze standardowymi skryptami. Narzędzie obsługuje lokalne pliki JAR z klasami oraz [wybrane zależności z Maven Central][deps].
- **Gradle** ma pierwszeństwo, jeśli projekt zawiera Gradle Wrapper. Jeśli projekt ma niestandardowe skrypty i nie zawiera wrappera, zainstaluj **Gradle compatibility**. Studio uruchamia `:app:assembleDebug` i oczekuje standardowego pliku APK do debugowania. Inne moduły, warianty produktu (flavors) lub zmienione nazwy plików wynikowych mogą wymagać osobnego procesu budowania w Gradle.

## Budowanie i testowanie Studio

W systemie Linux x86-64 zainstaluj Git, Node.js 22.12+, npm, Clang i LLVM w wersji 18, GNU coreutils, awk, konsolidator oraz standardowe narzędzia do budowania. Użyj środowiska graficznego z bibliotekami Electrona i obsługą piaskownicy Chromium. Podczas budowania pobierana jest [ustalona wersja zestawu narzędzi Anomaly Blood 0.0.30][blood], chyba że `ANOMALY_BLOOD_ROOT` wskazuje już na lokalną kopię tej wersji.

```sh
npm ci
npm run build:native
npm run check:native
npm start
```

Po zamknięciu Studio uruchom testy z katalogu głównego repozytorium.

```sh
npm test
npm run test:desktop
```

[Wymagania do uruchomienia testów][tests] · [Architektura i pakowanie aplikacji desktopowej][desktop] · [Natywny router][router]

## Licencja

Bloodroid Studio jest udostępniany na licencji [Apache License 2.0][license]. Pakiety zawierają [informacje o komponentach innych firm][notices]. Chcesz pomóc? Przeczytaj [przewodnik dla współtwórców][contributing].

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

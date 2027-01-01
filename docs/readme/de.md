# <img src="../../web/mark.svg" width="32" alt=""> Bloodroid Studio

Built with [orchestrator.inc](https://orchestrator.inc)

**Unterstütze das Projekt** · **[Buy Me a Coffee][coffee]** · **[Komm auf unseren Discord][discord]**

**Deutsch** · [English][en] · **[Alle 21 Sprachen][languages]**

Bloodroid Studio ist eine Desktop-IDE für die Entwicklung von Android-Apps. Die Electron-Oberfläche läuft in einer Sandbox und kommuniziert mit einem nativen Backend, das in Blood geschrieben ist.

Auch ohne Android SDK kannst du offline Java-, Kotlin- und XML-Dateien bearbeiten, ungespeicherte Änderungen durchsuchen, Diagnosemeldungen lesen und Layouts in der Vorschau ansehen.

## Downloads

| Plattform | Download | Installation |
| --- | --- | --- |
| Ubuntu 24.04 / Debian 12, 13 · amd64 · **0.3.2** | [`bloodroid-studio_0.3.2_amd64.deb`][ubuntu]<br>96.3 MiB | Öffne das Paket im [App Center][install]. Ubuntu installiert alle Werkzeuge, die du für einen Offline-Build des Java-Beispielprojekts brauchst.<br>Debian: `sudo apt install ./bloodroid-studio_0.3.2_amd64.deb` |
| macOS 13+ · Apple Silicon · **0.3.2** | [`Bloodroid-Studio-0.3.2-arm64.tar.xz`][mac-arm]<br>80.9 MiB | Entpacke das Archiv und ziehe **Bloodroid Studio.app** in den Ordner „Applications“. |
| macOS 13+ · Intel · **0.3.2** | [`Bloodroid-Studio-0.3.2-x64.tar.xz`][mac-intel]<br>89.6 MiB | Entpacke das Archiv und ziehe **Bloodroid Studio.app** in den Ordner „Applications“. |
| Windows · x64 · Portabel · **0.2.0** | [`Bloodroid-Studio-0.2.0-windows-x64.7z`][windows]<br>97.7 MiB | Entpacke das gesamte Archiv in einen kurzen lokalen Pfad, der nur ASCII-Zeichen enthält, etwa `C:\Bloodroid`. Verwende auch für Projektpfade nur ASCII-Zeichen. Starte `Bloodroid Studio.exe`. |

[SHA256SUMS · 0.3.2][checksums] · [SHA256SUMS · Windows 0.2.0][win-checksums] · [Quellcode (0.3.2 tar.gz)][source]

Aktualisiere manuell über [GitHub Releases][releases]. Version 0.3.2 für Ubuntu und macOS bietet die Wiederverwendung geprüfter Build-Schritte, Bildschirmspiegelung, verbesserte Bereitstellung, Codenavigation, Compose-Vorschauen und lokale Git-Commits. Das Bash-Terminal ist nur unter Linux verfügbar. Windows bleibt bei 0.2.0, bis der Windows-Build die neue Engine für große Projekte unterstützt.

**Vorabversionen.** Die [macOS-Apps][mac] haben eine Ad-hoc-Signatur und wurden von Apple nicht notarisiert. Gatekeeper kann sie blockieren. Die Windows-Version ist unsigniert und wurde nur unter Wine getestet. Öffne ausschließlich Versionen, denen du vertraust.

![XML-Layout von Orbit im Editor mit Live-Vorschau neben dem Quelltext][workspace]

## Schnellere Builds · [Bloodroid Studio 0.3.2][release-032]

Kotlin- und Java-Apps werden in 0.3.2 schneller gebaut. Kotlin wird inkrementell in einem kurzlebigen Build-Helfer kompiliert, der sich nach dem Build beendet. Ressourcen werden mit aapt2 gelinkt, Gradle-Build-Dateien nativ gelesen, und Apps mit mehreren Modulen werden ohne Gradle gebaut.

| Messung | 0.3.1 | 0.3.2 |
| --- | ---: | ---: |
| Kotlin-App: Rebuild nach einer Codeänderung | 5.43 s | 4.03 s |
| Kotlin-App: Clean Build | 5.41 s | 4.32 s |
| Kotlin-App: erster Build | 9.21 s | 8.39 s |
| Kotlin-App: erster Build ohne Klassenarchiv des Compilers | 9.21 s | 9.89 s |
| Java-App: Rebuild nach einer Codeänderung | 1.37 s | 1.16 s |
| Kotlin-App: Rebuild nach einer XML-Änderung | 914 ms | 403 ms |
| Build ohne Änderungen | 99 ms | 13 ms |
| Speicherspitze der Build-Werkzeuge (Kotlin-Änderung) | 270 MiB | 246 MiB |
| Speicher im Leerlauf bei geöffnetem Projekt | 238.5 MiB | 238.7 MiB |
| Build-Werkzeuge, die nach einem Build im Speicher bleiben | Keine | Keine |

Dieselben Builds, begrenzt auf 2 CPU-Kerne und 4 GiB Arbeitsspeicher:

| Messung | 0.3.1 | 0.3.2 |
| --- | ---: | ---: |
| Kotlin-App: Rebuild nach einer Codeänderung | 5.72 s | 4.03 s |
| Kotlin-App: Clean Build | 5.78 s | 4.38 s |
| Kotlin-App: erster Build | 10.40 s | 9.20 s |
| Kotlin-App: erster Build ohne Klassenarchiv des Compilers | 10.40 s | 10.59 s |
| Java-App: Rebuild nach einer Codeänderung | 1.42 s | 1.23 s |
| Kotlin-App: Rebuild nach einer XML-Änderung | 904 ms | 405 ms |
| Build ohne Änderungen | 97 ms | 13 ms |
| Speicherspitze der Build-Werkzeuge (Kotlin-Änderung) | 284 MiB | 245 MiB |
| Speicher im Leerlauf bei geöffnetem Projekt | 238.9 MiB | 239.5 MiB |
| Build-Werkzeuge, die nach einem Build im Speicher bleiben | Keine | Keine |

Mittelwerte aus fünf abwechselnden Durchläufen auf einer Linux-VM mit vier Kernen, mit generierten Beispiel-Apps. Windows 0.2.0 enthält diese Änderungen nicht. [Messverfahren und Ergebnisse][perf] · 2027-01-01

Nach einem Update von Studio, JDK oder Kotlin steht das Klassenarchiv des Compilers erst wieder zur Verfügung, wenn Setup eine Komponente installiert. Ohne das Archiv dauert der erste Build eines neuen Kotlin-Projekts länger. Die Messungen gelten für kleine Beispiel-Apps unter Linux.

Ebenfalls neu: ein Live-Logcat-Panel, ein nativer Debugger für Kotlin und Java sowie eine Bereitstellung, die prüft, was installiert ist, und nur einmal installiert.

## Große Projekte · Bloodroid Studio 0.3.1

Projekte jeder Größe lassen sich jetzt öffnen. Die Grenze von 10,000 Dateien entfällt. Studio speichert den Index auf der Festplatte, liest nur geänderte Dateien erneut ein und indexiert im Hintergrund, während du weiterarbeitest.

| Messung | 0.3.0 | 0.3.1 |
| --- | ---: | ---: |
| Größtes Projekt, das sich öffnen lässt | 10,000 Dateien | Keine Grenze. Getestet mit 100,000 Dateien |
| Erste Indexierung von Thunderbird für Android (8,695 Dateien) | 14.2 s | 1.33 s |
| Speicherbedarf der Indexierung für 22.8 MB Ressourcen-XML | 6,375 MiB | 84 MiB |
| Erste Indexierung von 100,000 Dateien | Nicht möglich | 37 s · 104 MiB |
| Erneuter Durchlauf über 100,000 unveränderte Dateien | Nicht möglich | 0.43 s |

![Bearbeiten einer Kotlin-Datei in einem Projekt mit 100,000 Dateien, während die Statusleiste die laufende Indexierung anzeigt][indexing]

Gemessen auf einer Linux-VM mit vier Kernen. Das Projekt mit 100,000 Dateien ist synthetisch. Windows 0.2.0 enthält diese Engine nicht. [Messverfahren und Ergebnisse][perf]

## Leistungsmessungen · Bloodroid Studio 0.2.0

Wir haben Orbit, eine kleine Java-App, nacheinander in Bloodroid Studio 0.2.0 und Android Studio Rabbit 3 (2026.2.3 Patch 1) geöffnet. Beide IDEs liefen einzeln auf derselben virtuellen Maschine mit Ubuntu 24.04 x64. Jeder Wert ist der Median aus drei Durchläufen. Nur die Größe nach dem Entpacken haben wir ein einziges Mal gemessen.

| Messgröße | Bloodroid Studio | Android Studio | Δ zu Android Studio |
| --- | ---: | ---: | ---: |
| Zeit bis zum einsatzbereiten Java-Editor beim Warmstart | 251.59 ms | 5,263.68 ms | −95.22% |
| Zeit bis zum einsatzbereiten Java-Editor beim Kaltstart | 304.60 ms | 6,802.78 ms | −95.52% |
| Arbeitsspeicher im Leerlauf (PSS) | 252.15 MiB | 1,967.23 MiB | −87.18% |
| CPU-Auslastung bei Cursorbewegungen (% eines Kerns) | 5.416% | 64.577% | −91.61% |
| Größe der IDE nach dem Entpacken | 279.49 MB | 3,748.08 MB | −92.54% |
| Gradle-Build nach Bereinigung | 1,018.43 ms | 1,018.78 ms | −0.03% |

Für die Kaltstarts haben wir das Profil oder den Cache der IDE zurückgesetzt. Die Caches des Betriebssystems blieben gefüllt. Die Größe der entpackten IDE umfasst weder das SDK noch Gradle oder das Projekt.

**Die Build-Zeiten mit Gradle waren nahezu identisch.** Bei jeweils geöffneter IDE haben wir denselben externen Build offline und ohne das Android Gradle Plugin ausgeführt. Die Ergebnisse beziehen sich auf ein einziges kleines Projekt und können bei größeren Apps abweichen.

[Messverfahren und Ergebnisse][perf] · [Rohdaten (JSON)][data] · [Überprüfung und Einschränkungen][verification]

## Deine erste App ausführen

1. Wähle **New project**, um in einem leeren Ordner einen Timer in Java oder Kotlin zu erstellen, oder **Open project**, um in einem vorhandenen Ordner zu arbeiten.
2. Öffne **Manage tools** oder **Studio setup**. Wähle **Java & XML** oder **Kotlin & XML**, prüfe, welche Werkzeuge fehlen, und lies die Nutzungsbedingungen des SDK. ADB stellt die Verbindung zu Geräten her. Für den Build brauchst du zusätzlich [JDK und Android SDK][setup].
3. Bearbeite `app/src/main/res/layout/activity_main.xml`. Die [Vorschau][preview] zeigt näherungsweise, wie Android das Layout darstellt. Prüfe das Ergebnis auf einem Gerät.
4. Wähle **Build**. Vertraue nur Projekten, die du geprüft hast. Build-Skripte können Befehle mit deinen Benutzerrechten ausführen. Die signierte Debug-APK findest du unter `app/build/outputs/apk/debug/`.
5. Aktiviere das USB-Debugging und autorisiere einen vertrauenswürdigen Computer oder starte ein virtuelles Gerät. Wähle das Zielgerät aus und klicke auf **Run**. Mit **Logcat** kannst du Protokolle einsehen und mit **Debug** Haltepunkte im Java-Code setzen.

[Tastenkürzel im Editor][editor] · [USB-Verbindung einrichten][usb] · [Geräte und Debugging][devices]

## Unterstützte Projekte

- **Direkte Builds** verwenden für generierte Projekte mit nur einem Modul und Standardskripten das [Build-System von Blood][build]. Es unterstützt lokale JAR-Dateien mit Klassen und [ausgewählte Abhängigkeiten aus Maven Central][deps].
- **Gradle** hat Vorrang, wenn das Projekt einen Wrapper enthält. Für benutzerdefinierte Builds ohne Wrapper installiere **Gradle compatibility**. Studio führt `:app:assembleDebug` aus und erwartet die standardmäßige Debug-APK. Andere Module, Produktvarianten oder umbenannte Ausgabedateien können einen separaten Gradle-Build erfordern.

## Studio kompilieren und testen

Installiere unter Linux x86-64 Git, Node.js 22.12+, npm, Clang und LLVM 18, GNU coreutils, awk, einen Linker und die üblichen Build-Werkzeuge. Verwende eine grafische Desktopumgebung mit den Electron-Bibliotheken und Unterstützung für die Chromium-Sandbox. Der Build lädt die [festgelegte Version der Anomaly Blood 0.0.30-Toolchain][blood] herunter, sofern `ANOMALY_BLOOD_ROOT` nicht auf eine lokale Kopie dieser Revision verweist.

```sh
npm ci
npm run build:native
npm run check:native
npm start
```

Schließe Studio und führe die Tests im Stammverzeichnis des Repositorys aus.

```sh
npm test
npm run test:desktop
```

[Voraussetzungen für die Tests][tests] · [Architektur und Paketierung der Desktop-App][desktop] · [Nativer Router][router]

## Lizenz

Bloodroid Studio steht unter der [Apache License 2.0][license]. Die Pakete enthalten [Hinweise zu Drittanbietern][notices]. Du möchtest mithelfen? Lies den [Leitfaden für Beiträge][contributing].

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

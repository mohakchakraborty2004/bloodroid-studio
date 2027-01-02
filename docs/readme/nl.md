# <img src="../../web/mark.svg" width="32" alt=""> Bloodroid Studio

Built with [orchestrator.inc](https://orchestrator.inc)

**Steun het project** · **[Buy Me a Coffee][coffee]** · **[Doe mee op Discord][discord]**

**Nederlands** · [English][en] · **[Alle 21 talen][languages]**

Bloodroid Studio is een desktop-IDE voor het ontwikkelen van Android-apps. De Electron-interface draait in een sandbox en communiceert met een native backend die in Blood is geschreven.

Ook zonder internetverbinding en zonder de Android SDK kun je Java-, Kotlin- en XML-bestanden bewerken, in niet-opgeslagen wijzigingen zoeken, diagnostische meldingen bekijken en een voorbeeld van de schermindeling zien.

## Bloodroid Studio v0.4.0

[Downloads · GitHub Releases][releases] · [Installeren of bijwerken][install] · [Ondersteunde platforms][matrix] · [Benchmarks][measured]

Kies een gepubliceerd pakket voor je systeem en controleer de SHA-256-controlesom. Het aanbod verschilt per versie.

![De XML-code voor de schermindeling van Orbit met daarnaast een voorbeeld dat direct meeverandert][workspace]

## Ondersteunde projecten

Studio leest ondersteunde Gradle-scripts en conventieplug-ins rechtstreeks. Het kan apps met meerdere modules bouwen, ook als het project een wrapper heeft. Stopt de build door een niet-ondersteunde plug-in of een aangepaste taak, voer dan de vereiste Gradle-taken buiten Studio uit.

Plaats bij een project zonder Gradle-scripts [`bloodforge.toml`][config] in de hoofdmap van het project.

[Bouwhandleiding][build] · [Maven][deps] · [Buildvarianten (APK / AAB)][variants] · [C/C++][ndk] · [Tests en lint][checks]

[Projectmodel inlezen · mediaan · 4 vCPU · n=9][measured]<br>
AntennaPod **22.175 ms** · Now in Android **23.623 ms** · Thunderbird **117.663 ms**

## Je eerste app uitvoeren

1. Kies **New project** om in een lege map een timer in Java of Kotlin te maken, of **Open project** om in een bestaande map te werken.
2. Open **Manage tools** of **Studio setup**. Kies **Java & XML** of **Kotlin & XML**, kijk welke hulpmiddelen ontbreken en lees de gebruiksvoorwaarden van de SDK. ADB maakt verbinding met apparaten. Om apps te bouwen heb je ook [een JDK en de Android SDK][setup] nodig.
3. Bewerk `app/src/main/res/layout/activity_main.xml`. Het [voorbeeld][preview] geeft bij benadering weer hoe de schermindeling eruitziet op Android. Controleer het resultaat op een apparaat.
4. Kies **Build**. Vertrouw alleen projecten die je hebt gecontroleerd. Buildscripts kunnen opdrachten uitvoeren met jouw toegangsrechten. Je vindt de ondertekende debug-APK in `app/build/outputs/apk/debug/`.
5. Schakel USB-foutopsporing in en geef een vertrouwde computer toegang, of start een virtueel apparaat. Selecteer het doelapparaat en kies **Run**. Gebruik **Logcat** om logboeken te bekijken en **Debug** om breekpunten in Java-code in te stellen.

[Sneltoetsen in de editor][editor] · [USB instellen][usb] · [Apparaten en foutopsporing][devices]

## Studio bouwen en testen

Installeer op Linux x86-64 Git, Node.js 22.12+, npm, Clang en LLVM versie 18, GNU coreutils, awk, een linker en de gebruikelijke buildtools. Gebruik een grafische desktopomgeving met de bibliotheken voor Electron en ondersteuning voor de sandbox van Chromium. Tijdens het bouwen wordt de [vastgelegde versie van de Anomaly Blood 0.0.30-toolchain][blood] opgehaald, tenzij `ANOMALY_BLOOD_ROOT` naar een lokale kopie van die versie verwijst.

```sh
npm ci
sh packaging/toolchain.sh
npm run build:native
npm run check:native
npm start
```

Sluit Studio en voer de tests uit vanuit de hoofdmap van de repository.

```sh
npm test
npm run test:desktop
```

[Vereisten voor de tests][tests] · [Architectuur en verpakking van de desktopapp][desktop] · [Native router][router]

## Eerdere versies

### Snellere builds · [Bloodroid Studio 0.3.2][release-032]

Kotlin- en Java-apps worden in 0.3.2 sneller gebouwd. Kotlin wordt incrementeel gecompileerd in een kortlevende buildhelper die stopt zodra de build klaar is, resources worden gelinkt met aapt2, Gradle-buildbestanden worden native gelezen en apps met meerdere modules worden zonder Gradle gebouwd.

| Meting | 0.3.1 | 0.3.2 |
| --- | ---: | ---: |
| Kotlin-app: rebuild na een codewijziging | 5.43 s | 4.03 s |
| Kotlin-app: schone build | 5.41 s | 4.32 s |
| Kotlin-app: eerste build | 9.21 s | 8.39 s |
| Kotlin-app: eerste build zonder klassenarchief van de compiler | 9.21 s | 9.89 s |
| Java-app: rebuild na een codewijziging | 1.37 s | 1.16 s |
| Kotlin-app: rebuild na een XML-wijziging | 914 ms | 403 ms |
| Build zonder wijzigingen | 99 ms | 13 ms |
| Piekgeheugen van de buildtools (Kotlin-wijziging) | 270 MiB | 246 MiB |
| Geheugen in rust met een geopend project | 238.5 MiB | 238.7 MiB |
| Buildtools die na een build in het geheugen blijven | Geen | Geen |

Dezelfde builds, beperkt tot 2 CPU-kernen en 4 GiB geheugen:

| Meting | 0.3.1 | 0.3.2 |
| --- | ---: | ---: |
| Kotlin-app: rebuild na een codewijziging | 5.72 s | 4.03 s |
| Kotlin-app: schone build | 5.78 s | 4.38 s |
| Kotlin-app: eerste build | 10.40 s | 9.20 s |
| Kotlin-app: eerste build zonder klassenarchief van de compiler | 10.40 s | 10.59 s |
| Java-app: rebuild na een codewijziging | 1.42 s | 1.23 s |
| Kotlin-app: rebuild na een XML-wijziging | 904 ms | 405 ms |
| Build zonder wijzigingen | 97 ms | 13 ms |
| Piekgeheugen van de buildtools (Kotlin-wijziging) | 284 MiB | 245 MiB |
| Geheugen in rust met een geopend project | 238.9 MiB | 239.5 MiB |
| Buildtools die na een build in het geheugen blijven | Geen | Geen |

Gemiddelden van vijf afwisselende rondes op één Linux-VM met vier kernen, met gegenereerde voorbeeldapps. Windows 0.2.0 bevat deze wijzigingen niet. [Methode en resultaten][perf] · 2027-01-01

Na een update van Studio, de JDK of Kotlin is het klassearchief van de compiler weer beschikbaar zodra Setup een onderdeel installeert. Zonder het archief duurt de eerste build van een nieuw Kotlin-project langer. De metingen gelden voor kleine voorbeeldapps op Linux.

Ook nieuw: een live Logcat-paneel, een native debugger voor Kotlin en Java, en deployment die controleert wat er is geïnstalleerd en maar één keer installeert.

### Grote projecten · Bloodroid Studio 0.3.1

Projecten van elke omvang kunnen nu worden geopend. De limiet van 10,000 bestanden is verdwenen. Studio slaat de index op schijf op, leest alleen gewijzigde bestanden opnieuw in en indexeert op de achtergrond terwijl je doorwerkt.

| Meting | 0.3.0 | 0.3.1 |
| --- | ---: | ---: |
| Grootste project dat kan worden geopend | 10,000 bestanden | Geen limiet. Getest met 100,000 bestanden |
| Eerste indexering van Thunderbird voor Android (8,695 bestanden) | 14.2 s | 1.33 s |
| Geheugengebruik bij het indexeren van 22.8 MB resource-XML | 6,375 MiB | 84 MiB |
| Eerste indexering van 100,000 bestanden | Niet mogelijk | 37 s · 104 MiB |
| Volgende doorloop over 100,000 ongewijzigde bestanden | Niet mogelijk | 0.43 s |

![Een Kotlin-bestand bewerken in een project met 100,000 bestanden terwijl de statusbalk laat zien dat het indexeren bezig is][indexing]

Gemeten op één Linux-VM met vier kernen. Het project met 100,000 bestanden is synthetisch. Windows 0.2.0 bevat deze engine niet. [Methode en resultaten][perf]

### Prestatiemetingen · Bloodroid Studio 0.2.0

We openden Orbit, een kleine Java-app, achtereenvolgens in Bloodroid Studio 0.2.0 en Android Studio Rabbit 3 (2026.2.3 Patch 1) op dezelfde virtuele machine met Ubuntu 24.04 x64. Er draaide steeds maar één IDE tegelijk. Elk resultaat is de mediaan van drie metingen, behalve de grootte na het uitpakken. Die hebben we één keer gemeten.

| Meetwaarde | Bloodroid Studio | Android Studio | Verschil met Android Studio |
| --- | ---: | ---: | ---: |
| Tijd tot de Java-editor klaar is bij een warme start | 251.59 ms | 5,263.68 ms | −95.22% |
| Tijd tot de Java-editor klaar is bij een koude start | 304.60 ms | 6,802.78 ms | −95.52% |
| Geheugengebruik in rust (PSS) | 252.15 MiB | 1,967.23 MiB | −87.18% |
| CPU-gebruik bij het verplaatsen van de cursor (% van één kern) | 5.416% | 64.577% | −91.61% |
| Grootte van alleen de uitgepakte IDE | 279.49 MB | 3,748.08 MB | −92.54% |
| Volledige Gradle-build na opschonen | 1,018.43 ms | 1,018.78 ms | −0.03% |

Voor een koude start stelden we het IDE-profiel opnieuw in of wisten we de cache van de IDE. De caches van het besturingssysteem bleven warm. De grootte is exclusief de SDK, Gradle en het project.

**De buildtijden met Gradle waren vrijwel gelijk.** Voor beide IDE’s voerden we dezelfde offline build uit buiten de IDE, zonder de Android Gradle Plugin. De geteste IDE bleef daarbij open. De resultaten gelden voor één klein project en kunnen bij grotere apps anders uitvallen.

[Methode en resultaten][perf] · [Ruwe gegevens (JSON)][data] · [Verificatie en beperkingen][verification]

## Licentie

Bloodroid Studio valt onder de [Apache License 2.0][license]. De pakketten bevatten [kennisgevingen van derden][notices]. Wil je helpen? Lees de [handleiding voor bijdragen][contributing].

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

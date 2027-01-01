# <img src="../../web/mark.svg" width="32" alt=""> Bloodroid Studio

Built with [orchestrator.inc](https://orchestrator.inc)

**Sostieni il progetto** · **[Buy Me a Coffee][coffee]** · **[Unisciti a noi su Discord][discord]**

**Italiano** · [English][en] · **[Tutte le 21 lingue][languages]**

Bloodroid Studio è un IDE desktop per lo sviluppo di app Android. L’interfaccia Electron viene eseguita in una sandbox e comunica con un backend nativo scritto in Blood.

Puoi modificare il codice Java, Kotlin e XML, effettuare ricerche nelle modifiche non salvate, consultare i messaggi di diagnostica e visualizzare l’anteprima dei layout offline, anche senza l’SDK Android.

## Download

| Piattaforma | Download | Installazione |
| --- | --- | --- |
| Ubuntu 24.04 / Debian 12, 13 · amd64 · **0.3.2** | [`bloodroid-studio_0.3.2_amd64.deb`][ubuntu]<br>96.3 MiB | Apri il pacchetto in [App Center][install]. Ubuntu installa gli strumenti per compilare offline il progetto di esempio in Java.<br>Debian: `sudo apt install ./bloodroid-studio_0.3.2_amd64.deb` |
| macOS 13+ · Apple Silicon · **0.3.2** | [`Bloodroid-Studio-0.3.2-arm64.tar.xz`][mac-arm]<br>80.9 MiB | Estrai l’archivio e trascina **Bloodroid Studio.app** nella cartella Applications. |
| macOS 13+ · Intel · **0.3.2** | [`Bloodroid-Studio-0.3.2-x64.tar.xz`][mac-intel]<br>89.6 MiB | Estrai l’archivio e trascina **Bloodroid Studio.app** nella cartella Applications. |
| Windows · x64 · Portatile · **0.2.0** | [`Bloodroid-Studio-0.2.0-windows-x64.7z`][windows]<br>97.7 MiB | Estrai l’intero archivio in un percorso locale breve che contenga solo caratteri ASCII, ad esempio `C:\Bloodroid`. Usa solo caratteri ASCII anche nei percorsi dei progetti. Avvia `Bloodroid Studio.exe`. |

[SHA256SUMS · 0.3.2][checksums] · [SHA256SUMS · Windows 0.2.0][win-checksums] · [Codice sorgente (0.3.2 tar.gz)][source]

Aggiorna manualmente tramite [GitHub Releases][releases]. La versione 0.3.2 per Ubuntu e macOS introduce il riutilizzo delle fasi di compilazione verificate, la duplicazione dello schermo del dispositivo, migliorie alla distribuzione, la navigazione nel codice, le anteprime Compose e i commit Git locali. Il terminale Bash è disponibile solo su Linux. Windows resta alla versione 0.2.0 finché la sua build non supporterà il nuovo motore per progetti di grandi dimensioni.

**Versioni di anteprima.** Le [app per macOS][mac] hanno una firma ad hoc e non sono state autenticate da Apple. Gatekeeper potrebbe bloccarle. La versione per Windows non è firmata ed è stata testata solo con Wine. Apri solo le versioni di cui ti fidi.

![Modifica del layout XML di Orbit con l’anteprima in tempo reale accanto al codice][workspace]

## Build più veloci · [Bloodroid Studio 0.3.2][release-032]

Le app Kotlin e Java si compilano più velocemente nella 0.3.2. Kotlin viene compilato in modo incrementale in un helper di build di breve durata che termina alla fine della build, le risorse vengono collegate con aapt2, i file di build di Gradle vengono letti in modo nativo e le app con più moduli si compilano senza Gradle.

| Misura | 0.3.1 | 0.3.2 |
| --- | ---: | ---: |
| App Kotlin: rebuild dopo una modifica al codice | 5.43 s | 4.03 s |
| App Kotlin: build pulita | 5.41 s | 4.32 s |
| App Kotlin: prima build | 9.21 s | 8.39 s |
| App Kotlin: prima build senza l’archivio di classi del compilatore | 9.21 s | 9.89 s |
| App Java: rebuild dopo una modifica al codice | 1.37 s | 1.16 s |
| App Kotlin: rebuild dopo una modifica XML | 914 ms | 403 ms |
| Build senza modifiche | 99 ms | 13 ms |
| Picco di memoria degli strumenti di build (modifica Kotlin) | 270 MiB | 246 MiB |
| Memoria a riposo con un progetto aperto | 238.5 MiB | 238.7 MiB |
| Strumenti di build rimasti in memoria dopo una build | Nessuno | Nessuno |

Le stesse build limitate a 2 core CPU e 4 GiB di memoria:

| Misura | 0.3.1 | 0.3.2 |
| --- | ---: | ---: |
| App Kotlin: rebuild dopo una modifica al codice | 5.72 s | 4.03 s |
| App Kotlin: build pulita | 5.78 s | 4.38 s |
| App Kotlin: prima build | 10.40 s | 9.20 s |
| App Kotlin: prima build senza l’archivio di classi del compilatore | 10.40 s | 10.59 s |
| App Java: rebuild dopo una modifica al codice | 1.42 s | 1.23 s |
| App Kotlin: rebuild dopo una modifica XML | 904 ms | 405 ms |
| Build senza modifiche | 97 ms | 13 ms |
| Picco di memoria degli strumenti di build (modifica Kotlin) | 284 MiB | 245 MiB |
| Memoria a riposo con un progetto aperto | 238.9 MiB | 239.5 MiB |
| Strumenti di build rimasti in memoria dopo una build | Nessuno | Nessuno |

Medie di cinque round alternati su una VM Linux a quattro core, con app di esempio generate. Windows 0.2.0 non include queste modifiche. [Metodo e risultati][perf] · 2027-01-01

Dopo un aggiornamento di Studio, del JDK o di Kotlin, l’archivio delle classi del compilatore torna disponibile quando la configurazione installa un componente. Senza l’archivio, la prima compilazione di un nuovo progetto Kotlin richiede più tempo. Le misure riguardano piccole app di esempio su Linux.

Altre novità: un pannello Logcat in tempo reale, un debugger nativo per Kotlin e Java e un deployment che verifica ciò che è installato e installa una sola volta.

## Progetti di grandi dimensioni · Bloodroid Studio 0.3.1

Ora si aprono progetti di qualsiasi dimensione. Il limite di 10,000 file non c’è più. Studio salva l’indice su disco, rilegge solo i file modificati e indicizza in background mentre continui a lavorare.

| Misura | 0.3.0 | 0.3.1 |
| --- | ---: | ---: |
| Progetto più grande che si può aprire | 10,000 file | Nessun limite. Testato con 100,000 file |
| Prima indicizzazione di Thunderbird per Android (8,695 file) | 14.2 s | 1.33 s |
| Memoria di indicizzazione per 22.8 MB di XML di risorse | 6,375 MiB | 84 MiB |
| Prima indicizzazione di 100,000 file | Non possibile | 37 s · 104 MiB |
| Passaggio successivo su 100,000 file invariati | Non possibile | 0.43 s |

![Modifica di un file Kotlin in un progetto da 100,000 file mentre la barra di stato mostra l’indicizzazione in corso][indexing]

Misure effettuate su una VM Linux a quattro core. Il progetto da 100,000 file è sintetico. Windows 0.2.0 non include questo motore. [Metodo e risultati][perf]

## Test delle prestazioni · Bloodroid Studio 0.2.0

Abbiamo aperto Orbit, una piccola app Java, prima in Bloodroid Studio 0.2.0 e poi in Android Studio Rabbit 3 (2026.2.3 Patch 1), sulla stessa macchina virtuale con Ubuntu 24.04 x64. Abbiamo eseguito un solo IDE alla volta. Ogni valore è la mediana di tre prove, tranne la dimensione dopo l’estrazione, misurata una sola volta.

| Metrica | Bloodroid Studio | Android Studio | Δ rispetto ad Android Studio |
| --- | ---: | ---: | ---: |
| Tempo di apertura dell’editor Java a caldo | 251.59 ms | 5,263.68 ms | −95.22% |
| Tempo di apertura dell’editor Java a freddo | 304.60 ms | 6,802.78 ms | −95.52% |
| Memoria utilizzata a riposo (PSS) | 252.15 MiB | 1,967.23 MiB | −87.18% |
| Uso della CPU durante lo spostamento del cursore (% di un core) | 5.416% | 64.577% | −91.61% |
| Dimensione del solo IDE dopo l’estrazione | 279.49 MB | 3,748.08 MB | −92.54% |
| Build pulita con Gradle | 1,018.43 ms | 1,018.78 ms | −0.03% |

Per gli avvii a freddo abbiamo reimpostato il profilo o la cache dell’IDE, senza svuotare le cache del sistema operativo. La dimensione dopo l’estrazione esclude l’SDK, Gradle e il progetto.

**I tempi di compilazione con Gradle sono stati quasi identici.** Con ciascun IDE aperto a turno, abbiamo eseguito la stessa build esterna offline senza il plug-in Android per Gradle. Questi risultati riguardano un unico progetto di piccole dimensioni e possono variare per app più grandi.

[Metodo e risultati][perf] · [Dati grezzi (JSON)][data] · [Verifiche e limiti][verification]

## Esegui la tua prima app

1. Scegli **New project** per creare un timer in Java o Kotlin in una cartella vuota oppure **Open project** per lavorare in una cartella esistente.
2. Apri **Manage tools** o **Studio setup**. Seleziona **Java & XML** o **Kotlin & XML**, verifica quali strumenti mancano e leggi le condizioni d’uso dell’SDK. ADB consente di collegarsi ai dispositivi. Per compilare servono anche [un JDK e l’SDK Android][setup].
3. Modifica `app/src/main/res/layout/activity_main.xml`. L’[anteprima][preview] offre un’indicazione di come apparirà il layout su Android. Verifica il risultato su un dispositivo.
4. Seleziona **Build**. Considera attendibili solo i progetti che hai esaminato. Gli script di compilazione possono eseguire comandi con i tuoi privilegi. Trovi l’APK di debug firmato in `app/build/outputs/apk/debug/`.
5. Attiva il debug USB e autorizza un computer attendibile oppure avvia un dispositivo virtuale. Seleziona il dispositivo di destinazione e fai clic su **Run**. Usa **Logcat** per consultare i log o **Debug** per impostare punti di interruzione nel codice Java.

[Scorciatoie dell’editor][editor] · [Configurazione USB][usb] · [Dispositivi e debug][devices]

## Progetti supportati

- Le **build dirette** usano il [sistema di compilazione di Blood][build] per i progetti generati con un solo modulo e script standard. Il sistema supporta i file JAR locali contenenti classi e [alcune dipendenze di Maven Central][deps].
- **Gradle** ha la precedenza se il progetto include un wrapper. Per le build personalizzate senza wrapper, installa **Gradle compatibility**. Studio esegue `:app:assembleDebug` e si aspetta di trovare l’APK di debug standard. Altri moduli, varianti di prodotto o file di output rinominati possono richiedere una procedura di build separata con Gradle.

## Compila e testa Studio

Su Linux x86-64, installa Git, Node.js 22.12+, npm, Clang e LLVM 18, GNU coreutils, awk, un linker e gli strumenti di compilazione standard. Usa un ambiente desktop grafico con le librerie di Electron e il supporto per la sandbox di Chromium. La build scarica la [versione prestabilita della toolchain di Anomaly Blood 0.0.30][blood], a meno che `ANOMALY_BLOOD_ROOT` non punti a una copia locale di quella revisione.

```sh
npm ci
npm run build:native
npm run check:native
npm start
```

Dopo aver chiuso Studio, esegui i test dalla radice del repository.

```sh
npm test
npm run test:desktop
```

[Prerequisiti per i test][tests] · [Architettura e creazione dei pacchetti dell’app desktop][desktop] · [Router nativo][router]

## Licenza

Bloodroid Studio è distribuito con la [Apache License 2.0][license]. I pacchetti includono le [note sui componenti di terze parti][notices]. Vuoi dare una mano? Leggi la [guida per chi contribuisce][contributing].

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

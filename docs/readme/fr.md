# <img src="../../web/mark.svg" width="32" alt=""> Bloodroid Studio

Built with [orchestrator.inc](https://orchestrator.inc)

**Soutenez le projet** · **[Buy Me a Coffee][coffee]** · **[Rejoignez-nous sur Discord][discord]**

**Français** · [English][en] · **[Les 21 langues][languages]**

Bloodroid Studio est un environnement de développement intégré (IDE) pour créer des applications Android sur ordinateur. Son interface Electron s’exécute dans un bac à sable et communique avec un moteur natif écrit en Blood.

Hors ligne, même sans le SDK Android, vous pouvez modifier du code Java, Kotlin et XML, rechercher du texte dans les modifications non enregistrées, consulter les diagnostics et prévisualiser les interfaces.

## Téléchargements

| Plateforme | Téléchargement | Installation |
| --- | --- | --- |
| Ubuntu 24.04 / Debian 12, 13 · amd64 · **0.3.2** | [`bloodroid-studio_0.3.2_amd64.deb`][ubuntu]<br>96.3 MiB | Ouvrez le paquet dans [App Center][install]. Ubuntu installe les outils nécessaires pour compiler le projet d’exemple Java hors ligne.<br>Debian: `sudo apt install ./bloodroid-studio_0.3.2_amd64.deb` |
| macOS 13+ · Apple Silicon · **0.3.2** | [`Bloodroid-Studio-0.3.2-arm64.tar.xz`][mac-arm]<br>80.9 MiB | Décompressez l’archive et faites glisser **Bloodroid Studio.app** dans le dossier Applications. |
| macOS 13+ · Intel · **0.3.2** | [`Bloodroid-Studio-0.3.2-x64.tar.xz`][mac-intel]<br>89.6 MiB | Décompressez l’archive et faites glisser **Bloodroid Studio.app** dans le dossier Applications. |
| Windows · x64 · Portable · **0.2.0** | [`Bloodroid-Studio-0.2.0-windows-x64.7z`][windows]<br>97.7 MiB | Décompressez toute l’archive dans un dossier local dont le chemin est court et ne contient que des caractères ASCII, comme `C:\Bloodroid`. Cette règle vaut aussi pour les chemins des projets. Lancez `Bloodroid Studio.exe`. |

[SHA256SUMS · 0.3.2][checksums] · [SHA256SUMS · Windows 0.2.0][win-checksums] · [Code source (0.3.2 tar.gz)][source]

Mettez à jour manuellement depuis [GitHub Releases][releases]. La version 0.3.2 pour Ubuntu et macOS permet de réutiliser les étapes de compilation vérifiées, de dupliquer l’écran de l’appareil, de naviguer dans le code, de prévisualiser Compose et de créer des commits Git locaux. Elle améliore aussi le déploiement. Le terminal Bash est réservé à Linux. Windows reste en version 0.2.0 tant que sa version ne prend pas en charge le nouveau moteur pour grands projets.

**Préversions.** Les [applications pour macOS][mac] portent une signature ad hoc et n’ont pas été notariées par Apple. Gatekeeper peut les bloquer. La version Windows n’est pas signée et n’a été testée que sous Wine. N’ouvrez que les versions auxquelles vous faites confiance.

![Interface d’Orbit en cours de modification dans l’éditeur XML, avec un aperçu en temps réel à droite][workspace]

## Des builds plus rapides · [Bloodroid Studio 0.3.2][release-032]

Les applications Kotlin et Java se compilent plus vite avec la version 0.3.2. Kotlin est compilé de façon incrémentale dans un assistant de build éphémère qui se ferme à la fin du build, les ressources sont liées avec aapt2, les fichiers de build Gradle sont lus nativement et les applications à plusieurs modules se compilent sans Gradle.

| Mesure | 0.3.1 | 0.3.2 |
| --- | ---: | ---: |
| Application Kotlin : rebuild après une modification du code | 5.43 s | 4.03 s |
| Application Kotlin : build complet | 5.41 s | 4.32 s |
| App Kotlin : première compilation | 9.21 s | 8.39 s |
| App Kotlin : première compilation sans l’archive de classes du compilateur | 9.21 s | 9.89 s |
| Application Java : rebuild après une modification du code | 1.37 s | 1.16 s |
| Application Kotlin : rebuild après une modification XML | 914 ms | 403 ms |
| Build sans aucun changement | 99 ms | 13 ms |
| Pic de mémoire des outils de build (modification Kotlin) | 270 MiB | 246 MiB |
| Mémoire au repos avec un projet ouvert | 238.5 MiB | 238.7 MiB |
| Outils de build restant en mémoire après un build | Aucun | Aucun |

Les mêmes builds, limités à 2 cœurs de processeur et 4 GiB de mémoire :

| Mesure | 0.3.1 | 0.3.2 |
| --- | ---: | ---: |
| Application Kotlin : rebuild après une modification du code | 5.72 s | 4.03 s |
| Application Kotlin : build complet | 5.78 s | 4.38 s |
| App Kotlin : première compilation | 10.40 s | 9.20 s |
| App Kotlin : première compilation sans l’archive de classes du compilateur | 10.40 s | 10.59 s |
| Application Java : rebuild après une modification du code | 1.42 s | 1.23 s |
| Application Kotlin : rebuild après une modification XML | 904 ms | 405 ms |
| Build sans aucun changement | 97 ms | 13 ms |
| Pic de mémoire des outils de build (modification Kotlin) | 284 MiB | 245 MiB |
| Mémoire au repos avec un projet ouvert | 238.9 MiB | 239.5 MiB |
| Outils de build restant en mémoire après un build | Aucun | Aucun |

Moyennes de cinq séries alternées sur une VM Linux à quatre cœurs, avec des applications d’exemple générées. Windows 0.2.0 n’inclut pas ces changements. [Méthode et résultats][perf] · 2027-01-01

Après une mise à jour de Studio, du JDK ou de Kotlin, l’archive de classes du compilateur est de nouveau disponible lorsque l’assistant installe un composant. Sans cette archive, la première compilation d’un nouveau projet Kotlin prend plus de temps. Les mesures portent sur de petites applications d’exemple sous Linux.

Également nouveau : un panneau Logcat en direct, un débogueur natif pour Kotlin et Java, et un déploiement qui vérifie ce qui est installé et n’installe qu’une seule fois.

## Grands projets · Bloodroid Studio 0.3.1

Les projets de toute taille s’ouvrent désormais. La limite de 10,000 fichiers a disparu. Studio enregistre son index sur le disque, ne relit que les fichiers modifiés et indexe en arrière-plan pendant que vous continuez à travailler.

| Mesure | 0.3.0 | 0.3.1 |
| --- | ---: | ---: |
| Plus grand projet pouvant être ouvert | 10,000 fichiers | Aucune limite. Testé avec 100,000 fichiers |
| Première indexation de Thunderbird pour Android (8,695 fichiers) | 14.2 s | 1.33 s |
| Mémoire d’indexation pour 22.8 MB de XML de ressources | 6,375 MiB | 84 MiB |
| Première indexation de 100,000 fichiers | Impossible | 37 s · 104 MiB |
| Passe suivante sur 100,000 fichiers inchangés | Impossible | 0.43 s |

![Modification d’un fichier Kotlin dans un projet de 100,000 fichiers pendant que la barre d’état indique l’indexation en cours][indexing]

Mesures effectuées sur une VM Linux à quatre cœurs. Le projet de 100,000 fichiers est synthétique. Windows 0.2.0 n’inclut pas ce moteur. [Méthode et résultats][perf]

## Mesures de performances · Bloodroid Studio 0.2.0

Nous avons ouvert Orbit, une petite application Java, tour à tour dans Bloodroid Studio 0.2.0 et Android Studio Rabbit 3 (2026.2.3 Patch 1), sur la même machine virtuelle Ubuntu 24.04 x64. Chaque valeur est la médiane de trois essais, sauf la taille après décompression, mesurée une seule fois.

| Indicateur | Bloodroid Studio | Android Studio | Écart avec Android Studio |
| --- | ---: | ---: | ---: |
| Temps d’ouverture de l’éditeur Java à chaud | 251.59 ms | 5,263.68 ms | −95.22% |
| Temps d’ouverture de l’éditeur Java à froid | 304.60 ms | 6,802.78 ms | −95.52% |
| Mémoire au repos (PSS) | 252.15 MiB | 1,967.23 MiB | −87.18% |
| Utilisation du processeur lors du déplacement du curseur (% d’un cœur) | 5.416% | 64.577% | −91.61% |
| Taille de l’IDE seul après décompression | 279.49 MB | 3,748.08 MB | −92.54% |
| Compilation complète avec Gradle après nettoyage | 1,018.43 ms | 1,018.78 ms | −0.03% |

Pour les démarrages à froid, nous avons réinitialisé le profil ou le cache de l’IDE tout en conservant le contenu des caches du système d’exploitation. La taille après décompression exclut le SDK, Gradle et le projet.

**Les temps de compilation avec Gradle étaient presque identiques.** Nous avons lancé la même compilation externe hors ligne avec chaque IDE ouvert à tour de rôle, sans le plug-in Android pour Gradle. Ces résultats portent sur un seul petit projet et peuvent varier pour des applications plus volumineuses.

[Méthode et résultats][perf] · [Données brutes (JSON)][data] · [Vérification et limites][verification]

## Exécuter votre première application

1. Choisissez **New project** pour créer un minuteur en Java ou en Kotlin dans un dossier vide, ou **Open project** pour travailler dans un dossier existant.
2. Ouvrez **Manage tools** ou **Studio setup**. Sélectionnez **Java & XML** ou **Kotlin & XML**, vérifiez quels outils manquent et lisez les conditions d’utilisation du SDK. ADB permet de se connecter aux appareils. La compilation nécessite aussi [un JDK et le SDK Android][setup].
3. Modifiez `app/src/main/res/layout/activity_main.xml`. L’[aperçu][preview] donne une approximation du rendu sous Android. Vérifiez le résultat sur un appareil.
4. Sélectionnez **Build**. Ne faites confiance qu’aux projets que vous avez examinés. Les scripts de compilation peuvent exécuter des commandes avec vos droits d’accès. Vous trouverez l’APK de débogage signé dans `app/build/outputs/apk/debug/`.
5. Activez le débogage USB et autorisez un ordinateur de confiance, ou démarrez un appareil virtuel. Sélectionnez l’appareil cible et cliquez sur **Run**. Utilisez **Logcat** pour consulter les journaux ou **Debug** pour définir des points d’arrêt en Java.

[Raccourcis de l’éditeur][editor] · [Configuration USB][usb] · [Appareils et débogage][devices]

## Projets pris en charge

- La **compilation directe** utilise le [moteur de compilation de Blood][build] pour les projets générés qui comportent un seul module et des scripts standard. Ce moteur prend en charge les fichiers JAR locaux contenant des classes et [certaines dépendances de Maven Central][deps].
- **Gradle** est prioritaire si le projet inclut un wrapper. Pour les compilations personnalisées sans wrapper, installez **Gradle compatibility**. Studio exécute `:app:assembleDebug` et attend l’APK de débogage standard. D’autres modules, des variantes de produit ou des fichiers de sortie renommés peuvent nécessiter une procédure de compilation Gradle distincte.

## Compiler et tester Studio

Sous Linux x86-64, installez Git, Node.js 22.12+, npm, Clang et LLVM 18, GNU coreutils, awk, un éditeur de liens et les outils de compilation habituels. Utilisez un environnement de bureau graphique disposant des bibliothèques d’Electron et prenant en charge le bac à sable de Chromium. La compilation télécharge la [version spécifiée de la chaîne d’outils Anomaly Blood 0.0.30][blood], sauf si `ANOMALY_BLOOD_ROOT` pointe vers une copie locale de cette révision.

```sh
npm ci
npm run build:native
npm run check:native
npm start
```

Après avoir fermé Studio, lancez les tests depuis la racine du dépôt.

```sh
npm test
npm run test:desktop
```

[Prérequis pour les tests][tests] · [Architecture et création des paquets de l’application de bureau][desktop] · [Routeur natif][router]

## Licence

Bloodroid Studio est distribué sous la [licence Apache 2.0][license]. Les paquets contiennent les [mentions des composants tiers][notices]. Envie d’aider ? Lisez le [guide de contribution][contributing].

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

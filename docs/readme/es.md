# <img src="../../web/mark.svg" width="32" alt=""> Bloodroid Studio

Built with [orchestrator.inc](https://orchestrator.inc)

**Apoya el proyecto** · **[Buy Me a Coffee][coffee]** · **[Únete a nuestro Discord][discord]**

**Español** · [English][en] · **[Los 21 idiomas][languages]**

Bloodroid Studio es un IDE de escritorio para desarrollar aplicaciones Android. La interfaz de Electron se ejecuta en un entorno aislado y se conecta a un backend nativo escrito en Blood.

Puedes editar Java, Kotlin y XML, buscar en los cambios sin guardar, consultar diagnósticos y previsualizar diseños sin conexión, incluso sin el SDK de Android.

## Bloodroid Studio v0.4.0

[Descargas · GitHub Releases][releases] · [Instalación y actualización][install] · [Plataformas compatibles][matrix] · [Pruebas de rendimiento][measured]

Elige un paquete publicado para tu sistema y verifica la suma SHA-256. Los paquetes disponibles varían según la versión.

![Edición del diseño XML de Orbit junto a su vista previa en tiempo real][workspace]

## Proyectos compatibles

Studio lee directamente los scripts de Gradle y los plugins de convención compatibles. Puede compilar aplicaciones de varios módulos aunque el proyecto incluya un wrapper. Si la compilación se detiene por un plugin no compatible o una tarea personalizada, ejecuta las tareas de Gradle necesarias fuera de Studio.

En proyectos sin scripts de Gradle, coloca [`bloodforge.toml`][config] en la raíz del proyecto.

[Guía de compilación][build] · [Maven][deps] · [Variantes (APK / AAB)][variants] · [C/C++][ndk] · [Pruebas y lint][checks]

[Lectura del modelo del proyecto · mediana · 4 vCPU · n=9][measured]<br>
AntennaPod **22.175 ms** · Now in Android **23.623 ms** · Thunderbird **117.663 ms**

## Ejecutar tu primera aplicación

1. Elige **New project** para crear un temporizador en Java o Kotlin en una carpeta vacía, o **Open project** para trabajar en una carpeta existente.
2. Abre **Manage tools** o **Studio setup**. Selecciona **Java & XML** o **Kotlin & XML**, comprueba qué herramientas faltan y lee las condiciones de uso del SDK. ADB permite conectarse a los dispositivos. Para compilar también necesitas [un JDK y el SDK de Android][setup].
3. Edita `app/src/main/res/layout/activity_main.xml`. La [vista previa][preview] muestra una aproximación de cómo se verá el diseño en Android. Comprueba el resultado en un dispositivo.
4. Selecciona **Build**. Confía solo en proyectos que hayas revisado. Los scripts de compilación pueden ejecutar comandos con tus permisos. Encontrarás el APK de depuración firmado en `app/build/outputs/apk/debug/`.
5. Activa la depuración por USB y autoriza un equipo de confianza, o inicia un dispositivo virtual. Selecciona el dispositivo de destino y pulsa **Run**. Usa **Logcat** para consultar los registros o **Debug** para establecer puntos de interrupción en Java.

[Atajos de teclado del editor][editor] · [Configuración de la conexión USB][usb] · [Dispositivos y depuración][devices]

## Compilar y probar Studio

En Linux x86-64, instala Git, Node.js 22.12+, npm, Clang y LLVM 18, GNU coreutils, awk, un enlazador y las herramientas de compilación habituales. Usa un entorno de escritorio gráfico con las bibliotecas de Electron y compatibilidad con el aislamiento de procesos de Chromium (sandbox). La compilación descarga la [versión fijada de la cadena de herramientas de Anomaly Blood 0.0.30][blood], salvo que `ANOMALY_BLOOD_ROOT` apunte a una copia local de esa revisión.

```sh
npm ci
sh packaging/toolchain.sh
npm run build:native
npm run check:native
npm start
```

Tras cerrar Studio, ejecuta las pruebas desde la raíz del repositorio.

```sh
npm test
npm run test:desktop
```

[Requisitos para las pruebas][tests] · [Arquitectura y empaquetado de la aplicación de escritorio][desktop] · [Enrutador nativo][router]

## Versiones anteriores

### Compilaciones más rápidas · [Bloodroid Studio 0.3.2][release-032]

Las apps de Kotlin y Java se compilan más rápido en 0.3.2. Kotlin se compila de forma incremental en un asistente de compilación de corta duración que se cierra al terminar, los recursos se enlazan con aapt2, los archivos de compilación de Gradle se leen de forma nativa y las apps con varios módulos se compilan sin Gradle.

| Medición | 0.3.1 | 0.3.2 |
| --- | ---: | ---: |
| App Kotlin: recompilación tras editar el código | 5.43 s | 4.03 s |
| App Kotlin: compilación limpia | 5.41 s | 4.32 s |
| App Kotlin: primera compilación | 9.21 s | 8.39 s |
| App Kotlin: primera compilación sin el archivo de clases del compilador | 9.21 s | 9.89 s |
| App Java: recompilación tras editar el código | 1.37 s | 1.16 s |
| App Kotlin: recompilación tras editar un XML | 914 ms | 403 ms |
| Compilación sin cambios | 99 ms | 13 ms |
| Pico de memoria de las herramientas de compilación (edición de Kotlin) | 270 MiB | 246 MiB |
| Memoria en reposo con un proyecto abierto | 238.5 MiB | 238.7 MiB |
| Herramientas de compilación que quedan en memoria tras compilar | Ninguna | Ninguna |

Las mismas compilaciones limitadas a 2 núcleos de CPU y 4 GiB de memoria:

| Medición | 0.3.1 | 0.3.2 |
| --- | ---: | ---: |
| App Kotlin: recompilación tras editar el código | 5.72 s | 4.03 s |
| App Kotlin: compilación limpia | 5.78 s | 4.38 s |
| App Kotlin: primera compilación | 10.40 s | 9.20 s |
| App Kotlin: primera compilación sin el archivo de clases del compilador | 10.40 s | 10.59 s |
| App Java: recompilación tras editar el código | 1.42 s | 1.23 s |
| App Kotlin: recompilación tras editar un XML | 904 ms | 405 ms |
| Compilación sin cambios | 97 ms | 13 ms |
| Pico de memoria de las herramientas de compilación (edición de Kotlin) | 284 MiB | 245 MiB |
| Memoria en reposo con un proyecto abierto | 238.9 MiB | 239.5 MiB |
| Herramientas de compilación que quedan en memoria tras compilar | Ninguna | Ninguna |

Medias de cinco rondas intercaladas en una VM Linux de cuatro núcleos, con apps de ejemplo generadas. Windows 0.2.0 no incluye estos cambios. [Método y resultados][perf] · 2027-01-01

Tras actualizar Studio, el JDK o Kotlin, el archivo de clases del compilador vuelve a estar disponible cuando la configuración instala un componente. Sin el archivo, la primera compilación de un proyecto Kotlin nuevo tarda más. Las mediciones corresponden a pequeñas apps de ejemplo en Linux.

También es nuevo: un panel de Logcat en vivo, un depurador nativo para Kotlin y Java, y un despliegue que comprueba lo que está instalado e instala una sola vez.

### Proyectos grandes · Bloodroid Studio 0.3.1

Ahora se abren proyectos de cualquier tamaño. Se ha eliminado el límite de 10,000 archivos. Studio guarda el índice en disco, vuelve a leer solo los archivos modificados e indexa en segundo plano mientras sigues editando.

| Medición | 0.3.0 | 0.3.1 |
| --- | ---: | ---: |
| Proyecto más grande que se puede abrir | 10,000 archivos | Sin límite. Probado con 100,000 archivos |
| Primera indexación de Thunderbird para Android (8,695 archivos) | 14.2 s | 1.33 s |
| Memoria de indexación para 22.8 MB de XML de recursos | 6,375 MiB | 84 MiB |
| Primera indexación de 100,000 archivos | No es posible | 37 s · 104 MiB |
| Pasada posterior sobre 100,000 archivos sin cambios | No es posible | 0.43 s |

![Edición de un archivo Kotlin en un proyecto de 100,000 archivos mientras la barra de estado muestra la indexación en curso][indexing]

Medido en una VM Linux de cuatro núcleos. El proyecto de 100,000 archivos es sintético. Windows 0.2.0 no incluye este motor. [Método y resultados][perf]

### Pruebas de rendimiento · Bloodroid Studio 0.2.0

Ejecutamos Bloodroid Studio 0.2.0 y Android Studio Rabbit 3 (2026.2.3 Patch 1) uno tras otro en la misma máquina virtual con Ubuntu 24.04 x64. Usamos Orbit, una pequeña aplicación en Java. Los valores son las medianas de tres pruebas, salvo el tamaño tras la descompresión, que medimos una sola vez.

| Métrica | Bloodroid Studio | Android Studio | Δ respecto a Android Studio |
| --- | ---: | ---: | ---: |
| Arranque en caliente hasta que el editor de Java está listo | 251.59 ms | 5,263.68 ms | −95.22% |
| Arranque en frío hasta que el editor de Java está listo | 304.60 ms | 6,802.78 ms | −95.52% |
| Memoria en reposo (PSS) | 252.15 MiB | 1,967.23 MiB | −87.18% |
| Uso de CPU al mover el cursor (% de un núcleo) | 5.416% | 64.577% | −91.61% |
| Tamaño del IDE solo, una vez descomprimido | 279.49 MB | 3,748.08 MB | −92.54% |
| Compilación limpia con Gradle | 1,018.43 ms | 1,018.78 ms | −0.03% |

En los arranques en frío restablecimos el perfil o la caché del IDE y conservamos el contenido de las cachés del sistema operativo. El tamaño del IDE descomprimido no incluye el SDK, Gradle ni el proyecto.

**Los tiempos de compilación con Gradle fueron casi idénticos.** Con cada IDE abierto, ejecutamos la misma compilación externa sin conexión y sin el complemento de Android para Gradle. Estos resultados corresponden a un único proyecto pequeño y pueden variar en aplicaciones más grandes.

[Método y resultados][perf] · [Datos sin procesar (JSON)][data] · [Verificación y limitaciones][verification]

## Licencia

Bloodroid Studio se distribuye bajo la [Apache License 2.0][license]. Los paquetes incluyen [avisos de terceros][notices]. ¿Quieres ayudar? Lee la [guía de contribución][contributing].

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

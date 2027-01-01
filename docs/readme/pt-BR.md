# <img src="../../web/mark.svg" width="32" alt=""> Bloodroid Studio

Built with [orchestrator.inc](https://orchestrator.inc)

**Apoie o projeto** · **[Buy Me a Coffee][coffee]** · **[Participe do nosso Discord][discord]**

**Português do Brasil** · [English][en] · **[Todos os 21 idiomas][languages]**

O Bloodroid Studio é um IDE de desktop para desenvolver aplicativos Android. A interface do Electron é executada em um ambiente isolado e se conecta a um backend nativo escrito em Blood.

Mesmo sem o SDK do Android, você pode editar Java, Kotlin e XML, pesquisar em alterações não salvas, consultar diagnósticos e pré-visualizar layouts, tudo offline.

## Downloads

| Plataforma | Download | Instalação |
| --- | --- | --- |
| Ubuntu 24.04 / Debian 12, 13 · amd64 · **0.3.2** | [`bloodroid-studio_0.3.2_amd64.deb`][ubuntu]<br>96.3 MiB | Abra o pacote no [App Center][install]. O Ubuntu instala as ferramentas para compilar o projeto de exemplo em Java offline.<br>Debian: `sudo apt install ./bloodroid-studio_0.3.2_amd64.deb` |
| macOS 13+ · Apple Silicon · **0.3.2** | [`Bloodroid-Studio-0.3.2-arm64.tar.xz`][mac-arm]<br>80.9 MiB | Extraia o arquivo e arraste **Bloodroid Studio.app** para a pasta Applications. |
| macOS 13+ · Intel · **0.3.2** | [`Bloodroid-Studio-0.3.2-x64.tar.xz`][mac-intel]<br>89.6 MiB | Extraia o arquivo e arraste **Bloodroid Studio.app** para a pasta Applications. |
| Windows · x64 · Portátil · **0.2.0** | [`Bloodroid-Studio-0.2.0-windows-x64.7z`][windows]<br>97.7 MiB | Extraia todo o conteúdo do arquivo em um caminho local curto que contenha apenas caracteres ASCII, como `C:\Bloodroid`. Os caminhos dos projetos também devem conter apenas caracteres ASCII. Execute `Bloodroid Studio.exe`. |

[SHA256SUMS · 0.3.2][checksums] · [SHA256SUMS · Windows 0.2.0][win-checksums] · [Código-fonte (0.3.2 tar.gz)][source]

Atualize manualmente pelo [GitHub Releases][releases]. A versão 0.3.2 para Ubuntu e macOS traz reutilização de etapas de compilação verificadas, espelhamento da tela do dispositivo, melhorias na implantação, navegação pelo código, prévias do Compose e commits locais no Git. O terminal Bash só está disponível no Linux. O Windows continua na versão 0.2.0 até que sua compilação seja compatível com o novo mecanismo para projetos grandes.

**Versões preliminares.** Os [aplicativos para macOS][mac] têm assinatura ad hoc e não passaram pela notarização da Apple. O Gatekeeper pode bloqueá-los. A versão para Windows não é assinada e só foi testada no Wine. Abra apenas versões em que você confia.

![Edição do layout XML do Orbit ao lado da prévia em tempo real][workspace]

## Builds mais rápidos · [Bloodroid Studio 0.3.2][release-032]

Apps em Kotlin e Java compilam mais rápido na 0.3.2. O Kotlin é compilado de forma incremental em um auxiliar de build de curta duração que encerra quando o build termina, os recursos são vinculados com o aapt2, os arquivos de build do Gradle são lidos de forma nativa e apps com vários módulos são compilados sem o Gradle.

| Medição | 0.3.1 | 0.3.2 |
| --- | ---: | ---: |
| App Kotlin: rebuild após editar o código | 5.43 s | 4.03 s |
| App Kotlin: build limpo | 5.41 s | 4.32 s |
| App Kotlin: primeira compilação | 9.21 s | 8.39 s |
| App Kotlin: primeira compilação sem o arquivo de classes do compilador | 9.21 s | 9.89 s |
| App Java: rebuild após editar o código | 1.37 s | 1.16 s |
| App Kotlin: rebuild após editar um XML | 914 ms | 403 ms |
| Build sem alterações | 99 ms | 13 ms |
| Pico de memória das ferramentas de build (edição em Kotlin) | 270 MiB | 246 MiB |
| Memória em repouso com um projeto aberto | 238.5 MiB | 238.7 MiB |
| Ferramentas de build que ficam na memória após um build | Nenhuma | Nenhuma |

Os mesmos builds limitados a 2 núcleos de CPU e 4 GiB de memória:

| Medição | 0.3.1 | 0.3.2 |
| --- | ---: | ---: |
| App Kotlin: rebuild após editar o código | 5.72 s | 4.03 s |
| App Kotlin: build limpo | 5.78 s | 4.38 s |
| App Kotlin: primeira compilação | 10.40 s | 9.20 s |
| App Kotlin: primeira compilação sem o arquivo de classes do compilador | 10.40 s | 10.59 s |
| App Java: rebuild após editar o código | 1.42 s | 1.23 s |
| App Kotlin: rebuild após editar um XML | 904 ms | 405 ms |
| Build sem alterações | 97 ms | 13 ms |
| Pico de memória das ferramentas de build (edição em Kotlin) | 284 MiB | 245 MiB |
| Memória em repouso com um projeto aberto | 238.9 MiB | 239.5 MiB |
| Ferramentas de build que ficam na memória após um build | Nenhuma | Nenhuma |

Médias de cinco rodadas intercaladas em uma VM Linux de quatro núcleos, com apps de exemplo gerados. O Windows 0.2.0 não inclui essas mudanças. [Método e resultados][perf] · 2027-01-01

Após atualizar o Studio, o JDK ou o Kotlin, o arquivo de classes do compilador volta a ficar disponível quando a configuração instala um componente. Sem esse arquivo, a primeira compilação de um novo projeto Kotlin demora mais. As medições usaram pequenos apps de exemplo no Linux.

Também é novidade: um painel do Logcat ao vivo, um depurador nativo para Kotlin e Java e uma implantação que verifica o que está instalado e instala apenas uma vez.

## Projetos grandes · Bloodroid Studio 0.3.1

Agora é possível abrir projetos de qualquer tamanho. O limite de 10,000 arquivos foi removido. O Studio salva o índice em disco, relê apenas os arquivos alterados e indexa em segundo plano enquanto você continua editando.

| Medição | 0.3.0 | 0.3.1 |
| --- | ---: | ---: |
| Maior projeto que pode ser aberto | 10,000 arquivos | Sem limite. Testado com 100,000 arquivos |
| Primeira indexação do Thunderbird para Android (8,695 arquivos) | 14.2 s | 1.33 s |
| Memória de indexação para 22.8 MB de XML de recursos | 6,375 MiB | 84 MiB |
| Primeira indexação de 100,000 arquivos | Não é possível | 37 s · 104 MiB |
| Passagem seguinte por 100,000 arquivos inalterados | Não é possível | 0.43 s |

![Edição de um arquivo Kotlin em um projeto de 100,000 arquivos enquanto a barra de status mostra a indexação em andamento][indexing]

Medido em uma VM Linux de quatro núcleos. O projeto de 100,000 arquivos é sintético. O Windows 0.2.0 não inclui esse mecanismo. [Método e resultados][perf]

## Testes de desempenho · Bloodroid Studio 0.2.0

Executamos o Bloodroid Studio 0.2.0 e o Android Studio Rabbit 3 (2026.2.3 Patch 1), um de cada vez, na mesma máquina virtual com Ubuntu 24.04 x64. Usamos o Orbit, um pequeno aplicativo em Java. Os valores são as medianas de três execuções, exceto o tamanho após a extração, que medimos uma única vez.

| Métrica | Bloodroid Studio | Android Studio | Δ em relação ao Android Studio |
| --- | ---: | ---: | ---: |
| Inicialização a quente até o editor Java ficar pronto | 251.59 ms | 5,263.68 ms | −95.22% |
| Inicialização a frio até o editor Java ficar pronto | 304.60 ms | 6,802.78 ms | −95.52% |
| Memória em repouso (PSS) | 252.15 MiB | 1,967.23 MiB | −87.18% |
| Uso de CPU ao mover o cursor (% de um núcleo) | 5.416% | 64.577% | −91.61% |
| Tamanho apenas do IDE após a extração | 279.49 MB | 3,748.08 MB | −92.54% |
| Compilação limpa com o Gradle | 1,018.43 ms | 1,018.78 ms | −0.03% |

Nas inicializações a frio, redefinimos o perfil ou o cache do IDE e preservamos o conteúdo dos caches do sistema operacional. O tamanho após a extração não inclui o SDK, o Gradle nem o projeto.

**Os tempos de compilação com o Gradle foram quase idênticos.** Com cada IDE aberto, executamos a mesma compilação externa, offline e sem o plug-in do Android para Gradle. Esses resultados se referem a um único projeto pequeno e podem variar em aplicativos maiores.

[Método e resultados][perf] · [Dados brutos (JSON)][data] · [Verificação e limitações][verification]

## Executar seu primeiro aplicativo

1. Selecione **New project** para criar um temporizador em Java ou Kotlin em uma pasta vazia ou **Open project** para trabalhar em uma pasta existente.
2. Abra **Manage tools** ou **Studio setup**. Selecione **Java & XML** ou **Kotlin & XML**, confira quais ferramentas faltam e leia os termos de uso do SDK. O ADB permite a conexão com os dispositivos. Para compilar, você também precisa de [um JDK e do SDK do Android][setup].
3. Edite `app/src/main/res/layout/activity_main.xml`. A [prévia][preview] mostra aproximadamente como o Android vai exibir o layout. Confira o resultado em um dispositivo.
4. Selecione **Build**. Só marque como confiáveis os projetos que você já revisou. Os scripts de compilação podem executar comandos com as suas permissões. O APK de depuração assinado fica em `app/build/outputs/apk/debug/`.
5. Ative a depuração USB e autorize um computador de confiança ou inicie um dispositivo virtual. Selecione o dispositivo de destino e clique em **Run**. Use **Logcat** para consultar os logs ou **Debug** para definir pontos de interrupção em Java.

[Atalhos do editor][editor] · [Configuração da conexão USB][usb] · [Dispositivos e depuração][devices]

## Projetos compatíveis

- As **compilações diretas** usam o [sistema de compilação do Blood][build] nos projetos gerados com um único módulo e scripts padrão. Ele aceita arquivos JAR locais com classes e [algumas dependências do Maven Central][deps].
- O **Gradle** tem prioridade quando o projeto inclui um wrapper. Para compilações personalizadas sem wrapper, instale **Gradle compatibility**. O Studio executa `:app:assembleDebug` e espera encontrar o APK de depuração padrão. Outros módulos, variantes de produto ou arquivos de saída renomeados podem exigir um fluxo de trabalho separado com o Gradle.

## Compilar e testar o Studio

No Linux x86-64, instale Git, Node.js 22.12+, npm, Clang e LLVM 18, GNU coreutils, awk, um vinculador e as ferramentas de compilação padrão. Use um ambiente gráfico com as bibliotecas do Electron e suporte ao sandbox do Chromium. A compilação baixa a [versão fixada da cadeia de ferramentas do Anomaly Blood 0.0.30][blood], a menos que `ANOMALY_BLOOD_ROOT` aponte para uma cópia local dessa revisão.

```sh
npm ci
npm run build:native
npm run check:native
npm start
```

Depois de fechar o Studio, execute os testes na raiz do repositório.

```sh
npm test
npm run test:desktop
```

[Pré-requisitos para os testes][tests] · [Arquitetura e empacotamento do aplicativo de desktop][desktop] · [Roteador nativo][router]

## Licença

O Bloodroid Studio é licenciado sob a [Apache License 2.0][license]. Os pacotes incluem [avisos de terceiros][notices]. Quer ajudar? Leia o [guia de contribuição][contributing].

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

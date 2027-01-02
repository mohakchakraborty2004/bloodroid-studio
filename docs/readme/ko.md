# <img src="../../web/mark.svg" width="32" alt=""> Bloodroid Studio

Built with [orchestrator.inc](https://orchestrator.inc)

**프로젝트 후원하기** · **[Buy Me a Coffee][coffee]** · **[Discord에 참여하기][discord]**

**한국어** · [English][en] · **[전체 21개 언어][languages]**

Bloodroid Studio는 Android 개발용 데스크톱 IDE입니다. 샌드박스에서 실행되는 Electron 인터페이스가 Blood로 작성된 네이티브 백엔드에 연결됩니다.

Android SDK가 없어도 오프라인에서 Java, Kotlin, XML 파일을 편집하고 저장하지 않은 변경 사항까지 검색할 수 있습니다. 진단 결과를 확인하고 레이아웃을 미리 볼 수도 있습니다.

## Bloodroid Studio v0.4.0

[다운로드 · GitHub Releases][releases] · [설치 및 업그레이드][install] · [지원 플랫폼][matrix] · [벤치마크][measured]

사용 중인 시스템에 맞게 배포된 패키지를 선택하고 SHA-256 값을 확인하세요. 릴리스마다 제공되는 패키지가 다릅니다.

![Orbit의 XML 레이아웃을 편집하는 화면과 오른쪽에 표시된 실시간 미리 보기][workspace]

## 지원하는 프로젝트 유형

Studio는 지원하는 Gradle 스크립트와 컨벤션 플러그인을 직접 읽습니다. 래퍼가 있는 프로젝트에서도 여러 모듈로 구성된 앱을 빌드할 수 있습니다. 지원하지 않는 플러그인이나 사용자 지정 작업으로 빌드가 중단되면 Studio 외부에서 필요한 Gradle 작업을 실행하세요.

[빌드 가이드][build] · [`bloodforge.toml` · PR #69][config] · [Maven][deps] · [빌드 변형 (APK / AAB)][variants] · [C/C++][ndk] · [테스트 및 린트][checks]

[프로젝트 모델 읽기 · 중앙값 · 4 vCPU · n=9][measured]<br>
AntennaPod **22.175 ms** · Now in Android **23.623 ms** · Thunderbird **117.663 ms**

## 첫 앱 실행하기

1. **New project**를 선택해 빈 폴더에 Java 또는 Kotlin으로 타이머 앱을 만듭니다. 기존 폴더에서 작업하려면 **Open project**를 선택합니다.
2. **Manage tools** 또는 **Studio setup**을 엽니다. **Java & XML** 또는 **Kotlin & XML**을 선택하고 누락된 도구와 SDK 약관을 확인합니다. 기기 연결에는 ADB를 사용합니다. 빌드하려면 [JDK와 Android SDK][setup]도 필요합니다.
3. `app/src/main/res/layout/activity_main.xml`을 편집합니다. [미리 보기][preview]는 Android에서 실제로 렌더링되는 화면과 다를 수 있으므로 기기에서 결과를 확인하세요.
4. **Build**를 선택합니다. 직접 검토한 프로젝트만 신뢰하세요. 빌드 스크립트는 사용자의 권한으로 명령을 실행할 수 있습니다. 서명된 디버그 APK는 `app/build/outputs/apk/debug/`에 생성됩니다.
5. USB 디버깅을 켜고 신뢰할 수 있는 컴퓨터의 연결을 허용하거나 가상 기기를 시작합니다. 대상 기기를 선택한 후 **Run**을 누릅니다. 로그를 보려면 **Logcat**을, Java 중단점을 설정하려면 **Debug**를 사용합니다.

[편집기 단축키][editor] · [USB 설정][usb] · [기기 및 디버깅][devices]

## Studio 빌드 및 테스트

Linux x86-64에 Git, Node.js 22.12+, npm, Clang과 LLVM 버전 18, GNU coreutils, awk, 링커 및 표준 빌드 도구를 설치합니다. Electron에 필요한 라이브러리가 설치되어 있고 Chromium 샌드박스를 지원하는 그래픽 데스크톱 환경을 사용하세요. 빌드 시 [지정된 버전의 Anomaly Blood 0.0.30 도구 모음][blood]을 가져옵니다. `ANOMALY_BLOOD_ROOT`가 해당 버전을 압축 해제한 디렉터리를 가리키면 그 복사본을 사용합니다.

```sh
npm ci
sh packaging/toolchain.sh
npm run build:native
npm run check:native
npm start
```

Studio를 닫은 후 저장소 루트에서 테스트를 실행합니다.

```sh
npm test
npm run test:desktop
```

[테스트 사전 요구 사항][tests] · [데스크톱 앱 아키텍처 및 패키징][desktop] · [네이티브 라우터][router]

## 이전 릴리스

### 더 빠른 빌드 · [Bloodroid Studio 0.3.2][release-032]

0.3.2에서는 Kotlin 앱과 Java 앱이 더 빠르게 빌드됩니다. Kotlin은 빌드가 끝나면 종료되는 단기 빌드 헬퍼에서 증분 컴파일되고, 리소스는 aapt2로 링크되며, Gradle 빌드 파일은 네이티브로 읽고, 여러 모듈로 된 앱은 Gradle 없이 빌드됩니다.

| 측정 항목 | 0.3.1 | 0.3.2 |
| --- | ---: | ---: |
| Kotlin 앱: 코드 수정 후 리빌드 | 5.43 s | 4.03 s |
| Kotlin 앱: 클린 빌드 | 5.41 s | 4.32 s |
| Kotlin 앱: 첫 빌드 | 9.21 s | 8.39 s |
| Kotlin 앱: 컴파일러 클래스 아카이브 없이 첫 빌드 | 9.21 s | 9.89 s |
| Java 앱: 코드 수정 후 리빌드 | 1.37 s | 1.16 s |
| Kotlin 앱: XML 수정 후 리빌드 | 914 ms | 403 ms |
| 변경 사항이 없는 빌드 | 99 ms | 13 ms |
| 빌드 도구의 최대 메모리(Kotlin 수정) | 270 MiB | 246 MiB |
| 프로젝트를 연 상태의 유휴 메모리 | 238.5 MiB | 238.7 MiB |
| 빌드 후 메모리에 남는 빌드 도구 | 없음 | 없음 |

같은 빌드를 CPU 코어 2개와 메모리 4 GiB로 제한한 경우:

| 측정 항목 | 0.3.1 | 0.3.2 |
| --- | ---: | ---: |
| Kotlin 앱: 코드 수정 후 리빌드 | 5.72 s | 4.03 s |
| Kotlin 앱: 클린 빌드 | 5.78 s | 4.38 s |
| Kotlin 앱: 첫 빌드 | 10.40 s | 9.20 s |
| Kotlin 앱: 컴파일러 클래스 아카이브 없이 첫 빌드 | 10.40 s | 10.59 s |
| Java 앱: 코드 수정 후 리빌드 | 1.42 s | 1.23 s |
| Kotlin 앱: XML 수정 후 리빌드 | 904 ms | 405 ms |
| 변경 사항이 없는 빌드 | 97 ms | 13 ms |
| 빌드 도구의 최대 메모리(Kotlin 수정) | 284 MiB | 245 MiB |
| 프로젝트를 연 상태의 유휴 메모리 | 238.9 MiB | 239.5 MiB |
| 빌드 후 메모리에 남는 빌드 도구 | 없음 | 없음 |

4코어 Linux VM 한 대에서 생성한 샘플 앱으로 번갈아 실행한 5회 라운드의 평균입니다. Windows 0.2.0에는 이 변경 사항이 포함되어 있지 않습니다. [측정 방법 및 결과][perf] · 2027-01-01

Studio, JDK 또는 Kotlin을 업데이트하면 설정에서 다음 구성 요소를 설치할 때 컴파일러 클래스 아카이브를 다시 사용할 수 있습니다. 아카이브가 없으면 새 Kotlin 프로젝트의 첫 빌드가 더 오래 걸립니다. 측정에는 Linux에서 실행한 소규모 샘플 앱을 사용했습니다.

그 밖의 새 기능: 실시간 Logcat 패널, Kotlin과 Java용 네이티브 디버거, 설치된 내용을 확인하고 한 번만 설치하는 배포.

### 대규모 프로젝트 · Bloodroid Studio 0.3.1

이제 어떤 크기의 프로젝트도 열 수 있습니다. 10,000개 파일 제한이 사라졌습니다. Studio는 인덱스를 디스크에 저장하고, 변경된 파일만 다시 읽으며, 편집을 계속하는 동안 백그라운드에서 인덱싱합니다.

| 측정 항목 | 0.3.0 | 0.3.1 |
| --- | ---: | ---: |
| 열 수 있는 가장 큰 프로젝트 | 파일 10,000개 | 제한 없음. 파일 100,000개로 테스트 |
| Thunderbird for Android 첫 인덱싱(파일 8,695개) | 14.2 s | 1.33 s |
| 22.8 MB 리소스 XML 인덱싱 메모리 | 6,375 MiB | 84 MiB |
| 파일 100,000개 첫 인덱싱 | 불가능 | 37 s · 104 MiB |
| 변경 없는 파일 100,000개 재실행 | 불가능 | 0.43 s |

![파일 100,000개 프로젝트에서 Kotlin 파일을 편집하는 동안 상태 표시줄에 인덱싱 진행 상황이 표시된 모습][indexing]

4코어 Linux VM 한 대에서 측정했습니다. 파일 100,000개 프로젝트는 합성한 것입니다. Windows 0.2.0에는 이 엔진이 포함되어 있지 않습니다. [측정 방법 및 결과][perf]

### 벤치마크 · Bloodroid Studio 0.2.0

동일한 Ubuntu 24.04 x64 가상 머신에서 Bloodroid Studio 0.2.0과 Android Studio Rabbit 3 (2026.2.3 Patch 1)을 한 번에 하나씩 실행해 소규모 Java 앱인 Orbit을 열었습니다. 압축을 푼 후의 크기는 한 번만 측정했고, 나머지 수치는 세 번 측정한 결과의 중앙값입니다.

| 측정 항목 | Bloodroid Studio | Android Studio | Android Studio 대비 변화율 |
| --- | ---: | ---: | ---: |
| Java 편집기 준비 시간(웜 스타트) | 251.59 ms | 5,263.68 ms | −95.22% |
| Java 편집기 준비 시간(콜드 스타트) | 304.60 ms | 6,802.78 ms | −95.52% |
| 유휴 상태의 메모리 사용량(PSS) | 252.15 MiB | 1,967.23 MiB | −87.18% |
| 커서 이동 중 CPU 사용률(코어 하나 기준) | 5.416% | 64.577% | −91.61% |
| 압축 해제 후 크기(IDE만 포함) | 279.49 MB | 3,748.08 MB | −92.54% |
| Gradle 클린 빌드 | 1,018.43 ms | 1,018.78 ms | −0.03% |

콜드 스타트 측정 시 IDE 프로필이나 캐시를 초기화하고 운영체제 캐시는 그대로 유지했습니다. 압축 해제 후 크기에는 SDK, Gradle, 프로젝트가 포함되지 않습니다.

**Gradle 빌드 시간은 거의 같았습니다.** 각 IDE를 하나씩 열어 둔 상태에서 Android Gradle 플러그인 없이 IDE 외부에서 동일한 오프라인 빌드를 실행했습니다. 소규모 프로젝트 하나만 테스트했으므로 대규모 앱에서는 결과가 다를 수 있습니다.

[측정 방법 및 결과][perf] · [원시 데이터(JSON)][data] · [검증 결과 및 한계][verification]

## 라이선스

Bloodroid Studio는 [Apache License 2.0][license]에 따라 배포됩니다. 패키지에는 [서드파티 고지][notices]가 포함되어 있습니다. 돕고 싶다면 [기여 가이드][contributing]를 읽어 보세요.

[en]: ../../README.md
[languages]: ../languages.md
[matrix]: ../support.md
[measured]: ../../perf/README.md#v040
[variants]: ../release-builds.md
[ndk]: ../native-builds.md
[checks]: ../tests.md
[config]: ../android-build.md#native-configuration-preview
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

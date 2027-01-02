# <img src="../../web/mark.svg" width="32" alt=""> Bloodroid Studio

Built with [orchestrator.inc](https://orchestrator.inc)

**支持本專案** · **[Buy Me a Coffee][coffee]** · **[加入我們的 Discord][discord]**

**繁體中文** · [English][en] · **[全部 21 種語言][languages]**

Bloodroid Studio 是一款用於開發 Android 應用程式的桌面 IDE。Electron 介面在沙箱中執行，並連接至以 Blood 撰寫的原生後端。

即使未安裝 Android SDK，也能離線編輯 Java、Kotlin 和 XML 檔案、搜尋尚未儲存的內容、查看診斷資訊及預覽版面配置。

## 下載

| 平台 | 下載 | 安裝方式 |
| --- | --- | --- |
| Ubuntu 24.04 / Debian 12, 13 · amd64 · **0.3.2** | [`bloodroid-studio_0.3.2_amd64.deb`][ubuntu]<br>96.3 MiB | 使用 [App Center][install] 開啟安裝套件。Ubuntu 會安裝離線建置 Java 範例專案所需的工具。<br>Debian: `sudo apt install ./bloodroid-studio_0.3.2_amd64.deb` |
| macOS 13+ · Apple Silicon · **0.3.2** | [`Bloodroid-Studio-0.3.2-arm64.tar.xz`][mac-arm]<br>80.9 MiB | 解壓縮後，將 **Bloodroid Studio.app** 拖曳至 Applications 資料夾。 |
| macOS 13+ · Intel · **0.3.2** | [`Bloodroid-Studio-0.3.2-x64.tar.xz`][mac-intel]<br>89.6 MiB | 解壓縮後，將 **Bloodroid Studio.app** 拖曳至 Applications 資料夾。 |
| Windows · x64 · 免安裝版 · **0.2.0** | [`Bloodroid-Studio-0.2.0-windows-x64.7z`][windows]<br>97.7 MiB | 將整個壓縮檔解壓縮至本機，選用較短且僅含 ASCII 字元的路徑，例如 `C:\Bloodroid`。專案路徑也只能包含 ASCII 字元。執行 `Bloodroid Studio.exe`。 |

[SHA256SUMS · 0.3.2][checksums] · [SHA256SUMS · Windows 0.2.0][win-checksums] · [原始碼 (0.3.2 tar.gz)][source]

請透過 [GitHub Releases][releases] 手動更新。Ubuntu 和 macOS 版 0.3.2 支援重用已驗證的建置階段、裝置鏡像、改良的部署流程、程式碼導覽、Compose 預覽和本機 Git 提交。Bash 終端機僅適用於 Linux。在 Windows 版本支援新的大型專案引擎之前，Windows 版仍為 0.2.0。

**預覽版注意事項**　[macOS 版應用程式][mac] 採用臨時簽章（ad hoc），未經 Apple 公證，Gatekeeper 可能會阻止其執行。Windows 版沒有數位簽章，且僅在 Wine 環境下測試過。請只開啟來源可信的版本。

![編輯 Orbit 的 XML 版面配置時，右側顯示即時預覽][workspace]

## 更快的建置 · [Bloodroid Studio 0.3.2][release-032]

在 0.3.2 中，Kotlin 與 Java 應用程式的建置更快。Kotlin 會在一個短暫存在的建置輔助程序中增量編譯，建置結束後該程序即結束；資源以 aapt2 連結，Gradle 建置檔由原生程式碼直接讀取，多模組應用程式不需要 Gradle 即可建置。

| 測量項目 | 0.3.1 | 0.3.2 |
| --- | ---: | ---: |
| Kotlin 應用程式：修改程式碼後重新建置 | 5.43 s | 4.03 s |
| Kotlin 應用程式：全新建置 | 5.41 s | 4.32 s |
| Kotlin 應用程式：首次建置 | 9.21 s | 8.39 s |
| Kotlin 應用程式：沒有編譯器類別封存檔時的首次建置 | 9.21 s | 9.89 s |
| Java 應用程式：修改程式碼後重新建置 | 1.37 s | 1.16 s |
| Kotlin 應用程式：修改 XML 後重新建置 | 914 ms | 403 ms |
| 沒有任何變更時的建置 | 99 ms | 13 ms |
| 建置工具的記憶體峰值（修改 Kotlin） | 270 MiB | 246 MiB |
| 開啟專案時的閒置記憶體 | 238.5 MiB | 238.7 MiB |
| 建置後仍留在記憶體中的建置工具 | 無 | 無 |

相同的建置，限制為 2 個 CPU 核心與 4 GiB 記憶體：

| 測量項目 | 0.3.1 | 0.3.2 |
| --- | ---: | ---: |
| Kotlin 應用程式：修改程式碼後重新建置 | 5.72 s | 4.03 s |
| Kotlin 應用程式：全新建置 | 5.78 s | 4.38 s |
| Kotlin 應用程式：首次建置 | 10.40 s | 9.20 s |
| Kotlin 應用程式：沒有編譯器類別封存檔時的首次建置 | 10.40 s | 10.59 s |
| Java 應用程式：修改程式碼後重新建置 | 1.42 s | 1.23 s |
| Kotlin 應用程式：修改 XML 後重新建置 | 904 ms | 405 ms |
| 沒有任何變更時的建置 | 97 ms | 13 ms |
| 建置工具的記憶體峰值（修改 Kotlin） | 284 MiB | 245 MiB |
| 開啟專案時的閒置記憶體 | 238.9 MiB | 239.5 MiB |
| 建置後仍留在記憶體中的建置工具 | 無 | 無 |

數據為在一台四核心 Linux 虛擬機器上使用產生的範例應用程式交替執行五輪的平均值。Windows 版 0.2.0 不包含這些變更。[測試方法與結果][perf] · 2027-01-01

更新 Studio、JDK 或 Kotlin 後，要等到設定工具下次安裝元件時，才能再次使用編譯器類別封存檔。缺少封存檔時，新 Kotlin 專案的首次建置耗時較長。這些數據來自 Linux 上的小型範例應用程式。

其他新功能：即時 Logcat 面板、支援 Kotlin 與 Java 的原生偵錯工具，以及會檢查已安裝內容且只安裝一次的部署。

## 大型專案 · Bloodroid Studio 0.3.1

現在可以開啟任何規模的專案。10,000 個檔案的上限已取消。Studio 會將索引儲存到磁碟，只重新讀取有變更的檔案，並在你繼續編輯時於背景建立索引。

| 測量項目 | 0.3.0 | 0.3.1 |
| --- | ---: | ---: |
| 可開啟的最大專案 | 10,000 個檔案 | 沒有上限，已用 100,000 個檔案測試 |
| Thunderbird for Android 首次建立索引（8,695 個檔案） | 14.2 s | 1.33 s |
| 為 22.8 MB 資源 XML 建立索引時的記憶體 | 6,375 MiB | 84 MiB |
| 100,000 個檔案首次建立索引 | 無法完成 | 37 s · 104 MiB |
| 對 100,000 個未變更檔案再次掃描 | 無法完成 | 0.43 s |

![在包含 100,000 個檔案的專案中編輯 Kotlin 檔案，狀態列顯示正在建立索引][indexing]

數據在一台四核心 Linux 虛擬機器上測得。100,000 個檔案的專案為合成專案。Windows 版 0.2.0 不包含此引擎。[測試方法與結果][perf]

## 效能基準測試 · Bloodroid Studio 0.2.0

我們在同一部 Ubuntu 24.04 x64 虛擬機器上，以小型 Java 應用程式 Orbit 依序測試了 Bloodroid Studio 0.2.0 和 Android Studio Rabbit 3 (2026.2.3 Patch 1)。除了解壓縮後的大小只量測一次，其餘數值皆為三次測試的中位數。

| 測量項目 | Bloodroid Studio | Android Studio | 與 Android Studio 相比 |
| --- | ---: | ---: | ---: |
| Java 編輯器就緒時間（暖啟動） | 251.59 ms | 5,263.68 ms | −95.22% |
| Java 編輯器就緒時間（冷啟動） | 304.60 ms | 6,802.78 ms | −95.52% |
| 閒置時的記憶體用量（PSS） | 252.15 MiB | 1,967.23 MiB | −87.18% |
| 移動游標時的 CPU 使用率（占單一核心的百分比） | 5.416% | 64.577% | −91.61% |
| 解壓縮後的大小（僅計入 IDE） | 279.49 MB | 3,748.08 MB | −92.54% |
| Gradle 完整建置（clean） | 1,018.43 ms | 1,018.78 ms | −0.03% |

測試冷啟動時，我們重設了 IDE 的使用者設定檔或快取，並保留作業系統的快取。解壓縮後的大小不含 SDK、Gradle 和專案檔案。

**兩款 IDE 的 Gradle 建置時間幾乎相同。** 我們每次只開啟一款 IDE，從外部執行相同的離線建置，未使用 Android Gradle 外掛程式。這次只測試了一個小型專案，大型應用程式的測試結果可能不同。

[測試方法與結果][perf] · [原始資料 (JSON)][data] · [驗證結果與限制][verification]

## 執行你的第一個應用程式

1. 選取 **New project**，在空白資料夾中建立 Java 或 Kotlin 計時器應用程式。也可以選取 **Open project** 開啟現有的專案資料夾。
2. 開啟 **Manage tools** 或 **Studio setup**，選取 **Java & XML** 或 **Kotlin & XML**，確認缺少哪些工具，並詳閱 SDK 條款。ADB 用於連接裝置。建置應用程式還需要 [JDK 和 Android SDK][setup]。
3. 編輯 `app/src/main/res/layout/activity_main.xml`。[預覽][preview]只能模擬 Android 的顯示效果，請在裝置上確認實際畫面。
4. 選取 **Build**。請只信任你已檢查過的專案。建置指令碼可使用你的權限執行指令。已簽署的偵錯版 APK 位於 `app/build/outputs/apk/debug/`。
5. 啟用 USB 偵錯並授權給你信任的電腦，或啟動虛擬裝置。選好目標裝置後，選取 **Run**。使用 **Logcat** 查看記錄，或使用 **Debug** 設定 Java 中斷點。

[編輯器快速鍵][editor] · [USB 設定][usb] · [裝置與偵錯][devices]

## 支援的專案類型

- **直接建置**採用 [Blood 建置工具][build]，適用於由 Studio 產生且採用標準指令碼的單一模組專案。此工具支援本機的類別 JAR 檔和[部分 Maven Central 相依套件][deps]。
- 如果專案含有 Gradle Wrapper，Studio 會優先使用 **Gradle**。如果專案需要自訂建置但沒有 Wrapper，請安裝 **Gradle compatibility**。Studio 會執行 `:app:assembleDebug`，並在標準位置尋找偵錯版 APK。若使用其他模組、產品變化版本（flavor）或重新命名的輸出檔案，可能需要另行設定 Gradle 建置流程。

## 建置與測試 Studio

在 Linux x86-64 上安裝 Git、Node.js 22.12+、npm、Clang 和 LLVM（皆為 18 版）、GNU coreutils、awk、連結器及標準建置工具。請使用具備 Electron 所需程式庫且支援 Chromium 沙箱的圖形桌面環境。建置時會下載[指定版本的 Anomaly Blood 0.0.30 工具鏈][blood]。若 `ANOMALY_BLOOD_ROOT` 已指向該版本的本機解壓縮目錄，就會直接使用本機副本。

```sh
npm ci
npm run build:native
npm run check:native
npm start
```

關閉 Studio 後，在儲存庫根目錄執行測試。

```sh
npm test
npm run test:desktop
```

[測試先決條件][tests] · [桌面應用程式架構與封裝][desktop] · [原生路由模組][router]

## 授權條款

Bloodroid Studio 採用 [Apache License 2.0][license] 授權。安裝套件中包含[第三方聲明][notices]。想要參與？請閱讀[貢獻指南][contributing]。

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

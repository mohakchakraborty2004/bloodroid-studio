# <img src="../../web/mark.svg" width="32" alt=""> Bloodroid Studio

Built with [orchestrator.inc](https://orchestrator.inc)

**支持本项目** · **[Buy Me a Coffee][coffee]** · **[加入我们的 Discord][discord]**

**简体中文** · [English][en] · **[全部 21 种语言][languages]**

Bloodroid Studio 是一款用于 Android 开发的桌面 IDE。运行在沙盒中的 Electron 界面连接到用 Blood 编写的原生后端。

即使没有安装 Android SDK，也能离线编辑 Java、Kotlin 和 XML 文件，搜索尚未保存的内容，查看诊断信息并预览布局。

## Bloodroid Studio v0.4.0

[下载 · GitHub Releases][releases] · [安装与升级][install] · [支持的平台][matrix] · [性能测试][measured]

请选择已发布的适用于你所用系统的安装包，并核对 SHA-256 校验值。不同版本提供的安装包可能不同。

![在编辑器中修改 Orbit 的 XML 布局，右侧显示实时预览][workspace]

## 支持的项目类型

Studio 可直接读取受支持的 Gradle 脚本和约定插件。即使项目中有 Gradle Wrapper，也可以直接构建多模块应用。如果构建因不受支持的插件或自定义任务而停止，请在 Studio 外运行所需的 Gradle 任务。

[构建指南][build] · [`bloodforge.toml` · PR #69][config] · [Maven][deps] · [构建变体 (APK / AAB)][variants] · [C/C++][ndk] · [测试与 lint][checks]

[读取项目模型 · 中位数 · 4 vCPU · n=9][measured]<br>
AntennaPod **22.175 ms** · Now in Android **23.623 ms** · Thunderbird **117.663 ms**

## 运行你的第一个应用

1. 选择 **New project**，在空文件夹中创建 Java 或 Kotlin 计时器应用。也可以选择 **Open project** 打开已有的项目文件夹。
2. 打开 **Manage tools** 或 **Studio setup**，选择 **Java & XML** 或 **Kotlin & XML**，查看缺少的工具并阅读 SDK 条款。ADB 用于连接设备。构建应用还需要 [JDK 和 Android SDK][setup]。
3. 编辑 `app/src/main/res/layout/activity_main.xml`。[预览][preview]只能近似呈现 Android 的渲染效果，请在设备上确认实际效果。
4. 选择 **Build**。请只信任你已审查过的项目。构建脚本可以使用你的权限执行命令。签名后的调试版 APK 位于 `app/build/outputs/apk/debug/`。
5. 启用 USB 调试并授权你信任的计算机，或启动虚拟设备。选好目标设备后，选择 **Run**。用 **Logcat** 查看日志，用 **Debug** 设置 Java 断点。

[编辑器快捷键][editor] · [USB 设置][usb] · [设备与调试][devices]

## 构建和测试 Studio

在 Linux x86-64 上安装 Git、Node.js 22.12+、npm、Clang 和 LLVM（均为 18 版）、GNU coreutils、awk、链接器和标准构建工具。请使用配有 Electron 所需库且支持 Chromium 沙盒的图形桌面环境。构建时会获取[指定版本的 Anomaly Blood 0.0.30 工具链][blood]。如果 `ANOMALY_BLOOD_ROOT` 已指向该版本的本地解压目录，则直接使用本地副本。

```sh
npm ci
sh packaging/toolchain.sh
npm run build:native
npm run check:native
npm start
```

关闭 Studio 后，在仓库根目录运行测试。

```sh
npm test
npm run test:desktop
```

[测试前提条件][tests] · [桌面应用架构与打包][desktop] · [原生路由模块][router]

## 历史版本

### 更快的构建 · [Bloodroid Studio 0.3.2][release-032]

在 0.3.2 中，Kotlin 和 Java 应用的构建更快。Kotlin 在一个短生命周期的构建辅助进程中增量编译，构建结束后该进程即退出；资源使用 aapt2 链接，Gradle 构建文件由原生代码直接读取，多模块应用无需 Gradle 即可构建。

| 测量项 | 0.3.1 | 0.3.2 |
| --- | ---: | ---: |
| Kotlin 应用：修改代码后重新构建 | 5.43 s | 4.03 s |
| Kotlin 应用：全新构建 | 5.41 s | 4.32 s |
| Kotlin 应用：首次构建 | 9.21 s | 8.39 s |
| Kotlin 应用：没有编译器类归档时的首次构建 | 9.21 s | 9.89 s |
| Java 应用：修改代码后重新构建 | 1.37 s | 1.16 s |
| Kotlin 应用：修改 XML 后重新构建 | 914 ms | 403 ms |
| 无任何改动时的构建 | 99 ms | 13 ms |
| 构建工具的内存峰值（修改 Kotlin） | 270 MiB | 246 MiB |
| 打开项目时的空闲内存 | 238.5 MiB | 238.7 MiB |
| 构建后仍留在内存中的构建工具 | 无 | 无 |

同样的构建，限制为 2 个 CPU 核心和 4 GiB 内存：

| 测量项 | 0.3.1 | 0.3.2 |
| --- | ---: | ---: |
| Kotlin 应用：修改代码后重新构建 | 5.72 s | 4.03 s |
| Kotlin 应用：全新构建 | 5.78 s | 4.38 s |
| Kotlin 应用：首次构建 | 10.40 s | 9.20 s |
| Kotlin 应用：没有编译器类归档时的首次构建 | 10.40 s | 10.59 s |
| Java 应用：修改代码后重新构建 | 1.42 s | 1.23 s |
| Kotlin 应用：修改 XML 后重新构建 | 904 ms | 405 ms |
| 无任何改动时的构建 | 97 ms | 13 ms |
| 构建工具的内存峰值（修改 Kotlin） | 284 MiB | 245 MiB |
| 打开项目时的空闲内存 | 238.9 MiB | 239.5 MiB |
| 构建后仍留在内存中的构建工具 | 无 | 无 |

数据为在一台四核 Linux 虚拟机上使用生成的示例应用交替运行五轮的平均值。Windows 版 0.2.0 不包含这些改动。[测试方法与结果][perf] · 2027-01-01

更新 Studio、JDK 或 Kotlin 后，要等到设置工具下次安装组件时，才能再次使用编译器类归档。缺少归档时，新 Kotlin 项目的首次构建耗时更长。这些数据来自 Linux 上的小型示例应用。

其他新功能：实时 Logcat 面板、支持 Kotlin 和 Java 的原生调试器，以及会检查已安装内容且只安装一次的部署。

### 大型项目 · Bloodroid Studio 0.3.1

现在可以打开任意规模的项目。10,000 个文件的上限已取消。Studio 将索引保存到磁盘，只重新读取有改动的文件，并在你继续编辑时于后台建立索引。

| 测量项 | 0.3.0 | 0.3.1 |
| --- | ---: | ---: |
| 可打开的最大项目 | 10,000 个文件 | 无上限，已用 100,000 个文件测试 |
| Thunderbird for Android 首次索引（8,695 个文件） | 14.2 s | 1.33 s |
| 为 22.8 MB 资源 XML 建立索引时的内存 | 6,375 MiB | 84 MiB |
| 100,000 个文件首次索引 | 无法完成 | 37 s · 104 MiB |
| 对 100,000 个未改动文件再次扫描 | 无法完成 | 0.43 s |

![在包含 100,000 个文件的项目中编辑 Kotlin 文件，状态栏显示正在建立索引][indexing]

数据在一台四核 Linux 虚拟机上测得。100,000 个文件的项目为合成项目。Windows 版 0.2.0 不包含此引擎。[测试方法与结果][perf]

### 性能基准测试 · Bloodroid Studio 0.2.0

我们在同一台 Ubuntu 24.04 x64 虚拟机上，使用小型 Java 应用 Orbit 依次测试了 Bloodroid Studio 0.2.0 和 Android Studio Rabbit 3 (2026.2.3 Patch 1)。除解压后大小仅测量一次外，其余数据均为三次测试的中位数。

| 指标 | Bloodroid Studio | Android Studio | 相对 Android Studio 的变化 |
| --- | ---: | ---: | ---: |
| Java 编辑器就绪时间（热启动） | 251.59 ms | 5,263.68 ms | −95.22% |
| Java 编辑器就绪时间（冷启动） | 304.60 ms | 6,802.78 ms | −95.52% |
| 空闲时的内存占用（PSS） | 252.15 MiB | 1,967.23 MiB | −87.18% |
| 移动光标时的 CPU 占用率（占单个核心的百分比） | 5.416% | 64.577% | −91.61% |
| 解压后大小（仅 IDE） | 279.49 MB | 3,748.08 MB | −92.54% |
| Gradle 全量构建（clean） | 1,018.43 ms | 1,018.78 ms | −0.03% |

测试冷启动时，我们重置了 IDE 的用户配置或缓存，同时保留了操作系统缓存。解压后大小不含 SDK、Gradle 和项目文件。

**两个 IDE 下的 Gradle 构建耗时几乎相同。** 我们每次只打开一个 IDE，从外部执行相同的离线构建，未使用 Android Gradle 插件。测试仅涉及一个小型项目，大型应用的结果可能不同。

[测试方法与结果][perf] · [原始数据 (JSON)][data] · [验证与局限性][verification]

## 许可证

Bloodroid Studio 基于 [Apache License 2.0][license] 授权。安装包中包含[第三方声明][notices]。想要参与？请阅读[贡献指南][contributing]。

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

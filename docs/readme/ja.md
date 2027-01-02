# <img src="../../web/mark.svg" width="32" alt=""> Bloodroid Studio

Built with [orchestrator.inc](https://orchestrator.inc)

**プロジェクトを支援する** · **[Buy Me a Coffee][coffee]** · **[Discord に参加する][discord]**

**日本語** · [English][en] · **[全 21 言語][languages]**

Bloodroid Studio は Android 開発用のデスクトップ IDE です。サンドボックス内で動作する Electron の UI が、Blood で書かれたネイティブバックエンドに接続します。

Android SDK がなくても、オフラインで Java、Kotlin、XML の編集、未保存の変更を含む検索、診断結果の確認、レイアウトのプレビューができます。

## Bloodroid Studio v0.4.0

[ダウンロード · GitHub Releases][releases] · [インストールとアップグレード][install] · [対応環境][matrix] · [ベンチマーク][measured]

お使いの環境向けに公開されたパッケージを選び、SHA-256 を確認してください。利用できるパッケージはリリースによって異なります。

![Orbit の XML レイアウトを編集中の画面。右側にライブプレビューが表示されている][workspace]

## 対応するプロジェクト

Studio は対応する Gradle スクリプトや規約プラグインを直接読み取ります。ラッパーがあっても、複数のモジュールからなるアプリをビルドできます。未対応のプラグインや独自のタスクでビルドが停止した場合は、Studio の外で必要な Gradle タスクを実行してください。

[ビルドガイド][build] · [`bloodforge.toml` · PR #69][config] · [Maven][deps] · [ビルド バリアント (APK / AAB)][variants] · [C/C++][ndk] · [テストと lint][checks]

[プロジェクトモデルの読み取り · 中央値 · 4 vCPU · n=9][measured]<br>
AntennaPod **22.175 ms** · Now in Android **23.623 ms** · Thunderbird **117.663 ms**

## 最初のアプリを実行する

1. **New project** を選び、空のフォルダに Java または Kotlin でタイマーアプリを作成します。既存のフォルダで作業するには **Open project** を選びます。
2. **Manage tools** または **Studio setup** を開き、**Java & XML** または **Kotlin & XML** を選んで、不足しているツールと SDK の利用規約を確認します。デバイスの接続には ADB を使います。ビルドには [JDK と Android SDK][setup] も必要です。
3. `app/src/main/res/layout/activity_main.xml` を編集します。[プレビュー][preview]は Android の描画を近似したものです。実際の表示はデバイスで確認してください。
4. **Build** を選びます。内容を確認したプロジェクトだけを信頼してください。ビルドスクリプトはユーザーの権限でコマンドを実行できます。署名済みのデバッグ APK は `app/build/outputs/apk/debug/` に出力されます。
5. USB デバッグを有効にして信頼できるパソコンからの接続を許可するか、仮想デバイスを起動します。対象のデバイスを選んで **Run** をクリックします。ログの確認には **Logcat**、Java のブレークポイントの設定には **Debug** を使います。

[エディタのショートカット][editor] · [USB 接続の設定][usb] · [デバイスとデバッグ][devices]

## Studio をビルドしてテストする

Linux x86-64 に Git、Node.js 22.12+、npm、Clang と LLVM のバージョン 18、GNU coreutils、awk、リンカー、標準のビルドツールをインストールします。Electron に必要なライブラリがあり、Chromium のサンドボックスに対応したデスクトップ環境を使用してください。ビルド時に[指定バージョンの Anomaly Blood 0.0.30 ツールチェーン][blood]を取得します。`ANOMALY_BLOOD_ROOT` がそのバージョンを展開したディレクトリを指している場合は、それを使用します。

```sh
npm ci
sh packaging/toolchain.sh
npm run build:native
npm run check:native
npm start
```

Studio を終了し、リポジトリのルートでテストを実行します。

```sh
npm test
npm run test:desktop
```

[テストの前提条件][tests] · [デスクトップ版のアーキテクチャとパッケージ化][desktop] · [ネイティブルーター][router]

## 過去のリリース

### より高速なビルド · [Bloodroid Studio 0.3.2][release-032]

0.3.2 では Kotlin アプリと Java アプリのビルドが速くなりました。Kotlin は、ビルドが終わると終了する短命のビルドヘルパー内でインクリメンタルにコンパイルされます。リソースは aapt2 でリンクされ、Gradle のビルドファイルはネイティブに読み込まれ、複数モジュールのアプリは Gradle なしでビルドできます。

| 測定項目 | 0.3.1 | 0.3.2 |
| --- | ---: | ---: |
| Kotlin アプリ: コード編集後のリビルド | 5.43 s | 4.03 s |
| Kotlin アプリ: クリーンビルド | 5.41 s | 4.32 s |
| Kotlin アプリ: 初回ビルド | 9.21 s | 8.39 s |
| Kotlin アプリ: コンパイラのクラスアーカイブなしの初回ビルド | 9.21 s | 9.89 s |
| Java アプリ: コード編集後のリビルド | 1.37 s | 1.16 s |
| Kotlin アプリ: XML 編集後のリビルド | 914 ms | 403 ms |
| 変更なしのビルド | 99 ms | 13 ms |
| ビルドツールのピークメモリ（Kotlin 編集） | 270 MiB | 246 MiB |
| プロジェクトを開いた状態のアイドル時メモリ | 238.5 MiB | 238.7 MiB |
| ビルド後にメモリに残るビルドツール | なし | なし |

同じビルドを CPU 2 コア、メモリ 4 GiB に制限した場合:

| 測定項目 | 0.3.1 | 0.3.2 |
| --- | ---: | ---: |
| Kotlin アプリ: コード編集後のリビルド | 5.72 s | 4.03 s |
| Kotlin アプリ: クリーンビルド | 5.78 s | 4.38 s |
| Kotlin アプリ: 初回ビルド | 10.40 s | 9.20 s |
| Kotlin アプリ: コンパイラのクラスアーカイブなしの初回ビルド | 10.40 s | 10.59 s |
| Java アプリ: コード編集後のリビルド | 1.42 s | 1.23 s |
| Kotlin アプリ: XML 編集後のリビルド | 904 ms | 405 ms |
| 変更なしのビルド | 97 ms | 13 ms |
| ビルドツールのピークメモリ（Kotlin 編集） | 284 MiB | 245 MiB |
| プロジェクトを開いた状態のアイドル時メモリ | 238.9 MiB | 239.5 MiB |
| ビルド後にメモリに残るビルドツール | なし | なし |

4 コアの Linux VM 1 台で、生成したサンプルアプリを使い、交互に実行した 5 ラウンドの平均です。Windows 版 0.2.0 にはこれらの変更は含まれません。[測定方法と結果][perf] · 2027-01-01

Studio、JDK、Kotlin のいずれかを更新すると、セットアップで次にコンポーネントをインストールするまで、コンパイラのクラスアーカイブは利用できません。アーカイブがない場合、新しい Kotlin プロジェクトの初回ビルドは遅くなります。測定には Linux 上で小規模なサンプルアプリを使いました。

そのほかの新機能: ライブ Logcat パネル、Kotlin と Java に対応したネイティブデバッガー、インストール済みの内容を確認して 1 回だけインストールするデプロイ。

### 大規模プロジェクト · Bloodroid Studio 0.3.1

どの規模のプロジェクトも開けるようになりました。10,000 ファイルの上限はなくなりました。Studio はインデックスをディスクに保存し、変更されたファイルだけを読み直し、編集を続けている間もバックグラウンドでインデックスを作成します。

| 測定項目 | 0.3.0 | 0.3.1 |
| --- | ---: | ---: |
| 開けるプロジェクトの最大規模 | 10,000 ファイル | 上限なし（100,000 ファイルで検証） |
| Thunderbird for Android の初回インデックス作成（8,695 ファイル） | 14.2 s | 1.33 s |
| 22.8 MB のリソース XML に対するインデックス作成時のメモリ | 6,375 MiB | 84 MiB |
| 100,000 ファイルの初回インデックス作成 | 不可 | 37 s · 104 MiB |
| 変更のない 100,000 ファイルに対する再実行 | 不可 | 0.43 s |

![100,000 ファイルのプロジェクトで Kotlin ファイルを編集中。ステータスバーにはインデックス作成中と表示されている][indexing]

4 コアの Linux VM 1 台で測定しました。100,000 ファイルのプロジェクトは合成したものです。Windows 版 0.2.0 にこのエンジンは含まれていません。[測定方法と結果][perf]

### ベンチマーク · Bloodroid Studio 0.2.0

同じ Ubuntu 24.04 x64 仮想マシン上で Bloodroid Studio 0.2.0 と Android Studio Rabbit 3 (2026.2.3 Patch 1) を順に起動し、それぞれで小規模な Java アプリ Orbit を開きました。展開後のサイズは 1 回だけ測定し、それ以外は 3 回の測定値の中央値を示しています。

| 測定項目 | Bloodroid Studio | Android Studio | Android Studio 比 |
| --- | ---: | ---: | ---: |
| Java エディタの起動時間（ウォームスタート） | 251.59 ms | 5,263.68 ms | −95.22% |
| Java エディタの起動時間（コールドスタート） | 304.60 ms | 6,802.78 ms | −95.52% |
| アイドル時のメモリ使用量（PSS） | 252.15 MiB | 1,967.23 MiB | −87.18% |
| カーソル移動時の CPU 使用率（1 コアに対する割合） | 5.416% | 64.577% | −91.61% |
| 展開後のサイズ（IDE のみ） | 279.49 MB | 3,748.08 MB | −92.54% |
| Gradle のクリーンビルド | 1,018.43 ms | 1,018.78 ms | −0.03% |

コールドスタートの測定では、OS のキャッシュを保持したまま、IDE のプロファイルまたはキャッシュをリセットしました。展開後のサイズに SDK、Gradle、プロジェクトは含まれません。

**Gradle のビルド時間はほぼ同じでした。** 各 IDE を個別に開いた状態で、Android Gradle プラグインを使わず、IDE の外部から同じオフラインビルドを実行しました。測定対象は小規模なプロジェクト 1 件のみで、大規模なアプリでは結果が異なる場合があります。

[測定方法と結果][perf] · [生データ (JSON)][data] · [検証結果と制約][verification]

## ライセンス

Bloodroid Studio は [Apache License 2.0][license] の下で提供されています。パッケージには[サードパーティの通知][notices]が含まれます。協力していただける方は[コントリビューションガイド][contributing]をお読みください。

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

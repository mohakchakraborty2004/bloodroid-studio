# <img src="../../web/mark.svg" width="32" alt=""> Bloodroid Studio

Built with [orchestrator.inc](https://orchestrator.inc)

**প্রোজেক্টটিকে সহায়তা করুন** · **[Buy Me a Coffee][coffee]** · **[Discord-এ আমাদের সঙ্গে যোগ দিন][discord]**

**বাংলা** · [English][en] · **[সব 21টি ভাষা][languages]**

Bloodroid Studio হলো Android অ্যাপ তৈরির একটি ডেস্কটপ IDE। এর Electron ইন্টারফেস স্যান্ডবক্সে চলে এবং Blood ভাষায় লেখা নেটিভ ব্যাকএন্ডের সঙ্গে সংযোগ স্থাপন করে।

Android SDK ছাড়াও অফলাইনে Java, Kotlin ও XML ফাইল সম্পাদনা করুন, সেভ না করা পরিবর্তনের মধ্যেও খুঁজুন, ত্রুটি ও সতর্কবার্তা পরীক্ষা করুন এবং লেআউটের প্রিভিউ দেখুন।

## ডাউনলোড

| প্ল্যাটফর্ম | ডাউনলোড | ইনস্টলেশন |
| --- | --- | --- |
| Ubuntu 24.04 / Debian 12, 13 · amd64 · **0.3.2** | [`bloodroid-studio_0.3.2_amd64.deb`][ubuntu]<br>96.3 MiB | ফাইলটি [App Center][install] দিয়ে খুলুন। প্রাথমিক Java প্রোজেক্টটি অফলাইনে বিল্ড করার জন্য প্রয়োজনীয় টুলগুলো Ubuntu ইনস্টল করে দেয়।<br>Debian: `sudo apt install ./bloodroid-studio_0.3.2_amd64.deb` |
| macOS 13+ · Apple Silicon · **0.3.2** | [`Bloodroid-Studio-0.3.2-arm64.tar.xz`][mac-arm]<br>80.9 MiB | আর্কাইভ থেকে ফাইলগুলো বের করে **Bloodroid Studio.app** টেনে Applications ফোল্ডারে রাখুন। |
| macOS 13+ · Intel · **0.3.2** | [`Bloodroid-Studio-0.3.2-x64.tar.xz`][mac-intel]<br>89.6 MiB | আর্কাইভ থেকে ফাইলগুলো বের করে **Bloodroid Studio.app** টেনে Applications ফোল্ডারে রাখুন। |
| Windows · x64 · পোর্টেবল · **0.2.0** | [`Bloodroid-Studio-0.2.0-windows-x64.7z`][windows]<br>97.7 MiB | পুরো আর্কাইভটি `C:\Bloodroid`-এর মতো ছোট কোনো স্থানীয় পাথে এক্সট্র্যাক্ট করুন যেখানে শুধু ASCII অক্ষর রয়েছে। প্রোজেক্টের পাথেও শুধু ASCII অক্ষর ব্যবহার করুন। `Bloodroid Studio.exe` চালু করুন। |

[SHA256SUMS · 0.3.2][checksums] · [SHA256SUMS · Windows 0.2.0][win-checksums] · [সোর্স কোড (0.3.2 tar.gz)][source]

[GitHub Releases][releases] থেকে ম্যানুয়ালি আপডেট করুন। Ubuntu ও macOS-এর জন্য 0.3.2 সংস্করণে যাচাই করা বিল্ড ধাপ পুনর্ব্যবহার, ডিভাইসের স্ক্রিন মিররিং, উন্নত ডিপ্লয়মেন্ট, কোড নেভিগেশন, Compose প্রিভিউ ও স্থানীয় Git কমিটের সুবিধা রয়েছে। Bash টার্মিনাল শুধু Linux-এ পাওয়া যায়। Windows বিল্ড নতুন বড়-প্রোজেক্ট ইঞ্জিন সমর্থন না করা পর্যন্ত Windows 0.2.0 সংস্করণেই থাকবে।

**প্রিভিউ সংস্করণ।** [macOS অ্যাপগুলোতে][mac] অ্যাড হক স্বাক্ষর রয়েছে। Apple এগুলো নোটারাইজ করেনি, তাই Gatekeeper এগুলো চালু হতে বাধা দিতে পারে। Windows বিল্ডটি স্বাক্ষরবিহীন এবং কেবল Wine-এ পরীক্ষা করা হয়েছে। শুধু বিশ্বস্ত বিল্ড খুলুন।

![Orbit-এর XML লেআউট সম্পাদনার সময় পাশেই দেখা যাচ্ছে লাইভ প্রিভিউ][workspace]

## আরও দ্রুত বিল্ড · [Bloodroid Studio 0.3.2][release-032]

0.3.2 সংস্করণে Kotlin ও Java অ্যাপ আরও দ্রুত বিল্ড হয়। Kotlin একটি স্বল্পস্থায়ী বিল্ড হেল্পারে ইনক্রিমেন্টালভাবে কম্পাইল হয়, যা বিল্ড শেষ হলেই বন্ধ হয়ে যায়। রিসোর্স aapt2 দিয়ে লিংক হয়, Gradle বিল্ড ফাইল সরাসরি পড়া হয় এবং একাধিক মডিউলের অ্যাপ Gradle ছাড়াই বিল্ড হয়।

| পরিমাপ | 0.3.1 | 0.3.2 |
| --- | ---: | ---: |
| Kotlin অ্যাপ: কোড সম্পাদনার পর রিবিল্ড | 5.43 s | 4.03 s |
| Kotlin অ্যাপ: ক্লিন বিল্ড | 5.41 s | 4.32 s |
| Kotlin অ্যাপ: প্রথম বিল্ড | 9.21 s | 8.39 s |
| Kotlin অ্যাপ: কম্পাইলারের ক্লাস আর্কাইভ ছাড়া প্রথম বিল্ড | 9.21 s | 9.89 s |
| Java অ্যাপ: কোড সম্পাদনার পর রিবিল্ড | 1.37 s | 1.16 s |
| Kotlin অ্যাপ: XML সম্পাদনার পর রিবিল্ড | 914 ms | 403 ms |
| কোনো পরিবর্তন ছাড়া বিল্ড | 99 ms | 13 ms |
| বিল্ড টুলের সর্বোচ্চ মেমরি (Kotlin সম্পাদনা) | 270 MiB | 246 MiB |
| প্রোজেক্ট খোলা অবস্থায় নিষ্ক্রিয় মেমরি | 238.5 MiB | 238.7 MiB |
| বিল্ডের পর মেমরিতে থেকে যাওয়া বিল্ড টুল | কিছুই না | কিছুই না |

একই বিল্ড, 2টি CPU কোর ও 4 GiB মেমরির সীমায়:

| পরিমাপ | 0.3.1 | 0.3.2 |
| --- | ---: | ---: |
| Kotlin অ্যাপ: কোড সম্পাদনার পর রিবিল্ড | 5.72 s | 4.03 s |
| Kotlin অ্যাপ: ক্লিন বিল্ড | 5.78 s | 4.38 s |
| Kotlin অ্যাপ: প্রথম বিল্ড | 10.40 s | 9.20 s |
| Kotlin অ্যাপ: কম্পাইলারের ক্লাস আর্কাইভ ছাড়া প্রথম বিল্ড | 10.40 s | 10.59 s |
| Java অ্যাপ: কোড সম্পাদনার পর রিবিল্ড | 1.42 s | 1.23 s |
| Kotlin অ্যাপ: XML সম্পাদনার পর রিবিল্ড | 904 ms | 405 ms |
| কোনো পরিবর্তন ছাড়া বিল্ড | 97 ms | 13 ms |
| বিল্ড টুলের সর্বোচ্চ মেমরি (Kotlin সম্পাদনা) | 284 MiB | 245 MiB |
| প্রোজেক্ট খোলা অবস্থায় নিষ্ক্রিয় মেমরি | 238.9 MiB | 239.5 MiB |
| বিল্ডের পর মেমরিতে থেকে যাওয়া বিল্ড টুল | কিছুই না | কিছুই না |

চার কোরের একটি Linux VM-এ, তৈরি করা নমুনা অ্যাপ দিয়ে, পালাক্রমে চালানো পাঁচ রাউন্ডের গড়। Windows 0.2.0-এ এই পরিবর্তনগুলো নেই। [পরীক্ষার পদ্ধতি ও ফলাফল][perf] · 2027-01-01

Studio, JDK বা Kotlin আপডেটের পর সেটআপ কোনো কম্পোনেন্ট ইনস্টল করলে কম্পাইলারের ক্লাস আর্কাইভ আবার তৈরি হয়। আর্কাইভ ছাড়া নতুন Kotlin প্রকল্পের প্রথম বিল্ড ধীর হয়। ফলাফলগুলি Linux-এ ছোট নমুনা অ্যাপের জন্য।

আরও নতুন: লাইভ Logcat প্যানেল, Kotlin ও Java-র জন্য নেটিভ ডিবাগার, এবং এমন ডিপ্লয়মেন্ট যা ইনস্টল থাকা সংস্করণ যাচাই করে ও একবারই ইনস্টল করে।

## বড় প্রোজেক্ট · Bloodroid Studio 0.3.1

এখন যেকোনো আকারের প্রোজেক্ট খোলা যায়। 10,000 ফাইলের সীমা আর নেই। Studio ইনডেক্স ডিস্কে সংরক্ষণ করে, শুধু পরিবর্তিত ফাইলগুলো আবার পড়ে এবং আপনি সম্পাদনা চালিয়ে যাওয়ার সময় পটভূমিতে ইনডেক্স তৈরি করে।

| পরিমাপ | 0.3.0 | 0.3.1 |
| --- | ---: | ---: |
| সবচেয়ে বড় যে প্রোজেক্ট খোলা যায় | 10,000 ফাইল | কোনো সীমা নেই। 100,000 ফাইল দিয়ে পরীক্ষিত |
| Thunderbird for Android-এর প্রথম ইনডেক্স (8,695 ফাইল) | 14.2 s | 1.33 s |
| 22.8 MB রিসোর্স XML-এর জন্য ইনডেক্সের মেমরি | 6,375 MiB | 84 MiB |
| 100,000 ফাইলের প্রথম ইনডেক্স | সম্ভব নয় | 37 s · 104 MiB |
| অপরিবর্তিত 100,000 ফাইলের ওপর পরবর্তী পাস | সম্ভব নয় | 0.43 s |

![100,000 ফাইলের প্রোজেক্টে একটি Kotlin ফাইল সম্পাদনা চলছে, স্ট্যাটাস বারে ইনডেক্সিংয়ের অগ্রগতি দেখা যাচ্ছে][indexing]

চার কোরের একটি Linux VM-এ পরিমাপ করা হয়েছে। 100,000 ফাইলের প্রোজেক্টটি কৃত্রিমভাবে তৈরি। Windows 0.2.0-এ এই ইঞ্জিন নেই। [পরীক্ষার পদ্ধতি ও ফলাফল][perf]

## কর্মক্ষমতার বেঞ্চমার্ক · Bloodroid Studio 0.2.0

একই Ubuntu 24.04 x64 ভার্চুয়াল মেশিনে আমরা পর্যায়ক্রমে Bloodroid Studio 0.2.0 ও Android Studio Rabbit 3 (2026.2.3 Patch 1) চালিয়েছি। দুটিতেই ব্যবহার করেছি Orbit নামে একটি ছোট Java অ্যাপ। আর্কাইভ থেকে ফাইলগুলো বের করার পর সেগুলোর মোট আকার একবার মেপেছি। বাকি প্রতিটি মান তিনবারের পরীক্ষার মধ্যক।

| পরিমাপ | Bloodroid Studio | Android Studio | Android Studio-এর তুলনায় পরিবর্তন |
| --- | ---: | ---: | ---: |
| Java এডিটর প্রস্তুত হতে সময় (ওয়ার্ম স্টার্ট) | 251.59 ms | 5,263.68 ms | −95.22% |
| Java এডিটর প্রস্তুত হতে সময় (কোল্ড স্টার্ট) | 304.60 ms | 6,802.78 ms | −95.52% |
| নিষ্ক্রিয় অবস্থায় মেমরির ব্যবহার (PSS) | 252.15 MiB | 1,967.23 MiB | −87.18% |
| কার্সর সরানোর সময় CPU ব্যবহার (একটি কোরের %) | 5.416% | 64.577% | −91.61% |
| আর্কাইভ খোলার পর শুধু IDE-র আকার | 279.49 MB | 3,748.08 MB | −92.54% |
| Gradle ক্লিন বিল্ড | 1,018.43 ms | 1,018.78 ms | −0.03% |

প্রতিবার কোল্ড স্টার্টের আগে IDE-র প্রোফাইল বা ক্যাশ রিসেট করা হয়েছে, তবে অপারেটিং সিস্টেমের ক্যাশ অক্ষুণ্ণ রাখা হয়েছে। ফাইলগুলো বের করার পর আকারের হিসাবে SDK, Gradle ও প্রোজেক্ট অন্তর্ভুক্ত নেই।

**দুই ক্ষেত্রেই Gradle দিয়ে বিল্ড করতে প্রায় সমান সময় লেগেছে।** প্রতিটি IDE খোলা রেখে তার বাইরে একই Gradle বিল্ড অফলাইনে চালিয়েছি। এতে Android Gradle Plugin ব্যবহার করা হয়নি। এই ফলাফল একটি ছোট প্রোজেক্টের। বড় অ্যাপের ক্ষেত্রে ফলাফল ভিন্ন হতে পারে।

[পরীক্ষার পদ্ধতি ও ফলাফল][perf] · [মূল ডেটা (JSON)][data] · [যাচাই ও সীমাবদ্ধতা][verification]

## আপনার প্রথম অ্যাপ চালান

1. খালি ফোল্ডারে Java বা Kotlin দিয়ে টাইমার অ্যাপ তৈরি করতে **New project** বেছে নিন। আগে থেকে থাকা ফোল্ডারে কাজ করতে **Open project** বেছে নিন।
2. **Manage tools** বা **Studio setup** খুলুন। **Java & XML** বা **Kotlin & XML** বেছে নিন। কোন কোন টুল ইনস্টল করা বাকি আছে দেখুন এবং SDK-র শর্তাবলি পড়ুন। ডিভাইসের সঙ্গে সংযোগের জন্য ADB ব্যবহার করা হয়। বিল্ড করতে [JDK ও Android SDK][setup]-ও প্রয়োজন।
3. `app/src/main/res/layout/activity_main.xml` ফাইলটি সম্পাদনা করুন। Android-এ লেআউট কেমন দেখাবে তার আনুমানিক ধারণা পাবেন [প্রিভিউতে][preview]। ডিভাইসে ফলাফল যাচাই করুন।
4. **Build** বেছে নিন। কোনো প্রোজেক্ট নিজে পর্যালোচনা করার পরেই সেটিকে বিশ্বাস করুন। বিল্ড স্ক্রিপ্ট আপনার অ্যাকাউন্টের অধিকার ব্যবহার করে কমান্ড চালাতে পারে। স্বাক্ষরিত ডিবাগ APK পাবেন `app/build/outputs/apk/debug/` ফোল্ডারে।
5. USB ডিবাগিং চালু করে বিশ্বস্ত কম্পিউটারকে সংযোগের অনুমতি দিন অথবা একটি ভার্চুয়াল ডিভাইস চালু করুন। যে ডিভাইসে অ্যাপটি চালাবেন সেটি নির্বাচন করে **Run** বেছে নিন। লগ দেখতে **Logcat** এবং Java কোডে ব্রেকপয়েন্ট বসাতে **Debug** ব্যবহার করুন।

[এডিটরের শর্টকাট][editor] · [USB সেটআপ][usb] · [ডিভাইস ও ডিবাগিং][devices]

## সমর্থিত প্রোজেক্ট

- **সরাসরি বিল্ড** করতে Studio [Blood বিল্ডার][build] ব্যবহার করে। এই পদ্ধতি Studio-তে তৈরি একটিমাত্র মডিউলের প্রোজেক্টের জন্য প্রযোজ্য, যেখানে স্ট্যান্ডার্ড স্ক্রিপ্ট রয়েছে। বিল্ডারটি স্থানীয় ক্লাস JAR ফাইল এবং [Maven Central-এর নির্বাচিত ডিপেন্ডেন্সি][deps] সমর্থন করে।
- প্রোজেক্টে র‍্যাপার থাকলে **Gradle** অগ্রাধিকার পায়। র‍্যাপার ছাড়া কাস্টম বিল্ডের জন্য **Gradle compatibility** ইনস্টল করুন। Studio `:app:assembleDebug` চালিয়ে স্ট্যান্ডার্ড ডিবাগ APK খোঁজে। অন্য মডিউল বা প্রোডাক্ট ফ্লেভার ব্যবহার করলে কিংবা আউটপুটের নাম বদলালে Gradle দিয়ে আলাদাভাবে বিল্ড করতে হতে পারে।

## Studio বিল্ড ও পরীক্ষা করুন

Linux x86-64-এ Git, Node.js 22.12+, npm, Clang ও LLVM 18, GNU coreutils, awk, একটি লিংকার এবং স্ট্যান্ডার্ড বিল্ড টুলগুলো ইনস্টল করুন। এমন গ্রাফিক্যাল ডেস্কটপ ব্যবহার করুন যাতে Electron লাইব্রেরি আছে এবং Chromium স্যান্ডবক্স সমর্থিত। বিল্ডের সময় [Anomaly Blood 0.0.30 টুলচেইনের নির্দিষ্ট সংস্করণ][blood] ডাউনলোড হয়। `ANOMALY_BLOOD_ROOT` দিয়ে ওই সংস্করণের আনজিপ করা রিলিজের পাথ দেওয়া থাকলে সেটিই ব্যবহার করা হয়।

```sh
npm ci
npm run build:native
npm run check:native
npm start
```

Studio বন্ধ করে রিপোজিটরির মূল ডিরেক্টরি থেকে পরীক্ষাগুলো চালান।

```sh
npm test
npm run test:desktop
```

[পরীক্ষার পূর্বশর্ত][tests] · [ডেস্কটপ অ্যাপের স্থাপত্য ও প্যাকেজিং][desktop] · [নেটিভ রাউটার][router]

## লাইসেন্স

Bloodroid Studio [Apache License 2.0][license]-এর অধীনে লাইসেন্সকৃত। প্যাকেজগুলোতে [তৃতীয় পক্ষের নোটিশ][notices] অন্তর্ভুক্ত আছে। সাহায্য করতে চান? [অবদান নির্দেশিকা][contributing] পড়ুন।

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

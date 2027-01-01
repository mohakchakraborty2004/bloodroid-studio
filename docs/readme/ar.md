# <img src="../../web/mark.svg" width="32" alt=""> Bloodroid Studio

Built with [orchestrator.inc](https://orchestrator.inc)

**ادعم المشروع** · **[Buy Me a Coffee][coffee]** · **[انضم إلينا على Discord][discord]**

<div dir="rtl">

**العربية** · [English][en] · **[جميع اللغات الـ21][languages]**

تُعدّ Bloodroid Studio بيئة تطوير متكاملة لتطبيقات Android تعمل على سطح المكتب. تعمل واجهة Electron في بيئة معزولة وتتصل بواجهة خلفية أصلية مكتوبة بلغة Blood.

يمكنك تحرير ملفات Java وKotlin وXML والبحث في التغييرات التي لم تحفظها بعد، ومراجعة رسائل التشخيص ومعاينة التخطيطات دون اتصال بالإنترنت، حتى في غياب Android SDK.

## التنزيلات

| المنصة | التنزيل | التثبيت |
| --- | --- | --- |
| Ubuntu 24.04 / Debian 12, 13 · amd64 · **0.3.2** | [`bloodroid-studio_0.3.2_amd64.deb`][ubuntu]<br>96.3 MiB | افتح الحزمة في [App Center][install]. يثبّت Ubuntu الأدوات اللازمة لبناء مشروع Java المبدئي دون اتصال بالإنترنت.<br>Debian: `sudo apt install ./bloodroid-studio_0.3.2_amd64.deb` |
| macOS 13+ · Apple Silicon · **0.3.2** | [`Bloodroid-Studio-0.3.2-arm64.tar.xz`][mac-arm]<br>80.9 MiB | فكّ ضغط الأرشيف واسحب **Bloodroid Studio.app** إلى مجلد Applications. |
| macOS 13+ · Intel · **0.3.2** | [`Bloodroid-Studio-0.3.2-x64.tar.xz`][mac-intel]<br>89.6 MiB | فكّ ضغط الأرشيف واسحب **Bloodroid Studio.app** إلى مجلد Applications. |
| Windows · x64 · نسخة محمولة · **0.2.0** | [`Bloodroid-Studio-0.2.0-windows-x64.7z`][windows]<br>97.7 MiB | استخرج محتويات الأرشيف كاملة إلى مسار محلي قصير يقتصر على محارف ASCII مثل `C:\Bloodroid`. استخدم محارف ASCII فقط في مسارات المشاريع أيضًا. شغّل `Bloodroid Studio.exe`. |

[SHA256SUMS · 0.3.2][checksums] · [SHA256SUMS · Windows 0.2.0][win-checksums] · [الشيفرة المصدرية (0.3.2 tar.gz)][source]

حدّث التطبيق يدويًا عبر [GitHub Releases][releases]. يتيح الإصدار 0.3.2 لنظامي Ubuntu وmacOS إعادة استخدام مراحل البناء التي جرى التحقق منها، وعرض شاشة الجهاز، وتحسين النشر، والتنقّل في الشيفرة، ومعاينة Compose، وتسجيل التغييرات محليًا في Git. تتوفر طرفية Bash على Linux فقط. يبقى Windows على الإصدار 0.2.0 إلى أن يدعم إصداره محرك المشاريع الكبيرة الجديد.

**إصدارات المعاينة.** تحمل [تطبيقات macOS][mac] توقيعًا محليًا (ad hoc) ولم تحصل على توثيق Apple. قد يمنع Gatekeeper تشغيلها. إصدار Windows غير موقّع ولم يُختبر إلا باستخدام Wine. لا تفتح إلا الإصدارات التي تثق بها.

![تحرير تخطيط تطبيق Orbit بصيغة XML وإلى جانبه معاينة مباشرة للتخطيط][workspace]

## بناء أسرع · [Bloodroid Studio 0.3.2][release-032]

تُبنى تطبيقات Kotlin وJava بسرعة أكبر في الإصدار 0.3.2. يُترجَم Kotlin تزايديًا في مساعد بناء قصير العمر ينتهي بانتهاء البناء، وتُربط الموارد باستخدام aapt2، وتُقرأ ملفات بناء Gradle مباشرةً، وتُبنى التطبيقات المكوّنة من عدة وحدات دون Gradle.

| القياس | 0.3.1 | 0.3.2 |
| --- | ---: | ---: |
| تطبيق Kotlin: إعادة البناء بعد تعديل الشيفرة | 5.43 s | 4.03 s |
| تطبيق Kotlin: بناء نظيف | 5.41 s | 4.32 s |
| تطبيق Kotlin: أول بناء | 9.21 s | 8.39 s |
| تطبيق Kotlin: أول بناء دون أرشيف أصناف المترجم | 9.21 s | 9.89 s |
| تطبيق Java: إعادة البناء بعد تعديل الشيفرة | 1.37 s | 1.16 s |
| تطبيق Kotlin: إعادة البناء بعد تعديل XML | 914 ms | 403 ms |
| بناء دون أي تغيير | 99 ms | 13 ms |
| ذروة ذاكرة أدوات البناء (تعديل Kotlin) | 270 MiB | 246 MiB |
| الذاكرة في وضع الخمول مع مشروع مفتوح | 238.5 MiB | 238.7 MiB |
| أدوات البناء الباقية في الذاكرة بعد البناء | لا شيء | لا شيء |

عمليات البناء نفسها مع حدّ أقصى نواتان للمعالج و4 GiB من الذاكرة:

| القياس | 0.3.1 | 0.3.2 |
| --- | ---: | ---: |
| تطبيق Kotlin: إعادة البناء بعد تعديل الشيفرة | 5.72 s | 4.03 s |
| تطبيق Kotlin: بناء نظيف | 5.78 s | 4.38 s |
| تطبيق Kotlin: أول بناء | 10.40 s | 9.20 s |
| تطبيق Kotlin: أول بناء دون أرشيف أصناف المترجم | 10.40 s | 10.59 s |
| تطبيق Java: إعادة البناء بعد تعديل الشيفرة | 1.42 s | 1.23 s |
| تطبيق Kotlin: إعادة البناء بعد تعديل XML | 904 ms | 405 ms |
| بناء دون أي تغيير | 97 ms | 13 ms |
| ذروة ذاكرة أدوات البناء (تعديل Kotlin) | 284 MiB | 245 MiB |
| الذاكرة في وضع الخمول مع مشروع مفتوح | 238.9 MiB | 239.5 MiB |
| أدوات البناء الباقية في الذاكرة بعد البناء | لا شيء | لا شيء |

متوسطات خمس جولات متناوبة على جهاز Linux افتراضي واحد بأربعة أنوية، باستخدام تطبيقات نموذجية مولَّدة. لا يتضمن إصدار Windows 0.2.0 هذه التغييرات. [المنهجية والنتائج][perf] · 2027-01-01

بعد تحديث Studio أو JDK أو Kotlin، يصبح أرشيف فئات المترجم متاحًا مجددًا عند تثبيت مكوّن عبر الإعداد. وبدونه يكون البناء الأول لمشروع Kotlin جديد أبطأ. اختُبرت هذه النتائج على تطبيقات نموذجية صغيرة تحت Linux.

الجديد أيضًا: لوحة Logcat مباشرة، ومصحِّح أخطاء أصلي لـKotlin وJava، ونشر يتحقق مما هو مثبَّت ويثبِّت مرة واحدة فقط.

## المشاريع الكبيرة · Bloodroid Studio 0.3.1

يمكن الآن فتح المشاريع مهما كان حجمها. أُزيل حدّ 10,000 ملف. يحفظ Studio الفهرس على القرص، ويعيد قراءة الملفات التي تغيّرت فقط، ويُجري الفهرسة في الخلفية بينما تواصل التحرير.

| القياس | 0.3.0 | 0.3.1 |
| --- | ---: | ---: |
| أكبر مشروع يمكن فتحه | 10,000 ملف | بلا حدّ. جرى الاختبار مع 100,000 ملف |
| الفهرسة الأولى لمشروع Thunderbird for Android (8,695 ملفًا) | 14.2 s | 1.33 s |
| ذاكرة الفهرسة لملفات موارد XML بحجم 22.8 MB | 6,375 MiB | 84 MiB |
| الفهرسة الأولى لـ100,000 ملف | غير ممكن | 37 s · 104 MiB |
| مرور لاحق على 100,000 ملف دون تغيير | غير ممكن | 0.43 s |

![تحرير ملف Kotlin في مشروع من 100,000 ملف بينما يعرض شريط الحالة أن الفهرسة جارية][indexing]

أُجريت القياسات على جهاز Linux افتراضي واحد بأربعة أنوية. المشروع المكوّن من 100,000 ملف مشروع اصطناعي. لا يتضمن إصدار Windows 0.2.0 هذا المحرك. [المنهجية والنتائج][perf]

## اختبارات الأداء · Bloodroid Studio 0.2.0

فتحنا تطبيق Orbit، وهو تطبيق صغير بلغة Java، في كلّ من Bloodroid Studio 0.2.0 وAndroid Studio Rabbit 3 (2026.2.3 Patch 1) على الجهاز الافتراضي نفسه بنظام Ubuntu 24.04 x64. شغّلنا كل بيئة على حدة. تعرض النتائج وسيط ثلاث تجارب لكل مقياس، باستثناء الحجم بعد فكّ الضغط الذي قسناه مرة واحدة.

<div dir="ltr">

| <span dir="rtl">المقياس</span> | Bloodroid Studio | Android Studio | الفرق مقارنةً بـ Android Studio |
| --- | ---: | ---: | ---: |
| <span dir="rtl">زمن جاهزية محرّر Java عند بدء التشغيل الدافئ</span> | 251.59 ms | 5,263.68 ms | −95.22% |
| <span dir="rtl">زمن جاهزية محرّر Java عند بدء التشغيل البارد</span> | 304.60 ms | 6,802.78 ms | −95.52% |
| <span dir="rtl">استهلاك الذاكرة في وضع الخمول (PSS)</span> | 252.15 MiB | 1,967.23 MiB | −87.18% |
| <span dir="rtl">استخدام المعالج (CPU) عند تحريك المؤشر (نسبة من نواة واحدة)</span> | 5.416% | 64.577% | −91.61% |
| <span dir="rtl">حجم بيئة التطوير وحدها بعد فكّ الضغط</span> | 279.49 MB | 3,748.08 MB | −92.54% |
| <span dir="rtl">بناء نظيف باستخدام Gradle</span> | 1,018.43 ms | 1,018.78 ms | −0.03% |

</div>

عند كل بدء تشغيل بارد، أعدنا ضبط ملف تعريف بيئة التطوير أو ذاكرة التخزين المؤقت الخاصة بها، مع إبقاء بيانات التخزين المؤقت لنظام التشغيل. لا يشمل الحجم بعد فكّ الضغط حزمة SDK أو Gradle أو المشروع.

**تقاربت أزمنة البناء باستخدام Gradle إلى حدّ كبير.** نفّذنا عملية البناء نفسها من خارج كل بيئة تطوير وهي مفتوحة، دون اتصال بالإنترنت ودون استخدام Android Gradle Plugin. تقتصر هذه النتائج على مشروع صغير واحد وقد تختلف مع التطبيقات الأكبر.

[المنهجية والنتائج][perf] · [البيانات الخام (JSON)][data] · [التحقق والقيود][verification]

## تشغيل تطبيقك الأول

1. اختر **New project** لإنشاء تطبيق للعدّ التنازلي بلغة Java أو Kotlin في مجلد فارغ، أو **Open project** للعمل في مجلد موجود.
2. افتح **Manage tools** أو **Studio setup**. اختر **Java & XML** أو **Kotlin & XML** وراجع قائمة الأدوات الناقصة وشروط حزمة SDK. تُستخدم أداة ADB للاتصال بالأجهزة. ويتطلب البناء أيضًا [JDK وAndroid SDK][setup].
3. عدّل ملف `app/src/main/res/layout/activity_main.xml`. تعطيك [المعاينة][preview] فكرة تقريبية عن شكل التخطيط على Android. تحقّق من النتيجة على جهاز.
4. اختر **Build**. لا تمنح ثقتك لأي مشروع قبل مراجعته، فبإمكان سكربتات البناء تنفيذ أوامر بصلاحياتك. ستجد ملف APK الموقّع المخصّص لتصحيح الأخطاء في المجلد <span dir="ltr">`app/build/outputs/apk/debug/`</span>.
5. فعّل تصحيح الأخطاء عبر USB واسمح بالاتصال بكمبيوتر موثوق، أو شغّل جهازًا افتراضيًا. حدّد الجهاز المستهدف واختر **Run**. استخدم **Logcat** لعرض السجلات أو **Debug** لوضع نقاط توقّف في شيفرة Java.

[اختصارات المحرّر][editor] · [إعداد اتصال USB][usb] · [الأجهزة وتصحيح الأخطاء][devices]

## المشاريع المدعومة

- **البناء المباشر** يعتمد على [أداة البناء Blood][build] للمشاريع التي ينشئها Studio بوحدة واحدة وسكربتات قياسية. تدعم الأداة ملفات JAR المحلية التي تحتوي على ملفات الأصناف و[مجموعة محددة من تبعيات Maven Central][deps].
- تُعطى الأولوية لـ **Gradle** إذا كان المشروع يتضمن Gradle Wrapper. للبناء المخصّص من دونه، ثبّت **Gradle compatibility**. ينفّذ Studio الأمر <span dir="ltr">`:app:assembleDebug`</span> ويتوقّع ملف APK القياسي لتصحيح الأخطاء. قد تحتاج إلى مسار بناء منفصل باستخدام Gradle إذا استخدمت وحدات أخرى أو نكهات مختلفة للتطبيق أو غيّرت أسماء ملفات الإخراج.

## بناء Studio واختباره

على Linux x86-64، ثبّت Git و<span dir="ltr">Node.js 22.12+</span> وnpm وClang وLLVM 18 وGNU coreutils وawk وأداة ربط وأدوات البناء القياسية. استخدم بيئة سطح مكتب رسومية تتوفر فيها مكتبات Electron وتدعم عزل Chromium. تجلب عملية البناء [الإصدار المحدّد من سلسلة أدوات Anomaly Blood 0.0.30][blood] ما لم يُشِر `ANOMALY_BLOOD_ROOT` إلى نسخة محلية من ذلك الإصدار.

<div dir="ltr">

```sh
npm ci
npm run build:native
npm run check:native
npm start
```

</div>

بعد إغلاق Studio، شغّل الاختبارات من المجلد الجذر للمستودع.

<div dir="ltr">

```sh
npm test
npm run test:desktop
```

</div>

[متطلبات الاختبار][tests] · [بنية تطبيق سطح المكتب وتحزيمه][desktop] · [الموجّه الأصلي][router]

</div>

## الترخيص

Bloodroid Studio مرخَّص بموجب [Apache License 2.0][license]. تتضمن الحزم [إشعارات الأطراف الثالثة][notices]. تريد المساعدة؟ اقرأ [دليل المساهمة][contributing].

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

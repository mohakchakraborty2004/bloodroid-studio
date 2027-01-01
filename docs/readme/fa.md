# <img src="../../web/mark.svg" width="32" alt=""> Bloodroid Studio

Built with [orchestrator.inc](https://orchestrator.inc)

**از پروژه حمایت کنید** · **[Buy Me a Coffee][coffee]** · **[در Discord به ما بپیوندید][discord]**

<div dir="rtl">

**فارسی** · [English][en] · **[همهٔ 21 زبان][languages]**

نرم‌افزار Bloodroid Studio یک محیط توسعهٔ یکپارچه برای ساخت برنامه‌های Android روی دسکتاپ است. رابط کاربری Electron در محیطی ایزوله اجرا می‌شود و به بک‌اند بومی برنامه که به زبان Blood نوشته شده است متصل می‌شود.

حتی بدون Android SDK هم می‌توانید به‌صورت آفلاین فایل‌های Java، Kotlin و XML را ویرایش کنید، در تغییرات ذخیره‌نشده جست‌وجو کنید، خطاها و هشدارها را بررسی کنید و پیش‌نمایش چیدمان‌ها را ببینید.

## دانلودها

| پلتفرم | دانلود | نصب |
| --- | --- | --- |
| Ubuntu 24.04 / Debian 12, 13 · amd64 · **0.3.2** | [`bloodroid-studio_0.3.2_amd64.deb`][ubuntu]<br>96.3 MiB | بسته را در [App Center][install] باز کنید. اوبونتو ابزارهای لازم برای ساخت آفلاین پروژهٔ نمونهٔ Java را نصب می‌کند.<br>Debian: `sudo apt install ./bloodroid-studio_0.3.2_amd64.deb` |
| macOS 13+ · Apple Silicon · **0.3.2** | [`Bloodroid-Studio-0.3.2-arm64.tar.xz`][mac-arm]<br>80.9 MiB | فایل‌ها را از حالت فشرده خارج کنید و **Bloodroid Studio.app** را به پوشهٔ Applications بکشید. |
| macOS 13+ · Intel · **0.3.2** | [`Bloodroid-Studio-0.3.2-x64.tar.xz`][mac-intel]<br>89.6 MiB | فایل‌ها را از حالت فشرده خارج کنید و **Bloodroid Studio.app** را به پوشهٔ Applications بکشید. |
| Windows · x64 · قابل حمل · **0.2.0** | [`Bloodroid-Studio-0.2.0-windows-x64.7z`][windows]<br>97.7 MiB | همهٔ فایل‌ها را در یک مسیر محلی کوتاه مانند `C:\Bloodroid` از حالت فشرده خارج کنید. در این مسیر و مسیر پروژه‌ها فقط از نویسه‌های ASCII استفاده کنید. سپس `Bloodroid Studio.exe` را اجرا کنید. |

[SHA256SUMS · 0.3.2][checksums] · [SHA256SUMS · Windows 0.2.0][win-checksums] · [کد منبع (0.3.2 tar.gz)][source]

برنامه را به‌صورت دستی از طریق [GitHub Releases][releases] به‌روز کنید. نسخهٔ 0.3.2 برای Ubuntu و macOS از استفادهٔ مجدد از مراحل ساخت تأییدشده، نمایش صفحهٔ دستگاه، استقرار بهبودیافته، پیمایش کد، پیش‌نمایش Compose و ثبت تغییرات محلی در Git پشتیبانی می‌کند. پایانهٔ Bash فقط در Linux در دسترس است. Windows تا زمانی که نسخهٔ آن از موتور جدید پروژه‌های بزرگ پشتیبانی کند، روی نسخهٔ 0.2.0 می‌ماند.

**نسخه‌های پیش‌نمایش.** [برنامه‌های macOS][mac] امضای محلی (ad hoc) دارند و فرایند تأیید اپل (notarization) را طی نکرده‌اند. ممکن است Gatekeeper مانع اجرای آن‌ها شود. نسخهٔ Windows امضا ندارد و فقط در Wine آزمایش شده است. فقط نسخه‌هایی را باز کنید که به آن‌ها اعتماد دارید.

![ویرایش چیدمان XML برنامهٔ Orbit در کنار پیش‌نمایش زندهٔ آن][workspace]

## بیلدهای سریع‌تر · [Bloodroid Studio 0.3.2][release-032]

برنامه‌های Kotlin و Java در نسخهٔ 0.3.2 سریع‌تر ساخته می‌شوند. Kotlin به‌صورت افزایشی در یک دستیار ساختِ کوتاه‌عمر کامپایل می‌شود که با پایان ساخت بسته می‌شود، منابع با aapt2 پیوند می‌خورند، فایل‌های ساخت Gradle به‌طور بومی خوانده می‌شوند و برنامه‌های چندماژوله بدون Gradle ساخته می‌شوند.

| اندازه‌گیری | 0.3.1 | 0.3.2 |
| --- | ---: | ---: |
| برنامهٔ Kotlin: ساخت دوباره پس از ویرایش کد | 5.43 s | 4.03 s |
| برنامهٔ Kotlin: ساخت پاک | 5.41 s | 4.32 s |
| برنامهٔ Kotlin: نخستین ساخت | 9.21 s | 8.39 s |
| برنامهٔ Kotlin: نخستین ساخت بدون آرشیو کلاس‌های کامپایلر | 9.21 s | 9.89 s |
| برنامهٔ Java: ساخت دوباره پس از ویرایش کد | 1.37 s | 1.16 s |
| برنامهٔ Kotlin: ساخت دوباره پس از ویرایش XML | 914 ms | 403 ms |
| ساخت بدون هیچ تغییری | 99 ms | 13 ms |
| اوج حافظهٔ ابزارهای ساخت (ویرایش Kotlin) | 270 MiB | 246 MiB |
| حافظه در حالت بیکار با یک پروژهٔ باز | 238.5 MiB | 238.7 MiB |
| ابزارهای ساختی که پس از ساخت در حافظه می‌مانند | هیچ | هیچ |

همان ساخت‌ها با محدودیت 2 هستهٔ پردازنده و 4 GiB حافظه:

| اندازه‌گیری | 0.3.1 | 0.3.2 |
| --- | ---: | ---: |
| برنامهٔ Kotlin: ساخت دوباره پس از ویرایش کد | 5.72 s | 4.03 s |
| برنامهٔ Kotlin: ساخت پاک | 5.78 s | 4.38 s |
| برنامهٔ Kotlin: نخستین ساخت | 10.40 s | 9.20 s |
| برنامهٔ Kotlin: نخستین ساخت بدون آرشیو کلاس‌های کامپایلر | 10.40 s | 10.59 s |
| برنامهٔ Java: ساخت دوباره پس از ویرایش کد | 1.42 s | 1.23 s |
| برنامهٔ Kotlin: ساخت دوباره پس از ویرایش XML | 904 ms | 405 ms |
| ساخت بدون هیچ تغییری | 97 ms | 13 ms |
| اوج حافظهٔ ابزارهای ساخت (ویرایش Kotlin) | 284 MiB | 245 MiB |
| حافظه در حالت بیکار با یک پروژهٔ باز | 238.9 MiB | 239.5 MiB |
| ابزارهای ساختی که پس از ساخت در حافظه می‌مانند | هیچ | هیچ |

میانگین پنج دورِ یک‌درمیان روی یک ماشین مجازی Linux با چهار هسته، با برنامه‌های نمونهٔ تولیدشده. نسخهٔ 0.2.0 برای Windows این تغییرات را ندارد. [روش آزمون و نتایج][perf] · 2027-01-01

پس از به‌روزرسانی Studio، JDK یا Kotlin، آرشیو کلاس‌های کامپایلر زمانی دوباره در دسترس است که بخش راه‌اندازی یک مؤلفه نصب کند. بدون آرشیو، نخستین ساخت پروژهٔ جدید Kotlin کندتر است. اندازه‌گیری‌ها با برنامه‌های نمونهٔ کوچک در Linux انجام شدند.

همچنین تازه: پنل زندهٔ Logcat، دیباگر بومی برای Kotlin و Java، و استقراری که نسخهٔ نصب‌شده را بررسی می‌کند و فقط یک بار نصب می‌کند.

## پروژه‌های بزرگ · Bloodroid Studio 0.3.1

اکنون پروژه‌ها با هر اندازه‌ای باز می‌شوند. محدودیت 10,000 فایل برداشته شده است. Studio نمایه را روی دیسک ذخیره می‌کند، فقط فایل‌های تغییرکرده را دوباره می‌خواند و هم‌زمان با ویرایش شما در پس‌زمینه نمایه‌سازی می‌کند.

| اندازه‌گیری | 0.3.0 | 0.3.1 |
| --- | ---: | ---: |
| بزرگ‌ترین پروژه‌ای که باز می‌شود | 10,000 فایل | بدون محدودیت. با 100,000 فایل آزمایش شده است |
| نخستین نمایه‌سازی Thunderbird for Android (8,695 فایل) | 14.2 s | 1.33 s |
| حافظهٔ نمایه‌سازی برای 22.8 MB فایل XML منابع | 6,375 MiB | 84 MiB |
| نخستین نمایه‌سازی 100,000 فایل | ممکن نیست | 37 s · 104 MiB |
| گذر بعدی روی 100,000 فایل بدون تغییر | ممکن نیست | 0.43 s |

![ویرایش یک فایل Kotlin در پروژه‌ای با 100,000 فایل، در حالی که نوار وضعیت نمایه‌سازیِ در حال انجام را نشان می‌دهد][indexing]

اندازه‌گیری روی یک ماشین مجازی Linux با چهار هسته انجام شده است. پروژهٔ 100,000 فایلی ساختگی است. نسخهٔ 0.2.0 برای Windows این موتور را ندارد. [روش آزمون و نتایج][perf]

## سنجش عملکرد · Bloodroid Studio 0.2.0

برنامهٔ کوچک Orbit را که به زبان Java نوشته شده است، به‌ترتیب در Bloodroid Studio 0.2.0 و Android Studio Rabbit 3 (2026.2.3 Patch 1) باز کردیم. هر محیط توسعه را جداگانه روی همان ماشین مجازی Ubuntu 24.04 x64 اجرا کردیم. هر عدد میانهٔ سه بار اندازه‌گیری است، به‌جز حجم پس از استخراج که فقط یک بار اندازه گرفتیم.

<div dir="ltr">

| <span dir="rtl">شاخص</span> | Bloodroid Studio | Android Studio | تفاوت با Android Studio |
| --- | ---: | ---: | ---: |
| <span dir="rtl">زمان آماده شدن ویرایشگر Java در شروع گرم</span> | 251.59 ms | 5,263.68 ms | −95.22% |
| <span dir="rtl">زمان آماده شدن ویرایشگر Java در شروع سرد</span> | 304.60 ms | 6,802.78 ms | −95.52% |
| <span dir="rtl">مصرف حافظه در حالت بی‌کاری (PSS)</span> | 252.15 MiB | 1,967.23 MiB | −87.18% |
| <span dir="rtl">مصرف CPU هنگام جابه‌جایی مکان‌نما (درصد یک هسته)</span> | 5.416% | 64.577% | −91.61% |
| <span dir="rtl">حجم محیط توسعه به‌تنهایی پس از استخراج</span> | 279.49 MB | 3,748.08 MB | −92.54% |
| <span dir="rtl">ساخت از صفر با Gradle</span> | 1,018.43 ms | 1,018.78 ms | −0.03% |

</div>

در شروع سرد، پروفایل یا حافظهٔ پنهان محیط توسعه را بازنشانی کردیم و حافظه‌های پنهان سیستم‌عامل را دست‌نخورده نگه داشتیم. حجم پس از استخراج شامل SDK، Gradle و پروژه نمی‌شود.

**زمان ساخت با Gradle در هر دو حالت تقریباً یکسان بود.** در هر نوبت، در حالی که محیط توسعه باز بود، همان فرایند ساخت را خارج از آن به‌صورت آفلاین و بدون Android Gradle Plugin اجرا کردیم. این نتایج فقط مربوط به یک پروژهٔ کوچک است و ممکن است برای برنامه‌های بزرگ‌تر متفاوت باشد.

[روش آزمون و نتایج][perf] · [داده‌های خام (JSON)][data] · [راستی‌آزمایی و محدودیت‌ها][verification]

## اولین برنامهٔ خود را اجرا کنید

1. برای ساخت برنامهٔ زمان‌سنج با Java یا Kotlin در یک پوشهٔ خالی، **New project** را انتخاب کنید. برای کار در پوشه‌ای که از قبل وجود دارد، **Open project** را انتخاب کنید.
2. بخش **Manage tools** یا **Studio setup** را باز کنید. **Java & XML** یا **Kotlin & XML** را انتخاب کنید و فهرست ابزارهای نصب‌نشده و شرایط استفاده از SDK را بررسی کنید. برای اتصال به دستگاه‌ها از ADB استفاده می‌شود. برای ساخت برنامه به [JDK و Android SDK][setup] هم نیاز دارید.
3. فایل `app/src/main/res/layout/activity_main.xml` را ویرایش کنید. [پیش‌نمایش][preview] نشان می‌دهد که چیدمان در Android تقریباً چگونه به نظر می‌رسد. نتیجه را روی یک دستگاه بررسی کنید.
4. گزینهٔ **Build** را انتخاب کنید. فقط به پروژه‌هایی اعتماد کنید که خودتان بررسی کرده‌اید. اسکریپت‌های ساخت می‌توانند با سطح دسترسی شما فرمان اجرا کنند. فایل APK امضاشدهٔ نسخهٔ اشکال‌زدایی را در پوشهٔ <span dir="ltr">`app/build/outputs/apk/debug/`</span> پیدا می‌کنید.
5. اشکال‌زدایی از طریق USB را فعال کنید و به رایانه‌ای مطمئن اجازهٔ اتصال بدهید، یا یک دستگاه مجازی راه‌اندازی کنید. دستگاه مقصد را مشخص کنید و **Run** را بزنید. برای دیدن گزارش‌ها از **Logcat** و برای تعیین نقاط توقف در کد Java از **Debug** استفاده کنید.

[میان‌برهای ویرایشگر][editor] · [راه‌اندازی اتصال USB][usb] · [دستگاه‌ها و اشکال‌زدایی][devices]

## پروژه‌های پشتیبانی‌شده

- **ساخت مستقیم** با [ابزار ساخت Blood][build] برای پروژه‌های تک‌ماژولی است که Studio با اسکریپت‌های استاندارد ایجاد می‌کند. این ابزار از فایل‌های JAR محلی حاوی کلاس‌ها و [برخی وابستگی‌های Maven Central][deps] پشتیبانی می‌کند.
- اگر پروژه دارای Gradle Wrapper باشد، **Gradle** اولویت دارد. برای ساخت سفارشی بدون Wrapper، گزینهٔ **Gradle compatibility** را نصب کنید. با اجرای فرمان <span dir="ltr">`:app:assembleDebug`</span>، نرم‌افزار Studio به دنبال فایل APK استاندارد اشکال‌زدایی می‌گردد. اگر از ماژول‌ها یا گونه‌های محصول دیگری استفاده می‌کنید یا نام فایل‌های خروجی را تغییر داده‌اید، ممکن است به فرایند ساخت جداگانه‌ای با Gradle نیاز داشته باشید.

## ساخت و آزمایش Studio

روی Linux x86-64 ابزارهای Git، <span dir="ltr">Node.js 22.12+</span>، npm، Clang و LLVM 18، GNU coreutils، awk، یک پیونددهنده و ابزارهای استاندارد ساخت را نصب کنید. از محیط دسکتاپ گرافیکی مجهز به کتابخانه‌های Electron و پشتیبانی از محیط ایزولهٔ Chromium استفاده کنید. هنگام ساخت، [نسخهٔ مشخص‌شدهٔ زنجیره‌ابزار Anomaly Blood 0.0.30][blood] دانلود می‌شود، مگر اینکه `ANOMALY_BLOOD_ROOT` به نسخهٔ استخراج‌شدهٔ همان انتشار اشاره کند.

<div dir="ltr">

```sh
npm ci
npm run build:native
npm run check:native
npm start
```

</div>

پس از بستن Studio، آزمایش‌ها را از پوشهٔ ریشهٔ مخزن اجرا کنید.

<div dir="ltr">

```sh
npm test
npm run test:desktop
```

</div>

[پیش‌نیازهای آزمون][tests] · [معماری و بسته‌بندی برنامهٔ دسکتاپ][desktop] · [مسیریاب بومی][router]

</div>

## مجوز

Bloodroid Studio تحت [Apache License 2.0][license] منتشر می‌شود. بسته‌ها شامل [اعلان‌های اشخاص ثالث][notices] هستند. می‌خواهید کمک کنید؟ [راهنمای مشارکت][contributing] را بخوانید.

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

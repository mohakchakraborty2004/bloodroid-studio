# <img src="../../web/mark.svg" width="32" alt=""> Bloodroid Studio

Built with [orchestrator.inc](https://orchestrator.inc)

**प्रोजेक्ट को सहयोग दें** · **[Buy Me a Coffee][coffee]** · **[Discord पर हमसे जुड़ें][discord]**

**हिन्दी** · [English][en] · **[सभी 21 भाषाएँ][languages]**

Bloodroid Studio Android ऐप बनाने के लिए एक डेस्कटॉप IDE है। इसका Electron इंटरफ़ेस सैंडबॉक्स में चलता है और Blood में लिखे गए नेटिव बैकएंड से जुड़ता है।

Android SDK के बिना भी आप ऑफ़लाइन काम कर सकते हैं। Java, Kotlin और XML फ़ाइलें संपादित करें, उन बदलावों में भी खोजें जिन्हें आपने अभी तक सहेजा नहीं है, त्रुटियों और चेतावनियों की जाँच करें और लेआउट का प्रीव्यू देखें।

## डाउनलोड

| प्लैटफ़ॉर्म | डाउनलोड | इंस्टॉलेशन |
| --- | --- | --- |
| Ubuntu 24.04 / Debian 12, 13 · amd64 · **0.3.2** | [`bloodroid-studio_0.3.2_amd64.deb`][ubuntu]<br>96.3 MiB | फ़ाइल [App Center][install] में खोलें। Ubuntu शुरुआती Java प्रोजेक्ट को ऑफ़लाइन बिल्ड करने के लिए ज़रूरी टूल इंस्टॉल कर देता है।<br>Debian: `sudo apt install ./bloodroid-studio_0.3.2_amd64.deb` |
| macOS 13+ · Apple Silicon · **0.3.2** | [`Bloodroid-Studio-0.3.2-arm64.tar.xz`][mac-arm]<br>80.9 MiB | आर्काइव से फ़ाइलें निकालें और **Bloodroid Studio.app** को खींचकर Applications फ़ोल्डर में डालें। |
| macOS 13+ · Intel · **0.3.2** | [`Bloodroid-Studio-0.3.2-x64.tar.xz`][mac-intel]<br>89.6 MiB | आर्काइव से फ़ाइलें निकालें और **Bloodroid Studio.app** को खींचकर Applications फ़ोल्डर में डालें। |
| Windows · x64 · पोर्टेबल · **0.2.0** | [`Bloodroid-Studio-0.2.0-windows-x64.7z`][windows]<br>97.7 MiB | पूरा आर्काइव `C:\Bloodroid` जैसे छोटे स्थानीय पाथ में निकालें जिसमें केवल ASCII वर्ण हों। प्रोजेक्ट के पाथ में भी केवल ASCII वर्ण रखें। `Bloodroid Studio.exe` चलाएँ। |

[SHA256SUMS · 0.3.2][checksums] · [SHA256SUMS · Windows 0.2.0][win-checksums] · [सोर्स कोड (0.3.2 tar.gz)][source]

[GitHub Releases][releases] से मैन्युअल रूप से अपडेट करें। Ubuntu और macOS के लिए 0.3.2 में सत्यापित बिल्ड चरणों का दोबारा इस्तेमाल, डिवाइस स्क्रीन मिररिंग, बेहतर डिप्लॉयमेंट, कोड नेविगेशन, Compose प्रीव्यू और स्थानीय Git कमिट की सुविधा है। Bash टर्मिनल केवल Linux पर उपलब्ध है। जब तक Windows बिल्ड नए बड़े-प्रोजेक्ट इंजन का समर्थन नहीं करता, Windows 0.2.0 पर ही रहेगा।

**प्रीव्यू बिल्ड।** [macOS ऐप्लिकेशन][mac] पर ऐड हॉक हस्ताक्षर हैं और Apple ने इन्हें नोटराइज़ नहीं किया है। Gatekeeper इन्हें रोक सकता है। Windows बिल्ड पर हस्ताक्षर नहीं हैं और इसे केवल Wine में परखा गया है। सिर्फ़ भरोसेमंद बिल्ड ही खोलें।

![Orbit के XML लेआउट का संपादन और साथ में उसका लाइव प्रीव्यू][workspace]

## तेज़ बिल्ड · [Bloodroid Studio 0.3.2][release-032]

0.3.2 में Kotlin और Java ऐप तेज़ी से बिल्ड होते हैं। Kotlin एक अल्पकालिक बिल्ड हेल्पर में इंक्रीमेंटल रूप से कंपाइल होता है, जो बिल्ड पूरा होते ही बंद हो जाता है। रिसोर्स aapt2 से लिंक होते हैं, Gradle बिल्ड फ़ाइलें सीधे पढ़ी जाती हैं और कई मॉड्यूल वाले ऐप Gradle के बिना बिल्ड होते हैं।

| माप | 0.3.1 | 0.3.2 |
| --- | ---: | ---: |
| Kotlin ऐप: कोड बदलने के बाद रीबिल्ड | 5.43 s | 4.03 s |
| Kotlin ऐप: क्लीन बिल्ड | 5.41 s | 4.32 s |
| Kotlin ऐप: पहला बिल्ड | 9.21 s | 8.39 s |
| Kotlin ऐप: कंपाइलर के क्लास आर्काइव के बिना पहला बिल्ड | 9.21 s | 9.89 s |
| Java ऐप: कोड बदलने के बाद रीबिल्ड | 1.37 s | 1.16 s |
| Kotlin ऐप: XML बदलने के बाद रीबिल्ड | 914 ms | 403 ms |
| बिना किसी बदलाव के बिल्ड | 99 ms | 13 ms |
| बिल्ड टूल की अधिकतम मेमोरी (Kotlin बदलाव) | 270 MiB | 246 MiB |
| प्रोजेक्ट खुला होने पर निष्क्रिय मेमोरी | 238.5 MiB | 238.7 MiB |
| बिल्ड के बाद मेमोरी में बचे बिल्ड टूल | कोई नहीं | कोई नहीं |

वही बिल्ड, 2 CPU कोर और 4 GiB मेमोरी की सीमा में:

| माप | 0.3.1 | 0.3.2 |
| --- | ---: | ---: |
| Kotlin ऐप: कोड बदलने के बाद रीबिल्ड | 5.72 s | 4.03 s |
| Kotlin ऐप: क्लीन बिल्ड | 5.78 s | 4.38 s |
| Kotlin ऐप: पहला बिल्ड | 10.40 s | 9.20 s |
| Kotlin ऐप: कंपाइलर के क्लास आर्काइव के बिना पहला बिल्ड | 10.40 s | 10.59 s |
| Java ऐप: कोड बदलने के बाद रीबिल्ड | 1.42 s | 1.23 s |
| Kotlin ऐप: XML बदलने के बाद रीबिल्ड | 904 ms | 405 ms |
| बिना किसी बदलाव के बिल्ड | 97 ms | 13 ms |
| बिल्ड टूल की अधिकतम मेमोरी (Kotlin बदलाव) | 284 MiB | 245 MiB |
| प्रोजेक्ट खुला होने पर निष्क्रिय मेमोरी | 238.9 MiB | 239.5 MiB |
| बिल्ड के बाद मेमोरी में बचे बिल्ड टूल | कोई नहीं | कोई नहीं |

चार कोर वाली एक Linux VM पर, जनरेट किए गए नमूना ऐप के साथ, बारी-बारी से चलाए गए पाँच राउंड का औसत। Windows 0.2.0 में ये बदलाव शामिल नहीं हैं। [परीक्षण की विधि और नतीजे][perf] · 2027-01-01

Studio, JDK या Kotlin को अपडेट करने के बाद कंपाइलर का क्लास आर्काइव तब फिर उपलब्ध होता है जब सेटअप कोई कंपोनेंट इंस्टॉल करता है। आर्काइव के बिना नए Kotlin प्रोजेक्ट की पहली बिल्ड में अधिक समय लगता है। ये माप Linux पर छोटे नमूना ऐप के हैं।

यह भी नया है: लाइव Logcat पैनल, Kotlin और Java के लिए नेटिव डिबगर, और ऐसा डिप्लॉयमेंट जो इंस्टॉल किए गए संस्करण की जाँच करता है और केवल एक बार इंस्टॉल करता है।

## बड़े प्रोजेक्ट · Bloodroid Studio 0.3.1

अब किसी भी आकार के प्रोजेक्ट खुलते हैं। 10,000 फ़ाइलों की सीमा हटा दी गई है। Studio इंडेक्स को डिस्क पर सहेजता है, केवल बदली हुई फ़ाइलें दोबारा पढ़ता है और आपके संपादन करते रहने के दौरान बैकग्राउंड में इंडेक्स बनाता है।

| माप | 0.3.0 | 0.3.1 |
| --- | ---: | ---: |
| सबसे बड़ा प्रोजेक्ट जो खुलता है | 10,000 फ़ाइलें | कोई सीमा नहीं। 100,000 फ़ाइलों के साथ परखा गया |
| Thunderbird for Android का पहला इंडेक्स (8,695 फ़ाइलें) | 14.2 s | 1.33 s |
| 22.8 MB रिसोर्स XML के लिए इंडेक्स की मेमोरी | 6,375 MiB | 84 MiB |
| 100,000 फ़ाइलों का पहला इंडेक्स | संभव नहीं | 37 s · 104 MiB |
| बिना बदलाव वाली 100,000 फ़ाइलों पर अगला पास | संभव नहीं | 0.43 s |

![100,000 फ़ाइलों वाले प्रोजेक्ट में Kotlin फ़ाइल का संपादन, जबकि स्टेटस बार इंडेक्सिंग जारी होना दिखा रहा है][indexing]

माप चार कोर वाली एक Linux VM पर लिए गए हैं। 100,000 फ़ाइलों वाला प्रोजेक्ट कृत्रिम रूप से बनाया गया है। Windows 0.2.0 में यह इंजन शामिल नहीं है। [परीक्षण की विधि और नतीजे][perf]

## प्रदर्शन के बेंचमार्क · Bloodroid Studio 0.2.0

हमने Ubuntu 24.04 x64 की एक ही वर्चुअल मशीन पर Orbit नाम के छोटे Java ऐप के साथ Bloodroid Studio 0.2.0 और Android Studio Rabbit 3 (2026.2.3 Patch 1) को बारी-बारी से चलाया। हर माप तीन परीक्षणों की माध्यिका है। सिर्फ़ फ़ाइलें निकालने के बाद का आकार एक बार मापा गया।

| माप | Bloodroid Studio | Android Studio | Android Studio की तुलना में अंतर |
| --- | ---: | ---: | ---: |
| Java एडिटर तैयार होने का समय (वॉर्म स्टार्ट) | 251.59 ms | 5,263.68 ms | −95.22% |
| Java एडिटर तैयार होने का समय (कोल्ड स्टार्ट) | 304.60 ms | 6,802.78 ms | −95.52% |
| निष्क्रिय अवस्था में मेमोरी का इस्तेमाल (PSS) | 252.15 MiB | 1,967.23 MiB | −87.18% |
| कर्सर चलाते समय CPU का इस्तेमाल (एक कोर का %) | 5.416% | 64.577% | −91.61% |
| फ़ाइलें निकालने के बाद सिर्फ़ IDE का आकार | 279.49 MB | 3,748.08 MB | −92.54% |
| Gradle का क्लीन बिल्ड | 1,018.43 ms | 1,018.78 ms | −0.03% |

हर कोल्ड स्टार्ट से पहले हमने IDE की प्रोफ़ाइल या उसका कैश रीसेट किया और ऑपरेटिंग सिस्टम के कैश बरकरार रखे। फ़ाइलें निकालने के बाद के आकार में SDK, Gradle और प्रोजेक्ट शामिल नहीं हैं।

**Gradle से बिल्ड करने में दोनों बार लगभग बराबर समय लगा।** दोनों IDE को बारी-बारी से खुला रखकर हमने वही Gradle बिल्ड IDE के बाहर ऑफ़लाइन चलाया। इसमें Android Gradle Plugin का इस्तेमाल नहीं हुआ। ये नतीजे एक छोटे प्रोजेक्ट के हैं। बड़े ऐप के लिए नतीजे अलग हो सकते हैं।

[परीक्षण की विधि और नतीजे][perf] · [मूल डेटा (JSON)][data] · [सत्यापन और सीमाएँ][verification]

## अपना पहला ऐप चलाएँ

1. खाली फ़ोल्डर में Java या Kotlin का टाइमर ऐप बनाने के लिए **New project** चुनें। किसी मौजूदा फ़ोल्डर में काम करने के लिए **Open project** चुनें।
2. **Manage tools** या **Studio setup** खोलें। **Java & XML** या **Kotlin & XML** चुनें। देखें कि कौन-से टूल अभी इंस्टॉल नहीं हैं और SDK की शर्तें पढ़ें। डिवाइस से कनेक्ट करने के लिए ADB का इस्तेमाल होता है। बिल्ड के लिए [JDK और Android SDK][setup] भी ज़रूरी हैं।
3. `app/src/main/res/layout/activity_main.xml` में बदलाव करें। [प्रीव्यू][preview] से अंदाज़ा मिलता है कि लेआउट Android पर कैसा दिखेगा। नतीजा डिवाइस पर भी जाँचें।
4. **Build** चुनें। किसी प्रोजेक्ट की समीक्षा करने के बाद ही उस पर भरोसा करें। बिल्ड स्क्रिप्ट आपकी अनुमतियों के साथ कमांड चला सकती हैं। हस्ताक्षरित डीबग APK आपको `app/build/outputs/apk/debug/` में मिलेगा।
5. USB डीबगिंग चालू करके किसी भरोसेमंद कंप्यूटर को अनुमति दें या कोई वर्चुअल डिवाइस शुरू करें। जिस डिवाइस पर ऐप चलाना है, उसे चुनें और फिर **Run** चुनें। लॉग देखने के लिए **Logcat** और Java में ब्रेकपॉइंट लगाने के लिए **Debug** का इस्तेमाल करें।

[एडिटर के शॉर्टकट][editor] · [USB सेटअप][usb] · [डिवाइस और डीबगिंग][devices]

## समर्थित प्रोजेक्ट

- **सीधे बिल्ड** के लिए Studio [Blood बिल्डर][build] का इस्तेमाल करता है। यह तरीका Studio में बनाए गए ऐसे प्रोजेक्ट के लिए है जिनमें एक ही मॉड्यूल और मानक स्क्रिप्ट हों। बिल्डर स्थानीय क्लास JAR फ़ाइलों और [Maven Central की चुनिंदा डिपेंडेंसी][deps] का समर्थन करता है।
- प्रोजेक्ट में रैपर हो तो **Gradle** को प्राथमिकता मिलती है। रैपर के बिना कस्टम बिल्ड के लिए **Gradle compatibility** इंस्टॉल करें। Studio `:app:assembleDebug` चलाकर मानक डीबग APK ढूँढता है। दूसरे मॉड्यूल, प्रोडक्ट फ़्लेवर या बदले हुए नाम वाली आउटपुट फ़ाइलों के लिए Gradle की अलग प्रक्रिया अपनानी पड़ सकती है।

## Studio को बिल्ड और टेस्ट करें

Linux x86-64 पर Git, Node.js 22.12+, npm, Clang और LLVM 18, GNU coreutils, awk, एक लिंकर और मानक बिल्ड टूल इंस्टॉल करें। ऐसे ग्राफ़िकल डेस्कटॉप का इस्तेमाल करें जिसमें Electron की लाइब्रेरी हों और जो Chromium सैंडबॉक्स का समर्थन करता हो। बिल्ड के दौरान [Anomaly Blood 0.0.30 टूलचेन का तय संस्करण][blood] डाउनलोड होता है। अगर `ANOMALY_BLOOD_ROOT` उसी संस्करण के अनपैक किए गए रिलीज़ फ़ोल्डर की ओर इशारा करता है, तो बिल्ड उसका इस्तेमाल करता है।

```sh
npm ci
npm run build:native
npm run check:native
npm start
```

Studio बंद करने के बाद रिपॉज़िटरी की रूट डायरेक्टरी से टेस्ट चलाएँ।

```sh
npm test
npm run test:desktop
```

[टेस्ट की पूर्वापेक्षाएँ][tests] · [डेस्कटॉप ऐप की संरचना और पैकेजिंग][desktop] · [नेटिव राउटर][router]

## लाइसेंस

Bloodroid Studio [Apache License 2.0][license] के अंतर्गत लाइसेंस प्राप्त है। पैकेजों में [तृतीय-पक्ष सूचनाएँ][notices] शामिल हैं। मदद करना चाहते हैं? [योगदान मार्गदर्शिका][contributing] पढ़ें।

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

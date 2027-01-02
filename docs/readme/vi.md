# <img src="../../web/mark.svg" width="32" alt=""> Bloodroid Studio

Built with [orchestrator.inc](https://orchestrator.inc)

**Ủng hộ dự án** · **[Buy Me a Coffee][coffee]** · **[Tham gia Discord của chúng tôi][discord]**

**Tiếng Việt** · [English][en] · **[Tất cả 21 ngôn ngữ][languages]**

Bloodroid Studio là môi trường phát triển tích hợp (IDE) trên máy tính để bàn dành cho Android. Giao diện Electron chạy trong môi trường cách ly và kết nối với backend viết bằng Blood được biên dịch thành mã máy.

Ngay cả khi không có Android SDK, bạn vẫn có thể làm việc ngoại tuyến để chỉnh sửa tệp Java, Kotlin và XML, tìm kiếm trong cả những thay đổi chưa lưu, xem thông báo chẩn đoán và xem trước bố cục.

## Tải xuống

| Nền tảng | Tải xuống | Cài đặt |
| --- | --- | --- |
| Ubuntu 24.04 / Debian 12, 13 · amd64 · **0.3.2** | [`bloodroid-studio_0.3.2_amd64.deb`][ubuntu]<br>96.3 MiB | Mở gói bằng [App Center][install]. Ubuntu sẽ cài các công cụ cần thiết để bạn có thể biên dịch và đóng gói dự án Java mẫu khi ngoại tuyến.<br>Debian: `sudo apt install ./bloodroid-studio_0.3.2_amd64.deb` |
| macOS 13+ · Apple Silicon · **0.3.2** | [`Bloodroid-Studio-0.3.2-arm64.tar.xz`][mac-arm]<br>80.9 MiB | Giải nén rồi kéo **Bloodroid Studio.app** vào thư mục Applications. |
| macOS 13+ · Intel · **0.3.2** | [`Bloodroid-Studio-0.3.2-x64.tar.xz`][mac-intel]<br>89.6 MiB | Giải nén rồi kéo **Bloodroid Studio.app** vào thư mục Applications. |
| Windows · x64 · Bản di động · **0.2.0** | [`Bloodroid-Studio-0.2.0-windows-x64.7z`][windows]<br>97.7 MiB | Giải nén toàn bộ tệp nén vào một đường dẫn ngắn trên máy, chỉ gồm các ký tự ASCII, chẳng hạn như `C:\Bloodroid`. Đường dẫn dự án cũng chỉ được chứa ký tự ASCII. Chạy `Bloodroid Studio.exe`. |

[SHA256SUMS · 0.3.2][checksums] · [SHA256SUMS · Windows 0.2.0][win-checksums] · [Mã nguồn (0.3.2 tar.gz)][source]

Cập nhật thủ công qua [GitHub Releases][releases]. Phiên bản 0.3.2 cho Ubuntu và macOS hỗ trợ tái sử dụng các bước dựng ứng dụng đã xác minh, phản chiếu màn hình thiết bị, cải tiến triển khai, điều hướng mã, xem trước Compose và tạo commit Git cục bộ. Terminal Bash chỉ có trên Linux. Windows vẫn dùng phiên bản 0.2.0 cho đến khi bản dựng của nó hỗ trợ engine mới cho dự án lớn.

**Các bản thử nghiệm.** [Ứng dụng cho macOS][mac] được ký theo kiểu ad hoc và chưa được Apple công chứng (notarization). Gatekeeper có thể chặn ứng dụng. Bản Windows chưa được ký và chỉ mới được thử nghiệm trên Wine. Chỉ mở những bản dựng mà bạn tin cậy.

![Chỉnh sửa bố cục XML của Orbit với bản xem trước cập nhật trực tiếp ở bên cạnh][workspace]

## Build nhanh hơn · [Bloodroid Studio 0.3.2][release-032]

Ở bản 0.3.2, ứng dụng Kotlin và Java được build nhanh hơn. Kotlin được biên dịch tăng dần trong một trình trợ giúp build tồn tại ngắn, tự thoát khi build xong; tài nguyên được liên kết bằng aapt2, các tệp build của Gradle được đọc trực tiếp và ứng dụng nhiều mô-đun được build mà không cần Gradle.

| Phép đo | 0.3.1 | 0.3.2 |
| --- | ---: | ---: |
| Ứng dụng Kotlin: build lại sau khi sửa mã | 5.43 s | 4.03 s |
| Ứng dụng Kotlin: build sạch | 5.41 s | 4.32 s |
| Ứng dụng Kotlin: bản dựng đầu tiên | 9.21 s | 8.39 s |
| Ứng dụng Kotlin: bản dựng đầu tiên khi chưa có kho lưu trữ lớp của trình biên dịch | 9.21 s | 9.89 s |
| Ứng dụng Java: build lại sau khi sửa mã | 1.37 s | 1.16 s |
| Ứng dụng Kotlin: build lại sau khi sửa XML | 914 ms | 403 ms |
| Build khi không có thay đổi | 99 ms | 13 ms |
| Bộ nhớ đỉnh của công cụ build (sửa Kotlin) | 270 MiB | 246 MiB |
| Bộ nhớ khi nhàn rỗi với một dự án đang mở | 238.5 MiB | 238.7 MiB |
| Công cụ build còn lại trong bộ nhớ sau khi build | Không có | Không có |

Các lần build tương tự khi giới hạn ở 2 nhân CPU và 4 GiB bộ nhớ:

| Phép đo | 0.3.1 | 0.3.2 |
| --- | ---: | ---: |
| Ứng dụng Kotlin: build lại sau khi sửa mã | 5.72 s | 4.03 s |
| Ứng dụng Kotlin: build sạch | 5.78 s | 4.38 s |
| Ứng dụng Kotlin: bản dựng đầu tiên | 10.40 s | 9.20 s |
| Ứng dụng Kotlin: bản dựng đầu tiên khi chưa có kho lưu trữ lớp của trình biên dịch | 10.40 s | 10.59 s |
| Ứng dụng Java: build lại sau khi sửa mã | 1.42 s | 1.23 s |
| Ứng dụng Kotlin: build lại sau khi sửa XML | 904 ms | 405 ms |
| Build khi không có thay đổi | 97 ms | 13 ms |
| Bộ nhớ đỉnh của công cụ build (sửa Kotlin) | 284 MiB | 245 MiB |
| Bộ nhớ khi nhàn rỗi với một dự án đang mở | 238.9 MiB | 239.5 MiB |
| Công cụ build còn lại trong bộ nhớ sau khi build | Không có | Không có |

Giá trị trung bình của năm lượt chạy xen kẽ trên một máy ảo Linux bốn nhân, dùng các ứng dụng mẫu được tạo tự động. Windows 0.2.0 không có những thay đổi này. [Phương pháp và kết quả][perf] · 2027-01-01

Sau khi cập nhật Studio, JDK hoặc Kotlin, kho lưu trữ lớp của trình biên dịch sẽ dùng được trở lại khi trình thiết lập cài đặt một thành phần. Khi thiếu kho này, lần dựng đầu tiên của dự án Kotlin mới sẽ lâu hơn. Số liệu được đo trên các ứng dụng mẫu nhỏ chạy trên Linux.

Cũng mới: bảng Logcat trực tiếp, trình gỡ lỗi gốc cho Kotlin và Java, và việc triển khai kiểm tra bản đã cài rồi chỉ cài một lần.

## Dự án lớn · Bloodroid Studio 0.3.1

Giờ đây có thể mở dự án ở mọi kích thước. Giới hạn 10,000 tệp đã được gỡ bỏ. Studio lưu chỉ mục xuống đĩa, chỉ đọc lại các tệp đã thay đổi và lập chỉ mục ở chế độ nền trong khi bạn tiếp tục chỉnh sửa.

| Phép đo | 0.3.0 | 0.3.1 |
| --- | ---: | ---: |
| Dự án lớn nhất có thể mở | 10,000 tệp | Không giới hạn. Đã thử với 100,000 tệp |
| Lập chỉ mục lần đầu cho Thunderbird for Android (8,695 tệp) | 14.2 s | 1.33 s |
| Bộ nhớ lập chỉ mục cho 22.8 MB XML tài nguyên | 6,375 MiB | 84 MiB |
| Lập chỉ mục lần đầu cho 100,000 tệp | Không thể | 37 s · 104 MiB |
| Lượt chạy tiếp theo trên 100,000 tệp không thay đổi | Không thể | 0.43 s |

![Chỉnh sửa một tệp Kotlin trong dự án 100,000 tệp trong khi thanh trạng thái cho thấy đang lập chỉ mục][indexing]

Đo trên một máy ảo Linux bốn nhân. Dự án 100,000 tệp là dự án tổng hợp. Windows 0.2.0 không có engine này. [Phương pháp và kết quả][perf]

## Đo hiệu năng · Bloodroid Studio 0.2.0

Chúng tôi mở Orbit, một ứng dụng Java nhỏ, lần lượt trong Bloodroid Studio 0.2.0 và Android Studio Rabbit 3 (2026.2.3 Patch 1) trên cùng một máy ảo Ubuntu 24.04 x64. Mỗi lần chỉ chạy một IDE. Mỗi giá trị là trung vị của ba lần đo, riêng dung lượng sau khi giải nén chỉ đo một lần.

| Chỉ số | Bloodroid Studio | Android Studio | Chênh lệch so với Android Studio |
| --- | ---: | ---: | ---: |
| Thời gian đến khi trình soạn thảo Java sẵn sàng (khởi động nóng) | 251.59 ms | 5,263.68 ms | −95.22% |
| Thời gian đến khi trình soạn thảo Java sẵn sàng (khởi động nguội) | 304.60 ms | 6,802.78 ms | −95.52% |
| Bộ nhớ sử dụng khi nhàn rỗi (PSS) | 252.15 MiB | 1,967.23 MiB | −87.18% |
| Mức sử dụng CPU khi di chuyển con trỏ (% của một lõi) | 5.416% | 64.577% | −91.61% |
| Dung lượng của riêng IDE sau khi giải nén | 279.49 MB | 3,748.08 MB | −92.54% |
| Thời gian build từ đầu bằng Gradle | 1,018.43 ms | 1,018.78 ms | −0.03% |

Trước mỗi lần khởi động nguội, chúng tôi đặt lại hồ sơ hoặc bộ nhớ đệm của IDE và giữ nguyên bộ nhớ đệm của hệ điều hành. Dung lượng sau khi giải nén không bao gồm SDK, Gradle và dự án.

**Thời gian build bằng Gradle gần như bằng nhau.** Khi mở từng IDE, chúng tôi chạy cùng một quy trình build ngoại tuyến bên ngoài IDE, không dùng Android Gradle Plugin. Kết quả này chỉ áp dụng cho một dự án nhỏ và có thể khác với các ứng dụng lớn hơn.

[Phương pháp và kết quả][perf] · [Dữ liệu thô (JSON)][data] · [Kết quả kiểm chứng và giới hạn][verification]

## Chạy ứng dụng đầu tiên

1. Chọn **New project** để tạo ứng dụng hẹn giờ bằng Java hoặc Kotlin trong một thư mục trống, hoặc chọn **Open project** để làm việc trong một thư mục có sẵn.
2. Mở **Manage tools** hoặc **Studio setup**. Chọn **Java & XML** hoặc **Kotlin & XML**, xem danh sách công cụ còn thiếu và đọc các điều khoản sử dụng SDK. ADB dùng để kết nối với thiết bị. Để build ứng dụng, bạn cần có thêm [JDK và Android SDK][setup].
3. Chỉnh sửa tệp `app/src/main/res/layout/activity_main.xml`. [Bản xem trước][preview] mô phỏng gần đúng cách Android hiển thị bố cục. Hãy kiểm tra kết quả trên thiết bị.
4. Chọn **Build**. Chỉ tin cậy các dự án bạn đã xem xét. Các tập lệnh build có thể chạy lệnh với quyền của bạn. Bạn sẽ tìm thấy tệp APK gỡ lỗi đã ký trong thư mục `app/build/outputs/apk/debug/`.
5. Bật chế độ gỡ lỗi qua USB và cấp quyền cho một máy tính đáng tin cậy, hoặc khởi động một thiết bị ảo. Chọn thiết bị đích rồi chọn **Run**. Dùng **Logcat** để xem nhật ký hoặc **Debug** để đặt điểm dừng trong mã Java.

[Phím tắt của trình soạn thảo][editor] · [Thiết lập USB][usb] · [Thiết bị và gỡ lỗi][devices]

## Các dự án được hỗ trợ

- **Build trực tiếp** bằng [công cụ build Blood][build] áp dụng cho dự án do Studio tạo có một mô-đun và sử dụng các tập lệnh tiêu chuẩn. Công cụ này hỗ trợ tệp JAR cục bộ chứa các lớp và [một số thư viện phụ thuộc trên Maven Central][deps].
- **Gradle** được ưu tiên khi dự án có Gradle Wrapper. Để build theo quy trình tùy chỉnh khi dự án không có Wrapper, hãy cài **Gradle compatibility**. Studio chạy `:app:assembleDebug` và tìm tệp APK gỡ lỗi tiêu chuẩn. Nếu dùng mô-đun khác, các biến thể sản phẩm (product flavor) hoặc đổi tên tệp đầu ra, bạn có thể cần một quy trình Gradle riêng.

## Build và kiểm thử Studio

Trên Linux x86-64, hãy cài Git, Node.js 22.12+, npm, Clang và LLVM 18, GNU coreutils, awk, một trình liên kết cùng các công cụ build tiêu chuẩn. Dùng môi trường đồ họa có các thư viện Electron và hỗ trợ cơ chế cách ly của Chromium. Quá trình build sẽ tải [bộ công cụ Anomaly Blood 0.0.30 theo phiên bản đã ấn định][blood] trừ khi `ANOMALY_BLOOD_ROOT` trỏ đến thư mục giải nén của đúng phiên bản đó.

```sh
npm ci
npm run build:native
npm run check:native
npm start
```

Sau khi đóng Studio, hãy chạy các lệnh kiểm thử từ thư mục gốc của kho mã nguồn.

```sh
npm test
npm run test:desktop
```

[Điều kiện để chạy kiểm thử][tests] · [Kiến trúc và cách đóng gói ứng dụng máy tính][desktop] · [Bộ định tuyến chạy mã máy][router]

## Giấy phép

Bloodroid Studio được cấp phép theo [Apache License 2.0][license]. Các gói có kèm [thông báo của bên thứ ba][notices]. Bạn muốn giúp? Hãy đọc [hướng dẫn đóng góp][contributing].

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

# 在學證明隨身夾（查票囉）

[開啟查票囉](https://studentpass-app.github.io/) · [English](#english) · [參與開發](CONTRIBUTING.md) · [安全通報](SECURITY.md) · [開發計畫](ROADMAP.md)

在車上遇到網路不穩，才發現學校網站打不開？「查票囉」讓你在出發前把在學證明存在手機裡，搭高鐵或臺鐵時，即使離線也能出示。

## 功能

- **存在學證明**：支援 PDF（最多 5 頁，有密碼的 PDF 輸入一次即可）和圖片，檔案只存在自己的手機，不會上傳
- **離線出示**：進隧道、開飛航模式都打得開，可以雙指放大
- **出示畫面零干擾**：只顯示證明和「須同步出示實體學生證正本」提醒，不顯示到期日或任何通知
- **到期提醒**：一鍵設定第 1 學期（3/31）或第 2 學期（10/31）到期日，按鈕直接顯示完整日期；可加到行事曆，到期前提醒換新
- **一鍵更換**：換新學期的證明時直接選新檔案，舊的會被取代，到期日會清空讓你重新設定
- **加到手機桌面**：像一般 App 一樣從桌面打開；在 LINE、FB、IG 裡打開時，會引導改用瀏覽器
- **檔案被清掉也不怕**：打開時直接提示重新選取原檔；原檔存在手機本機時，沒網路也能選
- **優惠規定**：設定頁附上高鐵、臺鐵官方規定截圖
- **淺色／深色模式**：跟著手機設定自動切換
- **免費、免註冊，沒有廣告、沒有追蹤**

## 使用方式

1. 用手機的 Chrome（Android）或 Safari（iPhone）打開網址
2. 加到手機桌面，之後從桌面圖示打開
3. 選取學校下載的在學證明
4. 到設定頁設定到期日，需要的話加到行事曆
5. 查票時打開，同時出示實體學生證

## 注意

- iPhone 請在「加入主畫面」後，從主畫面圖示打開再選取證明：Safari 和主畫面 App 的檔案不互通
- 刪掉桌面圖示或清除瀏覽器資料時，存的證明會一起消失，請保留原檔
- 一次存一份證明，檔案上限 20MB；PDF 最多 5 頁
- 有新版本時，會在設定頁顯示更新按鈕
- 到期日依台灣高鐵、臺鐵的規定（第 1 學期至 3/31、第 2 學期至 10/31），以兩者官網最新公告為準

## 免責聲明

本工具僅協助保存與出示在學證明，與台灣高鐵、臺鐵公司無關。是否符合大學生優惠資格、證明是否有效，以台灣高鐵、臺鐵公司規定及現場查驗人員認定為準。到期日與提醒僅供參考，請自行確認證明有效並保留原檔。

## 專案與社群

由 [xingyue0414](https://github.com/xingyue0414) 獨立開發及維護。[Threads 介紹貼文](https://www.threads.com/@lumix0304/post/Dgg6Y1lkcpu) 在 2026-12-29 記錄到 8,715 次瀏覽、11 次分享。這些數字反映貼文曝光與互動，無法據此推算使用人數。查票囉沒有加入使用者追蹤。

## 授權

本專案的原創程式碼與文件採用 [MIT 授權](LICENSE)。第三方套件依各自授權提供。高鐵與臺鐵規定截圖（`public/img/thsr-rules.jpg`、`public/img/tra-rules.jpg`）不在本專案的 MIT 授權範圍內。

## English

**[Open StudentPass](https://studentpass-app.github.io/)** · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md) · [Roadmap](ROADMAP.md)

StudentPass (查票囉) helps students in Taiwan show proof of enrollment during train ticket checks, even when the school website is unreachable. It is a free progressive web app with no account, ads or user tracking.

### Before your trip

1. Open the site in Safari on iPhone or Chrome on Android while online. Add it to your home screen and launch it from the new icon. On iPhone, Safari and the installed app use separate storage.
2. Import one image or PDF (up to 20 MB, up to five PDF pages). If prompted, enter the PDF password on your device.
3. Optionally set an expiry date and add a calendar reminder. Replacing the document resets the expiry date.
4. Reopen the app in airplane mode to check offline access. Keep your original file and carry your physical student ID.

The app stores your document locally in IndexedDB and does not upload it. Anyone who can open the app on your unlocked phone can view the saved proof. Clearing site data or removing the app may erase the local copy.

StudentPass is independent of Taiwan High Speed Rail and Taiwan Railway. The operators determine eligibility and acceptable documentation.

### Community and license

Created and maintained by [xingyue0414](https://github.com/xingyue0414). The [Threads announcement](https://www.threads.com/@lumix0304/post/Dgg6Y1lkcpu) had 8,715 views and 11 shares as of 29 December 2026. These figures measure post engagement only.

Original code and documentation are [MIT licensed](LICENSE). Dependencies retain their own licenses. The two railway policy screenshots in `public/img/` are excluded from this grant.

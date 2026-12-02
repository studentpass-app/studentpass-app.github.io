# 在學證明隨身夾（驗票囉）

高鐵、台鐵大學生優惠驗票用的離線 PWA。學生證沒有當學期註冊章時，要合併出示在學證明（紙本或**事先下載的電子版**）；高鐵**列車上查票不受理當場連網登入學籍系統**。兩邊都規定第 1 學期在學證明有效至 3/31、第 2 學期至 10/31。這個網頁讓你把在學證明存進手機，進隧道、沒訊號也能 1 秒打開。

- 純前端、零伺服器：檔案只存在使用者手機的 IndexedDB，不上傳
- 零追蹤：沒有任何第三方腳本、字型或分析工具，CSP 只允許連到自己的網域
- 完全離線：PDF.js 與中文字型對照表（cmaps）全部打包進 Service Worker 快取，不依賴 CDN

| 首次開啟（iPhone） | 出示畫面 | 檔案被系統清除時 |
|---|---|---|
| ![](docs/onboarding-ios.png) | ![](docs/viewer.png) | ![](docs/rescue.png) |

## 功能

- **出示畫面**：純黑背景、頂部常駐「⚠️ 驗票須同步出示【實體學生證正本】」、可雙指縮放
- **PDF 處理**：存檔時用 PDF.js 把每頁轉成 2000px 寬的 PNG，出示時只顯示圖片（快、放大不糊），原始 PDF 另外保留可下載
- **到期提醒**：設定頁顯示剩餘天數（剩 14 天內橘色、過期紅色），出示畫面刻意不顯示到期資訊；「第 1 學期證明（3/31）／第 2 學期證明（10/31）」快選會自動判斷年份；第一次存檔後會帶去設定到期日
- **行事曆（離線）**：Android 的 Google 日曆需要連網，沒網路時會提示，並可改下載 .ics；設定頁可隨時「加到行事曆提醒」
- **行事曆**：設定到期日後跳出詢問視窗。iPhone 下載純前端產生的 RFC 5545 `.ics`（全天事件，到期前 7 天與前 1 天早上 9 點提醒），Android 預設開啟 Google 日曆，也可改下載 `.ics`
- **更換證明**：設定頁證明卡片的「更換」選新檔，存好後才刪除舊檔
- **防呆**：IndexedDB 被清空時直接顯示「點此重新選取原檔」大按鈕；HEIC、加密 PDF 會給明確提示
- **裝置分流**：iPhone 引導「先加到主畫面、再從主畫面選檔」（兩邊儲存空間不互通）；Android 用 `beforeinstallprompt` 一鍵安裝，不支援時顯示手動步驟；LINE 內建瀏覽器自動改用外部瀏覽器開啟，FB／IG 顯示引導

## 開發

```bash
npm install
npm run dev       # 會先把 pdf.js 的 cmaps / 字型 / wasm 複製到 public/pdfjs
npm run build     # 輸出到 dist/
npm run preview
npm run icons     # 修改 public/icons/icon.svg 後重新產生 PNG 圖示
```

## 部署

`base` 設為相對路徑，根目錄或子路徑都能用。

- **Cloudflare Pages**：Build command `npm run build`，Output directory `dist`
- **GitHub Pages**：已附 `.github/workflows/deploy.yml`。到 repo 的 Settings → Pages，Source 選「GitHub Actions」，之後每次推送到 `main` 都會自動部署到 `https://<帳號>.github.io/student-pass/`

## 上線前實機測試（必做）

自動測試（headless Chromium）已驗證：離線狀態下選取非內嵌字型的繁中 PDF 能正確轉檔、離線冷啟動約 50ms 顯示全部頁面、IndexedDB 清空後離線重選、`.ics` 格式解析正確。以下項目只能用真機確認：

- [ ] **飛航模式**：加到桌面 → 飛航模式 → 滑掉背景 → 點圖示，PDF 與圖片 1 秒內顯示
- [ ] **iPhone 主畫面 App 選檔**：從「檔案」App 選學校下載的 PDF，確認中文正確
- [ ] **多頁 PDF**：上下滑動順暢，雙指放大文字清楚
- [ ] **.ics（iPhone）**：主畫面 App 內設定到期日後，詢問視窗點「加入行事曆」是否喚起行事曆
- [ ] **.ics（Android）**：下載後能否用日曆 App 開啟；Google 日曆連結是否帶入日期
- [ ] **更新流程**：改版部署後，舊使用者會看到「有新版本可用」提示

## 說明

- 到期日依高鐵常見問題與台鐵乘車及查驗規定（第 1 學期至 3/31、第 2 學期至 10/31），以兩者官網最新公告為準
- 本工具與台灣高鐵、臺鐵公司無關

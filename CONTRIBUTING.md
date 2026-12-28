# 參與開發 / Contributing

歡迎回報離線開啟、證明顯示、行事曆提醒及無障礙操作問題。請使用虛構資料測試，別上傳真正的在學證明、學號或密碼。涉及資料外洩時請依 [安全通報流程](SECURITY.md) 處理。

## 本機開發 / Local setup

使用 Node.js 22 最新修補版與 npm。Use an up-to-date Node.js 22 release and npm.

```sh
git clone https://github.com/studentpass-app/studentpass-app.github.io.git
cd studentpass-app.github.io
npm ci
npm run dev
```

開發及預覽伺服器會對區域網路開放，請在可信任的網路使用。開發和建置指令會自動準備 PDF.js 資源。

The dev and preview servers listen on the network. Use a trusted network. The dev and build scripts prepare PDF.js assets automatically.

## 離線測試 / Offline checks

```sh
npm run build
npm run preview
```

使用預覽網址的 localhost 或 HTTPS 版本，連線開啟並等候離線資源準備完成。手機實測請使用 HTTPS。依變更範圍檢查以下項目。

Use localhost or HTTPS for the production preview. On a phone, use HTTPS. Load online first and let the service worker finish installing. Check the flows affected by your change.

- 使用虛構圖片與 PDF 測試匯入、縮放與離線重開。Import synthetic images and PDFs, zoom in and reopen offline.
- 測試密碼錯誤、取消及重新輸入。Try a wrong password, cancel and retry.
- 更換證明後確認舊內容與到期日已清除。Replace the document and check that the previous content and date are gone.
- 確認提醒日期及鍵盤操作。Check calendar dates and keyboard navigation.

## 回報與提交 / Issues and pull requests

[回報問題](https://github.com/studentpass-app/studentpass-app.github.io/issues)時請附裝置、系統、瀏覽器版本、是否從桌面開啟，以及重現步驟、預期與實際結果。從自己的 fork 建立分支，向 `main` 提出 PR，說明改動原因、測試結果及未測環境。

Include device, OS, browser version, launch mode, steps, expected behavior and actual result. Use synthetic examples only. For a pull request, work on a branch in your fork, target `main` and describe the change, checks performed and any untested platforms. For privacy concerns, follow [SECURITY.md](SECURITY.md).

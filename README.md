# SimiHoot 即時測驗系統

SimiHoot 是一個可以直接啟動使用的 Kahoot 風格即時測驗系統。老師開設房間後，學生用 QR Code 或連結加入，使用手機、平板或電腦作答；老師端會即時顯示作答統計、正答率、學生狀態與競賽排行榜。

## 快速開始

```powershell
npm install
npm start
```

啟動後打開：

```text
http://localhost:3000
```

若學生要用手機或平板加入，請讓學生裝置與老師電腦連到同一個 Wi-Fi，並使用終端機顯示的 `LAN URL`，例如：

```text
http://192.168.1.23:3000
```

## 部署到 GitHub + Vercel

這個專案已包含 Vercel 部署設定：

- `vercel.json`：把所有網頁與 API 路由交給 `server.js`。
- `server.js`：本機用 `npm start` 啟動；在 Vercel 上會作為 Serverless Function 執行。
- `quiz.html`：本機使用 SSE 即時同步；Vercel 上自動改用短輪詢同步，避免長連線限制。

### GitHub

```powershell
git add .
git commit -m "feat: make simihoot deployable on vercel"
git push origin main
```

### Vercel

若 GitHub repository 已連到 Vercel，推上 `main` 後 Vercel 會自動部署。

也可以用 CLI 手動部署：

```powershell
npx vercel --prod
```

部署後可用以下路徑確認服務正常：

```text
/api/health
```

## 現場使用流程

1. 老師打開首頁。
2. 按「建立新房間」。
3. 按「載入範例」或匯入自己的題庫。
4. 投影 QR Code 或複製學生加入連結。
5. 學生掃 QR Code，輸入暱稱加入。
6. 老師按「開始測驗」。
7. 學生即時作答，老師端同步看到統計與排行榜。
8. 老師可按「公布統計」講解，再按「下一題」。

## 功能

- 老師端
  - 建立測驗房間。
  - 產生學生加入連結與 QR Code。
  - 匯入 JSON / CSV 題庫。
  - 載入內建範例題庫。
  - 開始測驗、公布統計、下一題、重設分數。
  - 開啟或關閉競賽模式。
  - 即時查看學生人數、作答人數、正答率、選項統計。
  - 即時排行榜與學生作答狀態。

- 學生端
  - 用 QR Code 或連結進入。
  - 手機、平板、電腦皆可作答。
  - 作答後立即看到結果與得分。
  - 可看到自己的分數與名次。

## 題庫格式

### JSON

```json
[
  {
    "q": "臺灣最高的山是？",
    "options": ["玉山", "雪山", "阿里山", "合歡山"],
    "answer": 0,
    "seconds": 20
  }
]
```

- `q`：題目文字。
- `options`：選項陣列，至少 2 個選項。
- `answer`：正確答案索引，從 0 開始。
- `seconds`：作答秒數，至少 5 秒。

### CSV

```csv
q,a,b,c,d,ans,sec
臺灣最高的山是？,玉山,雪山,阿里山,合歡山,0,20
```

## 競賽計分

- 競賽模式開啟：答對得 `500 + 剩餘秒數 * 20` 分。
- 競賽模式關閉：答對固定得 `100` 分。
- 答錯不得分。
- 每位學生每題只能作答一次。

## 技術說明

- `server.js`：內建 HTTP API、靜態檔案服務、即時事件推送與 QR Code 產生。
- `quiz.html`：老師端與學生端共用前端。
- 資料暫存在 Node.js 記憶體中，適合課堂、研習、活動現場使用。
- 重新啟動伺服器後，房間與分數會清空。

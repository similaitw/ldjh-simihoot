# Quiz Live + 活動報到系統

本專案目前包含兩套前端：

1. `admin.html` / `dashboard.html`：活動貴賓報到與司儀看板。
2. `quiz.html`：類 Kahoot 的即時測驗頁，可手機/平板掃 QR Code 參與，並可匯入題庫。

---

## 新增：`quiz.html` 功能

- **主持端（Host）**
  - 建立房間
  - 生成玩家加入連結與 QR Code
  - 匯入題庫（JSON / CSV）
  - 開始測驗、切換下一題
  - 即時查看玩家分數

- **玩家端（Player）**
  - 手機/平板掃碼直接加入房間
  - 輸入暱稱後開始作答
  - 即時顯示題目、選項與作答結果

---

## 題庫格式

### JSON（建議）

```json
[
  {
    "q": "1+1=?",
    "options": ["1", "2", "3", "4"],
    "answer": 1,
    "seconds": 15
  }
]
```

- `answer` 為選項索引（0 開始）。

### CSV

表頭：

```csv
q,a,b,c,d,ans,sec
```

範例：

```csv
q,a,b,c,d,ans,sec
1+1=?,1,2,3,4,1,15
```

---

## 後端 API（GAS）需求

`quiz.html` 會呼叫你自己的 GAS Web App，POST JSON 時需要支援以下 `action`：

- `create_room`
- `join_room`
- `import_questions`
- `get_state`
- `start_quiz`
- `submit_answer`
- `next_question`

你可沿用現有 GAS 專案，新增 Quiz 資料表與上述 action 處理邏輯。

---

## 快速開始

1. 部署 GAS Web App。
2. 打開 `quiz.html`，輸入 API URL。
3. 主持端建立房間並展示 QR。
4. 玩家端掃描 QR 加入。
5. 主持端匯入題庫後開始測驗。

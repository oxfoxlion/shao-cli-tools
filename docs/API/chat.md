# Chat Service API

Base URL：`/chat`

## 概覽

通用 AI 對話服務，支援多輪 context、可翻譯文字、回答問題、協助程式碼等。
對話歷史與 LINE / Discord 共用 `linebot.conversations` / `linebot.messages` 資料表，CLI session 以 `cli:` prefix 區分。

## 驗證

**所有端點都需要登入**，使用專案共用的 Auth Service（見 [auth API](./auth.md)）：

- 先呼叫 `POST /auth/login`（或 `POST /auth/register`）取得 `app_session` HTTP-only cookie
- 之後所有 `/chat/*` 請求都要帶上此 cookie
- 未登入或 session 過期時回傳 `401`

每位使用者只能看到、操作**自己的** session 與對話紀錄；session 名稱只需在同一使用者底下唯一，不同使用者可以使用相同名稱而互不干擾。

---

## 資料型別

### Session

```json
{
  "id": "cli:3f8a…-uuid…:my-chat",
  "name": "my-chat",
  "updated_at": "2026-07-02T10:00:00.000Z"
}
```

### Message

```json
{
  "role": "user",
  "content": "把這句翻成英文：今天天氣很好",
  "created_at": "2026-07-02T10:00:00.000Z"
}
```

`role`：`"user"` | `"assistant"`

---

## 端點

### GET /chat/sessions

列出**目前登入使用者**的所有 CLI 對話 session，依最後更新時間倒序。

**Response 200**

```json
{
  "sessions": [
    {
      "id": "cli:3f8a…-uuid…:my-chat",
      "name": "my-chat",
      "updated_at": "2026-07-02T10:00:00.000Z"
    }
  ]
}
```

**錯誤**

| HTTP | 情境 |
|------|------|
| 401 | 未登入或 session 過期 |

---

### POST /chat/sessions

建立或恢復一個 session。若同名 session 已存在（同一使用者底下），直接回傳其資訊（不會覆蓋歷史紀錄）。

**Request Body**

| 欄位 | 必填 | 說明 |
|------|:----:|------|
| `name` | ✅ | Session 名稱，同一使用者底下作為唯一識別 |

```json
{ "name": "my-chat" }
```

**Response 200**

```json
{
  "conv_id": "cli:3f8a…-uuid…:my-chat",
  "name": "my-chat"
}
```

**錯誤**

| HTTP | 情境 |
|------|------|
| 400 | `name` 為空 |
| 401 | 未登入或 session 過期 |

---

### POST /chat/sessions/:name/message

送出一則訊息，取得 AI 回覆。後端自動帶入最近 20 則歷史作為 context。

**Path Parameter**：`:name` — session 名稱

**Request Body**

| 欄位 | 必填 | 說明 |
|------|:----:|------|
| `content` | ✅ | 使用者訊息內容 |

```json
{ "content": "把這句翻成英文：今天天氣很好" }
```

**Response 200**

```json
{
  "reply": "The weather is very nice today."
}
```

**錯誤**

| HTTP | 情境 |
|------|------|
| 400 | `content` 為空 |
| 401 | 未登入或 session 過期 |
| 500 | OpenAI API 呼叫失敗 |

---

### GET /chat/sessions/:name/messages

取得指定 session 的對話歷史，依時間正序。只能讀取自己的 session。

**Path Parameter**：`:name` — session 名稱

**Query Parameters**

| 參數 | 預設 | 說明 |
|------|------|------|
| `limit` | 30 | 筆數上限，最多 100 |

**Response 200**

```json
{
  "messages": [
    {
      "role": "user",
      "content": "把這句翻成英文：今天天氣很好",
      "created_at": "2026-07-02T10:00:00.000Z"
    },
    {
      "role": "assistant",
      "content": "The weather is very nice today.",
      "created_at": "2026-07-02T10:00:01.000Z"
    }
  ]
}
```

**錯誤**

| HTTP | 情境 |
|------|------|
| 401 | 未登入或 session 過期 |

---

### DELETE /chat/sessions/:name

刪除指定 session 及其所有對話紀錄。只能刪除自己的 session。

**Path Parameter**：`:name` — session 名稱

**Response 200**

```json
{ "ok": true }
```

**錯誤**

| HTTP | 情境 |
|------|------|
| 401 | 未登入或 session 過期 |

---

## 典型 CLI 流程

```
1. 啟動 → 若尚未登入，POST /auth/login 取得 app_session cookie
   （CLI 需保存 cookie，之後每個請求都帶上）

2. 詢問使用者 session 名稱（或帶入預設值）

3. POST /chat/sessions  { "name": "my-chat" }
   → 取得 conv_id，確認 session 存在

4. 使用者輸入訊息
   POST /chat/sessions/my-chat/message  { "content": "..." }
   → 顯示 reply

5. 重複步驟 4，AI 自動保有前後文

6. 使用者輸入 /history
   GET /chat/sessions/my-chat/messages?limit=30
   → 顯示完整對話紀錄

7. 使用者輸入 /clear
   DELETE /chat/sessions/my-chat
   → 清除並可重新命名開新對話
```

---

## 實作說明

- 使用與 LINE / Discord bot 相同的 `chatWithOpenAI`（`openai_keep.js`），包含相同的 AI 角色設定、語言規則與 tool routing
- Context 視窗：每次送出最近 20 則訊息（user + assistant）
- 歷史儲存：`linebot.messages`，`conv_id = cli:{userId}:{name}`，`sender_id = {userId}`
- 驗證：所有路由掛上共用的 `authMiddleware`（`projects/auth/middlewares/auth.js`），由 `app_session` cookie 解析出 `userId`，conv_id 以 `userId` 為前綴，天然隔離不同使用者的資料
- 舊格式 `cli:{name}`（無 userId、未驗證時期）的 session 不會出現在任何使用者的列表中，如需保留可手動將 conv_id 改為 `cli:{userId}:{name}` 認領，否則可直接刪除

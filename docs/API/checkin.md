# 12 週打卡 HTTP API

> 除了 Discord slash command，打卡也可以走後端 HTTP API（給 CLI 用）。
> Discord 與 API 共用同一套資料與規則，核心邏輯在後端 `projects/chat-bot/services/checkin/checkin_service.js`。

## 架構與認證

```
CLI ──(app_session cookie)──▶ 後端 /checkin/* ──▶ PostgreSQL linebot.discord_checkin_*
```

- 認證同 chat / books：先 `POST /auth/login` 取得 `app_session` cookie，之後帶著打 `/checkin/*`
- **帳號必須已綁定 Discord**（`auth.users.discord_user_id`），API 靠它對應到你在 Discord 的策略與打卡紀錄；未綁定回 `409`
- 計畫（program）固定使用 `DISCORD_12_WEEK_CHANNEL_ID` 頻道的現行輪次；起始日仍由管理員在 Discord 用 `/checkin start` 設定

## Endpoints

### 計畫資訊

```
GET /checkin/program
```

```json
{
  "program": {
    "id": "1",
    "start_date": "2026-06-29",
    "end_date": "2026-09-20",
    "total_weeks": 12,
    "current_week": 2,
    "is_ended": false,
    "timezone": "Asia/Taipei",
    "strategy_count": 3
  }
}
```

### 策略 CRUD

```
GET    /checkin/strategies
POST   /checkin/strategies
PATCH  /checkin/strategies/{id}
DELETE /checkin/strategies/{id}
```

`POST` body（`PATCH` 同欄位、全部選填，至少給一個）：

| 欄位 | 型別 | 說明 |
|------|------|------|
| `name` | string | 策略名稱 |
| `type` | string | `binary`（單次完成）或 `accumulative`（累積數量） |
| `target` | number | 目標值（> 0），累積型為單日目標量 |
| `unit` | string | 單位，例如 `次`、`分鐘`、`cc` |
| `days` | string | 排程：`weekly`（每週次數制）、`daily`、`weekdays`、`weekends` 或 `mon,thu` |
| `per_week` | int | 每週次數 1–7；**只在 `days: "weekly"` 時使用**（已是每週次數制的策略可單獨給 `per_week` 調整次數） |
| `weeks` | string | 生效週次：`all`、`odd`、`even`、`1-4,7-9`（預設 all） |

範例：每週運動 2 次（不限星期）：

```json
POST /checkin/strategies
{ "name": "運動", "type": "binary", "target": 1, "unit": "次", "days": "weekly", "per_week": 2 }
```

回傳的 strategy 物件含 `weekly_target_count`（星期制為 `null`）與人類可讀的 `schedule_label`（例如 `每週 2 次（不限星期）`）。

### 打卡

```
POST /checkin/strategies/{id}/logs
{ "amount": 30, "note": "慢跑" }        // binary 型可省略 amount；note 選填（50 字內）
```

```json
{
  "log": { "id": "42", "strategy_id": "7", "log_date": "2026-07-07", "amount": 1, "note": null },
  "today_total": 1,
  "expected": 1,
  "percent": 100,
  "is_scheduled_today": true,
  "weekly": { "target_count": 2, "completed_days": 1 }
}
```

`weekly` 只在每週次數制策略出現；星期制為 `null`。非生效週次打卡回 `400`。

打卡成功後，bot 會在打卡頻道（`DISCORD_12_WEEK_CHANNEL_ID`）公告一則訊息（標註 `（via CLI）`），格式與 Discord `/checkin submit` 的回覆相同，讓群組成員互相看到。公告是 fire-and-forget：bot 離線或發送失敗不影響打卡結果與 API 回應。

### 進度查詢

```
GET /checkin/today
GET /checkin/week
```

`today` 回傳當日各策略進度（每週次數制附 `weekly.completed_days / target_count`）；
`week` 回傳本週（週一到今天）達成率，每週次數制的 `expected_days` 即每週目標次數。

## 錯誤處理

所有錯誤回應 body 皆為 `{ "error": "<訊息>" }`。

| 狀態碼 | 意義 | CLI 行為 |
|--------|------|----------|
| 401 | 未登入或 session 過期 | 引導重新登入 |
| 409 | 未綁定 Discord／計畫未開始或已結束／策略同名 | 顯示 `error` 訊息 |
| 404 | 沒有進行中的計畫／找不到策略 | 顯示 `error` 訊息 |
| 400 | 參數錯誤（排程、目標值、note 過長、非生效週次…） | 顯示 `error` 訊息 |
| 503 | 後端未設定 `DISCORD_12_WEEK_CHANNEL_ID` | 提示後端設定問題 |

## 每週次數制規則（Discord 與 API 通用）

- `weekly_target_count = N` 代表「每週 N 次、不限星期」；資料層 `active_weekdays` 存 `[1..7]`
- 一天最多算一次達標：同一天打多筆，只要當日總量 ≥ 單次目標值就算 1 天
- 本週完成 = 達標天數 ≥ N（不是累積量除以目標）
- 週報的預期量固定為 `目標值 × N`，超額照樣顯示，但有效量以預期量封頂
- `weeks`（生效週次）照常適用：非生效週次不能打卡、不列入週報

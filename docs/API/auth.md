# Auth API 文件

Base path: `/auth`

## 驗證機制

所有 session 以 **HTTP-only cookie** 傳遞，cookie 名稱為 `app_session`。
有效期限：**30 天**。

需要登入的端點會檢查此 cookie，未提供或已過期時回傳 `401`。

---

## 使用者物件

成功回應中的 `user` 欄位格式如下：

```json
{
  "id": "uuid",
  "email": "user@example.com",
  "displayName": "顯示名稱",
  "nickname": "暱稱",
  "twoFactorEnabled": false,
  "hasPassword": true,
  "hasPin": false,
  "googleLinked": true,
  "discordLinked": false,
  "createdAt": "2024-01-01T00:00:00.000Z",
  "lastLoginAt": "2024-06-01T12:00:00.000Z"
}
```

---

## 端點列表

### POST /auth/register

註冊新帳號。支援兩種模式，擇一提供：

**模式一：email + 密碼**

```json
{
  "email": "user@example.com",
  "password": "secret",
  "display_name": "顯示名稱（可選）"
}
```

**模式二：暱稱 + PIN**

```json
{
  "nickname": "暱稱（1–10字）",
  "pin": "123456"
}
```

| 狀態碼 | 情境 |
|--------|------|
| 201 | 註冊成功，設定 `app_session` cookie |
| 400 | 缺少必填欄位 / PIN 非 6 位數 / 暱稱超過 10 字 |
| 409 | email 或暱稱已被使用 |

成功回應：

```json
{
  "message": "註冊成功",
  "user": { ...使用者物件 }
}
```

---

### POST /auth/login

登入。支援兩種模式，擇一提供：

**模式一：email + 密碼**

```json
{
  "email": "user@example.com",
  "password": "secret"
}
```

**模式二：暱稱 + PIN**

```json
{
  "nickname": "暱稱",
  "pin": "123456"
}
```

| 狀態碼 | 情境 |
|--------|------|
| 200 | 登入成功，設定 `app_session` cookie |
| 200 | 啟用 2FA 的帳號，回傳 `require2FA: true`（不設定 cookie） |
| 400 | 缺少必填欄位 |
| 401 | 帳號或密碼/PIN 錯誤 |
| 403 | 帳號已停用 |

成功回應（一般）：

```json
{
  "message": "登入成功",
  "user": { ...使用者物件 }
}
```

需要 2FA 時的回應（尚未設定 cookie，需接續呼叫 `/auth/2fa/verify`）：

```json
{
  "require2FA": true,
  "userId": "uuid",
  "displayName": "顯示名稱"
}
```

---

### POST /auth/logout

登出，清除 `app_session` cookie。

無需 request body。

| 狀態碼 | 情境 |
|--------|------|
| 200 | 成功登出 |

成功回應：

```json
{ "message": "已登出" }
```

---

### GET /auth/me

取得目前登入的使用者資訊。

**需要登入。**

| 狀態碼 | 情境 |
|--------|------|
| 200 | 已登入 |
| 401 | 未登入或 session 過期 |

成功回應：

```json
{
  "user": { ...使用者物件 }
}
```

---

## Google OAuth

### GET /auth/google/start

跳轉至 Google 授權頁面（瀏覽器導向）。

Query 參數：

| 參數 | 說明 |
|------|------|
| `redirect_to` | 登入完成後跳轉的前端路徑（選填，預設 `/`） |

---

### GET /auth/google/link/start

**需要登入。** 將 Google 帳號綁定到目前登入的使用者（瀏覽器導向）。

Query 參數：

| 參數 | 說明 |
|------|------|
| `redirect_to` | 綁定完成後跳轉的前端路徑（選填） |

---

### GET /auth/google/callback

Google OAuth 回呼端點（Google 設定的 redirect URI，前端不直接呼叫）。

登入成功後跳轉至 `redirect_to` 指定的路徑，並設定 `app_session` cookie。

**若帳號已啟用 2FA**，跳轉時附加 query 參數：
- `require_2fa=1`
- `user_id=<uuid>`

前端需攔截這兩個參數並引導使用者完成 2FA 驗證（呼叫 `/auth/2fa/verify`）。

**OAuth 錯誤時**跳轉至 `/auth/google/callback` 附加 `oauth_error` 參數：

| `oauth_error` 值 | 說明 |
|------------------|------|
| `already_linked` | 此 Google 帳號已綁定其他使用者 |
| `email_conflict` | 此 email 已被其他 Google sub 綁定 |
| `account_disabled` | 帳號已停用 |
| `link_user_missing` | 綁定模式缺少使用者資訊 |

---

## Discord OAuth

### GET /auth/discord/start

跳轉至 Discord 授權頁面（瀏覽器導向）。

Query 參數：

| 參數 | 說明 |
|------|------|
| `redirect_to` | 登入完成後跳轉的前端路徑（選填，預設 `/`） |

---

### GET /auth/discord/link/start

**需要登入。** 將 Discord 帳號綁定到目前登入的使用者（瀏覽器導向）。

Query 參數：

| 參數 | 說明 |
|------|------|
| `redirect_to` | 綁定完成後跳轉的前端路徑（選填） |

---

### GET /auth/discord/callback

Discord OAuth 回呼端點（Discord 設定的 redirect URI，前端不直接呼叫）。

行為與 Google callback 相同，`oauth_error` 可能值：

| `oauth_error` 值 | 說明 |
|------------------|------|
| `already_linked` | 此 Discord 帳號已綁定其他使用者 |
| `account_disabled` | 帳號已停用 |
| `link_user_missing` | 綁定模式缺少使用者資訊 |

---

## 兩步驟驗證（2FA）

### POST /auth/2fa/setup

**需要登入。** 生成 TOTP 設定資訊（尚未啟用，需接續呼叫 `/auth/2fa/verify` 確認）。

無需 request body。

| 狀態碼 | 情境 |
|--------|------|
| 200 | 成功生成 QR Code |
| 404 | 找不到使用者 |

成功回應：

```json
{
  "qrCodeUrl": "data:image/png;base64,...",
  "secret": "BASE32SECRET",
  "otpauthUrl": "otpauth://totp/..."
}
```

---

### POST /auth/2fa/verify

驗證 TOTP。用於以下兩種情境：
1. **啟用 2FA**：呼叫 `setup` 後，用此端點提交驗證碼以確認啟用
2. **登入完成**：登入時收到 `require2FA: true`，用此端點完成驗證並取得 session

Request body：

```json
{
  "userId": "uuid",
  "token": "123456"
}
```

| 狀態碼 | 情境 |
|--------|------|
| 200 | 驗證成功，設定 `app_session` cookie |
| 400 | 缺少參數 / 尚未設定 2FA |
| 401 | 驗證碼錯誤 |
| 404 | 找不到使用者 |

成功回應：

```json
{
  "message": "驗證成功",
  "user": { ...使用者物件 }
}
```

---

### POST /auth/2fa/disable

**需要登入。** 關閉兩步驟驗證。

無需 request body。

| 狀態碼 | 情境 |
|--------|------|
| 200 | 成功關閉 |
| 404 | 找不到使用者 |

成功回應：

```json
{
  "message": "已關閉兩步驟驗證",
  "twoFactorEnabled": false
}
```

---

## 個人資料

### PATCH /auth/nickname

**需要登入。** 修改暱稱。

```json
{
  "nickname": "新暱稱（1–10字）"
}
```

| 狀態碼 | 情境 |
|--------|------|
| 200 | 更新成功 |
| 400 | 暱稱為空或超過 10 字 |
| 409 | 暱稱已被使用 |

成功回應：

```json
{
  "message": "暱稱已更新",
  "nickname": "新暱稱"
}
```

---

### POST /auth/pin/set

**需要登入。** 首次設定 PIN（只能設定一次，之後請用 PATCH /auth/pin）。

```json
{
  "pin": "123456"
}
```

| 狀態碼 | 情境 |
|--------|------|
| 200 | 設定成功 |
| 400 | PIN 非 6 位數字 |
| 409 | 已設定過 PIN |

成功回應：

```json
{ "message": "PIN 設定成功" }
```

---

### PATCH /auth/pin

**需要登入。** 修改 PIN（需提供目前的 PIN 驗證）。修改成功後，**其他裝置的 session 將被登出**（目前裝置的 session 保留）。

```json
{
  "currentPin": "123456",
  "newPin": "654321"
}
```

| 狀態碼 | 情境 |
|--------|------|
| 200 | 更新成功 |
| 400 | PIN 非 6 位數字 / 新舊 PIN 相同 |
| 401 | 目前 PIN 錯誤 |
| 404 | 找不到使用者 |

成功回應：

```json
{ "message": "PIN 已更新" }
```

---

## 環境變數

| 變數名稱 | 說明 | 必填 |
|----------|------|------|
| `JWT_SECRET` | HMAC state 簽名金鑰 | 是（生產環境） |
| `AUTH_GOOGLE_CLIENT_ID` | Google OAuth client ID | Google 登入時必填 |
| `AUTH_GOOGLE_CLIENT_SECRET` | Google OAuth client secret | Google 登入時必填 |
| `AUTH_GOOGLE_REDIRECT_URI` | Google OAuth redirect URI | Google 登入時必填 |
| `AUTH_DISCORD_CLIENT_ID` | Discord OAuth client ID（可 fallback 至 `DISCORD_CLIENT_ID`） | Discord 登入時必填 |
| `AUTH_DISCORD_CLIENT_SECRET` | Discord OAuth client secret（可 fallback 至 `DISCORD_CLIENT_SECRET`） | Discord 登入時必填 |
| `AUTH_DISCORD_REDIRECT_URI` | Discord OAuth redirect URI | Discord 登入時必填 |
| `AUTH_FRONTEND_URL` | 前端基底 URL，OAuth 完成後跳轉用（預設讀 `CORS_ORIGIN` 的第一個值） | 建議設定 |
| `COOKIE_SAMESITE` | cookie SameSite 設定（`lax` / `strict` / `none`，預設生產環境 `none`） | 否 |
| `COOKIE_SECURE` | 強制 cookie Secure 屬性（`true` / `false`） | 否 |

# Note Tool API 指引

這份文件提供給前端開發者，用於串接 Note Tool 的所有後端 API。

**基礎路徑**: API 路徑以 `/note_tool/...` 為主，前端可透過 `NEXT_PUBLIC_API_BASE` 指定後端 base URL (e.g., `http://localhost:3001`)。

**驗證**: 大部分需要保護的路由都需要在 HTTP Header 中提供 JWT。
- **Header**: `Authorization`
- **格式**: `Bearer <your_jwt_token>`

---

## 驗證 (Authentication)

基礎路徑: `/note_tool/auth`

### 1. 註冊新帳號

- **Endpoint**: `POST /note_tool/auth/register`
- **描述**: 建立一個新的使用者帳號。
- **Request Body**:
  ```json
  {
    "id": "user_line_id_123",
    "email": "user@example.com",
    "displayName": "Shao",
    "password": "your_strong_password"
  }
  ```
- **Success Response (201)**:
  ```json
  {
    "message": "註冊成功",
    "user": {
      "id": "user_line_id_123",
      "email": "user@example.com",
      "display_name": "Shao",
      "created_at": "2026-02-02T12:00:00.000Z"
    }
  }
  ```
- **Error Response (400)**:
  ```json
  {
    "message": "缺少必要欄位"
  }
  ```

### 2. 登入 (第一階段)

- **Endpoint**: `POST /note_tool/auth/login`
- **描述**: 使用 email 和密碼進行登入。
- **Request Body**:
  ```json
  {
    "email": "user@example.com",
    "password": "your_strong_password"
  }
  ```
- **Success Response (未啟用 2FA)**:
  ```json
  {
    "message": "登入成功",
    "token": "your_jwt_token",
    "userId": "user_line_id_123"
  }
  ```
- **Success Response (已啟用 2FA)**:
  ```json
  {
    "message": "請輸入兩步驟驗證碼",
    "require2FA": true,
    "userId": "user_line_id_123"
  }
  ```
- **Error Response (401)**:
  ```json
  {
    "message": "帳號或密碼錯誤"
  }
  ```

### 3. 設定 2FA (取得 QR Code)

- **Endpoint**: `POST /note_tool/auth/2fa/setup`
- **描述**: 為已登入的使用者產生 2FA 設定用的 QR Code。**此 API 需要驗證。**
- **Header**: `Authorization: Bearer <your_jwt_token>`
- **Request Body**: (空)
- **Success Response (200)**:
  ```json
  {
    "qrCodeUrl": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAA...",
    "otpauthUrl": "otpauth://totp/ShaoNoteTool:user%40example.com?secret=JBSWY3DPEHPK3PXP&issuer=ShaoNoteTool",
    "secret": "JBSWY3DPEHPK3PXP",
    "userId": "user_line_id_123"
  }
  ```
  > **注意**: `secret` 供使用者無法掃描 QR Code 時手動輸入；`otpauthUrl` 可直接點擊開啟驗證器 App。

### 4. 驗證 2FA (啟用或登入)

- **Endpoint**: `POST /note_tool/auth/2fa/verify`
- **描述**: 用於兩種情境：1) 首次設定 2FA 時，用來驗證並啟用。 2) 已啟用 2FA 的使用者在登入第二階段時，用來驗證並取得最終 token。
- **Request Body**:
  ```json
  {
    "userId": "user_line_id_123",
    "token": "123456"
  }
  ```
- **Success Response (200)**:
  ```json
  {
    "message": "驗證成功",
    "token": "your_final_jwt_token"
  }
  ```
- **Error Response (401)**:
  ```json
  {
    "message": "驗證碼錯誤"
  }
  ```

### 5. Personal Access Tokens（PAT，CLI 用長效憑證）

PAT 是給 CLI／腳本用的長效憑證，格式為 `ntp_` 開頭的字串。所有需要驗證的 API 都同時接受 JWT 與 PAT（一樣放在 `Authorization: Bearer <token>`）。

- 明文 token **只在簽發當下回傳一次**，資料庫僅存 hash，請妥善保存
- 簽發與管理 PAT 的三支 API **只接受 JWT**（不能用 PAT 管理 PAT）

#### 5.1 簽發 PAT

- **Endpoint**: `POST /note_tool/auth/tokens`
- **Header**: `Authorization: Bearer <your_jwt_token>`
- **Request Body**:
  ```json
  {
    "name": "my-laptop-cli",
    "expires_in_days": 90
  }
  ```
  > `expires_in_days` 可省略，省略即永久有效。
- **Success Response (201)**:
  ```json
  {
    "id": "1",
    "user_id": "user_line_id_123",
    "name": "my-laptop-cli",
    "token": "ntp_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx",
    "token_prefix": "ntp_xxxx",
    "scopes": ["*"],
    "expires_at": "2026-10-06T00:00:00.000Z",
    "last_used_at": null,
    "revoked_at": null,
    "created_at": "2026-07-08T00:00:00.000Z"
  }
  ```
  > `token` 為明文，僅此一次回傳。
- **Error Response (400)**: 缺 `name` 或 `expires_in_days` 非正整數。

#### 5.2 取得 PAT 列表

- **Endpoint**: `GET /note_tool/auth/tokens`
- **Header**: `Authorization: Bearer <your_jwt_token>`
- **Success Response (200)**: 陣列，欄位同簽發 response 但**不含** `token`。

#### 5.3 撤銷 PAT

- **Endpoint**: `DELETE /note_tool/auth/tokens/:tokenId`
- **Header**: `Authorization: Bearer <your_jwt_token>`
- **Success Response**: `204 No Content`
- **Error Response (404)**: 找不到、已撤銷、或不屬於本人。

#### CLI 使用範例

```bash
export NOTE_TOOL_TOKEN=ntp_xxxxxxxx...

curl -X POST "$BASE/note_tool/card/" \
  -H "Authorization: Bearer $NOTE_TOOL_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"title":"想法","content":"..."}'
```

---

## 卡片 (Cards)

基礎路徑: `/note_tool/card`
**注意**: 以下所有 API 都需要驗證。請在 Header 中提供 JWT。

### 1. 取得所有卡片

- **Endpoint**: `GET /note_tool/card/`
- **Header**: `Authorization: Bearer <your_jwt_token>`
- **Success Response (200)**:
  ```json
  [
    {
      "id": "1",
      "user_id": "user_line_id_123",
      "title": "我的第一張卡片",
      "content": "這是卡片內容。",
      "created_at": "2026-02-02T12:00:00.000Z",
      "updated_at": "2026-02-02T12:00:00.000Z"
    }
  ]
  ```

### 2. 新增一張卡片

- **Endpoint**: `POST /note_tool/card/`
- **Header**: `Authorization: Bearer <your_jwt_token>`
- **Request Body**:
  ```json
  {
    "title": "新卡片的標題",
    "content": "新卡片的內容。"
  }
  ```
- **Success Response (201)**:
  ```json
  {
    "id": "2",
    "user_id": "user_line_id_123",
    "title": "新卡片的標題",
    "content": "新卡片的內容。",
    "created_at": "2026-02-02T12:05:00.000Z",
    "updated_at": "2026-02-02T12:05:00.000Z"
  }
  ```

### 3. 更新一張卡片

- **Endpoint**: `PUT /note_tool/card/:cardId`
- **Header**: `Authorization: Bearer <your_jwt_token>`
- **Request Body**:
  ```json
  {
    "title": "更新後的標題",
    "content": "更新後的內容。"
  }
  ```
- **Success Response (200)**:
  ```json
  {
    "id": "1",
    "user_id": "user_line_id_123",
    "title": "更新後的標題",
    "content": "更新後的內容。",
    "created_at": "2026-02-02T12:00:00.000Z",
    "updated_at": "2026-02-02T12:10:00.000Z"
  }
  ```

### 4. 刪除一張卡片

- **Endpoint**: `DELETE /note_tool/card/:cardId`
- **Header**: `Authorization: Bearer <your_jwt_token>`
- **Success Response**: `204 No Content`

---

## 白板 (Boards)

基礎路徑: `/note_tool/board`
**注意**: 以下所有 API 都需要驗證。請在 Header 中提供 JWT。

### 1. 取得所有白板

- **Endpoint**: `GET /note_tool/board/`
- **Header**: `Authorization: Bearer <your_jwt_token>`
- **Success Response (200)**:
  ```json
  [
    {
      "id": 1,
      "user_id": "user_line_id_123",
      "name": "我的白板",
      "tags": ["research", "project"],
      "created_at": "2026-02-02T12:00:00.000Z",
      "card_count": 3
    }
  ]
  ```

### 2. 新增白板

- **Endpoint**: `POST /note_tool/board/`
- **Header**: `Authorization: Bearer <your_jwt_token>`
- **Request Body**:
  ```json
  {
    "name": "新白板"
  }
  ```
- **Success Response (201)**:
  ```json
  {
    "id": 2,
    "user_id": "user_line_id_123",
    "name": "新白板",
    "tags": [],
    "created_at": "2026-02-02T12:05:00.000Z",
    "card_count": 0
  }
  ```

### 3. 更新白板名稱

- **Endpoint**: `PUT /note_tool/board/:boardId`
- **Header**: `Authorization: Bearer <your_jwt_token>`
- **Request Body**:
  ```json
  {
    "name": "更新後的白板名稱",
    "tags": ["tag-a", "tag-b"]
  }
  ```
- **Success Response (200)**:
  ```json
  {
    "id": 1,
    "user_id": "user_line_id_123",
    "name": "更新後的白板名稱",
    "tags": ["tag-a", "tag-b"],
    "created_at": "2026-02-02T12:00:00.000Z"
  }
  ```

### 4. 刪除白板

- **Endpoint**: `DELETE /note_tool/board/:boardId`
- **Header**: `Authorization: Bearer <your_jwt_token>`
- **Success Response**: `204 No Content`

### 5. 取得白板與卡片

- **Endpoint**: `GET /note_tool/board/:boardId`
- **Header**: `Authorization: Bearer <your_jwt_token>`
- **Success Response (200)**:
  ```json
  {
    "board": {
      "id": 1,
      "user_id": "user_line_id_123",
      "name": "我的白板",
      "tags": ["research", "project"],
      "created_at": "2026-02-02T12:00:00.000Z"
    },
    "cards": [
      {
        "id": 10,
        "user_id": "user_line_id_123",
        "title": "卡片標題",
        "content": "卡片內容",
        "created_at": "2026-02-02T12:10:00.000Z",
        "updated_at": "2026-02-02T12:10:00.000Z",
        "x_pos": 0,
        "y_pos": 0
      }
    ],
    "links": [
      {
        "id": 3,
        "board_id": 1,
        "source_card_id": 10,
        "target_card_id": 11,
        "source_handle": "right",
        "target_handle": "left",
        "created_at": "2026-04-10T09:00:00.000Z"
      }
    ]
  }
  ```

### 6. 白板內新增卡片

- **Endpoint**: `POST /note_tool/board/:boardId/cards`
- **Header**: `Authorization: Bearer <your_jwt_token>`
- **Request Body**:
  ```json
  {
    "title": "卡片標題",
    "content": "卡片內容"
  }
  ```
- **Success Response (201)**:
  ```json
  {
    "card": {
      "id": 11,
      "user_id": "user_line_id_123",
      "title": "卡片標題",
      "content": "卡片內容",
      "created_at": "2026-02-02T12:12:00.000Z",
      "updated_at": "2026-02-02T12:12:00.000Z"
    },
    "boardCard": {
      "board_id": 1,
      "card_id": 11,
      "x_pos": 0,
      "y_pos": 0
    }
  }
  ```

### 7. 將既有卡片加入白板

- **Endpoint**: `POST /note_tool/board/:boardId/cards/:cardId`
- **Header**: `Authorization: Bearer <your_jwt_token>`
- **Success Response (201)**:
  ```json
  {
    "board_id": 1,
    "card_id": 4,
    "x_pos": 0,
    "y_pos": 0
  }
  ```

### 8. 更新卡片在白板的位置

- **Endpoint**: `PUT /note_tool/board/:boardId/cards/:cardId`
- **Header**: `Authorization: Bearer <your_jwt_token>`
- **Request Body**:
  ```json
  {
    "x_pos": 120,
    "y_pos": 80
  }
  ```
- **Success Response (200)**:
  ```json
  {
    "board_id": 1,
    "card_id": 11,
    "x_pos": 120,
    "y_pos": 80
  }
  ```

### 9. 從白板移除卡片

- **Endpoint**: `DELETE /note_tool/board/:boardId/cards/:cardId`
- **Header**: `Authorization: Bearer <your_jwt_token>`
- **Success Response**: `204 No Content`

### 10. 取得白板卡片連線

- **Endpoint**: `GET /note_tool/board/:boardId/card-links`
- **Header**: `Authorization: Bearer <your_jwt_token>`
- **Success Response (200)**:
  ```json
  [
    {
      "id": 3,
      "board_id": 1,
      "source_card_id": 10,
      "target_card_id": 11,
      "source_handle": "right",
      "target_handle": "left",
      "created_at": "2026-04-10T09:00:00.000Z"
    }
  ]
  ```

### 11. 建立或更新白板卡片連線

- **Endpoint**: `POST /note_tool/board/:boardId/card-links`
- **Header**: `Authorization: Bearer <your_jwt_token>`
- **Request Body**:
  ```json
  {
    "source_card_id": 10,
    "target_card_id": 11,
    "source_handle": "right",
    "target_handle": "left"
  }
  ```
- **Success Response (201)**:
  ```json
  {
    "id": 3,
    "board_id": 1,
    "source_card_id": 10,
    "target_card_id": 11,
    "source_handle": "right",
    "target_handle": "left",
    "created_at": "2026-04-10T09:00:00.000Z"
  }
  ```

### 12. 刪除白板卡片連線

- **Endpoint**: `DELETE /note_tool/board/:boardId/card-links/:linkId`
- **Header**: `Authorization: Bearer <your_jwt_token>`
- **Success Response**: `204 No Content`

### 13. 取得白板區域清單

- **Endpoint**: `GET /note_tool/board/:boardId/regions`
- **Header**: `Authorization: Bearer <your_jwt_token>`
- **Success Response (200)**:
  ```json
  [
    {
      "id": 1,
      "board_id": 1,
      "name": "重點區",
      "x_pos": 120,
      "y_pos": 80,
      "width": 300,
      "height": 180,
      "created_at": "2026-02-15T13:00:00.000Z",
      "updated_at": "2026-02-15T13:00:00.000Z"
    }
  ]
  ```

### 14. 新增白板區域

- **Endpoint**: `POST /note_tool/board/:boardId/regions`
- **Header**: `Authorization: Bearer <your_jwt_token>`
- **Request Body**:
  ```json
  {
    "name": "重點區",
    "x_pos": 120,
    "y_pos": 80,
    "width": 300,
    "height": 180
  }
  ```
- **Success Response (201)**:
  ```json
  {
    "id": 1,
    "board_id": 1,
    "name": "重點區",
    "x_pos": 120,
    "y_pos": 80,
    "width": 300,
    "height": 180,
    "created_at": "2026-02-15T13:00:00.000Z",
    "updated_at": "2026-02-15T13:00:00.000Z"
  }
  ```

### 15. 更新白板區域

- **Endpoint**: `PUT /note_tool/board/:boardId/regions/:regionId`
- **Header**: `Authorization: Bearer <your_jwt_token>`
- **Request Body**:
  ```json
  {
    "name": "更新後區域名稱",
    "x_pos": 150,
    "y_pos": 90,
    "width": 320,
    "height": 200
  }
  ```
- **Success Response (200)**:
  ```json
  {
    "id": 1,
    "board_id": 1,
    "name": "更新後區域名稱",
    "x_pos": 150,
    "y_pos": 90,
    "width": 320,
    "height": 200,
    "created_at": "2026-02-15T13:00:00.000Z",
    "updated_at": "2026-02-15T13:05:00.000Z"
  }
  ```

### 16. 刪除白板區域

- **Endpoint**: `DELETE /note_tool/board/:boardId/regions/:regionId`
- **Header**: `Authorization: Bearer <your_jwt_token>`
- **Success Response**: `204 No Content`

### 17. 取得白板分享連結

- **Endpoint**: `GET /note_tool/board/:boardId/share-links`
- **Header**: `Authorization: Bearer <your_jwt_token>`
- **Success Response (200)**:
  ```json
  [
    {
      "id": 1,
      "board_id": 1,
      "token": "cHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4",
      "permission": "read",
      "expires_at": null,
      "revoked_at": null,
      "created_by": "user_line_id_123",
      "created_at": "2026-02-16T01:00:00.000Z"
    }
  ]
  ```

### 18. 建立白板分享連結

- **Endpoint**: `POST /note_tool/board/:boardId/share-links`
- **Header**: `Authorization: Bearer <your_jwt_token>`
- **Request Body**:
  ```json
  {
    "permission": "read",
    "expires_in_days": 7
  }
  ```
- **Success Response (201)**:
  ```json
  {
    "id": 2,
    "board_id": 1,
    "token": "aBcDefGhijkLmnOPqRsTuvWxYz123456",
    "permission": "read",
    "expires_at": "2026-02-23T01:00:00.000Z",
    "revoked_at": null,
    "created_by": "user_line_id_123",
    "created_at": "2026-02-16T01:00:00.000Z"
  }
  ```

### 19. 撤銷白板分享連結

- **Endpoint**: `DELETE /note_tool/board/:boardId/share-links/:shareLinkId`
- **Header**: `Authorization: Bearer <your_jwt_token>`
- **Success Response**: `204 No Content`

### 20. 透過分享 token 取得白板內容

- **Endpoint**: `GET /note_tool/board/share/:token`
- **Header**: 不需要 JWT
- **Success Response (200)**:
  ```json
  {
    "board": {
      "id": 1,
      "name": "我的白板"
    },
    "cards": [],
    "regions": [],
    "links": [],
    "share": {
      "permission": "read",
      "expires_at": "2026-02-23T01:00:00.000Z"
    }
  }
  ```

---

## 使用者設定 (User Settings)

基礎路徑: `/note_tool/user`
**注意**: 以下所有 API 都需要驗證。請在 Header 中提供 JWT。

### 1. 取得使用者設定

- **Endpoint**: `GET /note_tool/user/settings`
- **Header**: `Authorization: Bearer <your_jwt_token>`
- **Success Response (200)**:
  ```json
  {
    "cardOpenMode": "modal",
    "cardPreviewLength": 120,
    "theme": "light"
  }
  ```

### 2. 更新使用者設定

- **Endpoint**: `PUT /note_tool/user/settings`
- **Header**: `Authorization: Bearer <your_jwt_token>`
- **Request Body**:
  ```json
  {
    "cardOpenMode": "sidepanel",
    "cardPreviewLength": 160,
    "theme": "light"
  }
  ```
- **Success Response (200)**:
  ```json
  {
    "cardOpenMode": "sidepanel",
    "cardPreviewLength": 160,
    "theme": "light"
  }
  ```

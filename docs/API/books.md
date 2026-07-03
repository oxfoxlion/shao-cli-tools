# Books API

Base URL：`/books`

Project Gutenberg 書籍代理：搜尋走後端本地目錄（官方 CSV 匯入，不依賴外部 API），全文由後端向 gutenberg.org 抓取並快取。精選書單（picks）作為 language-tutor 對話與課程的素材池。

> 2026-07-03 改版：舊版 CLI 直連 Gutendex 的做法已失效（Gutendex 被 Cloudflare 擋，非瀏覽器 client 一律 403），改走後端代理。

## 架構

```
CLI ──(app_session cookie)──▶ 後端 /books/* ──▶ PostgreSQL books.catalog / books.texts
                                        └──(僅首次抓全文)──▶ gutenberg.org
```

CLI 不再呼叫任何外部 API，全部走後端。

## 認證

所有 endpoint 需要登入，使用專案共用 Auth 的 `app_session` cookie（`POST /auth/login`，見 [auth API](./auth.md)）。

未登入回傳 `401`。

---

## 搜尋與書籍

### GET /books/search

**Query Parameters**

| 參數 | 說明 |
|------|------|
| q | 關鍵字，比對書名與作者（ILIKE 部分符合） |
| lang | 語言代碼部分符合（`en`、`zh`、`fr`…） |
| page | 頁碼，每頁 20 筆，預設 1 |

**Response 200**
```json
{
  "count": 4,
  "page": 1,
  "page_size": 20,
  "results": [
    {
      "gutenberg_id": 11,
      "title": "Alice's Adventures in Wonderland",
      "language": "en",
      "authors": "Carroll, Lewis, 1832-1898",
      "subjects": "Fantasy fiction; ...",
      "bookshelves": "Children's Literature; ...",
      "issued": "2008-06-27"
    }
  ]
}
```

翻頁判斷：`page * page_size < count` 代表還有下一頁。

---

### GET /books/:gid

單本書籍詳情。`gid` 為 Gutenberg 書號。

**Response 200**
```json
{
  "book": {
    "gutenberg_id": 11,
    "title": "Alice's Adventures in Wonderland",
    "language": "en",
    "authors": "Carroll, Lewis, 1832-1898",
    "subjects": "...",
    "bookshelves": "...",
    "issued": "2008-06-27",
    "text_cached": true,
    "is_pick": false
  }
}
```

**錯誤**
- `400` gid 不是正整數
- `404` 找不到

---

### GET /books/:gid/text

書籍全文（分段）。第一次請求時後端向 gutenberg.org 抓全文並快取進 DB（約 1–3 秒），之後直接讀快取。

**Query Parameters**

| 參數 | 說明 |
|------|------|
| offset | 起始字元位置，預設 0 |
| limit | 回傳字元數，預設 20000，上限 100000 |

**Response 200**
```json
{
  "gutenberg_id": 11,
  "title": "Alice's Adventures in Wonderland",
  "total_length": 167712,
  "offset": 0,
  "limit": 20000,
  "content": "The Project Gutenberg eBook of ..."
}
```

翻頁：下一段用 `offset = 前一次 offset + limit`，直到 `offset >= total_length`。

**錯誤**
- `404` 找不到書
- `502` gutenberg.org 抓不到全文（極少數書沒有純文字版）

---

## 精選書單 Picks

挑選過的優質書，之後供 language-tutor 取材（article 對話模式、課程課文）。

### GET /books/picks

**Response 200**
```json
{
  "picks": [
    {
      "gutenberg_id": 11,
      "title": "Alice's Adventures in Wonderland",
      "language": "en",
      "authors": "Carroll, Lewis, 1832-1898",
      "note": "英文課程素材候選",
      "added_at": "2026-07-03T08:54:43.434Z"
    }
  ]
}
```

### POST /books/picks

**Request Body**
```json
{ "gutenberg_id": 11, "note": "英文課程素材候選" }
```

| 欄位 | 必填 | 說明 |
|------|:----:|------|
| gutenberg_id | ✅ | Gutenberg 書號 |
| note | | 備註（重複加入會更新備註） |

**Response 201**
```json
{ "pick": { "gutenberg_id": 11, "title": "Alice's Adventures in Wonderland", "note": "英文課程素材候選" } }
```

**錯誤**
- `400` 缺 gutenberg_id
- `404` 目錄中無此書

### DELETE /books/picks/:gid

**Response 200**
```json
{ "ok": true }
```

**錯誤**
- `404` 不在書單中

---

## CLI 錯誤處理對應

| 狀態碼 | 意義 | CLI 行為 |
|--------|------|---------|
| 401 | 未登入 | 引導執行共用登入流程 |
| 404 | 書號不存在 | 顯示找不到 |
| 502 | gutenberg.org 無純文字版 | 顯示「此書無文字版」 |

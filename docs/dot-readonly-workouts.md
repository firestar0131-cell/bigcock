# Dot 唯讀訓練紀錄：本機審查稿

## 目前狀態

`src/lib/fitness/dot-readonly.ts` 提供可注入資料來源的 `Request → Response` 唯讀入口。
這個早期原型**沒有掛上公開路由、沒有連接正式 Supabase、沒有建立正式授權憑證，也沒有連通 Dot**。
測試僅使用兩個虛構帳號與虛構訓練。

後續新增了獨立的 Dot 瀏覽器測試頁、資料庫檢視身分與虛構資料測試專案；請見
[`dot-browser-viewer.md`](./dot-browser-viewer.md)。正式 BURNLOG 仍未套用或部署這些改動。

另有 `supabase/migrations/20261214034734_dot_workout_read_grants.sql`，已在隔離的
PostgreSQL WASM 及獨立虛構資料 Supabase 測試專案驗證，**尚未套用正式專案**。此 migration 為正式連接
準備授權表與 `read_dot_workouts` 唯讀函式；現有 TypeScript 原型未接到它，也沒有
可供 Dot 呼叫的正式端點。

Dot 可使用部分已連接的 App，但實際可用清單依帳號和介面而異。ChatGPT 的自訂 MCP
連接可支援遠端服務；尚未確認這個 Dot 帳號可使用自訂 MCP，不能假設一般 REST URL
就是 Dot 的連接方式。正式接入前，應先在 Dot 的 Plugins 清單確認可用能力，優先使用
受支援的登入與連接流程。

## 入口契約

以下為尚未接線的 TypeScript 原型契約，不代表 migration 的授權方法已啟用。

- 只接受 `GET`、`Authorization: Bearer`，以及唯一的 `from`／`to` 日期參數。
- 日期須為真實的 ISO 日曆日，最多連續 92 日，且完全位於授權期間內。
- 憑證只查詢雜湊；授權紀錄指定單一擁有者、截止日與撤銷時間。呼叫端不能指定使用者 ID。
- 所有回應包含 `Cache-Control: private, no-store`、`Pragma: no-cache` 與 `Vary: Authorization`。
- 成功回應僅有 `items[].date`、`exercises[].name`、`sets[].setNumber`、`weightKg`、`reps`。
  未完成訓練或未完成／無效組數不輸出。一次最多處理 500 堂訓練，超過就回錯誤而不截斷。
- 請求與錯誤路徑不記錄憑證或健身資料。

## 正式接入前的必要工作

1. 確認 Dot 端可用的正式連接方式與授權模型。若自訂 MCP 不受支援，維持未連通。
2. 優先採用 Dot 支援的正式登入／OAuth 連接。連接服務只持有經登入使用者的短效
   Supabase 存取憑證，呼叫 `read_dot_workouts`，不使用 service-role；不得將該憑證
   或原始 Supabase client 交給 Dot。若 Dot 無此能力，維持未連通。現有 TypeScript
   的自訂 bearer token 原型不可直接作為 production 入口。
3. 由已登入擁有者建立日期範圍不超過 92 日、期限不超過 30 日的 grant，並可設定
   `revoked_at`。資料庫函式以 `auth.uid()`、既有 `fitness_accounts` RLS、grant 範圍
   與有效期共同限制資料；`SECURITY INVOKER` 不繞過 RLS。呼叫端不能指定 user ID。
4. 在隔離的 Supabase 測試專案驗證實際 JWT、RLS 和 RPC，再接 MCP 唯讀工具、
   回應 `Cache-Control: no-store`，加入速率限制，測試撤銷和 Dot 端重新授權。
   目前 Supabase Branching 因專案方案不支援而無法使用；本輪僅完成 PostgreSQL
   WASM 測試。既有使用者 JWT 對 `fitness_accounts` 原本就有完整讀取權，因此
   連接服務絕不可把 JWT 或一般 Supabase 查詢能力暴露給 Dot。
5. 另提正式 migration／部署計畫與回滾方式，取得確認後才套用；本審查稿不部署。

## 隔離驗證

以虛構的 Alice／Bob 帳號，在本機 PostgreSQL WASM 執行 migration，檢查已完成
組數白名單、草稿與體重不外洩、跨帳號拒絕、日期與期限限制、撤銷、未登入拒絕，
以及無刪除授權。這只驗證資料庫邏輯；仍需使用隔離 Supabase 專案做實際 JWT／
PostgREST／MCP 整合測試。沒有任何真實健身資料進入測試。

## 回滾

目前只有本機程式與測試，可直接撤回此分支。正式連線後若需停用，先停用 MCP 連接並
撤銷所有授權，再回滾服務路由；保留訓練紀錄與原本 `fitness_accounts` 表。

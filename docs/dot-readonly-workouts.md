# Dot 唯讀訓練紀錄：本機審查稿

## 目前狀態

`src/lib/fitness/dot-readonly.ts` 提供可注入資料來源的 `Request → Response` 唯讀入口。
這一版**沒有掛上公開路由、沒有連接正式 Supabase、沒有建立任何授權憑證，也沒有連通 Dot**。
測試僅使用兩個虛構帳號與虛構訓練。

Dot 可使用部分已連接的 App，但實際可用清單依帳號和介面而異。ChatGPT 的自訂 MCP
連接可支援遠端服務；尚未確認這個 Dot 帳號可使用自訂 MCP，不能假設一般 REST URL
就是 Dot 的連接方式。正式接入前，應先在 Dot 的 Plugins 清單確認可用能力，優先使用
受支援的登入與連接流程。

## 入口契約

- 只接受 `GET`、`Authorization: Bearer`，以及唯一的 `from`／`to` 日期參數。
- 日期須為真實的 ISO 日曆日，最多連續 92 日，且完全位於授權期間內。
- 憑證只查詢雜湊；授權紀錄指定單一擁有者、截止日與撤銷時間。呼叫端不能指定使用者 ID。
- 所有回應包含 `Cache-Control: private, no-store`、`Pragma: no-cache` 與 `Vary: Authorization`。
- 成功回應僅有 `items[].date`、`exercises[].name`、`sets[].setNumber`、`weightKg`、`reps`。
  未完成訓練或未完成／無效組數不輸出。一次最多處理 500 堂訓練，超過就回錯誤而不截斷。
- 請求與錯誤路徑不記錄憑證或健身資料。

## 正式接入前的必要工作

1. 確認 Dot 端可用的正式連接方式與授權模型。若自訂 MCP 不受支援，維持未連通。
2. 建立由已登入擁有者管理的授權流程，使用高熵隨機憑證，只顯示一次；伺服器保存雜湊，
   可設定日期範圍、短效期限並撤銷。不得保存使用者登入 token 或把 service-role 放入前端。
3. 在隔離環境實作持久化 grant store 與資料讀取 adapter，實際驗證單一擁有者存取、
   既有 `fitness_accounts` RLS 邊界及授權撤銷；加入速率限制。任何特權查詢都需額外安全審查，不能直接繞過 RLS。
4. 若確認採用 MCP，僅註冊唯讀工具，驗證 Dot 端可連接、可撤銷且無寫入工具。
5. 另提正式 migration／部署計畫與回滾方式，取得確認後才套用；本審查稿不部署。

## 回滾

目前只有本機程式與測試，可直接撤回此分支。正式連線後若需停用，先停用 MCP 連接並
撤銷所有授權，再回滾服務路由；保留訓練紀錄與原本 `fitness_accounts` 表。

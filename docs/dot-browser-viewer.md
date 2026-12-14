# Dot 雲端瀏覽器唯讀頁

## 狀態

本分支保留 `c8012b3` 及 `b484b93`。新增 `/dot/read-only` 頁面及後續 migrations。
2026-12-14 已依使用者授權套用正式 migrations 並部署正式 BURNLOG 網站。
在沒有明確啟用設定時，
頁面只顯示「尚未啟用」。測試模式拒絕正式 Supabase 網址；正式模式只接受既有
BURNLOG 專案網址，兩種模式不能同時啟用。
不得把測試專案的 Auth 帳號、密碼或 session token 寫進 Git、網址或對話。

隔離測試已使用獨立 Supabase 專案 `burnlog-dot-test`（僅虛構資料）和獨立 Vercel
專案 `burnlog-dot-test`。可供 Dot 雲端瀏覽器開啟的測試頁是
<https://burnlog-dot-test.vercel.app/dot/read-only>。這個網站部署的是
`dot-viewer-test-site/` 的輕量測試頁，呼叫同一個資料庫唯讀函式；主 BURNLOG
應用程式內新增的同路徑頁面仍在本機分支，沒有發佈到正式站。
Vercel 測試專案沒有連接 Git，部署時只上傳此目錄的三個靜態檔及當次生成的
`config.js`（僅含測試專案網址與公開 key）。Git 中沒有 `config.js`、密碼或
使用者登入 token；也沒有上傳完整 BURNLOG 應用程式，避免測試站連到正式資料庫。

## 權限模型

1. Dot 用獨立的 Supabase Auth 帳號，在自己的雲端瀏覽器登入；不是 BURNLOG 擁有者帳號。
2. 管理員在隔離資料庫中將此帳號登記為 `dot_readonly_identities`，綁定單一擁有者。
   帳號本身無權新增、修改或刪除這個登記。
3. 擁有者建立 `dot_workout_grants`，指定檢視帳號、日期範圍（最多 92 日）及
   到期時間（最多 30 日）；可設定 `revoked_at` 即時撤銷後續讀取。跨擁有者指定
   同一檢視帳號會被資料庫 trigger 拒絕。
4. `fitness_accounts` 保留原有擁有者 RLS；新 migration 額外禁止檢視帳號寫入該表。
   檢視帳號直接查詢擁有者原始 JSON 仍被 RLS 拒絕。
   後續限制性政策也禁止檢視帳號寫入照片表及任何 Storage bucket，即使另有寬鬆的
   上傳政策也不能繞過；一般帳號原有權限不變。
5. `dot_workout_projection` 僅保存已完成訓練的日期、動作名稱、組序、重量與次數。
   原始帳號資料異動時，資料庫 trigger 會同步投影；未完成組與私人欄位不會進入投影。
   投影表只授予登入角色 SELECT，RLS 同時限制專用身分、擁有者、有效授權及日期。
6. `read_dot_workouts_for_viewer` 現為 `SECURITY INVOKER`，依呼叫者的 RLS 讀取投影，
   並檢查授權、期限及最大日期範圍；不接受擁有者 ID，也沒有寫入語句。
   `anon` 無執行權。投影直接查詢也受同一套 RLS 限制。

投影同步 trigger 需要資料庫權限寫投影表，但位於未暴露的 `dot_private` schema，
一般登入角色沒有函式執行權。正式套用前仍需審核 trigger 對大量歷史紀錄更新的成本，
並在實際正式 schema 上重跑所有 RLS 測試。專用帳號仍屬 Supabase 的
`authenticated` 角色；本次限制已涵蓋現有健身帳號、照片表與 Storage 寫入，
將來新增其他寫入路徑時仍需逐一檢查。

## 頁面與登入

隔離測試部署需設定：

- `VITE_DOT_TEST_MODE=true`
- `VITE_DOT_SUPABASE_URL`：獨立 Supabase 測試專案網址
- `VITE_DOT_SUPABASE_PUBLISHABLE_KEY`：該測試專案的公開 key

這些值只能指向**僅有虛構資料的測試專案**。密碼由使用者在 Dot 雲端瀏覽器的
登入表單輸入，不經聊天傳送。登入後選擇授權與日期，即顯示表格和結構化 JSON；
按登出會清除頁面結果。每次讀取都直接呼叫資料庫 RPC，不使用快取。沒有
服務端生成包含健身資料的 HTML。

目前獨立測試網站的登入資料只保存在本機
`C:/Users/user/Documents/Codex/burnlog-dot-test-private/login.json`。其中 `viewer`
是給 Dot 瀏覽器登入的專用帳號；**勿使用 `owner` 帳號讓 Dot 登入**。使用者可在
自己電腦開啟該檔，於 Dot 的瀏覽器接管畫面手動輸入，不要貼在聊天中。這個
靜態測試頁的存取憑證只留在當前瀏覽器記憶體，重新整理會要求再次登入。

正式 BURNLOG 應用程式的同一路徑另有獨立開關 `VITE_DOT_PRODUCTION_MODE=true`；
此時使用現有正式 Supabase 公開連線資訊，但使用獨立的瀏覽器登入儲存位置，避免
與一般 BURNLOG 登入共用 session。正式開關已設定，頁面位於
<https://firestarhabc.vercel.app/dot/read-only>。正式頁面初始 HTML 即顯示登入表單，
不會在載入腳本前錯誤顯示「尚未啟用」。

## 隔離驗證與未完成步驟

`tests/dot-browser-db.test.mjs` 以 PostgreSQL WASM 和虛構帳號驗證 migration。
測試引擎不加入產品相依套件；本機把 `@electric-sql/pglite` 0.6.3 解壓至
`.local-tools/pglite/package` 後執行 `node --test tests/dot-browser-db.test.mjs`。
該路徑是本機暫存，不可提交。

已在獨立測試專案完成實際 Supabase Auth、RLS、RPC 測試；直接讀原始 JSON、修改
原始紀錄、超出日期範圍及未登入呼叫皆被拒絕。新增投影 migration 後，重新以
實際部署端點驗證登入、唯讀 RPC、投影 RLS、原始資料隔離及未登入拒絕；資料庫中
驗證原始訓練更新會同步到投影，撤銷後 RPC 與直接投影查詢都失效。測試站普通網址回應 200，
且 `Cache-Control` 為 `private, no-store`。使用者已在 Dot 雲端瀏覽器驗證登入與
讀取虛構訓練成功。另以暫時授權在隔離資料庫中驗證：授權有效時可讀，設為撤銷後
同一讀取立即遭拒。驗證交易已回滾，原本的測試授權仍有效。正式環境 migration／
正式部署已另經使用者確認。測試專案的初始 grant 為七日有效，過期後要由擁有者重新授權。

在獨立測試專案又驗證專用帳號無法新增、修改或刪除照片表及 Storage 物件；
一般帳號的照片表新增、修改、刪除和 Storage 新增、修改仍可用。即使暫時加入
寬鬆的 Storage 上傳政策，專用帳號也無法繞過限制性政策。全部測試資料變更均回滾。

新 migration 已把公開 RPC 改為 `SECURITY INVOKER`，Supabase 安全檢查不再報告
公開可執行的 `SECURITY DEFINER` 警告。這只代表該警告已消除，不代表正式資料
安全審查已完成。測試專案的
`dot_readonly_identities` 沒有 RLS policy 是刻意拒絕所有一般使用者讀寫。測試
專案另有預設的 leaked-password protection 警告；目前只有隨機虛構帳號。

## 回滾

測試環境可直接刪除隔離網站與測試資料庫。若未來套用至正式環境，先撤銷 grant
並停用測試頁的環境設定，再回退檢視帳號與讀取函式；保留 `fitness_accounts` 和
所有原始訓練紀錄。任何正式 migration 必須另行確認。
